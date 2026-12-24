import { at } from '../network';
import type Phaser from 'phaser';
import { fragments, loadAnomalySound } from '../../anomalies/fx';
import { ANOMALY_SOUND } from '../../anomalies/signature';
import {
  LINE_NAME_SUGGESTIONS,
  MAX_NAME,
  MAX_STATIONS_PER_LINE,
  LINE_KINDS,
  ROUTE_KINDS,
  TRANSIT_TEXT,
  type LineKind,
  type RouteKind,
} from '../content';
import {
  LINE_ERRORS,
  assignTrain,
  availableStations,
  canBuildLine,
  createLine,
  deleteLine,
  lineColorHex,
  lineColorName,
  lineOfTrain,
  markRailwayAnomaly,
  markStationsSeen,
  nextLineNumber,
  operatingLines,
  railwayAnomalyDue,
  stationName,
  suggestedColor,
  trainById,
  updateLine,
  validateLine,
  type LineDraft,
} from '../model';
import { linePairs, stationInDirection } from '../network';
import type { LineSave } from '../save';
import { C, CONTENT, fit, lineBadge, panel, text, textWidth, type AppContext } from './kit';
import { NetworkMap } from './NetworkMap';
import { confirm, keyboard, menu, pickLineColor, say, type MenuItem } from './widgets';
import type { TabOutcome } from './tabs';

/**
 * Minha Rede: the schematic map fills most of the screen, the lines are listed on the right.
 * Up/down chooses (the chosen line is highlighted on the map), A opens it, left/right change
 * tab, B closes. "Nova linha" walks through colour, name, stations (picked one by one with
 * the D-pad on the map), route type, train and a preview. "Observar" shows only the map.
 */

const SIDEBAR_X = 290;
const MAP_RECT = { x: 0, y: CONTENT.y, w: SIDEBAR_X, h: CONTENT.h };
const FULL_RECT = { x: 0, y: CONTENT.y, w: CONTENT.w, h: CONTENT.h };
const ROW = 14;
const VISIBLE_ROWS = 8;

const BMO = 'BMO';

export async function networkTab(ctx: AppContext): Promise<TabOutcome> {
  const { scene, content } = ctx;
  const map = new NetworkMap(ctx, MAP_RECT, content);
  const side = scene.add.container(0, 0);
  content.add(side);
  let cursor = 0;
  let top = 0;
  try {
    if (railwayAnomalyDue(ctx.data(), Date.now())) await railwayAnomaly(ctx, map);
    for (;;) {
      const lines = ctx.data().transit.lines;
      const items = ['observe', 'new', ...lines.map((l) => l.id)];
      cursor = Math.min(cursor, items.length - 1);
      if (cursor < top) top = cursor;
      if (cursor >= top + VISIBLE_ROWS) top = cursor - VISIBLE_ROWS + 1;
      const selected = lines.find((l) => l.id === items[cursor]) ?? null;
      map.set({
        highlight: selected?.id ?? null,
        cursor: null,
        draft: null,
        route: null,
        focusDraft: false,
      });
      drawSidebar(ctx, side, lines, cursor, top);
      ctx.legend('▲▼: escolher   A: abrir   </>: abas   B: sair');
      const b = await ctx.input.next();
      if (b === 'up') cursor = (cursor - 1 + items.length) % items.length;
      else if (b === 'down') cursor = (cursor + 1) % items.length;
      else if (b === 'left' || b === 'right') return { kind: 'tab', delta: b === 'left' ? -1 : 1 };
      else if (b === 'b' || b === 'start') return { kind: 'close' };
      else if (b === 'a') {
        const id = at(items, cursor);
        if (id === 'observe') await observe(ctx, map);
        else if (id === 'new') {
          const created = await newLine(ctx, map);
          if (created) cursor = items.length; // the new line, at the end
        } else if (selected) {
          const removed = await lineMenu(ctx, map, selected);
          if (removed) cursor = Math.max(0, cursor - 1);
        }
      }
    }
  } finally {
    // New stations were shown with their red dot during this visit.
    ctx.update((d) => void markStationsSeen(d), 'transit_stations_seen');
    map.destroy();
    side.destroy(true);
  }
}

