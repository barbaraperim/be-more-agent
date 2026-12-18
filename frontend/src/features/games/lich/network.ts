import {
  CARTOGRAPHY_TEXT,
  CONNECTIONS,
  CONNECTION_LABELS,
  type NodeCategory,
} from '../cartography/content';
import { HYPOTHESIS_TEXT } from '../cartography/hypothesisContent';
import { authoredConnections, pairId } from '../cartography/hypotheses';
import { discoveredNodes, nodeById, nodeTitle, visibleConnections } from '../cartography/model';
import type { SaveData } from '../state/save';
import { ARENA, type CombatTuning } from './content';

/**
 * Phase III, "A Rede de Afetos" (docs/lich.md). Pure: no Phaser, never writes to the save.
 *
 * - The reveal: the Projeto Cartografia's discovered nodes and connections, as saved, drawn
 *   first on the geographic sheet, then relaxed into an organic network (`organicLayout`).
 * - The gameplay: a few of those nodes glow around the arena. Luís walks to one and presses A
 *   to wake it; a line appears to every awake neighbour (real connections only). Now and then
 *   the Lich dims an awake node: Luís wakes it again. When all are awake, the Lich weakens.
 *
 * Nothing here is a score: no node counts more than another, and the network has no centre
 * (selection prefers variety of kinds, never one person).
 */

export interface Point {
  x: number;
  y: number;
}

export type ArenaNodeState = 'dormant' | 'awake' | 'dimmed';

export interface ArenaNode {
  id: string;
  title: string;
  category: NodeCategory;
  x: number;
  y: number;
  state: ArenaNodeState;
}

export interface ArenaLink {
  a: string;
  b: string;
  /** "Uma lembrança", "Um lugar compartilhado"... ("Hipótese de Luís" for his own). */
  label: string;
  /** Drawn by Luís in the Cartografia (Hipóteses Cartográficas): it has his colour here too. */
  authored?: boolean;
}

export interface NetworkState {
  nodes: ArenaNode[];
  /** Real connections between the chosen nodes. */
  links: ArenaLink[];
  /** Ms until the Lich dims an awake node. */
  dimTimerMs: number;
}

export const NETWORK = {
  /** Nodes in the arena (fewer only when the save has fewer: test saves). */
  count: 6,
  /** Distance from Luís's feet to a node to wake it with A. */
  reach: 20,
  /** The Lich dims an awake node this often (only while at least two are awake). */
  dimEveryMs: 11000,
  /** The first dim waits a little longer. */
  firstDimMs: 14000,
  /** Slots on the floor, as fractions of the arena's radii (away from the Lich and Luís). */
  slotScale: 0.72,
  slotAngles: [0, 50, 130, 180, 228, 312],
  /** At most this much weaker (speed) and slower to strike (warnings) once all are awake. */
  calmSpeed: 0.4,
  calmTelegraph: 0.5,
} as const;

export const NETWORK_TEXT = {
  bmoDiscovery: {
    start: ['Guerreiro! BMO descobriu uma coisa!'],
    link: (a: string, b: string) => `${a} se conecta a ${b}.`,
    and: (a: string, b: string) => `E ${a} se conecta a ${b}!`,
    end: ['BMO estava tentando fazer um mapa de lugares...', 'Mas BMO encontrou outra coisa.'],
  },
  oldTitle: CARTOGRAPHY_TEXT.title,
  newTitle: CARTOGRAPHY_TEXT.finalTitle,
  reveal: ['Não é um mapa.', 'É uma rede.', 'A Rede de Afetos!'],
  lichImmune: ['Ligações...', 'Fios frágeis. Eu corto todos.'],
  /** Only when some of the lines on the floor are Luís's own (Hipóteses Cartográficas). */
  lichHypotheses: ['Essas ligações não pertencem às coisas.'],
  bmoHypotheses: ['BMO sabe.', 'Algumas foram desenhadas pelo guerreiro.'],
  lichInventions: ['Então são invenções.'],
  bmoNotInexistent: ['BMO não compreende por que isso as tornaria inexistentes.'],
  /** Luís's answer (optional, changes nothing: same nodes, same calm, same ending). */
  luisTitle: 'Luís',
  luisAnswers: [
    {
      id: 'esquecendo',
      label: 'Você está esquecendo alguma coisa.',
      reply: ['BMO concorda. E BMO tem uma memória excelente.'],
    },
    {
      id: 'hipotese_bmo',
      label: 'Eu prefiro a hipótese de BMO.',
      reply: ['BMO ficou com a tela quentinha.'],
    },
    {
      id: 'autorizacao',
      label: 'Nem tudo precisa da sua autorização para existir.',
      reply: ['Hipótese registrada. Em letras grandes.'],
    },
    { id: 'redesenhar', label: 'Vamos redesenhar isso, BMO.', reply: ['Vamos!'] },
  ],
  bmoRemember: ['Guerreiro...', 'Nós desenhamos algumas delas juntos.', 'Você lembra como fazer?'],
  bmoPlan: [
    'A espada não alcança mais o Lich!',
    'Mas olha: pontos de luz pela câmara!',
    'Chegue perto de cada um e aperte A para reconectar.',
    'Se o Lich apagar algum, é só acender de novo!',
  ],
  controls: 'Setas: andar   A: reconectar   B: esquivar',
  nudge: 'Chegue perto de um ponto de luz.',
  awake: (title: string) => `${title} voltou a brilhar!`,
  linked: (a: string, b: string, label: string) => `${a} e ${b}: ${label}.`,
  dimmed: (title: string) => `O Lich apagou ${title}!`,
  repaired: (title: string) => `${title} brilha de novo!`,
  allAwake: ['Tudo conectado!'],
  lichWeak: ['Não...', 'Por que a luz não se apaga?'],
  bmoAfter: ['O Lich está mais fraco!', 'Cada ligação deixou a câmara mais quente.'],
} as const;

