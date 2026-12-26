import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_NPCS } from '../characters/npcs';
import { addItem } from '../state/actions';
import { emptySave, parseSave, SaveStore, type SaveData } from '../state/save';
import { shareMeal } from '../cooking/service';
import { SHARED_MEAL } from '../cooking/content';
import { ACTIVITIES, availableActivities, completeActivity, activityById } from './activities';
import { BABI_COMPANION, COMPANIONS, policyFor } from './definitions';
import {
  DIALOGUE_HOOKS,
  hookFlag,
  hookLines,
  markHookSaid,
  pickHook,
  type DialogueContext,
} from './dialogue';
import {
  Breadcrumbs,
  arrivalPoint,
  planFollow,
  sideBySidePoint,
  steerAxis,
  type FollowInput,
} from './follow';
import {
  advanceRoutine,
  dismissCompanion,
  independentScene,
  inviteCompanion,
  presenceIn,
  resumeCompanion,
  sceneMaySpawnNpc,
  transitionOutcome,
  waitHere,
} from './state';

const SCENES = [
  'overworld',
  'luis_apartment_interior',
  'babi_apartment_interior',
  'uba_taverna',
  'peruvian_restaurant',
  'unesp_library',
  'unesp_library_dungeon',
];
const babi = BABI_COMPANION;

/** In-memory store (no localStorage), like a fresh game. */
function store(initial: SaveData = emptySave()): SaveStore {
  return new SaveStore(null, 'test', () => new Date('2026-11-29T12:00:00Z'), initial);
}

/** Scenes where Babi is present right now (any kind). Must never be more than one. */
function whereIsBabi(d: Readonly<SaveData>): string[] {
  return SCENES.filter((s) => presenceIn(d, babi, s).kind !== 'absent');
}

const restart = (s: SaveStore) => store(parseSave(JSON.parse(JSON.stringify(s.data))));

describe('companion definitions', () => {
  it('Babi is configurable data with stable ids and a home', () => {
    expect(COMPANIONS.babi).toBe(babi);
    expect(babi.routine.some((r) => r.scene === babi.home)).toBe(true);
    expect(babi.lines.accept).toBe('Vamos! Quero ver onde essa aventura vai levar.');
    expect(babi.follow.resumeDistance).toBeGreaterThan(babi.follow.distance);
  });

  it('location policies: dungeon waits outside, unknown maps allowed', () => {
    expect(policyFor(babi, 'unesp_library_dungeon')).toBe('waits_outside');
    expect(policyFor(babi, 'overworld')).toBe('allowed');
    expect(policyFor(babi, 'somewhere_new')).toBe(babi.defaultPolicy);
  });
});