function drawSidebar(
  ctx: AppContext,
  side: Phaser.GameObjects.Container,
  lines: readonly LineSave[],
  cursor: number,
  top: number,
): void {
  const { scene } = ctx;
  side.removeAll(true);
  const g = scene.add.graphics();
  g.fillStyle(C.night, 1);
  g.fillRect(SIDEBAR_X, CONTENT.y, CONTENT.w - SIDEBAR_X, CONTENT.h);
  g.fillStyle(C.nightLight, 1);
  g.fillRect(SIDEBAR_X, CONTENT.y, 2, CONTENT.h);
  side.add(g);
  side.add(text(scene, SIDEBAR_X + 8, CONTENT.y + 3, `Linhas (${lines.length})`, C.bmoScreen));
  const rows: { label: string; color?: number; number?: number; dim?: boolean }[] = [
    { label: 'Observar rede' },
    { label: '+ Nova linha' },
    ...lines.map((l) => ({
      label: l.name,
      color: lineColorHex(l.color),
      number: l.number,
      dim: !l.active,
    })),
  ];
  rows.slice(top, top + VISIBLE_ROWS).forEach((r, k) => {
    const i = top + k;
    const y = CONTENT.y + 18 + k * ROW;
    if (i === cursor) {
      const sel = scene.add.graphics();
      sel.fillStyle(C.focus, 1);
      sel.fillRoundedRect(SIDEBAR_X + 4, y - 1, CONTENT.w - SIDEBAR_X - 8, ROW, 2);
      side.add(sel);
    }
    let x = SIDEBAR_X + 9;
    if (r.number !== undefined && r.color !== undefined) {
      lineBadge(scene, side, x + 2, y + 6, r.number, r.color, r.dim);
      x += 13;
    }
    const color = i === cursor ? C.ink : r.dim ? C.disabled : C.cream;
    side.add(text(scene, x, y, fit(scene, r.label, CONTENT.w - x - 8), color));
  });
  if (top > 0) side.add(text(scene, CONTENT.w - 12, CONTENT.y + 3, '▲', C.cream));
  if (top + VISIBLE_ROWS < rows.length)
    side.add(text(scene, CONTENT.w - 12, CONTENT.y + 18 + VISIBLE_ROWS * ROW - 10, '▼', C.cream));
  // details of the chosen line
  const line = cursor >= 2 ? lines[cursor - 2] : undefined;
  const infoY = CONTENT.y + 18 + VISIBLE_ROWS * ROW + 4;
  const info = scene.add.graphics();
  info.fillStyle(C.nightLight, 1);
  info.fillRoundedRect(
    SIDEBAR_X + 4,
    infoY,
    CONTENT.w - SIDEBAR_X - 8,
    CONTENT.y + CONTENT.h - infoY - 4,
    3,
  );
  side.add(info);
  const lines3 = line
    ? [
        `${line.stations.length} estações`,
        ROUTE_KINDS.find((r) => r.id === line.route)?.name ?? '',
        trainById(ctx.data(), line.trainId)?.name ?? 'Trem reserva',
        line.active ? '' : '(pausada)',
      ]
    : cursor === 0
      ? ['Veja sua rede', 'funcionando.']
      : cursor === 1
        ? ['Desenhe uma', 'linha nova.']
        : [];
  lines3.filter(Boolean).forEach((s, i) => {
    side.add(
      text(
        scene,
        SIDEBAR_X + 9,
        infoY + 3 + i * 12,
        fit(scene, s, CONTENT.w - SIDEBAR_X - 18),
        C.cream,
      ),
    );
  });
}

// --- observing -------------------------------------------------------------------------------------