// --- choosing the nodes ------------------------------------------------------------------

type Edge = { a: string; b: string; label: string; authored?: boolean };

/**
 * The network as saved: the discovered connections and Luís's own (one edge per pair; a pair
 * he drew over a discovered connection counts as his).
 */
export function edgesOf(d: Readonly<SaveData>): Edge[] {
  const edges = new Map<string, Edge>();
  for (const c of visibleConnections(d)) {
    edges.set(pairId(c.a, c.b), { a: c.a, b: c.b, label: CONNECTION_LABELS[c.label] });
  }
  for (const c of authoredConnections(d)) {
    edges.set(c.id, { a: c.a, b: c.b, label: HYPOTHESIS_TEXT.authored, authored: true });
  }
  return [...edges.values()];
}

/** When the save has too little (test saves only): people and places of the main story. */
const FALLBACK_IDS = ['luis', 'up_club', 'tocheco'] as const;

/**
 * Up to `count` discovered nodes forming one connected piece of the network, grown from what
 * came back in Phase II. Each next node must connect to one already chosen; ties prefer a
 * node restored in Phase II, then one joined by a line Luís drew himself (his hypotheses come
 * back as lines to restore), then a kind not chosen yet (variety, no single centre), then more
 * links, then the definition order. A save with no hypotheses chooses exactly as before.
 */
export function selectNetworkNodes(
  d: Readonly<SaveData>,
  restored: readonly string[] = [],
  count: number = NETWORK.count,
): string[] {
  const nodes = discoveredNodes(d);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = edgesOf(d);
  const neighbours = (id: string) =>
    edges.flatMap((e) => (e.a === id ? [e.b] : e.b === id ? [e.a] : []));
  const withEdges = nodes.filter((n) => neighbours(n.id).length > 0);
  if (withEdges.length < 2) return FALLBACK_IDS.filter((id) => nodeById(id) !== undefined);

  const restoredSet = new Set(restored.filter((id) => ids.has(id)));
  const drawn = new Set(edges.filter((e) => e.authored).flatMap((e) => [e.a, e.b]));
  const seed =
    withEdges.find((n) => restoredSet.has(n.id) && n.category !== 'pessoa') ??
    withEdges.find((n) => restoredSet.has(n.id)) ??
    withEdges.find((n) => drawn.has(n.id) && n.category !== 'pessoa') ??
    withEdges.find((n) => drawn.has(n.id)) ??
    withEdges.find((n) => n.category !== 'pessoa') ??
    withEdges[0];
  if (!seed) return [];
  const chosen: string[] = [seed.id];
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  while (chosen.length < count) {
    const kinds = new Set(chosen.map((id) => nodeById(id)?.category));
    const frontier = withEdges.filter(
      (n) => !chosen.includes(n.id) && neighbours(n.id).some((o) => chosen.includes(o)),
    );
    if (frontier.length === 0) break;
    const authoredTo = (id: string) =>
      edges.some(
        (e) =>
          e.authored &&
          ((e.a === id && chosen.includes(e.b)) || (e.b === id && chosen.includes(e.a))),
      );
    const score = (id: string, category: NodeCategory) => [
      restoredSet.has(id) ? 1 : 0,
      authoredTo(id) ? 1 : 0,
      kinds.has(category) ? 0 : 1,
      neighbours(id).filter((o) => chosen.includes(o)).length,
      -(order.get(id) ?? 0),
    ];
    frontier.sort((x, y) => {
      const sx = score(x.id, x.category);
      const sy = score(y.id, y.category);
      for (let i = 0; i < sx.length; i++) {
        const diff = (sy[i] ?? 0) - (sx[i] ?? 0);
        if (diff !== 0) return diff;
      }
      return 0;
    });
    const next = frontier[0];
    if (!next) break;
    chosen.push(next.id);
  }
  return chosen;
}

