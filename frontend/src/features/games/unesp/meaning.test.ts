import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONNECTIONS, NODES } from '../cartography/content';
import {
  addAuthored,
  hypothesisById,
  hypothesisCandidates,
  interpretation,
} from '../cartography/hypotheses';
import { discoveredNodes, unlocked } from '../cartography/model';
import { prop, reachableTiles, type RawTiledObject } from '../overworld/world';
import { emptySave, parseSave, type SaveData } from '../state/save';
import { ITEM_CATALOG } from '../theatre/items';
import { pendingTitles } from '../titles/rules';
import { TITLES, TITLE_TRACKS } from '../titles/titles';
import { DUNGEON_MAP, DUNGEON_ROOM_NAMES } from './content';
import {
  MEANING,
  MEANING_OBJECTS,
  MEANING_RECORDS,
  MEANING_STAGES,
  MEANING_TEXT,
  allLinks,
  answerStage,
  canAnswer,
  completeMeaning,
  currentStage,
  hintOffered,
  isMeaningSolved,
  isStageSolved,
  linkObject,
  linksComplete,
  linksSaved,
  markSeen,
  readLastPage,
  readableStages,
  recordOf,
  runesLit,
  saveLinks,
  type Links,
  type StageId,
} from './meaning';
import { doorOpen, doorTiles, parseLockedDoors, parseRooms } from './model';

const fresh = (): SaveData => emptySave(new Date('2026-12-17T00:00:00Z'));
/** A save as it goes through the backend: JSON and back through the parser. */
const reload = (d: SaveData): SaveData => parseSave(JSON.parse(JSON.stringify(d)));
const snapshot = (d: SaveData): string => JSON.stringify(d);

/** Plays the riddle to the end (links included). */
function solveAll(d: SaveData): void {
  for (const stage of MEANING_STAGES) {
    if (stage.id === 'objetos') saveLinks(d, allLinks());
    expect(answerStage(d, stage.id, stage.answer).outcome).toBe('right');
  }
}

describe('O Significado Perdido: stages', () => {
  it('has three stages in order, each with texts, a question, four readings and one answer', () => {
    expect(MEANING_STAGES.map((s) => s.id)).toEqual(['casa', 'promessa', 'objetos']);
    expect(MEANING_STAGES.map((s) => s.answer)).toEqual(['c', 'b', 'd']);
    for (const s of MEANING_STAGES) {
      expect(s.evidence).toHaveLength(3);
      expect(s.question.length).toBeGreaterThan(0);
      expect(s.alternatives.map((a) => a.id)).toEqual(['a', 'b', 'c', 'd']);
      expect(s.hint.length).toBeGreaterThan(0);
      expect(new Set(MEANING_STAGES.map((x) => x.puzzleId)).size).toBe(3);
    }
  });

  it('progresses one stage at a time, each saved on its own', () => {
    const d = fresh();
    expect(currentStage(d)?.id).toBe('casa');
    expect(runesLit(d)).toEqual([false, false, false]);
    // Later stages are locked until the earlier ones are solved.
    expect(answerStage(d, 'promessa', 'b').outcome).toBe('locked');
    expect(answerStage(d, 'objetos', 'd').outcome).toBe('locked');
    expect(answerStage(d, 'casa', 'c').outcome).toBe('right');
    expect(isStageSolved(d, 'casa')).toBe(true);
    expect(isStageSolved(d, 'promessa')).toBe(false);
    expect(runesLit(d)).toEqual([true, false, false]);
    expect(currentStage(d)?.id).toBe('promessa');
    expect(answerStage(d, 'casa', 'c').outcome).toBe('done');
    expect(answerStage(d, 'promessa', 'b').outcome).toBe('right');
    expect(runesLit(d)).toEqual([true, true, false]);
    expect(isMeaningSolved(d)).toBe(false);
  });

  it('asks the third question only after the objects are linked to their records', () => {
    const d = fresh();
    answerStage(d, 'casa', 'c');
    answerStage(d, 'promessa', 'b');
    expect(canAnswer(d, 'objetos')).toBe(false);
    expect(answerStage(d, 'objetos', 'd').outcome).toBe('locked');
    expect(saveLinks(d, {})).toBe(false);
    expect(saveLinks(d, allLinks())).toBe(true);
    expect(saveLinks(d, allLinks())).toBe(false);
    expect(canAnswer(d, 'objetos')).toBe(true);
    const r = answerStage(d, 'objetos', 'd');
    expect(r).toMatchObject({ outcome: 'right', completed: true });
    expect(isMeaningSolved(d)).toBe(true);
    expect(currentStage(d)).toBeNull();
  });

  it('accepts only the best supported reading, and a wrong one changes nothing', () => {
    for (const stage of MEANING_STAGES) {
      const d = fresh();
      for (const earlier of MEANING_STAGES.slice(0, MEANING_STAGES.indexOf(stage))) {
        if (earlier.id === 'objetos') saveLinks(d, allLinks());
        answerStage(d, earlier.id, earlier.answer);
      }
      if (stage.id === 'objetos') saveLinks(d, allLinks());
      for (const alt of stage.alternatives.filter((a) => a.id !== stage.answer)) {
        const before = snapshot(d);
        const r = answerStage(d, stage.id, alt.id);
        expect(r.outcome).toBe('wrong');
        expect(r.reaction).toEqual(alt.reaction);
        expect(snapshot(d)).toBe(before); // no damage, no lost item, no reset
      }
      expect(answerStage(d, stage.id, stage.answer).outcome).toBe('right');
    }
  });

  it('offers the optional hint after two wrong tries, never the answer', () => {
    expect(hintOffered(0)).toBe(false);
    expect(hintOffered(1)).toBe(false);
    expect(hintOffered(2)).toBe(true);
    for (const stage of MEANING_STAGES) {
      const answer = stage.alternatives.find((a) => a.id === stage.answer)!;
      for (const line of stage.hint) expect(line).not.toContain(answer.text);
    }
  });
});

