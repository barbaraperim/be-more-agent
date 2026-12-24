import { at } from '../network';
import type Phaser from 'phaser';
import { TRANSIT_TEXT } from '../content';
import { routeBetween } from '../journey';
import { availableStations, lineColorHex, operatingLines, stationName, trainById } from '../model';
import { reachableFrom } from '../network';
import { C, CONTENT, fit, lineBadge, text, type AppContext } from './kit';
import { NetworkMap } from './NetworkMap';
import type { TabOutcome } from './tabs';
import { menu, say } from './widgets';

/**
 * Embarcar: where Luís is now, the destinations of the network (reachable ones first, the
 * others marked "sem conexão"), and for the focused one the route on the map with its lines
 * and transfers. A boards (after a confirmation); an unreachable destination gets BMO's
 * friendly note about the infrastructure.
 */

const BMO = 'BMO';
const LIST_X = 250;
const MAP_RECT = { x: 0, y: CONTENT.y, w: LIST_X, h: CONTENT.h };

export async function boardTab(ctx: AppContext): Promise<TabOutcome> {
  const { scene, content } = ctx;
  const map = new NetworkMap(ctx, MAP_RECT, content);
  const side = scene.add.container(0, 0);
  content.add(side);
  let cursor = 0;
  try {
    for (;;) {
      const d = ctx.data();
      const here = ctx.host.here();
      const lines = operatingLines(d);
      const reach = here ? reachableFrom(lines, here) : new Set<string>();
      const destinations = availableStations(d)
        .filter((s) => s.id !== here)
        .sort((a, b) => Number(reach.has(b.id)) - Number(reach.has(a.id)));
      cursor = Math.min(cursor, Math.max(0, destinations.length - 1));
      const dest = destinations[cursor];
      const route = here && dest && reach.has(dest.id) ? routeBetween(d, here, dest.id) : null;
      const colors = new Map(lines.map((l) => [l.id, lineColorHex(l.color)]));
      map.set({
        route: route ? { legs: route.legs, colors } : null,
        cursor: dest?.id ?? null,
        highlight: null,
      });
      drawSide(
        ctx,
        side,
        here,
        destinations.map((s) => s.id),
        reach,
        cursor,
        route,
      );
      ctx.legend(here ? '▲▼: destino   A: embarcar   </>: abas   B: sair' : '</>: abas   B: sair');
      const b = await ctx.input.next();
      if (b === 'up' && destinations.length)
        cursor = (cursor - 1 + destinations.length) % destinations.length;
      else if (b === 'down' && destinations.length) cursor = (cursor + 1) % destinations.length;
      else if (b === 'left' || b === 'right') return { kind: 'tab', delta: b === 'left' ? -1 : 1 };
      else if (b === 'b' || b === 'start') return { kind: 'close' };
      else if (b === 'a') {
        if (!here) {
          const lines = ctx.host.indoors() ? TRANSIT_TEXT.indoors : TRANSIT_TEXT.notAtStation;
          await say(ctx, BMO, [...lines]);
          continue;
        }
        if (!dest) continue;
        if (!lines.some((l) => l.stations.includes(here))) {
          await say(ctx, BMO, [...TRANSIT_TEXT.noLinesHere]);
          continue;
        }
        if (!route) {
          await say(ctx, BMO, [...TRANSIT_TEXT.noPath]);
          continue;
        }
        if (!ctx.host.canArrive(dest.id)) {
          await say(ctx, BMO, [TRANSIT_TEXT.cannotTravel]);
          continue;
        }
        const hint = route.legs
          .map((leg) => {
            const number = lines.find((l) => l.id === leg.lineId)?.number ?? '?';
            return `Linha ${number}: ${stationName(at(leg.stations, 0))} > ${stationName(at(leg.stations, leg.stations.length - 1))}`;
          })
          .join('\n');
        const pick = await menu(ctx, `Embarcar para ${stationName(dest.id)}?`, [
          { id: 'go', label: 'Embarcar!', hint },
          { id: 'no', label: 'Agora não', hint },
        ]);
        if (pick === 'go') return { kind: 'board', from: here, to: dest.id };
      }
    }
  } finally {
    map.destroy();
    side.destroy(true);
  }
}