describe('companion state (persistence)', () => {
  it('a new save: Babi independent at home, nobody active', () => {
    const d = emptySave();
    expect(d.companions).toEqual({ active: null, members: {} });
    expect(whereIsBabi(d)).toEqual(['babi_apartment_interior']);
  });

  it('invite / wait / resume / dismiss are idempotent', () => {
    const d = emptySave();
    expect(inviteCompanion(d, 'babi')).toBe(true);
    expect(inviteCompanion(d, 'babi')).toBe(false);
    const spot = { scene: 'overworld', tx: 10, ty: 12 };
    expect(waitHere(d, 'babi', spot)).toBe(true);
    expect(waitHere(d, 'babi', spot)).toBe(false);
    expect(resumeCompanion(d, 'babi')).toBe(true);
    expect(resumeCompanion(d, 'babi')).toBe(false);
    expect(dismissCompanion(d, babi, null)).toBe(true);
    expect(dismissCompanion(d, babi, null)).toBe(false);
    expect(d.companions.active).toBeNull();
    expect(independentScene(d, babi)).toBe(babi.home);
  });

  it('only one active companion at a time', () => {
    const d = emptySave();
    d.companions.active = 'someone_else';
    expect(inviteCompanion(d, 'babi')).toBe(false);
  });

  it('dismissed on a routine map she stays there; elsewhere she goes home', () => {
    const d = emptySave();
    inviteCompanion(d, 'babi');
    dismissCompanion(d, babi, 'uba_taverna');
    expect(independentScene(d, babi)).toBe('uba_taverna');
    inviteCompanion(d, 'babi');
    dismissCompanion(d, babi, 'overworld');
    expect(independentScene(d, babi)).toBe(babi.home);
  });

  it('never duplicated: following/waiting excludes her routine everywhere', () => {
    const d = emptySave();
    inviteCompanion(d, 'babi');
    // Following: present on every allowed map Luís is on (one at a time), not at home.
    expect(presenceIn(d, babi, 'babi_apartment_interior').kind).toBe('following');
    expect(presenceIn(d, babi, 'unesp_library_dungeon').kind).toBe('absent');
    waitHere(d, 'babi', { scene: 'unesp_library', tx: 3, ty: 4 });
    expect(whereIsBabi(d)).toEqual(['unesp_library']);
    expect(presenceIn(d, babi, 'unesp_library')).toEqual({ kind: 'waiting', tx: 3, ty: 4 });
    // A visit moves her routine to Luís's home, still only one place.
    const v = emptySave();
    v.visits.babi = true;
    expect(whereIsBabi(v)).toEqual(['luis_apartment_interior']);
  });

  it('transitions: comes along, waits outside the dungeon', () => {
    const d = emptySave();
    expect(transitionOutcome(d, babi, 'overworld')).toBe('not_following');
    inviteCompanion(d, 'babi');
    expect(transitionOutcome(d, babi, 'overworld')).toBe('comes');
    expect(transitionOutcome(d, babi, 'unesp_library_dungeon')).toBe('waits_outside');
  });

  it('routine moves only while independent, by chance, never while accompanying', () => {
    const d = emptySave();
    expect(advanceRoutine(d, babi, 'overworld', [0.99, 0])).toBe(false);
    expect(advanceRoutine(d, babi, 'overworld', [0, 0])).toBe(true);
    expect(independentScene(d, babi)).not.toBe(babi.home);
    // Walking into her current map: she is there.
    const here = independentScene(d, babi);
    expect(advanceRoutine(d, babi, here, [0, 0.5])).toBe(false);
    inviteCompanion(d, 'babi');
    expect(advanceRoutine(d, babi, 'overworld', [0, 0.5])).toBe(false);
  });

  it('is always home when Luís walks into her home', () => {
    const d = emptySave();
    const babi = BABI_COMPANION;
    advanceRoutine(d, babi, 'overworld', [0, 0]);
    expect(independentScene(d, babi)).not.toBe(babi.home);
    // Even with a roll that would never move her.
    expect(advanceRoutine(d, babi, babi.home, [0.99, 0.99])).toBe(true);
    expect(independentScene(d, babi)).toBe(babi.home);
    expect(presenceIn(d, babi, babi.home).kind).toBe('independent');
  });

  it('restores to a safe state: bad data never loses her', () => {
    const raw = emptySave() as unknown as Record<string, unknown>;
    raw.companions = {
      active: 'babi',
      members: {
        babi: { mode: 'waiting', waitingAt: { scene: 'overworld', tx: -3, ty: 'x' } },
        ghost: { mode: 'following' },
        'BAD ID': { mode: 'following' },
      },
    };
    const d = parseSave(raw);
    // Waiting without a valid place → back with Luís; a second "active" → independent.
    expect(d.companions.members.babi?.mode).toBe('following');
    expect(d.companions.active).toBe('babi');
    expect(d.companions.members.ghost?.mode).toBe('independent');
    expect(d.companions.members['BAD ID']).toBeUndefined();
  });

  it('saves only assignments: no positions, paths, frames or timers', () => {
    const s = store();
    s.update((d) => void inviteCompanion(d, 'babi'));
    const json = JSON.stringify(s.data.companions);
    expect(json).not.toMatch(/"x"|"y"|path|frame|timer|velocity|trail/);
  });
});

