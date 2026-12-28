import { at } from '../network';
import type Phaser from 'phaser';
import {
  CARS,
  DECORATIONS,
  EFFECTS,
  HORNS,
  MAX_CARS,
  MAX_NAME,
  TRAIN_MODELS,
  TRAIN_NAME_SUGGESTIONS,
  TRANSIT_TEXT,
  type ModelId,
} from '../content';
import {
  PART_KIND_NAMES,
  allParts,
  canBuildTrain,
  cars,
  createTrain,
  decorations,
  defaultSpec,
  effects,
  horns,
  isUnlocked,
  modelById,
  specOf,
  models,
  paintHex,
  paints,
  partUnlocked,
  unlockHint,
  updateTrain,
  type TrainSpec,
} from '../model';
import { C, CONTENT, fit, text, type AppContext } from './kit';
import { TrainStage } from './trainStage';
import type { TabOutcome } from './tabs';
import { confirm, keyboard, menu, say, type MenuItem } from './widgets';

/**
 * Minha Oficina: build and customise trains. The list on the left ("Novo trem", "Coleção de
 * peças", then the trains); the focused train is shown on the right. The editor shows the
 * train large on its rails and updates it live while every property is changed with
 * left/right (only unlocked parts appear). Saving, discarding and renaming are explicit.
 */

const BMO = 'BMO';
const LIST_W = 128;
const ROW = 13;

export async function workshopTab(ctx: AppContext): Promise<TabOutcome> {
  const { scene, content } = ctx;
  const list = scene.add.container(0, 0);
  content.add(list);
  const stage = new TrainStage(
    ctx,
    content,
    { x: LIST_W + 8, y: CONTENT.y + 22, w: CONTENT.w - LIST_W - 16, h: 74 },
    'rolling',
  );
  let cursor = 0;
  try {
    for (;;) {
      const d = ctx.data();
      const items = ['new', 'collection', ...d.transit.trains.map((t) => t.id)];
      cursor = Math.min(cursor, items.length - 1);
      const train = d.transit.trains.find((t) => t.id === items[cursor]);
      stage.spec = train ?? (cursor === 0 ? defaultSpec(models(d)[0]?.id ?? 'classic') : null);
      drawList(ctx, list, items, cursor);
      ctx.legend('Setas: escolher   A: abrir   </>: abas   B: sair');
      const b = await ctx.input.next();
      if (b === 'up') cursor = (cursor - 1 + items.length) % items.length;
      else if (b === 'down') cursor = (cursor + 1) % items.length;
      else if (b === 'left' || b === 'right') return { kind: 'tab', delta: b === 'left' ? -1 : 1 };
      else if (b === 'b' || b === 'start') return { kind: 'close' };
      else if (b === 'a') {
        if (items[cursor] === 'new') {
          if (await buildNew(ctx)) cursor = items.length;
        } else if (items[cursor] === 'collection') {
          await collection(ctx);
        } else if (train) {
          const id = train.id;
          const edited = await editTrain(ctx, specOf(train), `Editando: ${train.name}`);
          if (edited)
            ctx.update((s) => void updateTrain(s, id, edited), 'transit_train_updated', true);
        }
      }
    }
  } finally {
    stage.destroy();
    list.destroy(true);
  }
}

function drawList(
  ctx: AppContext,
  c: Phaser.GameObjects.Container,
  items: string[],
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
  c.add(text(scene, 8, CONTENT.y + 3, 'Minha Oficina', C.bmoScreen));
  const visible = 11;
  const top = Math.max(0, Math.min(cursor - visible + 1, items.length - visible));
  items.slice(top, top + visible).forEach((id, k) => {
    const i = top + k;
    const y = CONTENT.y + 18 + k * 14;
    if (i === cursor) {
      const sel = scene.add.graphics();
      sel.fillStyle(C.focus, 1);
      sel.fillRoundedRect(4, y - 1, LIST_W - 8, 14, 2);
      c.add(sel);
    }
    const label =
      id === 'new'
        ? '+ Novo trem'
        : id === 'collection'
          ? 'Coleção de peças'
          : (d.transit.trains.find((t) => t.id === id)?.name ?? id);
    c.add(text(scene, 10, y, fit(scene, label, LIST_W - 18), i === cursor ? C.ink : C.cream));
  });
  // right side caption under the stage
  const id = items[cursor];
  const train = d.transit.trains.find((t) => t.id === id);
  const x = LIST_W + 10;
  const y = CONTENT.y + 102;
  const lines: string[] = train
    ? [
        train.name,
        modelById(train.model).name,
        `${train.cars.length} ${train.cars.length === 1 ? 'vagão' : 'vagões'}`,
        'A: editar aparência',
      ]
    : id === 'new'
      ? [
          'Construir um trem novo',
          canBuildTrain(d) ? 'Escolha um modelo e personalize.' : 'A garagem está cheia!',
        ]
      : collectionSummary(ctx);
  c.add(text(scene, LIST_W + 10, CONTENT.y + 3, train ? 'Prévia' : '', C.bmoScreen));
  lines.forEach((s, i) =>
    c.add(
      text(scene, x, y + i * 13, fit(scene, s, CONTENT.w - x - 8), i === 0 ? C.focus : C.cream),
    ),
  );
}