describe("O Significado Perdido: BMO's reactions", () => {
  it('reacts to every reading with its own lines, never a generic "wrong"', () => {
    for (const stage of MEANING_STAGES) {
      const reactions = stage.alternatives.map((a) => a.reaction.join(' '));
      expect(new Set(reactions).size).toBe(4);
      for (const r of reactions) {
        expect(r.length).toBeGreaterThan(0);
        expect(r).not.toMatch(/errado!|tente novamente/i);
      }
    }
  });

  it('keeps the lines from the brief for the right readings', () => {
    const reaction = (id: StageId) => {
      const s = MEANING_STAGES.find((x) => x.id === id)!;
      return s.alternatives.find((a) => a.id === s.answer)!.reaction;
    };
    expect(reaction('casa')).toContain('BMO precisa revisar seus registros de imóveis.');
    expect(reaction('promessa')).toContain(
      'Isso complica consideravelmente o projeto de um dicionário universal.',
    );
    expect(reaction('objetos')).toContain(
      'Talvez seja necessário investigar aquilo que existe entre as coisas.',
    );
    expect(MEANING_TEXT.pedestal.bmoFirst).toContain('Talvez seja uma fechadura intelectual.');
  });
});

describe('O Significado Perdido: objects and records', () => {
  it('links each object only to its own record', () => {
    let links: Links = {};
    const wrong = linkObject(links, 'chave', 'registro_musica');
    expect(wrong.outcome).toBe('wrong');
    expect(wrong.links).toBe(links);
    const ok = linkObject(links, 'chave', 'registro_porta');
    expect(ok.outcome).toBe('linked');
    links = ok.links;
    expect(linkObject(links, 'chave', 'registro_porta').outcome).toBe('taken');
    expect(linkObject(links, 'disco', 'registro_porta').outcome).toBe('taken');
    expect(linksComplete(links)).toBe(false);
    links = linkObject(links, 'fotografia', 'registro_foto').links;
    links = linkObject(links, 'disco', 'registro_musica').links;
    expect(linksComplete(links)).toBe(true);
    expect(links).toEqual(allLinks());
  });

  it('pairs three objects with three records, shown in a different order', () => {
    expect(MEANING_OBJECTS.map((o) => o.id)).toEqual(['chave', 'fotografia', 'disco']);
    for (const o of MEANING_OBJECTS) expect(recordOf(o.id)).toBeDefined();
    const order = MEANING_RECORDS.map((r) => r.object);
    expect(order).not.toEqual(MEANING_OBJECTS.map((o) => o.id));
    for (const r of MEANING_RECORDS) expect(r.mismatch.length).toBeGreaterThan(0);
  });
});

