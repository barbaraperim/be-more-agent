import { describe, expect, it } from 'vitest';
import {
  activate,
  discoveredNodes,
  nodeById,
  nodeTitle,
  visibleConnections,
} from '../cartography/model';
import { emptySave, type SaveData } from '../state/save';
import { ARENA, TUNING } from './content';
import { PHASES } from './encounter';
import {
  NETWORK,
  NETWORK_TEXT,
  arenaSlot,
  calmTuning,
  createNetwork,
  discoveryChain,
  discoveryLines,
  isComplete,
  linkState,
  nodeNear,
  organicLayout,
  selectNetworkNodes,
  stepNetwork,
  wakeNode,
  warmth,
} from './network';

const at = '2026-12-01T12:00:00.000Z';

function registerCat(d: SaveData, id: string): void {
  d.catedex.cats[id] = {
    at,
    order: Object.keys(d.catedex.cats).length + 1,
    source: 'interact',
    knowledge: [],
    notified: true,
    viewed: false,
  };
}

function location(d: SaveData, id: string): void {
  d.exploration.locations[id] = {
    at,
    order: Object.keys(d.exploration.locations).length + 1,
    revealed: true,
  };
}

function memory(d: SaveData, id: string): void {
  d.memories[id] = { at, order: Object.keys(d.memories).length + 1, notified: true, viewed: true };
}

/** What every player has on reaching the Lich. */
function mainStorySave(): SaveData {
  const d = emptySave(new Date(at));
  location(d, 'luis_apartment');
  registerCat(d, 'tocheco');
  registerCat(d, 'virgilio');
  activate(d);
  location(d, 'babi_apartment');
  location(d, 'villa_borghese');
  memory(d, 'villa_borghese_map');
  return d;
}

function fullSave(): SaveData {
  const d = mainStorySave();
  registerCat(d, 'sirius');
  memory(d, 'klimt_fan');
  memory(d, 'cabaret_vinyl');
  return d;
}

const edgeIn = (d: SaveData, a: string, b: string) =>
  visibleConnections(d).some((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a));