async function observe(ctx: AppContext, small: NetworkMap): Promise<void> {
  const { scene, overlay } = ctx;
  const map = new NetworkMap(ctx, FULL_RECT, overlay);
  const caption = scene.add.container(0, 0);
  overlay.add(caption);
  const lines = operatingLines(ctx.data());
  let index = -1;
  try {
    for (;;) {
      const line = index >= 0 ? lines[index] : undefined;
      map.set({ highlight: line?.id ?? null });
      caption.removeAll(true);
      const g = scene.add.graphics();
      const label = line
        ? `${line.number} · ${line.name}`
        : lines.length
          ? 'Toda a rede'
          : TRANSIT_TEXT.emptyNetwork;
      const w = Math.min(CONTENT.w - 16, textWidth(scene, label) + 16);
      panel(g, 6, CONTENT.y + 4, w, 16, C.night, C.night);
      caption.add(g);
      caption.add(text(scene, 14, CONTENT.y + 6, label, C.cream));
      ctx.legend(lines.length > 1 ? '</>: destacar linha   B: voltar' : 'B: voltar');
      const b = await ctx.input.next();
      if (b === 'b' || b === 'start' || b === 'a') return;
      if (lines.length && (b === 'left' || b === 'right')) {
        index =
          ((index + (b === 'right' ? 1 : -1) + 1 + lines.length + 1) % (lines.length + 1)) - 1;
      }
    }
  } finally {
    map.destroy();
    caption.destroy(true);
    small.set({});
  }
}

// --- drawing a line on the map ---------------------------------------------------------------------

interface PathResult {
  stations: string[];
  closed: boolean;
}

/**
 * Picks stations one by one with the D-pad. A adds the focused station (or, on one already in
 * the path, offers to remove it / finish / close the loop); B undoes the last one (or leaves
 * when nothing is picked); START finishes. Resolves with the path, or null when cancelled.
 */
async function editPath(
  ctx: AppContext,
  map: NetworkMap,
  title: string,
  color: number,
  initial: PathResult,
): Promise<PathResult | null> {
  const { scene, overlay } = ctx;
  const stations = availableStations(ctx.data());
  const pts = stations.map((s) => ({ id: s.id, ...map.pos(s.id) }));
  const path = [...initial.stations];
  let closed = initial.closed;
  let cursor = path[path.length - 1] ?? pts[0]?.id ?? null;
  const banner = scene.add.container(0, 0);
  overlay.add(banner);
  const draw = () => {
    map.set({
      draft: { stations: path, color, closed },
      cursor,
      focusDraft: true,
      highlight: null,
    });
    banner.removeAll(true);
    const g = scene.add.graphics();
    panel(g, 4, CONTENT.y + 4, 210, 28, C.night, C.night);
    g.fillStyle(color, 1);
    g.fillRect(10, CONTENT.y + 10, 6, 16);
    banner.add(g);
    const step =
      path.length === 0
        ? 'Escolha a estação inicial'
        : `${path.length} ${path.length === 1 ? 'estação' : 'estações'}${closed ? ' · circular' : ''}`;
    banner.add(text(scene, 22, CONTENT.y + 5, fit(scene, title, 186), C.cream));
    banner.add(
      text(
        scene,
        22,
        CONTENT.y + 17,
        fit(scene, cursor ? `${step} · ${stationName(cursor)}` : step, 186),
        C.bmoScreen,
      ),
    );
    ctx.legend(
      path.length >= 2
        ? 'A: adicionar   B: desfazer   START: concluir'
        : 'D-pad: estação   A: adicionar   B: desfazer',
    );
  };
  try {
    for (;;) {
      draw();
      const b = await ctx.input.next();
      if (b === 'up' || b === 'down' || b === 'left' || b === 'right') {
        cursor = stationInDirection(pts, cursor, b)?.id ?? cursor;
      } else if (b === 'b') {
        if (closed) closed = false;
        else if (path.length) path.pop();
        else return null;
      } else if (b === 'start') {
        if (path.length >= 2) return { stations: path, closed };
      } else if (b === 'a' && cursor) {
        const at = path.indexOf(cursor);
        if (at === -1) {
          if (closed) {
            await say(ctx, BMO, [
              'A linha está fechada em circuito. Abra o circuito para continuar adicionando estações.',
            ]);
          } else if (path.length >= MAX_STATIONS_PER_LINE) {
            await say(ctx, BMO, [LINE_ERRORS.too_many]);
          } else path.push(cursor);
          continue;
        }
        const isLast = at === path.length - 1;
        const isFirst = at === 0;
        const options: MenuItem[] = [];
        if (path.length >= 2) options.push({ id: 'done', label: 'Concluir percurso' });
        if (isFirst && !closed && path.length >= 3)
          options.push({ id: 'close', label: 'Fechar circuito (circular)' });
        if (closed && (isFirst || isLast)) options.push({ id: 'open', label: 'Abrir circuito' });
        if (isLast) options.push({ id: 'undo', label: 'Desfazer última estação' });
        else options.push({ id: 'remove', label: 'Remover esta estação' });
        options.push({ id: 'continue', label: 'Continuar' });
        const pick = await menu(ctx, stationName(cursor), options);
        if (pick === 'done') return { stations: path, closed };
        if (pick === 'close') closed = true;
        if (pick === 'open') closed = false;
        if (pick === 'undo') path.pop();
        if (pick === 'remove') {
          path.splice(at, 1);
          if (path.length < 3) closed = false;
        }
      }
    }
  } finally {
    banner.destroy(true);
  }
}