/** Where the n-th node glows on the arena floor. */
export function arenaSlot(i: number): Point {
  const angle = NETWORK.slotAngles[i % NETWORK.slotAngles.length] ?? 0;
  const rad = (angle * Math.PI) / 180;
  return {
    x: Math.round(ARENA.center.x + Math.cos(rad) * ARENA.rx * NETWORK.slotScale),
    y: Math.round(ARENA.center.y + Math.sin(rad) * ARENA.ry * NETWORK.slotScale),
  };
}

export function createNetwork(
  d: Readonly<SaveData>,
  restored: readonly string[] = [],
): NetworkState {
  const ids = selectNetworkNodes(d, restored);
  const nodes: ArenaNode[] = ids.flatMap((id, i) => {
    const def = nodeById(id);
    if (!def) return [];
    return [
      { id, title: nodeTitle(def), category: def.category, ...arenaSlot(i), state: 'dormant' },
    ];
  });
  const chosen = new Set(ids);
  const between = (e: Edge) => chosen.has(e.a) && chosen.has(e.b);
  let links = edgesOf(d).filter(between);
  // Fallback nodes are not "discovered" on such a save: their links come from the content.
  if (links.length === 0) {
    links = CONNECTIONS.map((c) => ({ a: c.a, b: c.b, label: CONNECTION_LABELS[c.label] })).filter(
      between,
    );
  }
  return { nodes, links, dimTimerMs: NETWORK.firstDimMs };
}

// --- playing -----------------------------------------------------------------------------

/** Some line on the floor is Luís's own (BMO recognizes it: "Nós desenhamos algumas delas"). */
export function hasAuthoredLinks(s: NetworkState): boolean {
  return s.links.some((l) => l.authored === true);
}