describe('rede de afetos: choosing the nodes', () => {
  it('Phase III is playable, and a safe point', () => {
    expect(PHASES.network_restoration).toMatchObject({ implemented: true, checkpoint: true });
  });

  it('a main-story save has enough discovered nodes, each linked to one chosen before', () => {
    const d = mainStorySave();
    const ids = selectNetworkNodes(d);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    const found = new Set(discoveredNodes(d).map((n) => n.id));
    ids.forEach((id, i) => {
      expect(found.has(id)).toBe(true);
      if (i > 0) expect(ids.slice(0, i).some((o) => edgeIn(d, id, o))).toBe(true);
    });
  });

  it('has no single centre: it mixes kinds, and is never only one person and their links', () => {
    const ids = selectNetworkNodes(fullSave());
    const kinds = new Set(ids.map((id) => nodeById(id)?.category));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
    expect(ids[0]).not.toBe('babi');
  });

  it('grows from what came back in Phase II', () => {
    expect(selectNetworkNodes(fullSave(), ['villa_borghese'])[0]).toBe('villa_borghese');
  });

  it('a test save with nothing still gets a playable network (main-story fallback)', () => {
    const s = createNetwork(emptySave(new Date(at)));
    expect(s.nodes.length).toBeGreaterThanOrEqual(3);
    expect(s.links.length).toBeGreaterThan(0);
  });

  it('only real connections become lines', () => {
    const d = fullSave();
    const s = createNetwork(d);
    for (const l of s.links) expect(edgeIn(d, l.a, l.b)).toBe(true);
  });

  it('places nodes on the floor, away from the Lich and from where Luís enters', () => {
    for (let i = 0; i < NETWORK.count; i++) {
      const p = arenaSlot(i);
      const k = ((p.x - ARENA.center.x) / ARENA.rx) ** 2 + ((p.y - ARENA.center.y) / ARENA.ry) ** 2;
      expect(k).toBeLessThan(1);
      expect(Math.hypot(p.x - ARENA.lichHome.x, p.y - ARENA.lichHome.y)).toBeGreaterThan(40);
      expect(Math.hypot(p.x - ARENA.playerStart.x, p.y - ARENA.playerStart.y)).toBeGreaterThan(30);
    }
  });

  it('never changes the save', () => {
    const d = fullSave();
    const before = JSON.stringify(d);
    const s = createNetwork(d, ['villa_borghese']);
    for (const n of s.nodes) wakeNode(s, n.id);
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe('rede de afetos: playing', () => {
  it('A wakes the node within reach; lines appear only between awake nodes', () => {
    const s = createNetwork(fullSave());
    const [first, second] = s.nodes;
    if (!first || !second) throw new Error('expected nodes');
    expect(nodeNear(s, { x: first.x + 5, y: first.y })?.id).toBe(first.id);
    expect(nodeNear(s, { x: first.x + 60, y: first.y + 60 })).toBe(null);
    const r = wakeNode(s, first.id);
    expect(r.kind).toBe('awake');
    if (r.kind === 'awake') expect(r.links).toEqual([]);
    for (const l of s.links) expect(linkState(s, l)).toBe('hidden');
    // An awake node is not offered again.
    expect(nodeNear(s, first)).toBe(null);
    const linked = s.nodes.find((n) =>
      s.links.some((l) => (l.a === n.id && l.b === first.id) || (l.b === n.id && l.a === first.id)),
    );
    if (!linked) throw new Error('expected a neighbour');
    const r2 = wakeNode(s, linked.id);
    expect(r2.kind === 'awake' && r2.links.length).toBeGreaterThan(0);
  });

  it('the Lich dims an awake node only once two are awake, and Luís can wake it again', () => {
    const s = createNetwork(fullSave());
    const [a, b] = s.nodes;
    if (!a || !b) throw new Error('expected nodes');
    wakeNode(s, a.id);
    expect(stepNetwork(s, NETWORK.firstDimMs + 1, () => 0)).toBe(null);
    wakeNode(s, b.id);
    expect(stepNetwork(s, NETWORK.firstDimMs - 1, () => 0)).toBe(null);
    const dimmed = stepNetwork(s, 2, () => 0);
    expect(dimmed?.state).toBe('dimmed');
    if (!dimmed) return;
    expect(nodeNear(s, dimmed)?.id).toBe(dimmed.id);
    expect(wakeNode(s, dimmed.id).kind).toBe('repaired');
  });

  it('ends when every node is awake; then nothing is dimmed any more', () => {
    const s = createNetwork(fullSave());
    expect(warmth(s)).toBe(0);
    for (const n of s.nodes) wakeNode(s, n.id);
    expect(isComplete(s)).toBe(true);
    expect(warmth(s)).toBe(1);
    expect(stepNetwork(s, 999999, () => 0)).toBe(null);
  });

  it('the Lich gets slower as the network wakes (never harder)', () => {
    const calm = calmTuning(TUNING.normal, 1);
    expect(calm.enemySpeed).toBeLessThan(TUNING.normal.enemySpeed);
    expect(calm.telegraphScale).toBeGreaterThan(TUNING.normal.telegraphScale);
    expect(calmTuning(TUNING.normal, 0)).toEqual(TUNING.normal);
  });
});

describe('rede de afetos: the reveal', () => {
  it("BMO's discovery follows real connections", () => {
    const d = fullSave();
    const chain = discoveryChain(d, ['mem_cabaret']);
    expect(chain[0]).toBe('mem_cabaret');
    expect(chain.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i + 1 < chain.length; i++) {
      expect(edgeIn(d, chain[i] ?? '', chain[i + 1] ?? '')).toBe(true);
    }
    const lines = discoveryLines(chain);
    const first = nodeById(chain[0] ?? '');
    expect(lines.some((l) => first !== undefined && l.includes(nodeTitle(first)))).toBe(true);
  });

  it('the organic layout stays inside its box and is the same every time', () => {
    const box = { x: 10, y: 20, w: 300, h: 150 };
    const start = [
      { x: 20, y: 30 },
      { x: 20, y: 30 },
      { x: 200, y: 100 },
      { x: 300, y: 160 },
    ];
    const links: [number, number][] = [
      [0, 1],
      [1, 2],
      [2, 3],
    ];
    const a = organicLayout(start, links, box);
    expect(organicLayout(start, links, box)).toEqual(a);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(box.x);
      expect(p.x).toBeLessThanOrEqual(box.x + box.w);
      expect(p.y).toBeGreaterThanOrEqual(box.y);
      expect(p.y).toBeLessThanOrEqual(box.y + box.h);
    }
    // The two nodes that started on the same spot were pushed apart.
    expect(
      Math.hypot((a[0]?.x ?? 0) - (a[1]?.x ?? 0), (a[0]?.y ?? 0) - (a[1]?.y ?? 0)),
    ).toBeGreaterThan(10);
  });

  it('can be drawn with the pixel font', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const texts: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') texts.push(v);
      else if (typeof v === 'function')
        texts.push(String((v as (...a: string[]) => string)('Xy', 'Zw', 'Ab')));
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(NETWORK_TEXT);
    const d = fullSave();
    texts.push(...discoveryLines(discoveryChain(d)));
    for (const n of createNetwork(d).nodes) texts.push(n.title, `A: ${n.title}`);
    for (const l of createNetwork(d).links) texts.push(l.label);
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});

describe('rede de afetos: the lines Luís drew (Hipóteses Cartográficas)', () => {
  it('come into the network as his, one edge per pair', async () => {
    const { addAuthored } = await import('../cartography/hypotheses');
    const { edgesOf } = await import('./network');
    const d = fullSave();
    addAuthored(d, 'tocheco', 'mem_villa_map');
    // Drawn over a discovered connection: still one edge, now his.
    addAuthored(d, 'sirius', 'golden_park');
    const edges = edgesOf(d);
    const mine = edges.filter((e) => e.authored);
    expect(mine.map((e) => [e.a, e.b].sort().join('+')).sort()).toEqual([
      'golden_park+sirius',
      'mem_villa_map+tocheco',
    ]);
    expect(mine.every((e) => e.label === 'Hipótese de Luís')).toBe(true);
    const pairs = edges.map((e) => [e.a, e.b].sort().join('+'));
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it('are preferred on the arena floor, as lines to restore', async () => {
    const { addAuthored } = await import('../cartography/hypotheses');
    const { hasAuthoredLinks } = await import('./network');
    const d = fullSave();
    expect(hasAuthoredLinks(createNetwork(d))).toBe(false);
    addAuthored(d, 'tocheco', 'mem_villa_map');
    const ids = selectNetworkNodes(d);
    expect(ids).toContain('tocheco');
    expect(ids).toContain('mem_villa_map');
    const net = createNetwork(d);
    expect(hasAuthoredLinks(net)).toBe(true);
    const link = net.links.find((l) => l.authored)!;
    expect([link.a, link.b].sort()).toEqual(['mem_villa_map', 'tocheco']);
    // Waking both ends brings his line back, like any other.
    wakeNode(net, 'tocheco');
    expect(wakeNode(net, 'mem_villa_map')).toMatchObject({ kind: 'awake' });
    expect(linkState(net, link)).toBe('lit');
  });

  it('give no advantage: same number of nodes, same calm once all are awake', async () => {
    const { addAuthored } = await import('../cartography/hypotheses');
    const plain = createNetwork(fullSave());
    const d = fullSave();
    addAuthored(d, 'tocheco', 'mem_villa_map');
    addAuthored(d, 'virgilio', 'mem_klimt_fan');
    const drawn = createNetwork(d);
    expect(drawn.nodes).toHaveLength(plain.nodes.length);
    for (const s of [plain, drawn]) for (const n of s.nodes) wakeNode(s, n.id);
    expect(isComplete(plain) && isComplete(drawn)).toBe(true);
    expect(calmTuning(TUNING.normal, warmth(drawn))).toEqual(
      calmTuning(TUNING.normal, warmth(plain)),
    );
  });

  it('a save with none plays exactly as before', () => {
    const d = fullSave();
    expect(d.affectionNetwork.connections).toEqual([]);
    expect(createNetwork(d).links.some((l) => l.authored)).toBe(false);
    expect(NETWORK_TEXT.lichHypotheses.length).toBeGreaterThan(0);
  });
});
