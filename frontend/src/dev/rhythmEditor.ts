/**
 * Dev-only beatmap editor (rhythm-editor.html, served by `npm run dev`; never part of the
 * production build, which only bundles index.html). Charts a song for the rhythm minigame:
 * load a game song or a LOCAL audio file (nothing is uploaded), play / pause / seek / slow
 * down, record arrow presses as notes, edit them, set the offset, preview with clicks, and
 * import / export / validate the JSON with the same rules the game uses (rhythm/beatmap.ts).
 */
import { checkBeatmap, serializeBeatmap, sortNotes } from '../features/games/rhythm/beatmap';
import { LANE_COLORS } from '../features/games/rhythm/content';
import { TRACKS } from '../features/games/rhythm/tracks';
import {
  DIFFICULTIES,
  LANES,
  type RhythmBeatmap,
  type RhythmDifficulty,
  type RhythmLane,
  type RhythmNote,
} from '../features/games/rhythm/types';

if (!import.meta.env.DEV) throw new Error('The beatmap editor is a development tool.');

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('timeline');
const context = canvas.getContext('2d');
if (!context) throw new Error('No 2D canvas.');
const g = context;
const els = {
  track: $<HTMLSelectElement>('track'),
  file: $<HTMLInputElement>('file'),
  difficulty: $<HTMLSelectElement>('difficulty'),
  trackId: $<HTMLInputElement>('trackId'),
  play: $<HTMLButtonElement>('play'),
  record: $<HTMLButtonElement>('record'),
  preview: $<HTMLButtonElement>('preview'),
  speed: $<HTMLSelectElement>('speed'),
  bpm: $<HTMLInputElement>('bpm'),
  snap: $<HTMLSelectElement>('snap'),
  offset: $<HTMLInputElement>('offset'),
  time: $<HTMLSpanElement>('time'),
  validate: $<HTMLButtonElement>('validate'),
  export: $<HTMLButtonElement>('export'),
  import: $<HTMLInputElement>('import'),
  clear: $<HTMLButtonElement>('clear'),
  ok: $<HTMLSpanElement>('ok'),
  issues: $<HTMLDivElement>('issues'),
  json: $<HTMLTextAreaElement>('json'),
};

const COLORS = {
  panel: '#292b33',
  laneA: '#393c47',
  laneB: '#32353e',
  grid: '#565965',
  label: '#aaaaaa',
  text: '#dddddd',
  wave: '#95b8a9',
  playhead: '#f3dfb2',
  error: '#e88b7d',
};
const ARROWS: Record<RhythmLane, string> = { left: '←', down: '↓', up: '↑', right: '→' };
const KEYS: Record<string, RhythmLane> = {
  ArrowLeft: 'left',
  ArrowDown: 'down',
  ArrowUp: 'up',
  ArrowRight: 'right',
};
const LANE_TOP = 60;
const LANE_H = 50;
const LEFT = 40;
const HOLD_MIN_PRESS = 220;

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

const ctx = new AudioContext();
let buffer: AudioBuffer | null = null;
let peaks: Float32Array = new Float32Array(0);
let notes: RhythmNote[] = [];
let selected: number | null = null;
let issues = new Set<number>();
let source: AudioBufferSourceNode | null = null;
/** Song position (ms) when paused / at the last (re)start. */
let position = 0;
let startedAt = 0; // ctx time at the last start
let rate = 1;
let recording = false;
let previewing = false;
let pxPerMs = 0.12;
let viewStart = 0; // ms at the left edge
const held = new Map<RhythmLane, number>();
let clickTimer: number | null = null;

// --- audio ------------------------------------------------------------------------------------

function now(): number {
  if (!source) return position;
  return position + (ctx.currentTime - startedAt) * 1000 * rate;
}

function durationMs(): number {
  return buffer ? buffer.duration * 1000 : 0;
}

function play(): void {
  if (!buffer || source) return;
  void ctx.resume();
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.playbackRate.value = rate;
  s.connect(ctx.destination);
  s.onended = () => {
    if (source === s) stop(durationMs());
  };
  startedAt = ctx.currentTime;
  s.start(0, Math.max(0, position) / 1000);
  source = s;
  els.play.textContent = '❚❚ Pausar';
  if (previewing) scheduleClicks();
}

function stop(at = now()): void {
  const s = source;
  source = null;
  if (s) {
    s.onended = null;
    s.stop();
    s.disconnect();
  }
  position = Math.max(0, Math.min(durationMs(), at));
  els.play.textContent = '▶ Tocar';
  if (clickTimer !== null) window.clearInterval(clickTimer);
  clickTimer = null;
}