/** Metro (under the town) or trem (elevated, over it). Null = cancelled. */
async function chooseKind(ctx: AppContext, current: LineKind): Promise<LineKind | null> {
  const pick = await menu(
    ctx,
    'Tipo de linha',
    LINE_KINDS.map((k) => ({ id: k.id, label: k.name, hint: k.hint })),
    {
      cursor: Math.max(
        0,
        LINE_KINDS.findIndex((k) => k.id === current),
      ),
    },
  );
  return (pick as LineKind | null) ?? null;
}

const kindName = (kind: LineKind) => LINE_KINDS.find((k) => k.id === kind)?.name ?? '';

async function chooseRoute(
  ctx: AppContext,
  closed: boolean,
  current: RouteKind,
): Promise<RouteKind | null> {
  if (!closed) return 'shuttle';
  const kinds = ROUTE_KINDS.filter((r) => r.id !== 'shuttle');
  const pick = await menu(
    ctx,
    'Tipo de percurso',
    kinds.map((r) => ({ id: r.id, label: r.name, hint: r.hint })),
    {
      cursor: Math.max(
        0,
        kinds.findIndex((r) => r.id === current),
      ),
    },
  );
  return (pick as RouteKind | null) ?? null;
}

/** Which train runs on a line: one of the player's, or BMO's reserve. Undefined = cancelled. */
export async function chooseTrain(
  ctx: AppContext,
  lineId: string | null,
  current: string | null,
): Promise<string | null | undefined> {
  const d = ctx.data();
  const items: MenuItem[] = d.transit.trains.map((t) => {
    const on = lineOfTrain(d, t.id);
    return {
      id: t.id,
      label: `${t.name}${on && on.id !== lineId ? ` (linha ${on.number})` : ''}`,
      hint:
        on && on.id !== lineId
          ? `Sairá da linha ${on.number}, que passa a usar o trem reserva.`
          : undefined,
    };
  });
  items.push({
    id: '__reserve',
    label: 'Trem reserva do BMO',
    hint: 'Você pode construir um trem só desta linha na Oficina.',
  });
  const pick = await menu(ctx, 'Trem da linha', items, {
    cursor: Math.max(
      0,
      items.findIndex((i) => i.id === (current ?? '__reserve')),
    ),
  });
  if (pick === null) return undefined;
  return pick === '__reserve' ? null : pick;
}

