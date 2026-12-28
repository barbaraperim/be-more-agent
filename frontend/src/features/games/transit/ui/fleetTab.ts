import { at } from '../network';
import type Phaser from 'phaser';
import { TRANSIT_TEXT } from '../content';
import {
  assignTrain,
  canBuildTrain,
  deleteTrain,
  duplicateTrain,
  fleetComment,
  lineColorHex,
  lineOfTrain,
  modelById,
  specOf,
  updateTrain,
} from '../model';
import type { TrainSave } from '../save';
import { C, CONTENT, fit, lineBadge, panel, text, type AppContext } from './kit';
import { TAB, type TabOutcome } from './tabs';
import { TrainStage } from './trainStage';
import { confirm, menu, say, type MenuItem } from './widgets';
import { editTrain, playHorn } from './workshopTab';

/**
 * Minha Frota: the personal catalogue. The trains on the left; the focused one on the right
 * with its sprite, model, carriages, line, distance and journeys, and a remark from BMO.
 * A: edit, put on a line, watch it pass by, duplicate or delete (with a confirmation).
 */

const BMO = 'BMO';
const LIST_W = 128;

const km = (n: number) => `${n.toFixed(1).replace('.', ',')} km`;

export async function fleetTab(ctx: AppContext): Promise<TabOutcome> {
  const { scene, content } = ctx;
  const card = scene.add.container(0, 0);
  content.add(card);
  const stage = new TrainStage(
    ctx,
    content,
    { x: LIST_W + 6, y: CONTENT.y + 4, w: CONTENT.w - LIST_W - 10, h: 56 },
    'rolling',
    0x34405a,
  );
  let cursor = 0;
  try {
    for (;;) {
      const trains = ctx.data().transit.trains;
      cursor = Math.min(cursor, Math.max(0, trains.length - 1));
      const train = trains[cursor];
      stage.spec = train ?? null;
      drawCard(ctx, card, trains, cursor);
      ctx.legend(
        trains.length
          ? 'Setas: escolher   A: opções   </>: abas   B: sair'
          : 'A: ir à Oficina   </>: abas   B: sair',
      );
      const b = await ctx.input.next();
      if (b === 'up' && trains.length) cursor = (cursor - 1 + trains.length) % trains.length;
      else if (b === 'down' && trains.length) cursor = (cursor + 1) % trains.length;
      else if (b === 'left' || b === 'right') return { kind: 'tab', delta: b === 'left' ? -1 : 1 };
      else if (b === 'b' || b === 'start') return { kind: 'close' };
      else if (b === 'a') {
        if (!train) return { kind: 'goto', tab: TAB.workshop };
        const result = await trainMenu(ctx, train);
        if (result === 'deleted') cursor = Math.max(0, cursor - 1);
        if (result === 'duplicated') cursor = ctx.data().transit.trains.length - 1;
      }
    }
  } finally {
    stage.destroy();
    card.destroy(true);
  }
}

function drawCard(
  ctx: AppContext,
  c: Phaser.GameObjects.Container,
  trains: readonly TrainSave[],
  cursor: number,
): void {
  const { scene } = ctx;
  const d = ctx.data();
  c.removeAll(true);
  const g = scene.add.graphics();
  g.fillStyle(C.night, 1);
  g.fillRect(0, CONTENT.y, CONTENT.w, CONTENT.h);
  g.fillStyle(C.nightLight, 1);
  g.fillRect(LIST_W, CONTENT.y, 2, CONTENT.h);
  c.add(g);
  c.add(text(scene, 8, CONTENT.y + 3, `Minha Frota (${trains.length})`, C.bmoScreen));
  if (!trains.length) {
    const t = text(scene, LIST_W + 12, CONTENT.y + 70, '', C.cream);
    t.setMaxWidth(CONTENT.w - LIST_W - 24).setText(
      `${TRANSIT_TEXT.emptyFleet}\n\nBMO acha que toda rede merece pelo menos um trem com nome.`,
    );
    c.add(t);
    return;
  }
  const visible = 13;
  const top = Math.max(0, Math.min(cursor - visible + 1, trains.length - visible));
  trains.slice(top, top + visible).forEach((t, k) => {
    const i = top + k;
    const y = CONTENT.y + 18 + k * 14;
    if (i === cursor) {
      const sel = scene.add.graphics();
      sel.fillStyle(C.focus, 1);
      sel.fillRoundedRect(4, y - 1, LIST_W - 8, 14, 2);
      c.add(sel);
    }
    c.add(text(scene, 10, y, fit(scene, t.name, LIST_W - 18), i === cursor ? C.ink : C.cream));
  });
  const train = at(trains, cursor);
  const line = lineOfTrain(d, train.id);
  const x = LIST_W + 10;
  let y = CONTENT.y + 64;
  c.add(text(scene, x, y, fit(scene, train.name, CONTENT.w - x - 8), C.focus));
  y += 14;
  const facts: [string, string][] = [
    ['Modelo', modelById(train.model).name],
    ['Vagões', String(train.cars.length)],
    ['Linha', line ? `${line.number} · ${line.name}` : 'sem linha'],
    ['Distância', km(train.distance)],
    ['Viagens', String(train.trips)],
  ];
  for (const [k, v] of facts) {
    c.add(text(scene, x, y, k, C.bmoScreen));
    let vx = x + 66;
    if (k === 'Linha' && line) {
      lineBadge(scene, c, vx + 6, y + 6, line.number, lineColorHex(line.color));
      vx += 16;
    }
    c.add(
      text(
        scene,
        vx,
        y,
        fit(scene, k === 'Linha' && line ? line.name : v, CONTENT.w - vx - 8),
        C.cream,
      ),
    );
    y += 12;
  }
  // BMO's remark
  const by = CONTENT.y + CONTENT.h - 36;
  const bubble = scene.add.graphics();
  panel(bubble, x - 4, by, CONTENT.w - x - 2, 32, C.bmoScreen, C.bmoDark);
  c.add(bubble);
  const remark = text(scene, x + 2, by + 3, '', C.ink);
  remark
    .setMaxWidth(CONTENT.w - x - 12)
    .setText(fleetComment(train.id, TRANSIT_TEXT.fleetComments));
  c.add(remark);
}