function collectionSummary(ctx: AppContext): string[] {
  const d = ctx.data();
  const parts = allParts();
  const open = parts.filter((p) => partUnlocked(d, p)).length;
  return [
    `Coleção: ${open}/${parts.length} peças`,
    'Locomotivas, vagões, paletas,',
    'decorações, efeitos e buzinas.',
    'Novas peças aparecem explorando!',
  ];
}

async function buildNew(ctx: AppContext): Promise<boolean> {
  const d = ctx.data();
  if (!canBuildTrain(d)) {
    await say(ctx, BMO, ['A garagem do BMO está cheia. Talvez algum trem queira se aposentar?']);
    return false;
  }
  const pick = await menu(
    ctx,
    'Escolha o modelo',
    TRAIN_MODELS.map((m) => {
      const open = isUnlocked(d, m.unlock, m.id);
      return {
        id: m.id,
        label: open ? m.name : '???',
        disabled: !open,
        hint: open ? m.description : unlockHint(d, m.unlock),
      };
    }),
  );
  if (!pick) return false;
  const name = at(TRAIN_NAME_SUGGESTIONS, d.transit.trains.length % TRAIN_NAME_SUGGESTIONS.length);
  const spec = await editTrain(ctx, defaultSpec(pick as ModelId, name), 'Novo trem');
  if (!spec) return false;
  const made = { id: null as string | null };
  const count = ctx.data().transit.trains.length;
  ctx.update((s) => void (made.id = createTrain(s, spec)), 'transit_train_created', true);
  if (!made.id) return false;
  await say(ctx, BMO, [
    count === 0
      ? 'Seu primeiro trem! BMO vai guardar este momento na memória de longo prazo.'
      : TRANSIT_TEXT.fleetComments[3],
    'Em "Minha Rede" você pode colocá-lo para circular numa linha.',
  ]);
  return true;
}

// --- the editor --------------------------------------------------------------------------------------

type Row =
  | { kind: 'name' }
  | { kind: 'model' }
  | { kind: 'paint'; key: 'primary' | 'secondary' | 'detail'; label: string }
  | { kind: 'count' }
  | { kind: 'car'; index: number }
  | { kind: 'decoration' }
  | { kind: 'effect' }
  | { kind: 'horn' }
  | { kind: 'save' }
  | { kind: 'discard' };

function rowsFor(spec: TrainSpec): Row[] {
  return [
    { kind: 'name' },
    { kind: 'model' },
    { kind: 'paint', key: 'primary', label: 'Cor principal' },
    { kind: 'paint', key: 'secondary', label: 'Cor secundária' },
    { kind: 'paint', key: 'detail', label: 'Detalhes' },
    { kind: 'count' },
    ...spec.cars.map((_, index) => ({ kind: 'car' as const, index })),
    { kind: 'decoration' },
    { kind: 'effect' },
    { kind: 'horn' },
    { kind: 'save' },
    { kind: 'discard' },
  ];
}

function cycle<T extends { id: string }>(list: readonly T[], current: string, dir: number): string {
  if (!list.length) return current;
  const i = list.findIndex((x) => x.id === current);
  return at(list, (i + dir + list.length) % list.length).id;
}

/**
 * Edits a train with a live preview. Resolves with the new spec (Salvar), or null (Descartar,
 * or B with a confirmation when something changed).
 */