describe('O Significado Perdido: save', () => {
  it('keeps solved stages and links through a reload (partial progress)', () => {
    const d = fresh();
    answerStage(d, 'casa', 'c');
    const back = reload(d);
    expect(runesLit(back)).toEqual([true, false, false]);
    expect(currentStage(back)?.id).toBe('promessa');
    answerStage(back, 'promessa', 'b');
    saveLinks(back, allLinks());
    const again = reload(back);
    expect(linksSaved(again)).toBe(true);
    expect(canAnswer(again, 'objetos')).toBe(true);
    expect(readableStages(again).map((s) => s.id)).toEqual(['casa', 'promessa', 'objetos']);
  });

  it('keeps the riddle solved, the passage open and the texts readable after a reload', () => {
    const d = fresh();
    solveAll(d);
    const back = reload(d);
    expect(isMeaningSolved(back)).toBe(true);
    expect(runesLit(back)).toEqual([true, true, true]);
    expect(back.dungeon.doorsOpen).toContain(MEANING.doorId);
    expect(back.narrative.completed[MEANING.event]).toBeTruthy();
    expect(readableStages(back)).toHaveLength(3);
  });

  it('grants every reward only once', () => {
    const d = fresh();
    expect(completeMeaning(d)).toBe(false); // not before the three stages
    expect(readLastPage(d)).toBe(false); // the page is still blank
    expect(d.inventory.items).not.toContain(MEANING.recordItem);
    solveAll(d);
    expect(completeMeaning(d)).toBe(false);
    expect(d.dungeon.puzzlesSolved.filter((p) => p === MEANING.puzzleId)).toHaveLength(1);
    expect(d.dungeon.doorsOpen.filter((p) => p === MEANING.doorId)).toHaveLength(1);
    expect(readLastPage(d)).toBe(true);
    expect(readLastPage(d)).toBe(false);
    expect(d.inventory.items.filter((i) => i === MEANING.recordItem)).toHaveLength(1);
    expect(markSeen(d)).toBe(true);
    expect(markSeen(d)).toBe(false);
    // The title comes from the save's state, once.
    expect(pendingTitles(d)).toContain('interprete_proibido');
    d.achievements.interprete_proibido = '2026-12-17T00:00:00Z';
    expect(pendingTitles(d)).not.toContain('interprete_proibido');
  });

  it('loads older saves with the riddle untouched and the rest of the dungeon as it was', () => {
    const old = parseSave({ version: 1 });
    expect(currentStage(old)?.id).toBe('casa');
    expect(isMeaningSolved(old)).toBe(false);
    expect(pendingTitles(old)).not.toContain('interprete_proibido');
    // A save from before the riddle, past the Lich: nothing of it is required or lost.
    const d = fresh();
    d.dungeon.puzzlesSolved.push('simbolos', 'estante_livros', 'cofre');
    d.dungeon.bossesDefeated.push('lich');
    d.inventory.items.push('chave_camara');
    const back = reload(d);
    expect(back.dungeon.puzzlesSolved).toEqual(['simbolos', 'estante_livros', 'cofre']);
    expect(currentStage(back)?.id).toBe('casa');
    const doors = parseLockedDoors(dungeonObjects('LockedDoors'));
    for (const id of ['gate_enigmas', 'gate_camara', 'gate_tesouro'])
      expect(
        doorOpen(
          doors.find((x) => x.id === id)!,
          back,
        ),
      ).toBe(true);
  });
});

// --- the map ----------------------------------------------------------------------------------

interface TiledJson {
  width: number;
  height: number;
  tilewidth: number;
  layers: { name: string; type: string; data?: number[]; objects?: RawTiledObject[] }[];
}
const json = JSON.parse(
  readFileSync(new URL(`../../../../public/${DUNGEON_MAP.url}`, import.meta.url), 'utf8'),
) as TiledJson;
function dungeonObjects(name: string): RawTiledObject[] {
  return json.layers.find((l) => l.name === name)?.objects ?? [];
}

describe('O Significado Perdido: the gallery', () => {
  const T = json.tilewidth;
  const W = json.width;
  const door = parseLockedDoors(dungeonObjects('LockedDoors')).find(
    (x) => x.id === MEANING.doorId,
  )!;

  it('is a room of the dungeon with its pedestal, shelves, objects and records', () => {
    const room = parseRooms(dungeonObjects('Areas')).find((r) => r.id === MEANING.roomId);
    expect(room?.name).toBe(MEANING_TEXT.roomName);
    expect(DUNGEON_ROOM_NAMES[MEANING.roomId]).toBe(MEANING_TEXT.roomName);
    const ids = dungeonObjects('Interactive').map(
      (o) => `${String(prop(o, 'interactionId'))}:${String(prop(o, 'variant') ?? '')}`,
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        'meaning_pedestal:',
        'meaning_shelf:casa',
        'meaning_shelf:promessa',
        'meaning_object:chave',
        'meaning_object:fotografia',
        'meaning_object:disco',
        'meaning_records:',
      ]),
    );
  });

  it('has a sealed passage that opens only when the riddle is solved', () => {
    expect(door.requires).toEqual({ kind: 'puzzle', id: MEANING.puzzleId });
    const d = fresh();
    answerStage(d, 'casa', 'c');
    answerStage(d, 'promessa', 'b');
    expect(doorOpen(door, d)).toBe(false);
    saveLinks(d, allLinks());
    answerStage(d, 'objetos', 'd');
    expect(doorOpen(door, d)).toBe(true);
    expect(doorOpen(door, reload(d))).toBe(true);
  });

  it('is reached from the archive, not through its seal', () => {
    const solid = json.layers.find((l) => l.name === 'Collisions')!.data!.map((g) => g !== 0);
    for (const key of doorTiles(door, T)) {
      const [x, y] = key.split(',').map(Number) as [number, number];
      solid[y * W + x] = true;
    }
    const archive = parseRooms(dungeonObjects('Areas')).find((r) => r.id === 'arquivo_proibido')!;
    const reach = reachableTiles(solid, W, json.height, {
      tx: Math.floor(archive.x / T) + 13,
      ty: Math.floor(archive.y / T) + 1,
    });
    const pedestal = dungeonObjects('Interactive').find(
      (o) => prop(o, 'interactionId') === 'meaning_pedestal',
    )!;
    const px = Math.floor((pedestal.x ?? 0) / T);
    const py = Math.floor((pedestal.y ?? 0) / T);
    const near = [py * W + px + 1, (py + 1) * W + px];
    expect(near.some((c) => reach.has(c))).toBe(true);
  });
});