describe('following (pure)', () => {
  const cfg = babi.follow;
  const open = () => true;
  const base = (over: Partial<FollowInput>): FollowInput => ({
    self: { x: 0, y: 0 },
    hero: { x: 0, y: 0 },
    heroFacing: 'right',
    heroMoving: true,
    walking: false,
    trail: new Breadcrumbs(cfg.trailSpacing, cfg.trailLength),
    config: cfg,
    sideBySide: false,
    isOpen: open,
    isHidden: () => false,
    now: 10000,
    lastReposition: -Infinity,
    ...over,
  });

  it('breadcrumbs keep spacing and a bounded length', () => {
    const t = new Breadcrumbs(4, 5);
    t.record({ x: 0, y: 0 });
    expect(t.record({ x: 1, y: 0 })).toBe(false);
    for (let i = 1; i <= 10; i++) t.record({ x: i * 4, y: 0 });
    expect(t.length).toBe(5);
  });

  it('pointBehind walks back along the trail', () => {
    const t = new Breadcrumbs(4, 50);
    for (let x = 0; x <= 100; x += 4) t.record({ x, y: 0 });
    const p = t.pointBehind({ x: 100, y: 0 }, 22);
    expect(p?.x).toBeCloseTo(78);
    expect(p?.y).toBe(0);
  });

  it('stays close without jitter (hysteresis between distance and resumeDistance)', () => {
    const near = { self: { x: 0, y: 0 }, hero: { x: 26, y: 0 } };
    expect(planFollow(base({ ...near, walking: false })).kind).toBe('stay');
    expect(planFollow(base({ ...near, walking: true })).kind).toBe('move');
  });

  it('follows the trail, faster when far behind', () => {
    const trail = new Breadcrumbs(4, 80);
    for (let x = 0; x <= 120; x += 4) trail.record({ x, y: 0 });
    const plan = planFollow(base({ self: { x: 0, y: 0 }, hero: { x: 120, y: 0 }, trail }));
    expect(plan.kind).toBe('move');
    if (plan.kind === 'move') {
      expect(plan.to.x).toBeCloseTo(120 - cfg.distance);
      expect(plan.fast).toBe(true);
    }
  });

  it('side by side in open areas; falls back to following in narrow spaces', () => {
    const hero = { x: 100, y: 100 };
    const side = sideBySidePoint(hero, 'right', { x: 90, y: 104 }, cfg.sideOffset);
    expect(side).toEqual({ x: 100, y: 100 + cfg.sideOffset });
    const plan = planFollow(base({ self: { x: 60, y: 110 }, hero, sideBySide: true }));
    expect(plan.kind === 'move' && plan.to.y === 100 + cfg.sideOffset).toBe(true);
    const narrow = planFollow(
      base({ self: { x: 60, y: 110 }, hero, sideBySide: true, isOpen: (p) => p.y === 100 }),
    );
    expect(narrow.kind === 'move' && narrow.to.y !== 100 + cfg.sideOffset).toBe(true);
  });

  it('stuck far away: repositioned only off camera, with a cooldown', () => {
    const trail = new Breadcrumbs(4, 80);
    for (let x = 300; x <= 400; x += 4) trail.record({ x, y: 0 });
    const far = { self: { x: 0, y: 0 }, hero: { x: 400, y: 0 }, trail };
    const hidden = (p: { x: number }) => p.x < 340;
    expect(planFollow(base({ ...far, isHidden: () => false })).kind).toBe('move');
    const plan = planFollow(base({ ...far, isHidden: hidden }));
    expect(plan.kind).toBe('reposition');
    if (plan.kind === 'reposition') expect(hidden(plan.to)).toBe(true);
    const again = planFollow(base({ ...far, isHidden: hidden, lastReposition: 9000 }));
    expect(again.kind).toBe('move');
  });

  it('steering keeps one axis until lined up (no zig-zag)', () => {
    let s = steerAxis({ x: 0, y: 0 }, { x: 40, y: 30 }, 'x');
    expect(s.dir).toBe('right');
    s = steerAxis({ x: 39, y: 0 }, { x: 40, y: 30 }, s.axis);
    expect(s.dir).toBe('down');
    expect(steerAxis({ x: 40, y: 29 }, { x: 40, y: 30 }, 'y').dir).toBeNull();
  });

  it('arrival: Tiled companion spawn, else behind Luís, never inside walls', () => {
    const hero = { x: 100, y: 100 };
    expect(arrivalPoint(hero, 'up', 16, open, { x: 120, y: 100 })).toEqual({ x: 120, y: 100 });
    expect(arrivalPoint(hero, 'up', 16, open)).toEqual({ x: 100, y: 116 });
    const wallBehind = (p: { y: number }) => p.y !== 116;
    expect(arrivalPoint(hero, 'up', 16, wallBehind).y).not.toBe(116);
  });
});