function seek(ms: number): void {
  const playing = Boolean(source);
  stop(ms);
  if (playing) play();
}

/** Preview: a click on every note, scheduled on the audio clock (what the game will judge). */
function scheduleClicks(): void {
  const offset = Number(els.offset.value) || 0;
  const t0 = ctx.currentTime;
  const from = position;
  for (const n of notes) {
    const at = n.timeMs + offset;
    if (at < from) continue;
    const when = t0 + (at - from) / 1000 / rate;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 600 + LANES.indexOf(n.lane) * 200;
    gain.gain.setValueAtTime(0.25, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.07);
  }
}

async function loadAudio(data: ArrayBuffer, id: string, bpm?: number): Promise<void> {
  stop(0);
  buffer = await ctx.decodeAudioData(data);
  peaks = computePeaks(buffer);
  els.trackId.value = id;
  if (bpm) els.bpm.value = String(bpm);
  viewStart = 0;
  await loadShippedBeatmap();
  draw();
}

function computePeaks(b: AudioBuffer): Float32Array {
  const data = b.getChannelData(0);
  const perMs = b.sampleRate / 1000;
  const out = new Float32Array(Math.ceil(b.duration * 100)); // one peak per 10 ms
  for (let i = 0; i < out.length; i++) {
    let m = 0;
    const a = Math.floor(i * 10 * perMs);
    const z = Math.min(data.length, Math.floor((i + 1) * 10 * perMs));
    for (let j = a; j < z; j++) m = Math.max(m, Math.abs(data[j] ?? 0));
    out[i] = m;
  }
  return out;
}

/** A game song's existing chart, if any (so it can be edited). */
async function loadShippedBeatmap(): Promise<void> {
  const t = TRACKS.find((x) => x.id === els.trackId.value);
  const url = t?.beatmaps[els.difficulty.value as RhythmDifficulty];
  notes = [];
  selected = null;
  if (!url) return;
  try {
    const r = await fetch(url);
    if (r.ok) importBeatmap(await r.json());
  } catch {
    // no chart yet
  }
}

// --- editing ---------------------------------------------------------------------------------

function snap(ms: number): number {
  const div = Number(els.snap.value);
  const bpm = Number(els.bpm.value);
  if (!div || !bpm) return Math.round(ms);
  const step = 60000 / bpm / (div / 4);
  const offset = Number(els.offset.value) || 0;
  return Math.round(Math.round((ms - offset) / step) * step + offset);
}

function addNote(lane: RhythmLane, at: number, heldMs: number): void {
  const offset = Number(els.offset.value) || 0;
  const timeMs = Math.max(0, snap(at) - offset);
  const note: RhythmNote =
    heldMs >= HOLD_MIN_PRESS
      ? { timeMs, lane, type: 'hold', durationMs: Math.max(120, Math.round(heldMs)) }
      : { timeMs, lane, type: 'tap' };
  notes = sortNotes([...notes, note]);
  selected = notes.indexOf(note);
  revalidate();
}

function current(): RhythmBeatmap {
  return {
    version: 1,
    trackId: els.trackId.value || 'nova_musica',
    difficulty: els.difficulty.value as RhythmDifficulty,
    offsetMs: Number(els.offset.value) || 0,
    ...(Number(els.bpm.value) ? { bpm: Number(els.bpm.value) } : {}),
    notes: sortNotes(notes),
  };
}

function revalidate(): boolean {
  const check = checkBeatmap(current(), buffer ? { durationMs: durationMs() } : {});
  issues = new Set(check.errors.filter((e) => e.note >= 0).map((e) => e.note));
  els.issues.textContent = check.errors
    .map(
      (e) =>
        (e.note >= 0 ? `nota ${e.note} (${notes[e.note]?.timeMs ?? '?'} ms): ` : '') + e.message,
    )
    .join('\n');
  els.ok.textContent = check.errors.length ? '' : `✓ válido — ${notes.length} notas`;
  draw();
  return check.errors.length === 0;
}

function importBeatmap(raw: unknown): void {
  const r = raw as Partial<RhythmBeatmap>;
  if (!r || !Array.isArray(r.notes)) {
    els.issues.textContent = 'Arquivo sem lista de notas.';
    return;
  }
  notes = sortNotes(r.notes as RhythmNote[]);
  if (typeof r.offsetMs === 'number') els.offset.value = String(r.offsetMs);
  if (typeof r.bpm === 'number') els.bpm.value = String(r.bpm);
  if (typeof r.trackId === 'string') els.trackId.value = r.trackId;
  if (r.difficulty && DIFFICULTIES.includes(r.difficulty)) els.difficulty.value = r.difficulty;
  selected = null;
  revalidate();
}