async function newLine(ctx: AppContext, map: NetworkMap): Promise<boolean> {
  const d = ctx.data();
  if (!canBuildLine(d)) {
    await say(ctx, BMO, [
      'BMO acha que sua rede já tem todas as linhas que cabem na tela do BMO. Que tal editar uma delas?',
    ]);
    return false;
  }
  if (availableStations(d).length < 2) {
    await say(ctx, BMO, [
      'Para construir uma linha, BMO precisa de pelo menos dois lugares descobertos.',
    ]);
    return false;
  }
  const taken = new Set(d.transit.lines.map((l) => l.color));
  const color = await pickLineColor(ctx, suggestedColor(d), taken);
  if (!color) return false;
  const number = nextLineNumber(d);
  const name = await keyboard(
    ctx,
    `Nome da linha ${number}`,
    `Linha ${number}`,
    LINE_NAME_SUGGESTIONS,
    MAX_NAME,
  );
  if (!name) return false;
  const kind = await chooseKind(ctx, 'metro');
  if (!kind) return false;
  let path: PathResult | null = { stations: [], closed: false };
  for (;;) {
    path = await editPath(ctx, map, `Linha ${number} · ${name}`, lineColorHex(color), path);
    if (!path) return false;
    const route = await chooseRoute(ctx, path.closed, 'loop');
    if (!route) continue;
    const train = await chooseTrain(ctx, null, null);
    if (train === undefined) continue;
    const draft: LineDraft = {
      name,
      color,
      stations: path.stations,
      route,
      trainId: train,
      kind,
    };
    const error = validateLine(ctx.data(), draft);
    if (error) {
      await say(ctx, BMO, [LINE_ERRORS[error]]);
      continue;
    }
    // preview: the path alone on the map, then confirm
    map.set({
      draft: { stations: path.stations, color: lineColorHex(color), closed: path.closed },
      cursor: null,
      focusDraft: true,
    });
    const summary = [
      `${kindName(kind)} · ${path.stations.length} estações · ${ROUTE_KINDS.find((r) => r.id === route)?.name}`,
      `Trem: ${trainById(ctx.data(), train)?.name ?? 'trem reserva'}`,
    ].join('\n');
    const pick = await menu(ctx, `Linha ${number} · ${name}`, [
      { id: 'create', label: 'Inaugurar linha', hint: summary },
      { id: 'edit', label: 'Voltar ao percurso', hint: summary },
      { id: 'cancel', label: 'Descartar', hint: summary },
    ]);
    if (pick === 'edit') continue;
    if (pick !== 'create') {
      if (await confirm(ctx, 'Descartar esta linha?', 'Descartar', 'Continuar editando'))
        return false;
      continue;
    }
    const made = { id: null as string | null };
    const first = ctx.data().transit.lines.length === 0;
    ctx.update((s) => void (made.id = createLine(s, draft)), 'transit_line_created', true);
    if (!made.id) return false;
    map.set({ draft: null, focusDraft: false });
    await say(ctx, BMO, [
      `Linha ${number} inaugurada! BMO cortou uma fita imaginária.`,
      ...(first
        ? ['Em "Embarcar" você pode viajar por ela, saindo de qualquer estação da linha.']
        : []),
    ]);
    return true;
  }
}