// --- rewards and the Cartografia --------------------------------------------------------------

describe('O Significado Perdido: rewards', () => {
  it('has its title, item and record (no attributes, no numbers)', () => {
    expect(TITLES.interprete_proibido.name).toBe('Intérprete dos Conhecimentos Proibidos');
    expect(TITLE_TRACKS.some((t) => t.tiers.includes('interprete_proibido'))).toBe(true);
    const item = ITEM_CATALOG.find((i) => i.id === MEANING.recordItem);
    expect(item?.description).toBe(
      'Um texto sobre aquilo que permanece invisível quando observamos apenas as partes.',
    );
    expect(item?.icon).toBe(17);
    expect(MEANING_TEXT.lastPage.text.join(' ')).not.toMatch(/lich/i);
  });

  it('adds an optional Cartografia entry once solved, and a hypothesis from BMO', () => {
    const node = NODES.find((n) => n.id === 'significado_perdido');
    expect(node?.unlock).toEqual({ kind: 'event', id: MEANING.event });
    expect(CONNECTIONS.some((c) => c.a === 'significado_perdido' && c.b === 'biblioteca')).toBe(
      true,
    );
    const hypothesis = hypothesisById('onde_fica_o_significado')!;
    expect(hypothesis.intro).toContain('Talvez apareça quando elas se encontram.');
    const d = fresh();
    d.narrative.completed.cartografia_ativada = '2026-12-01T00:00:00Z';
    expect(discoveredNodes(d).some((n) => n.id === 'significado_perdido')).toBe(false);
    expect(unlocked(d, hypothesis.availableWhen)).toBe(false);
    solveAll(d);
    expect(discoveredNodes(d).some((n) => n.id === 'significado_perdido')).toBe(true);
    // Hipótese V opens with the riddle and highlights its book; any pair is Luís's to draw.
    expect(unlocked(d, hypothesis.availableWhen)).toBe(true);
    expect(hypothesisCandidates(d, hypothesis)[0]).toBe('significado_perdido');
    expect(hypothesis.maxConnections).toBe(1);
    expect(addAuthored(d, 'significado_perdido', 'luis')).toBe(true);
    expect(interpretation('significado_perdido', 'mem_mirror_photo').length).toBeGreaterThan(0);
  });
});

describe('O Significado Perdido: text', () => {
  const texts: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') texts.push(v);
    else if (typeof v === 'function')
      texts.push(String((v as (...a: unknown[]) => string)('X', 'Y')));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk([
    MEANING_STAGES,
    MEANING_OBJECTS,
    MEANING_RECORDS,
    MEANING_TEXT,
    TITLES.interprete_proibido,
  ]);

  it('can be drawn with the pixel font', () => {
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });

  it('names no theory or author, and keeps the Lich out of the library (until the fight)', () => {
    const rest = Object.entries(MEANING_TEXT).filter(([key]) => key !== 'lich');
    const outside: string[] = [];
    const collect = (v: unknown): void => {
      if (typeof v === 'string') outside.push(v);
      else if (Array.isArray(v)) v.forEach(collect);
      else if (v && typeof v === 'object') Object.values(v).forEach(collect);
    };
    collect([MEANING_STAGES, rest]);
    const all = outside.join(' ');
    expect(all).not.toMatch(/\bLich\b|RFT|behaviori|Skinner|Wittgenstein|contextualis/i);
    expect(texts.join(' ')).not.toMatch(/rede de afetos/i);
  });
});