async function trainMenu(
  ctx: AppContext,
  train: TrainSave,
): Promise<'deleted' | 'duplicated' | null> {
  const d = ctx.data();
  const line = lineOfTrain(d, train.id);
  const pick = await menu(ctx, train.name, [
    { id: 'edit', label: 'Editar aparência' },
    { id: 'line', label: line ? `Linha: ${line.number} · ${line.name}` : 'Associar a uma linha' },
    { id: 'watch', label: 'Observar' },
    { id: 'horn', label: 'Tocar buzina' },
    {
      id: 'copy',
      label: 'Duplicar',
      disabled: !canBuildTrain(d),
      hint: canBuildTrain(d) ? undefined : 'A garagem está cheia.',
    },
    { id: 'delete', label: 'Excluir trem' },
  ]);
  if (pick === 'edit') {
    const id = train.id;
    const edited = await editTrain(ctx, specOf(train), `Editando: ${train.name}`);
    if (edited) ctx.update((s) => void updateTrain(s, id, edited), 'transit_train_updated', true);
  } else if (pick === 'line') {
    await chooseLine(ctx, train);
  } else if (pick === 'watch') {
    await watch(ctx, train);
  } else if (pick === 'horn') {
    playHorn(ctx, train.horn);
  } else if (pick === 'copy') {
    ctx.update((s) => void duplicateTrain(s, train.id), 'transit_train_copied', true);
    await say(ctx, BMO, [
      'Trem duplicado! Agora são dois. BMO não sabe qual é o original. Talvez nenhum.',
    ]);
    return 'duplicated';
  } else if (pick === 'delete') {
    const warn = line ? ` A linha ${line.number} vai usar o trem reserva.` : '';
    if (await confirm(ctx, `Excluir ${train.name}?${warn}`, 'Excluir', 'Manter')) {
      ctx.update((s) => void deleteTrain(s, train.id), 'transit_train_deleted', true);
      return 'deleted';
    }
  }
  return null;
}

async function chooseLine(ctx: AppContext, train: TrainSave): Promise<void> {
  const d = ctx.data();
  if (!d.transit.lines.length) {
    await say(ctx, BMO, ['Ainda não existe nenhuma linha. Crie uma em "Minha Rede" e volte aqui!']);
    return;
  }
  const current = lineOfTrain(d, train.id);
  const items: MenuItem[] = [
    ...d.transit.lines.map((l) => {
      const other =
        l.trainId && l.trainId !== train.id
          ? d.transit.trains.find((t) => t.id === l.trainId)
          : undefined;
      return {
        id: l.id,
        label: `${l.number} · ${l.name}`,
        color: lineColorHex(l.color),
        hint: other ? `Hoje roda ${other.name}, que ficará sem linha.` : undefined,
      };
    }),
    { id: '__none', label: 'Nenhuma linha (garagem)' },
  ];
  const pick = await menu(ctx, `Linha de ${train.name}`, items, {
    cursor: Math.max(
      0,
      items.findIndex((i) => i.id === (current?.id ?? '__none')),
    ),
  });
  if (!pick) return;
  if (pick === '__none') {
    if (current) ctx.update((s) => void assignTrain(s, current.id, null), 'transit_train_line');
    return;
  }
  ctx.update((s) => void assignTrain(s, pick, train.id), 'transit_train_line');
  await say(ctx, BMO, [
    `${train.name} agora circula na linha ${d.transit.lines.find((l) => l.id === pick)?.number}. BMO acenou da plataforma.`,
  ]);
}

/** The train passes by, again and again, until B. A plays its horn. */
async function watch(ctx: AppContext, train: TrainSave): Promise<void> {
  const { scene, overlay } = ctx;
  const box = scene.add.container(0, 0);
  overlay.add(box);
  const g = scene.add.graphics();
  // an evening sky with hills
  g.fillGradientStyle(0xf2a76a, 0xf2a76a, 0x6a4f8a, 0x6a4f8a, 1);
  g.fillRect(0, CONTENT.y, CONTENT.w, CONTENT.h);
  g.fillStyle(0x4a3f6a, 1);
  for (let x = 0; x < CONTENT.w; x += 4) {
    const h = 30 + Math.sin(x / 37) * 12 + Math.sin(x / 13) * 4;
    g.fillRect(x, CONTENT.y + CONTENT.h - 40 - h, 4, h + 40);
  }
  box.add(g);
  const stage = new TrainStage(
    ctx,
    box,
    { x: 0, y: CONTENT.y + CONTENT.h - 70, w: CONTENT.w, h: 70 },
    'passing',
    0x3a3354,
  );
  stage.spec = train;
  box.add(text(scene, 8, CONTENT.y + 6, train.name, 0xffffff));
  ctx.legend('A: buzina   B: voltar');
  try {
    for (;;) {
      const b = await ctx.input.next();
      if (b === 'a') playHorn(ctx, train.horn);
      if (b === 'b' || b === 'start') return;
    }
  } finally {
    stage.destroy();
    box.destroy(true);
  }
}