export async function editTrain(
  ctx: AppContext,
  initial: TrainSpec,
  title: string,
): Promise<TrainSpec | null> {
  const { scene, overlay } = ctx;
  const spec = structuredClone(initial);
  const box = scene.add.container(0, 0);
  overlay.add(box);
  const stage = new TrainStage(ctx, box, { x: 0, y: CONTENT.y, w: CONTENT.w, h: 84 }, 'rolling');
  const rowsBox = scene.add.container(0, 0);
  box.add(rowsBox);
  let cursor = 0;
  const changed = () => JSON.stringify(spec) !== JSON.stringify(initial);
  const valueOf = (r: Row, d = ctx.data()): { text: string; color?: number; cycles: boolean } => {
    switch (r.kind) {
      case 'name':
        return { text: spec.name, cycles: false };
      case 'model':
        return { text: modelById(spec.model).name, cycles: models(d).length > 1 };
      case 'paint': {
        const p = paints(d).find((x) => x.id === spec.colors[r.key]);
        return {
          text: p?.name ?? spec.colors[r.key],
          color: paintHex(spec.colors[r.key]),
          cycles: true,
        };
      }
      case 'count':
        return { text: String(spec.cars.length), cycles: true };
      case 'car':
        return {
          text: CARS.find((c) => c.id === spec.cars[r.index])?.name ?? '',
          cycles: cars(d).length > 1,
        };
      case 'decoration':
        return {
          text: DECORATIONS.find((x) => x.id === spec.decoration)?.name ?? '',
          cycles: decorations(d).length > 1,
        };
      case 'effect':
        return {
          text: EFFECTS.find((x) => x.id === spec.effect)?.name ?? '',
          cycles: effects(d).length > 1,
        };
      case 'horn':
        return {
          text: HORNS.find((x) => x.id === spec.horn)?.name ?? '',
          cycles: horns(d).length > 1,
        };
      default:
        return { text: '', cycles: false };
    }
  };
  const labelOf = (r: Row): string => {
    switch (r.kind) {
      case 'name':
        return 'Nome';
      case 'model':
        return 'Modelo';
      case 'paint':
        return r.label;
      case 'count':
        return 'Vagões';
      case 'car':
        return `Vagão ${r.index + 1}`;
      case 'decoration':
        return 'Decoração';
      case 'effect':
        return 'Efeito';
      case 'horn':
        return 'Buzina';
      case 'save':
        return 'Salvar trem';
      case 'discard':
        return 'Descartar mudanças';
    }
  };
  const draw = () => {
    stage.spec = spec;
    rowsBox.removeAll(true);
    const rows = rowsFor(spec);
    cursor = Math.min(cursor, rows.length - 1);
    const g = scene.add.graphics();
    g.fillStyle(C.panel, 1);
    g.fillRect(0, CONTENT.y + 84, CONTENT.w, CONTENT.h - 84);
    rowsBox.add(g);
    rowsBox.add(text(scene, 6, CONTENT.y + 2, fit(scene, title, 260), C.cream));
    const visible = 9;
    const top = Math.max(0, Math.min(cursor - 4, rows.length - visible));
    rows.slice(top, top + visible).forEach((r, k) => {
      const i = top + k;
      const y = CONTENT.y + 87 + k * ROW;
      const focused = i === cursor;
      if (focused) {
        g.fillStyle(C.focus, 1);
        g.fillRoundedRect(4, y - 1, CONTENT.w - 8, ROW, 2);
      }
      const isAction = r.kind === 'save' || r.kind === 'discard';
      rowsBox.add(
        text(scene, 12, y, labelOf(r), isAction ? (r.kind === 'save' ? C.green : C.red) : C.ink),
      );
      const v = valueOf(r);
      if (!v.text) return;
      let vx = 150;
      if (v.color !== undefined) {
        g.fillStyle(C.ink, 1);
        g.fillRect(vx - 1, y + 1, 11, 10);
        g.fillStyle(v.color, 1);
        g.fillRect(vx, y + 2, 9, 8);
        vx += 14;
      }
      const shown = focused && v.cycles ? `< ${v.text} >` : v.text;
      rowsBox.add(text(scene, vx, y, fit(scene, shown, CONTENT.w - vx - 10), C.ink));
    });
    if (top > 0) rowsBox.add(text(scene, CONTENT.w - 14, CONTENT.y + 86, '▲', C.muted));
    if (top + visible < rows.length)
      rowsBox.add(text(scene, CONTENT.w - 14, CONTENT.y + 87 + (visible - 1) * ROW, '▼', C.muted));
    const r = at(rows, cursor);
    ctx.legend(
      r.kind === 'name'
        ? 'A: renomear   Setas: mover   B: sair'
        : r.kind === 'horn'
          ? '</>: trocar   A: ouvir   B: sair'
          : r.kind === 'save' || r.kind === 'discard'
            ? 'A: confirmar   B: sair'
            : '</>: trocar   Setas: mover   B: sair',
    );
  };
  const change = (r: Row, dir: number) => {
    const d = ctx.data();
    switch (r.kind) {
      case 'model': {
        const next = cycle(models(d), spec.model, dir) as ModelId;
        if (next === spec.model) return;
        const before = modelById(spec.model);
        const after = modelById(next);
        spec.model = next;
        // Colours and plain carriages follow the new model; special carriages stay.
        if (JSON.stringify(spec.colors) === JSON.stringify(before.colors))
          spec.colors = { ...after.colors };
        spec.cars = spec.cars.map((c) => (c === before.car ? after.car : c));
        if (spec.horn === before.horn) spec.horn = after.horn;
        if (next === 'classic' && spec.effect === 'none') spec.effect = 'smoke';
        return;
      }
      case 'paint':
        spec.colors[r.key] = cycle(paints(d), spec.colors[r.key], dir);
        return;
      case 'count':
        if (dir > 0 && spec.cars.length < MAX_CARS)
          spec.cars.push(spec.cars[spec.cars.length - 1] ?? modelById(spec.model).car);
        if (dir < 0 && spec.cars.length > 0) spec.cars.pop();
        return;
      case 'car':
        spec.cars[r.index] = cycle(cars(d), at(spec.cars, r.index), dir);
        return;
      case 'decoration':
        spec.decoration = cycle(decorations(d), spec.decoration, dir);
        return;
      case 'effect':
        spec.effect = cycle(effects(d), spec.effect, dir);
        return;
      case 'horn':
        spec.horn = cycle(horns(d), spec.horn, dir);
        playHorn(ctx, spec.horn);
        return;
      default:
        return;
    }
  };
  try {
    for (;;) {
      draw();
      const rows = rowsFor(spec);
      const r = at(rows, cursor);
      const b = await ctx.input.next();
      if (b === 'up') cursor = (cursor - 1 + rows.length) % rows.length;
      else if (b === 'down') cursor = (cursor + 1) % rows.length;
      else if (b === 'left' || b === 'right') change(r, b === 'left' ? -1 : 1);
      else if (b === 'a') {
        if (r.kind === 'name') {
          const name = await keyboard(
            ctx,
            'Nome do trem',
            spec.name,
            TRAIN_NAME_SUGGESTIONS,
            MAX_NAME,
          );
          if (name) spec.name = name;
        } else if (r.kind === 'horn') playHorn(ctx, spec.horn);
        else if (r.kind === 'save') return spec;
        else if (r.kind === 'discard') {
          if (
            !changed() ||
            (await confirm(ctx, 'Descartar as mudanças?', 'Descartar', 'Continuar editando'))
          )
            return null;
        } else change(r, 1);
      } else if (b === 'b' || b === 'start') {
        if (!changed()) return null;
        const pick = await menu(ctx, 'Sair do editor?', [
          { id: 'save', label: 'Salvar e sair' },
          { id: 'discard', label: 'Sair sem salvar' },
          { id: 'stay', label: 'Continuar editando' },
        ]);
        if (pick === 'save') return spec;
        if (pick === 'discard') return null;
      }
    }
  } finally {
    stage.destroy();
    box.destroy(true);
  }
}