describe('shared activities', () => {
  it('data-driven: ids, locations, participants', () => {
    const ids = ACTIVITIES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ACTIVITIES) expect(a.participants).toContain('babi');
  });

  it('available only where defined, handled and with requirements met', () => {
    const d = emptySave();
    const handled = ['shared_meal', 'keep_company', 'listen_music'];
    expect(availableActivities(d, 'babi_apartment_interior', handled).map((a) => a.id)).toEqual([
      'listen_music',
      'keep_company',
    ]);
    addItem(d, 'meal_ceviche', 1, 'stack');
    expect(availableActivities(d, 'overworld', handled).map((a) => a.id)).toEqual(['keep_company']);
    expect(availableActivities(d, 'luis_apartment_interior', handled).map((a) => a.id)).toContain(
      'shared_meal',
    );
  });

  it('lying down together: on the beds of both apartments, where both have a seat', () => {
    const d = emptySave();
    const handled = ['lie_together'];
    for (const scene of ['luis_apartment_interior', 'babi_apartment_interior']) {
      expect(availableActivities(d, scene, handled).map((a) => a.id)).toEqual(['lie_together']);
    }
    expect(availableActivities(d, 'uba_taverna', handled)).toEqual([]);
    // The beds' Seats: one for Luís and one for Babi (lieTogether needs both).
    for (const map of ['luis_apartment_interior', 'babi_apartment_interior']) {
      const json = JSON.parse(
        readFileSync(
          new URL(`../../../../public/assets/games/tilemaps/${map}.json`, import.meta.url),
          'utf8',
        ),
      ) as {
        layers: { name: string; objects?: { properties?: { name: string; value: unknown }[] }[] }[];
      };
      const seats = (json.layers.find((l) => l.name === 'Seats')?.objects ?? []).map((o) =>
        Object.fromEntries((o.properties ?? []).map((p) => [p.name, p.value])),
      );
      const bed = map === 'luis_apartment_interior' ? 'luis_bed' : 'babi_bed';
      const occupants = seats.filter((p) => p.interactionId === bed).map((p) => p.occupant);
      expect(occupants.sort(), map).toEqual(['babi', 'luis']);
    }
  });

  it('completion is recorded once (no score)', () => {
    const d = emptySave();
    const a = activityById('keep_company');
    if (!a) throw new Error('missing');
    expect(completeActivity(d, 'babi', a)).toBe(true);
    expect(completeActivity(d, 'babi', a)).toBe(false);
    expect(d.npcs.babi?.conversations).toEqual(['activity_keep_company']);
  });
});