// --- drawing --------------------------------------------------------------------------------------

function msToX(ms: number): number {
  return LEFT + (ms - viewStart) * pxPerMs;
}

function xToMs(x: number): number {
  return viewStart + (x - LEFT) / pxPerMs;
}

function draw(): void {
  const w = canvas.width;
  const h = canvas.height;
  g.fillStyle = COLORS.panel;
  g.fillRect(0, 0, w, h);
  const t = now();
  // Waveform.
  g.fillStyle = COLORS.wave;
  for (let x = LEFT; x < w; x += 4) {
    const i = Math.floor(xToMs(x) / 10);
    const p = peaks[i] ?? 0;
    const bar = Math.max(1, p * 36);
    g.fillRect(x, 30 - bar / 2, 2.5, bar);
  }
  // Lanes.
  LANES.forEach((lane, i) => {
    g.fillStyle = i % 2 ? COLORS.laneB : COLORS.laneA;
    g.fillRect(LEFT - 4, LANE_TOP + i * (LANE_H + 4), w - LEFT, LANE_H);
    g.fillStyle = COLORS.text;
    g.font = '20px sans-serif';
    g.textAlign = 'center';
    g.fillText(ARROWS[lane], 18, LANE_TOP + i * (LANE_H + 4) + 32);
  });
  // Seconds (and beats when a BPM is set).
  g.font = '11px sans-serif';
  const first = Math.floor(viewStart / 1000);
  for (let s = first; msToX(s * 1000) < w; s++) {
    const x = msToX(s * 1000);
    if (x < LEFT) continue;
    g.fillStyle = COLORS.grid;
    g.fillRect(x, 48, 1, h - 48);
    g.fillStyle = COLORS.label;
    g.fillText(`${s}s`, x, 12);
  }
  const bpm = Number(els.bpm.value);
  if (bpm) {
    const step = 60000 / bpm;
    const offset = Number(els.offset.value) || 0;
    g.fillStyle = 'rgba(86,89,101,0.45)';
    for (let k = Math.max(0, Math.floor((viewStart - offset) / step)); ; k++) {
      const x = msToX(offset + k * step);
      if (x > w) break;
      if (x >= LEFT) g.fillRect(x, LANE_TOP, 1, 4 * (LANE_H + 4));
    }
  }
  // Notes.
  const offset = Number(els.offset.value) || 0;
  notes.forEach((n, i) => {
    const x = msToX(n.timeMs + offset);
    const lane = LANES.indexOf(n.lane);
    const y = LANE_TOP + lane * (LANE_H + 4) + 10;
    const color = hex(LANE_COLORS[n.lane]);
    if (n.type === 'hold') {
      g.fillStyle = color + '88';
      g.fillRect(x, y + 10, (n.durationMs ?? 0) * pxPerMs, 10);
    }
    g.fillStyle = issues.has(i) ? COLORS.error : color;
    g.fillRect(x - 6, y, 12, 30);
    if (i === selected) {
      g.strokeStyle = COLORS.playhead;
      g.lineWidth = 2;
      g.strokeRect(x - 8, y - 2, 16, 34);
    }
  });
  // Playhead.
  const px = msToX(t);
  g.fillStyle = COLORS.playhead;
  g.fillRect(px - 1, 17, 2, h - 17);
  g.beginPath();
  g.moveTo(px - 6, 17);
  g.lineTo(px + 6, 17);
  g.lineTo(px, 24);
  g.fill();
  const total = Math.max(0, t);
  const m = Math.floor(total / 60000);
  const s = ((total % 60000) / 1000).toFixed(3).padStart(6, '0');
  els.time.textContent = `${m}:${s}  (${Math.round(total)} ms)`;
}

function frame(): void {
  if (source) {
    const t = now();
    // Keep the playhead in view.
    const right = xToMs(canvas.width - 80);
    if (t > right || t < viewStart) viewStart = Math.max(0, t - 2000);
  }
  draw();
  requestAnimationFrame(frame);
}