function drawSide(
  ctx: AppContext,
  c: Phaser.GameObjects.Container,
  here: string | null,
  destinations: string[],
  reach: Set<string>,
  cursor: number,
  route: ReturnType<typeof routeBetween>,
): void {
  const { scene } = ctx;
  const d = ctx.data();
  c.removeAll(true);
  const g = scene.add.graphics();
  g.fillStyle(C.night, 1);
  g.fillRect(LIST_X, CONTENT.y, CONTENT.w - LIST_X, CONTENT.h);
  g.fillStyle(C.nightLight, 1);
  g.fillRect(LIST_X, CONTENT.y, 2, CONTENT.h);
  c.add(g);
  const w = CONTENT.w - LIST_X - 12;
  c.add(text(scene, LIST_X + 8, CONTENT.y + 2, 'Você está em:', C.bmoScreen));
  c.add(
    text(
      scene,
      LIST_X + 8,
      CONTENT.y + 13,
      fit(scene, here ? stationName(here) : 'nenhuma estação', w),
      here ? C.focus : C.disabled,
    ),
  );
  if (!here) {
    const t = text(scene, LIST_X + 8, CONTENT.y + 34, '', C.cream);
    t.setMaxWidth(w).setText(
      ctx.host.indoors()
        ? 'Os trens passam só do lado de fora. Saia para embarcar.'
        : 'Caminhe até um lugar da sua rede para embarcar.',
    );
    c.add(t);
    return;
  }
  c.add(text(scene, LIST_X + 8, CONTENT.y + 28, 'Destinos', C.bmoScreen));
  const visible = 7;
  const top = Math.max(0, Math.min(cursor - visible + 1, destinations.length - visible));
  destinations.slice(top, top + visible).forEach((id, k) => {
    const i = top + k;
    const y = CONTENT.y + 41 + k * 13;
    if (i === cursor) {
      const sel = scene.add.graphics();
      sel.fillStyle(C.focus, 1);
      sel.fillRoundedRect(LIST_X + 4, y - 1, CONTENT.w - LIST_X - 8, 13, 2);
      c.add(sel);
    }
    const ok = reach.has(id);
    c.add(
      text(
        scene,
        LIST_X + 9,
        y,
        fit(scene, stationName(id), w - 2),
        i === cursor ? C.ink : ok ? C.cream : C.disabled,
      ),
    );
  });
  // the route, leg by leg
  const ry = CONTENT.y + 41 + visible * 13 + 4;
  const dest = destinations[cursor];
  if (!dest) return;
  if (!route) {
    c.add(text(scene, LIST_X + 8, ry, 'sem conexão', C.disabled));
    return;
  }
  const lines = operatingLines(d);
  route.legs.slice(0, 3).forEach((leg, i) => {
    const line = lines.find((l) => l.id === leg.lineId);
    if (!line) return;
    const y = ry + i * 13;
    lineBadge(scene, c, LIST_X + 15, y + 6, line.number, lineColorHex(line.color));
    const label =
      i === 0
        ? `${leg.stations.length - 1} ${leg.stations.length === 2 ? 'parada' : 'paradas'}`
        : `troca em ${stationName(at(leg.stations, 0))}`;
    c.add(text(scene, LIST_X + 26, y, fit(scene, label, w - 20), C.cream));
  });
  const train = trainById(d, lines.find((l) => l.id === route.legs[0]?.lineId)?.trainId ?? null);
  c.add(
    text(
      scene,
      LIST_X + 8,
      ry + Math.min(3, route.legs.length) * 13 + 1,
      fit(scene, `Trem: ${train?.name ?? 'reserva'}`, w),
      C.bmoScreen,
    ),
  );
}