export function playHorn(ctx: AppContext, hornId: string): void {
  const horn = HORNS.find((h) => h.id === hornId);
  if (horn) ctx.host.playSound(`transit-${horn.sound}`, 0.8);
}

// --- collection --------------------------------------------------------------------------------------

async function collection(ctx: AppContext): Promise<void> {
  const d = ctx.data();
  const parts = allParts();
  const items: MenuItem[] = [];
  let lastKind = '';
  for (const p of parts) {
    if (p.kind !== lastKind) {
      lastKind = p.kind;
      const inKind = parts.filter((x) => x.kind === p.kind);
      const open = inKind.filter((x) => partUnlocked(d, x)).length;
      items.push({
        id: `__h_${p.kind}`,
        label: `— ${PART_KIND_NAMES[p.kind]} (${open}/${inKind.length})`,
        disabled: true,
      });
    }
    const open = partUnlocked(d, p);
    items.push({
      id: `${p.kind}:${p.id}`,
      label: open ? `   ${p.name}` : '   ???',
      disabled: !open,
      hint: open ? describePart(p.kind, p.id) : unlockHint(d, p.unlock),
    });
  }
  const total = parts.filter((p) => partUnlocked(d, p)).length;
  let cursor = 1;
  for (;;) {
    const pick = await menu(ctx, `Coleção de peças (${total}/${parts.length})`, items, {
      cursor,
      legend: 'Setas: ver   B: voltar',
    });
    if (!pick) return;
    cursor = Math.max(
      0,
      items.findIndex((i) => i.id === pick),
    );
  }
}

function describePart(kind: string, id: string): string {
  if (kind === 'model') return TRAIN_MODELS.find((m) => m.id === id)?.description ?? '';
  if (kind === 'car') return CARS.find((c) => c.id === id)?.description ?? '';
  return '';
}