// --- input ----------------------------------------------------------------------------------------

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  const lane = KEYS[e.code];
  if (lane && recording && source) {
    e.preventDefault();
    if (!e.repeat && !held.has(lane)) held.set(lane, now());
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (source) stop();
    else play();
  } else if ((e.code === 'Delete' || e.code === 'Backspace') && selected !== null) {
    notes.splice(selected, 1);
    selected = null;
    revalidate();
  } else if (selected !== null) {
    const n = notes[selected];
    if (!n) return;
    if (/^Digit[1-4]$/.test(e.code)) n.lane = LANES[Number(e.code.slice(5)) - 1] ?? n.lane;
    else if (e.key === ',') n.timeMs = Math.max(0, n.timeMs - 10);
    else if (e.key === '.') n.timeMs += 10;
    else if (e.code === 'KeyH') {
      if (n.type === 'hold') {
        n.type = 'tap';
        delete n.durationMs;
      } else {
        n.type = 'hold';
        n.durationMs = 400;
      }
    } else if (e.key === '[' && n.type === 'hold')
      n.durationMs = Math.max(120, (n.durationMs ?? 0) - 50);
    else if (e.key === ']' && n.type === 'hold') n.durationMs = (n.durationMs ?? 0) + 50;
    else return;
    const keep = n;
    notes = sortNotes(notes);
    selected = notes.indexOf(keep);
    revalidate();
  }
});

window.addEventListener('keyup', (e) => {
  const lane = KEYS[e.code];
  const at = lane ? held.get(lane) : undefined;
  if (!lane || at === undefined) return;
  held.delete(lane);
  addNote(lane, at, (now() - at) / rate);
});

canvas.addEventListener('mousedown', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * canvas.width;
  const y = ((e.clientY - r.top) / r.height) * canvas.height;
  if (y < LANE_TOP) {
    seek(Math.max(0, xToMs(x)));
    return;
  }
  const offset = Number(els.offset.value) || 0;
  const lane = Math.floor((y - LANE_TOP) / (LANE_H + 4));
  const hit = notes.findIndex(
    (n) => LANES.indexOf(n.lane) === lane && Math.abs(msToX(n.timeMs + offset) - x) < 8,
  );
  selected = hit >= 0 ? hit : null;
  draw();
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (e.ctrlKey) pxPerMs = Math.min(1, Math.max(0.02, pxPerMs * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    else viewStart = Math.max(0, viewStart + e.deltaY / pxPerMs / 4);
  },
  { passive: false },
);

els.play.onclick = () => (source ? stop() : play());
els.record.onclick = () => {
  recording = !recording;
  els.record.classList.toggle('on', recording);
};
els.preview.onclick = () => {
  previewing = !previewing;
  els.preview.classList.toggle('on', previewing);
  if (source) seek(now());
};
els.speed.onchange = () => {
  const at = now();
  rate = Number(els.speed.value) || 1;
  seek(at);
};
els.offset.onchange = () => revalidate();
els.bpm.onchange = () => draw();
els.difficulty.onchange = () => void loadShippedBeatmap().then(revalidate);
els.validate.onclick = () => revalidate();
els.clear.onclick = () => {
  if (notes.length && !confirm('Apagar todas as notas?')) return;
  notes = [];
  selected = null;
  revalidate();
};
els.export.onclick = () => {
  if (!revalidate() && !confirm('O mapa tem problemas. Exportar mesmo assim?')) return;
  const text = serializeBeatmap(current());
  els.json.value = text;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = `${current().difficulty}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
els.import.onchange = async () => {
  const f = els.import.files?.[0];
  if (!f) return;
  try {
    importBeatmap(JSON.parse(await f.text()));
  } catch {
    els.issues.textContent = 'Não é um JSON válido.';
  }
};
els.file.onchange = async () => {
  const f = els.file.files?.[0];
  if (!f) return;
  const id = f.name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 64);
  await loadAudio(await f.arrayBuffer(), id);
};
els.track.onchange = async () => {
  const t = TRACKS.find((x) => x.id === els.track.value);
  if (!t) return;
  try {
    const r = await fetch(t.audio.url);
    if (!r.ok) throw new Error(String(r.status));
    await loadAudio(await r.arrayBuffer(), t.id, t.bpm);
  } catch {
    els.issues.textContent = `Não achei ${t.audio.url} (arquivos pessoais podem não estar aqui).`;
  }
};

for (const t of TRACKS) els.track.append(new Option(`${t.title} (${t.id})`, t.id));
els.track.prepend(new Option('—', '', true, true));
for (const d of DIFFICULTIES) els.difficulty.append(new Option(d, d));
els.difficulty.value = 'animado';
requestAnimationFrame(frame);