/** One line's options. Resolves true when the line was removed. */
async function lineMenu(ctx: AppContext, map: NetworkMap, initial: LineSave): Promise<boolean> {
  let cursor = 0;
  for (;;) {
    const line = ctx.data().transit.lines.find((l) => l.id === initial.id);
    if (!line) return true;
    map.set({ highlight: line.id });
    const color = lineColorHex(line.color);
    const train = trainById(ctx.data(), line.trainId);
    const items: MenuItem[] = [
      { id: 'path', label: 'Adicionar / remover estações' },
      { id: 'order', label: 'Reordenar estações' },
      { id: 'name', label: 'Renomear' },
      { id: 'color', label: `Cor: ${lineColorName(line.color)}`, color },
      {
        id: 'kind',
        label: `Tipo: ${kindName(line.kind)}`,
        hint: LINE_KINDS.find((k) => k.id === line.kind)?.hint,
      },
      {
        id: 'route',
        label: `Percurso: ${ROUTE_KINDS.find((r) => r.id === line.route)?.name}`,
        hint: line.stations.length < 3 ? 'Linhas circulares precisam de 3 estações.' : undefined,
      },
      { id: 'train', label: `Trem: ${train?.name ?? 'reserva'}` },
      {
        id: 'active',
        label: line.active ? 'Pausar linha' : 'Reativar linha',
        hint: line.active
          ? 'Uma linha pausada continua no mapa, mas ninguém embarca nela.'
          : undefined,
      },
      { id: 'delete', label: 'Excluir linha' },
    ];
    const pick = await menu(ctx, `Linha ${line.number} · ${line.name}`, items, { cursor });
    cursor = Math.max(
      0,
      items.findIndex((i) => i.id === pick),
    );
    if (!pick) return false;
    if (pick === 'path') {
      const result = await editPath(ctx, map, `Linha ${line.number} · ${line.name}`, color, {
        stations: line.stations.filter((s) =>
          availableStations(ctx.data()).some((x) => x.id === s),
        ),
        closed: line.route !== 'shuttle',
      });
      map.set({ draft: null, focusDraft: false, cursor: null });
      if (!result) continue;
      const route = result.closed
        ? line.route === 'shuttle'
          ? await chooseRoute(ctx, true, 'loop')
          : line.route
        : 'shuttle';
      if (!route) continue;
      await apply(ctx, line.id, { stations: result.stations, route });
    } else if (pick === 'order') {
      await reorder(ctx, map, line);
    } else if (pick === 'name') {
      const name = await keyboard(ctx, 'Nome da linha', line.name, LINE_NAME_SUGGESTIONS, MAX_NAME);
      if (name) await apply(ctx, line.id, { name });
    } else if (pick === 'color') {
      const c = await pickLineColor(
        ctx,
        line.color,
        new Set(ctx.data().transit.lines.map((l) => l.color)),
      );
      if (c) await apply(ctx, line.id, { color: c });
    } else if (pick === 'kind') {
      const k = await chooseKind(ctx, line.kind);
      if (k) await apply(ctx, line.id, { kind: k });
    } else if (pick === 'route') {
      const kinds = ROUTE_KINDS.filter((r) => r.id === 'shuttle' || line.stations.length >= 3);
      const r = await menu(
        ctx,
        'Tipo de percurso',
        kinds.map((k) => ({ id: k.id, label: k.name, hint: k.hint })),
        {
          cursor: Math.max(
            0,
            kinds.findIndex((k) => k.id === line.route),
          ),
        },
      );
      if (r) await apply(ctx, line.id, { route: r as RouteKind });
    } else if (pick === 'train') {
      const t = await chooseTrain(ctx, line.id, line.trainId);
      if (t !== undefined) ctx.update((d) => void assignTrain(d, line.id, t), 'transit_line_train');
      if (t === null) await say(ctx, BMO, [TRANSIT_TEXT.reserveTrain]);
    } else if (pick === 'active') {
      await apply(ctx, line.id, { active: !line.active });
    } else if (pick === 'delete') {
      if (await confirm(ctx, `Excluir a linha ${line.number}?`, 'Excluir', 'Manter')) {
        ctx.update((d) => void deleteLine(d, line.id), 'transit_line_deleted', true);
        await say(ctx, BMO, [
          'Linha desativada. Os lugares continuam lá. Só o caminho foi guardado na gaveta.',
        ]);
        return true;
      }
    }
  }
}

async function apply(
  ctx: AppContext,
  id: string,
  patch: Parameters<typeof updateLine>[2],
): Promise<void> {
  const result = { ok: false };
  ctx.update((d) => void (result.ok = updateLine(d, id, patch)), 'transit_line_updated', true);
  if (!result.ok) {
    const line = ctx.data().transit.lines.find((l) => l.id === id);
    const error = line && validateLine(ctx.data(), { ...line, ...patch } as LineDraft);
    await say(ctx, BMO, [error ? LINE_ERRORS[error] : 'BMO não conseguiu aplicar essa mudança.']);
  }
}

/** Moves stations up and down the line's order (A picks one up, up/down move it, A drops). */
async function reorder(ctx: AppContext, map: NetworkMap, line: LineSave): Promise<void> {
  const order = [...line.stations];
  let cursor = 0;
  let held = false;
  for (;;) {
    map.set({
      draft: { stations: order, color: lineColorHex(line.color), closed: line.route !== 'shuttle' },
      focusDraft: true,
      cursor: order[cursor] ?? null,
    });
    const items: MenuItem[] = [
      ...order.map((s, i) => ({
        id: s,
        label: `${held && i === cursor ? '> ' : ''}${i + 1}. ${stationName(s)}`,
      })),
      { id: '__save', label: 'Salvar ordem' },
    ];
    const pick = await menuWithMove(
      ctx,
      `Ordem · linha ${line.number}`,
      items,
      cursor,
      held,
      (dir) => {
        if (!held) {
          cursor = (cursor + dir + items.length) % items.length;
          return;
        }
        const to = cursor + dir;
        if (to < 0 || to >= order.length) return;
        [order[cursor], order[to]] = [at(order, to), at(order, cursor)];
        cursor = to;
      },
    );
    if (pick === '__noop') continue;
    if (pick === null) {
      map.set({ draft: null, focusDraft: false, cursor: null });
      return;
    }
    if (pick === '__save') {
      map.set({ draft: null, focusDraft: false, cursor: null });
      await apply(ctx, line.id, { stations: order });
      return;
    }
    cursor = order.indexOf(pick);
    held = !held;
  }
}