export function nodeNear(
  s: NetworkState,
  p: Point,
  reach: number = NETWORK.reach,
): ArenaNode | null {
  let best: ArenaNode | null = null;
  let bestD = reach * reach;
  for (const n of s.nodes) {
    if (n.state === 'awake') continue;
    const d = (n.x - p.x) ** 2 + (n.y - p.y) ** 2;
    if (d <= bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

export type WakeResult =
  | { kind: 'none' }
  | { kind: 'awake'; node: ArenaNode; links: ArenaLink[] }
  | { kind: 'repaired'; node: ArenaNode };

/** A on a node: dormant → awake (with its new lines), dimmed → awake again. */
export function wakeNode(s: NetworkState, id: string): WakeResult {
  const node = s.nodes.find((n) => n.id === id);
  if (!node || node.state === 'awake') return { kind: 'none' };
  const wasDimmed = node.state === 'dimmed';
  node.state = 'awake';
  if (wasDimmed) return { kind: 'repaired', node };
  const links = s.links.filter(
    (l) =>
      (l.a === id && stateOf(s, l.b) === 'awake') || (l.b === id && stateOf(s, l.a) === 'awake'),
  );
  return { kind: 'awake', node, links };
}

function stateOf(s: NetworkState, id: string): ArenaNodeState | undefined {
  return s.nodes.find((n) => n.id === id)?.state;
}

/** Lines drawn: both ends awake (a dimmed end shows the line faded). */
export function linkState(s: NetworkState, l: ArenaLink): 'hidden' | 'lit' | 'faded' {
  const a = stateOf(s, l.a);
  const b = stateOf(s, l.b);
  if (a === 'dormant' || b === 'dormant' || !a || !b) return 'hidden';
  return a === 'awake' && b === 'awake' ? 'lit' : 'faded';
}

/** The Lich's dimming. Returns the node he dimmed, if any. Never once all are awake. */
export function stepNetwork(s: NetworkState, deltaMs: number, rng: () => number): ArenaNode | null {
  if (isComplete(s)) return null;
  const awake = s.nodes.filter((n) => n.state === 'awake');
  if (awake.length < 2) return null;
  s.dimTimerMs -= deltaMs;
  if (s.dimTimerMs > 0) return null;
  s.dimTimerMs = NETWORK.dimEveryMs;
  const target = awake[Math.floor(rng() * awake.length)] ?? awake[0];
  if (!target) return null;
  target.state = 'dimmed';
  return target;
}

/** 0..1: how much of the network is awake (drives the warmth of the room, not a score). */
export function warmth(s: NetworkState): number {
  if (s.nodes.length === 0) return 1;
  return s.nodes.filter((n) => n.state === 'awake').length / s.nodes.length;
}

export function isComplete(s: NetworkState): boolean {
  return s.nodes.every((n) => n.state === 'awake');
}

/** The Lich weakens as the network grows: slower hazards, longer warnings. */
export function calmTuning(base: CombatTuning, w: number): CombatTuning {
  const k = Math.max(0, Math.min(1, w));
  return {
    ...base,
    enemySpeed: base.enemySpeed * (1 - NETWORK.calmSpeed * k),
    telegraphScale: base.telegraphScale * (1 + NETWORK.calmTelegraph * k),
  };
}

// --- the reveal --------------------------------------------------------------------------

/**
 * BMO's discovery, from the data: a chain of real connections (up to four nodes), starting at
 * something restored in Phase II when possible. Empty when there is no chain.
 */
export function discoveryChain(d: Readonly<SaveData>, restored: readonly string[] = []): string[] {
  const edges = edgesOf(d);
  const found = new Set(discoveredNodes(d).map((n) => n.id));
  const starts = [...restored.filter((id) => found.has(id)), ...found];
  for (const start of starts) {
    const chain = [start];
    while (chain.length < 4) {
      const last = chain[chain.length - 1] ?? start;
      const next = edges
        .flatMap((e) => (e.a === last ? [e.b] : e.b === last ? [e.a] : []))
        .find((id) => !chain.includes(id));
      if (!next) break;
      chain.push(next);
    }
    if (chain.length >= 3) return chain;
  }
  return [];
}

/** BMO's lines for a chain: "X se conecta a Y.", "E Y se conecta a Z!"... */
export function discoveryLines(chain: readonly string[]): string[] {
  const t = (id: string) => {
    const n = nodeById(id);
    return n ? nodeTitle(n) : id;
  };
  const lines: string[] = [...NETWORK_TEXT.bmoDiscovery.start];
  for (let i = 0; i + 1 < chain.length; i++) {
    const a = t(chain[i] ?? '');
    const b = t(chain[i + 1] ?? '');
    lines.push(
      i === 0 ? NETWORK_TEXT.bmoDiscovery.link(a, b) : NETWORK_TEXT.bmoDiscovery.and(a, b),
    );
  }
  lines.push(...NETWORK_TEXT.bmoDiscovery.end);
  return lines;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A node's place on the geographic sheet (480 × 300), fitted into `box`. */
export function sheetPosition(at: Point, box: Box): Point {
  const scale = Math.min(box.w / 480, box.h / 300);
  const ox = box.x + (box.w - 480 * scale) / 2;
  const oy = box.y + (box.h - 300 * scale) / 2;
  return { x: ox + at.x * scale, y: oy + at.y * scale };
}

/**
 * The organic network: starts from the sheet positions and relaxes them (connected nodes pull
 * together, all nodes push apart), deterministic and kept inside `box`.
 */
export function organicLayout(
  start: readonly Point[],
  links: readonly [number, number][],
  box: Box,
  iterations = 140,
): Point[] {
  const p = start.map((q) => ({ ...q }));
  const n = p.length;
  const ideal = Math.max(24, Math.sqrt((box.w * box.h) / Math.max(1, n)) * 0.75);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  for (let it = 0; it < iterations; it++) {
    const step = 0.08 * (1 - it / iterations) + 0.01;
    const f = p.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = p[i] as Point;
        const b = p[j] as Point;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) {
          // Same spot: nudge apart deterministically.
          dx = (i - j) * 0.5;
          dy = (j - i) * 0.3;
          dist = Math.hypot(dx, dy);
        }
        const push = (ideal * ideal) / dist;
        const fx = (dx / dist) * push;
        const fy = (dy / dist) * push;
        (f[i] as Point).x += fx;
        (f[i] as Point).y += fy;
        (f[j] as Point).x -= fx;
        (f[j] as Point).y -= fy;
      }
    }
    for (const [i, j] of links) {
      const a = p[i];
      const b = p[j];
      if (!a || !b) continue;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dist = Math.max(0.01, Math.hypot(dx, dy));
      const pull = (dist * dist) / ideal;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      (f[i] as Point).x -= fx;
      (f[i] as Point).y -= fy;
      (f[j] as Point).x += fx;
      (f[j] as Point).y += fy;
    }
    for (let i = 0; i < n; i++) {
      const q = p[i] as Point;
      const force = f[i] as Point;
      // A gentle pull to the middle keeps loose pieces on screen.
      force.x += (cx - q.x) * 0.5;
      force.y += (cy - q.y) * 0.5;
      const len = Math.hypot(force.x, force.y);
      const max = ideal * step * 4;
      const k = len > max ? max / len : 1;
      q.x = Math.min(box.x + box.w - 6, Math.max(box.x + 6, q.x + force.x * k * step));
      q.y = Math.min(box.y + box.h - 6, Math.max(box.y + 6, q.y + force.y * k * step));
    }
  }
  return p;
}