describe('contextual dialogue hooks', () => {
  const ctx = (over: Partial<DialogueContext> = {}): DialogueContext => ({
    scene: 'overworld',
    location: null,
    outfit: 'finn',
    near: null,
    activity: null,
    catsPresent: [],
    ...over,
  });

  it('matches conditions; one-time hooks are remembered in npc flags', () => {
    const d = emptySave();
    const none = new Map<string, number>();
    expect(pickHook(d, 'babi', ctx(), 0, none)).toBeNull();
    const hook = pickHook(d, 'babi', ctx({ location: 'villa_borghese' }), 0, none);
    expect(hook?.id).toBe('villa_borghese_together');
    if (hook) markHookSaid(d, 'babi', hook);
    expect(d.npcs.babi?.flags).toContain(hookFlag('villa_borghese_together'));
    // After the invitation, the Villa has its own lines: one at random each time.
    const villa = pickHook(d, 'babi', ctx({ location: 'villa_borghese' }), 0, none);
    expect(villa?.id).toBe('villa_borghese_talk');
    if (villa) {
      expect(hookLines(villa, 0)).toEqual([villa.lines[0]]);
      expect(hookLines(villa, 0.99)).toEqual([villa.lines[villa.lines.length - 1]]);
      expect(markHookSaid(d, 'babi', villa)).toBe(false);
    }
  });

  it('the invitation has Luís answering', () => {
    const hook = DIALOGUE_HOOKS.find((h) => h.id === 'villa_borghese_together');
    expect(hook && hookLines(hook, 0.5)).toEqual([
      'Date em Roma, nadave?',
      { speaker: 'Luís', text: 'Tudo a ver!!!' },
    ]);
  });

  it('cooldowns (session only) and cat / recipe conditions', () => {
    const d = emptySave();
    const c = ctx({ scene: 'babi_apartment_interior', catsPresent: ['sirius'] });
    const said = new Map([['sirius_watching', 1000]]);
    expect(pickHook(d, 'babi', c, 2000, said)).toBeNull();
    expect(pickHook(d, 'babi', c, 1000 + 120000, said)?.id).toBe('sirius_watching');
    d.restaurant.recipes.carbonara = {
      discovered: true,
      pageRecovered: true,
      learned: true,
      timesCooked: 0,
      bestResult: null,
    };
    expect(pickHook(d, 'babi', ctx(), 0, new Map())?.id).toBe('carbonara_found');
  });

  it('no hook invents a memory, and none is still a placeholder', () => {
    for (const h of DIALOGUE_HOOKS) {
      expect(h.when.memory).toBeUndefined();
      for (const l of h.lines) {
        expect(typeof l === 'string' ? l : l.text).not.toMatch(/a ser escrit/);
      }
    }
  });

  it("the vampire outfit, the cats at Luís's and the library have their own lines", () => {
    const d = emptySave();
    const none = new Map<string, number>();
    expect(pickHook(d, 'babi', ctx({ outfit: 'russian' }), 0, none)?.id).toBe('vampire_outfit');
    expect(pickHook(d, 'babi', ctx({ scene: 'luis_apartment_interior' }), 0, none)?.id).toBe(
      'luis_cats',
    );
    expect(pickHook(d, 'babi', ctx({ scene: 'unesp_library' }), 0, none)?.id).toBe(
      'unesp_library_talk',
    );
    // Cooldown: right after a cat line, the usual lines get their turn.
    const said = new Map([['luis_cats', 0]]);
    expect(pickHook(d, 'babi', ctx({ scene: 'luis_apartment_interior' }), 1000, said)).toBeNull();
  });
});