/** A list whose up/down is handled by `move` (so an item can be carried). */
async function menuWithMove(
  ctx: AppContext,
  title: string,
  items: MenuItem[],
  cursor: number,
  held: boolean,
  move: (dir: 1 | -1) => void,
): Promise<string | null> {
  const { scene, overlay } = ctx;
  const box = scene.add.container(0, 0);
  overlay.add(box);
  ctx.legend(held ? '▲▼: mover   A: soltar' : '▲▼: escolher   A: pegar   B: voltar');
  try {
    const draw = (c: number) => {
      box.removeAll(true);
      const g = scene.add.graphics();
      const x = CONTENT.w - 160;
      const h = 22 + items.length * 13;
      panel(g, x, CONTENT.y + 4, 156, h);
      g.fillStyle(C.night, 1);
      g.fillRoundedRect(x + 1, CONTENT.y + 5, 154, 16, { tl: 3, tr: 3, bl: 0, br: 0 });
      g.fillStyle(held ? C.bmo : C.focus, 1);
      g.fillRoundedRect(x + 4, CONTENT.y + 23 + c * 13, 148, 13, 2);
      box.add(g);
      box.add(text(scene, x + 6, CONTENT.y + 7, fit(scene, title, 144), C.cream));
      items.forEach((it, i) =>
        box.add(text(scene, x + 8, CONTENT.y + 24 + i * 13, fit(scene, it.label, 140))),
      );
    };
    draw(cursor);
    const b = await ctx.input.next();
    if (b === 'up' || b === 'down') {
      move(b === 'up' ? -1 : 1);
      return '__noop';
    }
    if (b === 'a') return items[cursor]?.id ?? null;
    if (b === 'b' || b === 'start') return held ? (items[cursor]?.id ?? null) : null;
    return '__noop';
  } finally {
    box.destroy(true);
  }
}

// --- the railway anomaly ----------------------------------------------------------------------------

/**
 * Once, before the final encounter: one stretch of a line loses its colour and a station's
 * name loses its letters, for a few seconds, then everything is back. Nothing is changed in
 * the network or the save (except that it was shown).
 */
async function railwayAnomaly(ctx: AppContext, map: NetworkMap): Promise<void> {
  const line = operatingLines(ctx.data())[0];
  const pair = line ? linePairs(line)[0] : undefined;
  if (!line || !pair) return;
  const { scene } = ctx;
  loadAnomalySound(scene);
  ctx.update((d) => void markRailwayAnomaly(d), 'transit_anomaly', true);
  const reduced = ctx.host.reducedMotion();
  map.set({ highlight: line.id });
  await wait(scene, 700);
  ctx.host.playSound(ANOMALY_SOUND.key, 0.5);
  const p = map.pos(pair[1]);
  fragments(scene, p.x, p.y, { intensity: 0.3, reduced, spread: 22, depth: 2000 });
  const steps = reduced ? 1 : 8;
  for (let i = 1; i <= steps; i++) {
    map.set({ anomaly: { lineId: line.id, pair, station: pair[1], t: i / steps } });
    await wait(scene, 140);
  }
  await wait(scene, 1600);
  for (let i = steps - 1; i >= 0; i--) {
    map.set({
      anomaly: i === 0 ? null : { lineId: line.id, pair, station: pair[1], t: i / steps },
    });
    await wait(scene, 90);
  }
  map.set({ anomaly: null });
  await say(ctx, BMO, [...TRANSIT_TEXT.anomaly]);
}

function wait(scene: Phaser.Scene, ms: number): Promise<void> {
  return new Promise((resolve) => scene.time.delayedCall(ms, () => resolve()));
}