describe('no duplicates on generic NPC layers', () => {
  it('the overworld spawns neither Babi nor the cats', () => {
    expect(DEFAULT_NPCS.filter((n) => sceneMaySpawnNpc(n.characterId, 'overworld'))).toEqual([]);
  });

  it('cats only in their habitat', () => {
    expect(sceneMaySpawnNpc('sirius', 'babi_apartment_interior')).toBe(true);
    expect(sceneMaySpawnNpc('sirius', 'luis_apartment_interior')).toBe(false);
    expect(sceneMaySpawnNpc('tocheco', 'luis_apartment_interior')).toBe(true);
    expect(sceneMaySpawnNpc('babi', 'babi_apartment_interior')).toBe(false);
    expect(sceneMaySpawnNpc('peru_chef', 'peruvian_restaurant')).toBe(true);
  });
});

describe('Scenario A: exploring with Babi, fast travel, save and restart', () => {
  it('she follows across maps and survives a restart, never twice', () => {
    let s = store();
    // In her apartment: "Vamos passear?"
    expect(presenceIn(s.data, babi, 'babi_apartment_interior').kind).toBe('independent');
    s.update((d) => void inviteCompanion(d, 'babi'));
    // Out the door to the overworld.
    expect(transitionOutcome(s.data, babi, 'overworld')).toBe('comes');
    expect(presenceIn(s.data, babi, 'overworld').kind).toBe('following');
    expect(presenceIn(s.data, babi, 'babi_apartment_interior').kind).toBe('following');
    // Fast travel (Mapa de Aventuras) to the restaurant: the position is reset, she comes.
    s.update((d) => void (d.position = null));
    expect(presenceIn(s.data, babi, 'peruvian_restaurant').kind).toBe('following');
    // Save and restart the game.
    s = restart(s);
    expect(s.data.companions.active).toBe('babi');
    expect(presenceIn(s.data, babi, 'peruvian_restaurant').kind).toBe('following');
    // Into the library and down to the dungeon: she waits upstairs.
    expect(transitionOutcome(s.data, babi, 'unesp_library_dungeon')).toBe('waits_outside');
    s.update((d) => void waitHere(d, 'babi', { scene: 'unesp_library', tx: 5, ty: 6 }));
    s = restart(s);
    expect(whereIsBabi(s.data)).toEqual(['unesp_library']);
    // Back: "Continuar juntos", then "Nos vemos depois!" on the street: she goes home.
    s.update((d) => void resumeCompanion(d, 'babi'));
    s.update((d) => void dismissCompanion(d, babi, 'overworld'));
    expect(whereIsBabi(s.data)).toEqual(['babi_apartment_interior']);
  });
});

describe('Scenario D: a shared meal', () => {
  it('in the three places, consumes one meal, first time recorded once', () => {
    const s = store();
    s.update((d) => void addItem(d, 'meal_carbonara', 2, 'stack'));
    for (const scene of [
      'peruvian_restaurant',
      'luis_apartment_interior',
      'babi_apartment_interior',
    ]) {
      expect(availableActivities(s.data, scene, ['shared_meal']).length).toBe(1);
    }
    const a = activityById('shared_meal');
    if (!a) throw new Error('missing');
    s.update((d) => {
      shareMeal(d, 'meal_carbonara', SHARED_MEAL.firstEventId);
      completeActivity(d, 'babi', a);
    });
    expect(s.data.inventory.stacks.meal_carbonara).toBe(1);
    const firstAt = s.data.narrative.completed[SHARED_MEAL.firstEventId];
    expect(firstAt).toBeTruthy();
    s.update((d) => {
      shareMeal(d, 'meal_carbonara', SHARED_MEAL.firstEventId);
      completeActivity(d, 'babi', a);
    });
    expect(s.data.inventory.stacks.meal_carbonara).toBeUndefined();
    expect(s.data.narrative.completed[SHARED_MEAL.firstEventId]).toBe(firstAt);
    expect(s.data.npcs.babi?.conversations).toEqual(['activity_shared_meal']);
    // No meal left: the activity is not offered (nothing is required).
    expect(availableActivities(s.data, 'peruvian_restaurant', ['shared_meal'])).toEqual([]);
    expect(JSON.stringify(s.data)).not.toMatch(/score|meter|approval/);
  });
});
