import type {
  ButtonName,
  CookingStepResult,
  CookingTechniqueConfig,
  Direction,
  Equipment,
  Range01,
  TechniqueId,
  TechniqueOf,
} from './types';
import { HEAT_BANDS } from './types';

/**
 * Reusable cooking techniques. Each one is a small, pure state machine with the same
 * lifecycle, driven by semantic buttons (never keyboard keys):
 *
 *   create (initialize) → instructions/controls (display) → press/release (input)
 *   → update(dt) → complete (evaluate completion) → result() → dispose()
 *
 * The Phaser views (views.ts) only draw a technique's public state and play its events.
 * Timings are relaxed by default; `assist` (> 1) widens every window and range.
 */

export interface TechniqueContext {
  /** 1 = default (already generous); larger = wider windows ("Ajuda na cozinha: extra"). */
  assist: number;
  /** Display name of an ingredient or prepared item. */
  name: (id: string) => string;
  /** Random source (seedable in tests). */
  random: () => number;
}

export type TechniqueEventKind =
  | 'pick'
  | 'wrong'
  | 'enough'
  | 'cut'
  | 'perfect'
  | 'squeeze'
  | 'next_half'
  | 'stir'
  | 'shake'
  | 'pour'
  | 'sizzle'
  | 'too_hot'
  | 'too_cold'
  | 'flip'
  | 'mash'
  | 'place'
  | 'pass'
  | 'hint'
  | 'done';

export interface TechniqueEvent {
  kind: TechniqueEventKind;
  /** A short, gentle line to show (pt-BR). */
  message?: string;
}

export interface CookingTechnique {
  readonly id: TechniqueId;
  readonly config: CookingTechniqueConfig;
  /** What to do, in one line. */
  readonly instructions: string;
  /** Contextual controls ("< >: mover  A: cortar"). */
  readonly controls: string;
  readonly complete: boolean;
  /** 0–1, for the progress display. */
  readonly progress: number;
  press(button: ButtonName): void;
  release(button: ButtonName): void;
  /** `held` tells which buttons are down this frame. */
  update(dtMs: number, held: (button: ButtonName) => boolean): void;
  /** Events since the last call (sounds, feedback lines). */
  drain(): TechniqueEvent[];
  /** Only once complete. */
  result(stepId: string): CookingStepResult;
  dispose(): void;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const avg = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 1);

/** Friendly feedback by score. Never humiliating: the lowest is still kind. */
export function stepFeedback(score: number, technique?: TechniqueId): string {
  if (score >= 0.9) return technique === 'cut' ? 'Corte perfeito!' : 'Perfeito!';
  if (score >= 0.7) return 'Muito bem!';
  if (score >= 0.45) return 'Ficou bom!';
  return 'Do seu jeito, e está tudo bem.';
}

/** Widens a [min, max] range by the assistance (never beyond 0–1). */
export function widen(range: Range01, assist: number, amount = 0.05): [number, number] {
  const extra = Math.max(0, assist - 1) * amount;
  return [clamp01(range[0] - extra), clamp01(range[1] + extra)];
}

abstract class Technique<T extends TechniqueId> implements CookingTechnique {
  private events: TechniqueEvent[] = [];
  complete = false;
  abstract readonly instructions: string;
  abstract readonly controls: string;

  constructor(
    readonly config: TechniqueOf<T>,
    protected readonly ctx: TechniqueContext,
  ) {}

  get id(): T {
    return this.config.technique as T;
  }

  abstract get progress(): number;

  // Defaults: a technique only overrides the inputs it uses.
  press(button: ButtonName): void {
    void button;
  }
  release(button: ButtonName): void {
    void button;
  }
  update(dtMs: number, held: (button: ButtonName) => boolean): void {
    void dtMs;
    void held;
  }

  protected abstract evaluate(): Omit<CookingStepResult, 'stepId' | 'technique' | 'feedback'> & {
    feedback?: string;
  };

  protected emit(kind: TechniqueEventKind, message?: string): void {
    this.events.push(message ? { kind, message } : { kind });
  }

  protected finish(): void {
    if (this.complete) return;
    this.complete = true;
    this.emit('done');
  }

  drain(): TechniqueEvent[] {
    return this.events.splice(0);
  }

  result(stepId: string): CookingStepResult {
    if (!this.complete) throw new Error(`Step "${stepId}" is not complete`);
    const e = this.evaluate();
    const score = clamp01(e.score);
    return {
      ...e,
      score,
      stepId,
      technique: this.id,
      feedback: e.feedback ?? stepFeedback(score, this.id),
    };
  }

  dispose(): void {
    this.events = [];
  }
}

// --- 8.1 ingredient selection ---------------------------------------------------------------

export class SelectIngredients extends Technique<'select_ingredients'> {
  readonly options: string[];
  readonly columns = 5;
  cursor = 0;
  readonly picked = new Map<string, number>();
  mistakes = 0;
  /** Last option that got a gentle "no" (for a small shake). */
  rejected: string | null = null;

  constructor(config: TechniqueOf<'select_ingredients'>, ctx: TechniqueContext) {
    super(config, ctx);
    const ids = [...new Set([...config.pick.map((p) => p.id), ...config.decoys])];
    // Shuffle (Fisher–Yates) so the right ones are not always first.
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
    }
    this.options = ids;
  }

  get instructions(): string {
    return this.config.ordered ? 'Pegue os ingredientes na ordem.' : 'Pegue os ingredientes.';
  }

  get controls(): string {
    return 'Setas: escolher   A: pegar';
  }

  need(id: string): number {
    return this.config.pick.find((p) => p.id === id)?.count ?? (this.isTarget(id) ? 1 : 0);
  }

  isTarget(id: string): boolean {
    return this.config.pick.some((p) => p.id === id);
  }

  /** The next ingredient expected (ordered mode), or null. */
  get expected(): string | null {
    return this.config.pick.find((p) => (this.picked.get(p.id) ?? 0) < (p.count ?? 1))?.id ?? null;
  }

  get progress(): number {
    const total = this.config.pick.reduce((n, p) => n + (p.count ?? 1), 0);
    const got = this.config.pick.reduce(
      (n, p) => n + Math.min(this.picked.get(p.id) ?? 0, p.count ?? 1),
      0,
    );
    return total ? got / total : 1;
  }

  press(button: ButtonName): void {
    if (this.complete) return;
    const n = this.options.length;
    const cols = Math.min(this.columns, n);
    if (button === 'left') this.cursor = (this.cursor - 1 + n) % n;
    else if (button === 'right') this.cursor = (this.cursor + 1) % n;
    else if (button === 'up') this.cursor = (this.cursor - cols + n) % n;
    else if (button === 'down') this.cursor = (this.cursor + cols) % n;
    else if (button === 'a') this.pick(this.options[this.cursor] as string);
  }

  pick(id: string): void {
    this.rejected = null;
    if (!this.isTarget(id)) {
      this.mistakes += 1;
      this.rejected = id;
      this.emit('wrong', 'Esse não vai nesta receita.');
      return;
    }
    const have = this.picked.get(id) ?? 0;
    if (have >= this.need(id)) {
      this.emit('enough', 'Já temos o suficiente.');
      return;
    }
    const expected = this.expected;
    if (this.config.ordered && expected && expected !== id) {
      this.mistakes += 1;
      this.rejected = id;
      this.emit('wrong', `Ainda não: primeiro ${this.ctx.name(expected).toLowerCase()}.`);
      return;
    }
    this.picked.set(id, have + 1);
    this.emit('pick');
    if (this.progress >= 1) this.finish();
  }

  protected evaluate() {
    const selection = Math.max(0.5, 1 - 0.12 * this.mistakes);
    return { score: selection, selection, completion: 1 };
  }
}

// --- 8.2 cutting ----------------------------------------------------------------------------

export class Cut extends Technique<'cut'> {
  /** Knife position, 0–1 across the ingredient. */
  knife = 0;
  pass = 0;
  readonly passes: number;
  /** Guides of the current pass (0–1) and whether each is cut. */
  guides: number[] = [];
  cutAt: (number | null)[] = [];
  private readonly accuracies: number[] = [];
  private readonly widths: number[] = [];
  /** Board width in pixels the tolerance refers to. */
  static readonly WIDTH = 128;
  static readonly SPEED = 0.55;

  constructor(config: TechniqueOf<'cut'>, ctx: TechniqueContext) {
    super(config, ctx);
    this.passes = config.pattern === 'cubes' ? 2 : 1;
    this.startPass();
  }

  get instructions(): string {
    const how = {
      cubes: this.pass === 0 ? 'primeiro em tiras' : 'agora em cubos',
      slices: 'em fatias',
      pieces: 'em pedaços',
      fine: 'bem picadinho',
    }[this.config.pattern];
    return `Corte ${how}, seguindo as linhas.`;
  }

  get controls(): string {
    return '< >: mover a faca   A: cortar';
  }

  get tolerance(): number {
    return ((this.config.tolerance ?? 7) / Cut.WIDTH) * this.ctx.assist;
  }

  get progress(): number {
    const per = this.guides.length || 1;
    const done = this.cutAt.filter((c) => c !== null).length;
    return (this.pass * per + done) / (this.passes * per);
  }

  /** The uncut guide nearest the knife (the one to highlight). */
  get target(): number | null {
    let best: number | null = null;
    let dist = Infinity;
    this.guides.forEach((g, i) => {
      if (this.cutAt[i] !== null) return;
      const d = Math.abs(g - this.knife);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    return best;
  }

  private startPass(): void {
    const n = Math.max(1, Math.floor(this.config.cuts));
    this.guides = Array.from({ length: n }, (_, i) => (i + 1) / (n + 1));
    this.cutAt = this.guides.map(() => null);
    this.knife = 0;
  }

  update(dtMs: number, held: (button: ButtonName) => boolean): void {
    if (this.complete) return;
    const dir = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
    if (dir) this.knife = clamp01(this.knife + (dir * Cut.SPEED * dtMs) / 1000);
  }

  press(button: ButtonName): void {
    if (this.complete) return;
    if (button === 'a') this.cut();
  }

  /** Cuts at the knife. Every cut counts (never stuck): far from a guide, it is just less neat. */
  cut(): void {
    const i = this.target;
    if (i === null) return;
    const guide = this.guides[i] as number;
    const spacing = 1 / (this.guides.length + 1);
    const off = Math.max(0, Math.abs(guide - this.knife) - this.tolerance);
    const accuracy = clamp01(1 - off / (spacing * 0.75));
    this.accuracies.push(accuracy);
    this.cutAt[i] = this.knife;
    this.emit(
      accuracy >= 0.999 ? 'perfect' : 'cut',
      accuracy >= 0.999 ? 'Corte perfeito!' : undefined,
    );
    if (this.cutAt.every((c) => c !== null)) {
      const cuts = [0, ...(this.cutAt as number[]).sort((a, b) => a - b), 1];
      for (let k = 1; k < cuts.length; k++)
        this.widths.push((cuts[k] as number) - (cuts[k - 1] as number));
      this.pass += 1;
      if (this.pass >= this.passes) this.finish();
      else {
        this.startPass();
        this.emit('pass', 'Agora no outro sentido!');
      }
    }
  }

  protected evaluate() {
    const accuracy = avg(this.accuracies);
    const mean = avg(this.widths);
    const sd = Math.sqrt(avg(this.widths.map((w) => (w - mean) ** 2)));
    const consistency = clamp01(1 - (mean ? sd / mean : 0) * 1.5);
    return { score: 0.65 * accuracy + 0.35 * consistency, accuracy, consistency, completion: 1 };
  }
}

// --- 8.3 squeezing --------------------------------------------------------------------------

/** Hold A (or tap it) to squeeze lime halves into the bowl; release inside the target. */
export class Squeeze extends Technique<'squeeze'> {
  level = 0;
  half = 0;
  readonly halves: number;
  /** Juice left in the current half (0–1). */
  halfJuice = 1;
  private squeezing = false;
  private sinceSound = 0;
  static readonly RATE = 0.2; // level per second while held

  constructor(config: TechniqueOf<'squeeze'>, ctx: TechniqueContext) {
    super(config, ctx);
    this.halves = Math.max(1, config.fruits * 2);
  }

  get instructions(): string {
    return 'Esprema até o suco chegar na marca.';
  }

  get controls(): string {
    return 'Segure A: espremer   Solte na marca';
  }

  get target(): [number, number] {
    return widen((this.config as { target: Range01 }).target, this.ctx.assist);
  }

  /** How much juice all the halves hold together (a bit more than the target's top). */
  get capacity(): number {
    return Math.min(1, this.config.target[1] + 0.15);
  }

  get progress(): number {
    return clamp01(this.level / this.target[0]);
  }

  get inTarget(): boolean {
    const [lo, hi] = this.target;
    return this.level >= lo && this.level <= hi;
  }

  private add(amount: number): void {
    if (this.half >= this.halves) return;
    const perHalf = this.capacity / this.halves;
    const take = Math.min(amount, this.halfJuice * perHalf);
    this.level = clamp01(this.level + take);
    this.halfJuice -= take / perHalf;
    if (this.halfJuice <= 1e-6) {
      this.half += 1;
      this.halfJuice = this.half < this.halves ? 1 : 0;
      if (this.half < this.halves) this.emit('next_half');
    }
  }

  press(button: ButtonName): void {
    if (this.complete || button !== 'a') return;
    this.squeezing = true;
    this.add(0.02);
    this.emit('squeeze');
    this.sinceSound = 0;
  }

  release(button: ButtonName): void {
    if (this.complete || button !== 'a' || !this.squeezing) return;
    this.squeezing = false;
    if (this.level >= this.target[0]) this.finish();
    else this.emit('hint', 'Mais um pouquinho...');
  }

  update(dtMs: number, held: (button: ButtonName) => boolean): void {
    if (this.complete || !this.squeezing || !held('a')) return;
    this.add((Squeeze.RATE * dtMs) / 1000);
    this.sinceSound += dtMs;
    if (this.sinceSound > 450) {
      this.sinceSound = 0;
      this.emit('squeeze');
    }
    // Every half used up: the bowl holds what it holds.
    if (this.half >= this.halves) {
      this.squeezing = false;
      this.finish();
    }
  }

  protected evaluate() {
    return fillScore(this.level, this.target, 'Um pouquinho a mais de limão. Tudo bem!');
  }
}

function fillScore(level: number, [lo, hi]: [number, number], overLine: string) {
  const mid = (lo + hi) / 2;
  const half = Math.max(1e-6, (hi - lo) / 2);
  if (level >= lo && level <= hi) {
    const accuracy = 1 - (Math.abs(level - mid) / half) * 0.25;
    return { score: accuracy, accuracy, completion: 1 };
  }
  const accuracy =
    level > hi ? Math.max(0.4, 0.7 - (level - hi) * 3) : Math.max(0.4, 0.7 - (lo - level) * 3);
  return {
    score: accuracy,
    accuracy,
    completion: 1,
    ...(level > hi ? { feedback: overLine } : {}),
  };
}

// --- 8.4 mixing and stirring ----------------------------------------------------------------

export class Mix extends Technique<'mix'> {
  done = 0;
  misses = 0;
  private rhythmic = 0;
  private sinceLast = -1;

  get instructions(): string {
    return this.config.vessel === 'pot' ? 'Mexa a panela com calma.' : 'Misture tudo com cuidado.';
  }

  get controls(): string {
    return 'Setas: siga as setas';
  }

  get total(): number {
    return this.config.sequence.length * Math.max(1, this.config.turns);
  }

  get expected(): Direction {
    return this.config.sequence[this.done % this.config.sequence.length] as Direction;
  }

  get progress(): number {
    return this.done / this.total;
  }

  update(dtMs: number): void {
    if (this.sinceLast >= 0) this.sinceLast += dtMs;
  }

  press(button: ButtonName): void {
    if (this.complete) return;
    if (!['up', 'down', 'left', 'right'].includes(button)) return;
    if (button !== this.expected) {
      this.misses += 1;
      this.emit('wrong');
      return;
    }
    // A relaxed rhythm counts; rushing or long pauses never fail.
    if (this.sinceLast < 0 || (this.sinceLast >= 120 && this.sinceLast <= 1600 * this.ctx.assist)) {
      this.rhythmic += 1;
    }
    this.sinceLast = 0;
    this.done += 1;
    this.emit('stir');
    if (this.done >= this.total) this.finish();
  }

  protected evaluate() {
    const accuracy = this.done / (this.done + this.misses * 0.5);
    const timing = this.rhythmic / Math.max(1, this.done);
    return { score: 0.75 * accuracy + 0.25 * timing, accuracy, timing, completion: 1 };
  }
}

// --- 8.5 seasoning / pouring (hold and release in a range) -------------------------------------

abstract class Fill<T extends 'season' | 'pour'> extends Technique<T> {
  amount = 0;
  private filling = false;
  private sinceSound = 0;
  protected abstract readonly rate: number;
  protected abstract readonly sound: TechniqueEventKind;
  protected abstract readonly overLine: string;

  get controls(): string {
    return 'Segure A   Solte na marca';
  }

  get target(): [number, number] {
    return widen((this.config as { target: Range01 }).target, this.ctx.assist);
  }

  get progress(): number {
    return clamp01(this.amount / this.target[0]);
  }

  /** A word for the amount, so feedback never relies on colour alone. */
  get amountLabel(): string {
    const [lo, hi] = this.target;
    return this.amount < lo ? 'pouco' : this.amount <= hi ? 'no ponto' : 'bastante';
  }

  press(button: ButtonName): void {
    if (this.complete || button !== 'a') return;
    this.filling = true;
    this.sinceSound = 0;
    this.emit(this.sound);
  }

  release(button: ButtonName): void {
    if (this.complete || button !== 'a' || !this.filling) return;
    this.filling = false;
    if (this.amount >= this.target[0]) this.finish();
    else this.emit('hint', 'Mais um pouquinho...');
  }

  update(dtMs: number, held: (button: ButtonName) => boolean): void {
    if (this.complete || !this.filling || !held('a')) return;
    this.amount = clamp01(this.amount + (this.rate * dtMs) / 1000);
    this.sinceSound += dtMs;
    if (this.sinceSound > 380) {
      this.sinceSound = 0;
      this.emit(this.sound);
    }
    if (this.amount >= 1) {
      this.filling = false;
      this.finish();
    }
  }

  protected evaluate() {
    return fillScore(this.amount, this.target, this.overLine);
  }
}

export class Season extends Fill<'season'> {
  protected readonly rate = 0.28;
  protected readonly sound = 'shake' as const;
  protected readonly overLine = 'Bem temperado! Talvez um pouquinho demais.';
  get instructions(): string {
    return `Tempere com ${this.ctx.name(this.config.ingredient).toLowerCase()}.`;
  }
}

export class Pour extends Fill<'pour'> {
  protected readonly rate = 0.3;
  protected readonly sound = 'pour' as const;
  protected readonly overLine = 'Copo bem cheio! Cuidado para não derramar.';
  get instructions(): string {
    return 'Despeje até a marca.';
  }
}

// --- 8.6 heat management --------------------------------------------------------------------

export const KNOB_HEAT = [0, 0.3, 0.55, 0.78, 0.98] as const;
export const KNOB_NAMES = ['desligado', 'baixo', 'médio', 'alto', 'máximo'] as const;

export class HeatControl extends Technique<'heat_control'> {
  knob = 0;
  temperature = 0.1;
  cooked = 0;
  burnt = 0;
  private reached = false;
  private inBand = 0;
  private counted = 0;
  private hotFor = 0;
  private coldFor = 0;

  get instructions(): string {
    return this.config.ingredients.length
      ? `Cozinhe em fogo ${({ low: 'baixo', medium: 'médio', high: 'alto' } as const)[this.config.target]}.`
      : this.config.vessel === 'pot'
        ? 'Ferva a água.'
        : 'Aqueça a frigideira.';
  }

  get controls(): string {
    return 'Cima/baixo: fogo   fique na faixa';
  }

  get band(): [number, number] {
    return widen(HEAT_BANDS[this.config.target], this.ctx.assist, 0.04);
  }

  get status(): 'cold' | 'ok' | 'hot' {
    const [lo, hi] = this.band;
    return this.temperature < lo ? 'cold' : this.temperature > hi ? 'hot' : 'ok';
  }

  get progress(): number {
    return this.cooked;
  }

  press(button: ButtonName): void {
    if (this.complete) return;
    if (button === 'up' || button === 'right')
      this.knob = Math.min(KNOB_HEAT.length - 1, this.knob + 1);
    else if (button === 'down' || button === 'left') this.knob = Math.max(0, this.knob - 1);
    else return;
    this.emit('hint', `Fogo ${KNOB_NAMES[this.knob]}`);
  }

  update(dtMs: number): void {
    if (this.complete) return;
    const goal = KNOB_HEAT[this.knob] ?? 0;
    // The pan follows the knob gradually (no instant jumps).
    this.temperature += (goal - this.temperature) * Math.min(1, (dtMs / 1000) * 0.9);
    const [lo, hi] = this.band;
    const rate = dtMs / (Math.max(1, this.config.seconds) * 1000);
    const status = this.status;
    if (status === 'ok') {
      if (!this.reached) this.emit('sizzle');
      this.reached = true;
      this.cooked += rate;
      this.hotFor = this.coldFor = 0;
    } else if (status === 'cold') {
      this.cooked += rate * 0.35 * clamp01(this.temperature / lo);
      if (this.reached) {
        this.coldFor += dtMs;
        if (this.coldFor > 3000) {
          this.coldFor = -6000;
          this.emit('too_cold', 'O fogo está baixo... aumente um pouco.');
        }
      }
    } else {
      this.reached = true;
      this.cooked += rate;
      this.burnt += (dtMs / 1000) * 0.25 * Math.min(2, (this.temperature - hi) / 0.1);
      this.hotFor += dtMs;
      if (this.hotFor > 600) {
        this.hotFor = -5000;
        this.emit('too_hot', 'Está esquentando demais! Abaixe o fogo.');
      }
    }
    if (this.reached) {
      this.counted += dtMs;
      if (status === 'ok') this.inBand += dtMs;
    }
    this.cooked = clamp01(this.cooked);
    if (this.cooked >= 1) this.finish();
  }

  protected evaluate() {
    const temperature = this.counted ? this.inBand / this.counted : 1;
    const score = 0.75 * temperature + 0.25 * (1 - Math.min(1, this.burnt));
    return { score, temperature, completion: 1 };
  }
}

// --- 8.7 sequential ingredient addition --------------------------------------------------------

export class AddIngredients extends Technique<'add_ingredients'> {
  cursor = 0;
  readonly added: string[] = [];
  mistakes = 0;

  get instructions(): string {
    return this.config.hint ?? 'Adicione os ingredientes na ordem certa.';
  }

  get controls(): string {
    return '< >: escolher   A: adicionar';
  }

  get progress(): number {
    return this.added.length / Math.max(1, this.config.ingredients.length);
  }

  /** True if adding `id` now keeps a valid order. */
  allows(id: string): boolean {
    if (this.added.includes(id) || !this.config.ingredients.includes(id)) return false;
    if (this.config.orders.length === 0) return true;
    const next = [...this.added, id];
    return this.config.orders.some((o) => next.every((x, i) => o[i] === x));
  }

  /** The ingredient the first still-valid order expects next (for hints). */
  get suggestion(): string | null {
    const order = this.config.orders.find((o) => this.added.every((x, i) => o[i] === x));
    return order?.[this.added.length] ?? null;
  }

  press(button: ButtonName): void {
    if (this.complete) return;
    const n = this.config.ingredients.length;
    if (button === 'left' || button === 'up') this.cursor = (this.cursor - 1 + n) % n;
    else if (button === 'right' || button === 'down') this.cursor = (this.cursor + 1) % n;
    else if (button === 'a') this.add(this.config.ingredients[this.cursor] as string);
  }

  add(id: string): void {
    if (this.added.includes(id)) {
      this.emit('enough', 'Esse já está na panela.');
      return;
    }
    if (!this.allows(id)) {
      this.mistakes += 1;
      const s = this.suggestion;
      this.emit(
        'wrong',
        s ? `Hmm, o chef colocaria ${this.ctx.name(s).toLowerCase()} antes.` : undefined,
      );
      return;
    }
    this.added.push(id);
    this.emit('place');
    if (this.added.length >= this.config.ingredients.length) this.finish();
  }

  protected evaluate() {
    const selection = Math.max(0.5, 1 - 0.15 * this.mistakes);
    return { score: selection, selection, completion: 1 };
  }
}

// --- 8.8 flipping and grilling ---------------------------------------------------------------

export class Flip extends Technique<'flip'> {
  /** 0–1 how done the down side is; the window is where to flip. */
  doneness = 0;
  flips = 0;
  private readonly scores: number[] = [];
  static readonly SIDE_MS = 2600;

  get instructions(): string {
    return 'Vire quando a marca estiver na faixa dourada.';
  }

  get controls(): string {
    return 'A: virar';
  }

  get total(): number {
    return Math.max(1, this.config.sides) * Math.max(1, this.config.rounds);
  }

  get window(): [number, number] {
    return widen([0.6, 0.85], this.ctx.assist, 0.06);
  }

  get progress(): number {
    return this.flips / this.total;
  }

  update(dtMs: number): void {
    if (this.complete) return;
    this.doneness += dtMs / Flip.SIDE_MS;
    if (this.doneness >= 1.3) this.flip(0.35, 'Virou na hora certa... quase!');
  }

  press(button: ButtonName): void {
    if (this.complete || button !== 'a') return;
    const [lo, hi] = this.window;
    if (this.doneness < 0.3) {
      this.emit('hint', 'Ainda não, espere dourar.');
      return;
    }
    const d = this.doneness;
    this.flip(d >= lo && d <= hi ? 1 : d < lo ? 0.6 : d <= 1 ? 0.75 : 0.5);
  }

  private flip(score: number, message?: string): void {
    this.scores.push(score);
    this.flips += 1;
    this.doneness = 0;
    this.emit(score >= 1 ? 'perfect' : 'flip', message ?? (score >= 1 ? 'No ponto!' : undefined));
    if (score >= 1) this.emit('flip');
    if (this.flips >= this.total) this.finish();
  }

  protected evaluate() {
    const timing = avg(this.scores);
    return { score: timing, timing, completion: 1 };
  }
}

// --- 8.9 mashing ----------------------------------------------------------------------------

export class Mash extends Technique<'mash'> {
  pressed = 0;
  private holding = false;
  private sinceAuto = 0;
  static readonly AUTO_MS = 320;

  get instructions(): string {
    return 'Amasse até ficar um purê lisinho.';
  }

  get controls(): string {
    return 'A (ou segure A): amassar';
  }

  get progress(): number {
    return clamp01(this.pressed / Math.max(1, this.config.presses));
  }

  /** 0–3: the texture's sprite stage. */
  get stage(): number {
    return Math.min(3, Math.floor(this.progress * 4));
  }

  private mash(): void {
    this.pressed += 1;
    this.emit('mash');
    if (this.progress >= 1) this.finish();
  }

  press(button: ButtonName): void {
    if (this.complete || button !== 'a') return;
    this.holding = true;
    this.sinceAuto = 0;
    this.mash();
  }

  release(button: ButtonName): void {
    if (button === 'a') this.holding = false;
  }

  /** Holding A keeps mashing at a comfortable pace (no button mashing needed). */
  update(dtMs: number, held: (button: ButtonName) => boolean): void {
    if (this.complete || !this.holding || !held('a')) return;
    this.sinceAuto += dtMs;
    if (this.sinceAuto >= Mash.AUTO_MS) {
      this.sinceAuto = 0;
      this.mash();
    }
  }

  protected evaluate() {
    return { score: 1, consistency: 1, completion: 1 };
  }
}

// --- 8.10 assembly (layers) -------------------------------------------------------------------

export class Assemble extends Technique<'assemble'> {
  readonly shelf: string[];
  cursor = 0;
  readonly placed: { id: string; x: number }[] = [];
  /** A slow marker sliding over the mould: drop the layer when it is centred. */
  marker = 0;
  private dir = 1;
  mistakes = 0;
  static readonly SPEED = 0.45;

  constructor(config: TechniqueOf<'assemble'>, ctx: TechniqueContext) {
    super(config, ctx);
    this.shelf = [...config.layers].sort(() => ctx.random() - 0.5);
  }

  get instructions(): string {
    return 'Monte as camadas, uma de cada vez.';
  }

  get controls(): string {
    return '< >: escolher   A: colocar no centro';
  }

  get next(): string | null {
    return this.config.layers[this.placed.length] ?? null;
  }

  get progress(): number {
    return this.placed.length / Math.max(1, this.config.layers.length);
  }

  update(dtMs: number): void {
    if (this.complete) return;
    this.marker += (this.dir * Assemble.SPEED * dtMs) / 1000;
    if (this.marker >= 1) {
      this.marker = 1;
      this.dir = -1;
    } else if (this.marker <= 0) {
      this.marker = 0;
      this.dir = 1;
    }
  }

  press(button: ButtonName): void {
    if (this.complete) return;
    const n = this.shelf.length;
    if (button === 'left' || button === 'up') this.cursor = (this.cursor - 1 + n) % n;
    else if (button === 'right' || button === 'down') this.cursor = (this.cursor + 1) % n;
    else if (button === 'a') this.place(this.shelf[this.cursor] as string);
  }

  place(id: string): void {
    if (this.placed.some((p) => p.id === id)) {
      this.emit('enough', 'Essa camada já está no prato.');
      return;
    }
    if (id !== this.next) {
      this.mistakes += 1;
      this.emit(
        'wrong',
        this.next ? `Primeiro vai ${this.ctx.name(this.next).toLowerCase()}.` : undefined,
      );
      return;
    }
    this.placed.push({ id, x: this.marker });
    this.emit('place');
    if (this.placed.length >= this.config.layers.length) this.finish();
  }

  protected evaluate() {
    const tol = 0.12 * this.ctx.assist;
    const accuracy = avg(
      this.placed.map((p) => {
        const off = Math.abs(p.x - 0.5);
        return off <= tol ? 1 : Math.max(0.4, 1 - (off - tol) * 1.6);
      }),
    );
    const selection = Math.max(0.5, 1 - 0.12 * this.mistakes);
    return { score: 0.75 * accuracy + 0.25 * selection, accuracy, selection, completion: 1 };
  }
}

// --- 8.10 plating (free placement) --------------------------------------------------------------

export const DONE_ITEM = '__done__';

export class Plate extends Technique<'plate'> {
  /** Tray: components, then "Pronto". */
  cursor = 0;
  holding: string | null = null;
  /** Where the held item is on the plate (0–1, inside the ellipse). */
  x = 0.5;
  y = 0.5;
  readonly placed: { id: string; x: number; y: number }[] = [];
  static readonly SPEED = 0.6;

  get tray(): string[] {
    const items = [...this.config.main, ...this.config.extras].filter(
      (id) => !this.placed.some((p) => p.id === id),
    );
    return this.mainPlaced ? [...items, DONE_ITEM] : items;
  }

  get mainPlaced(): boolean {
    return this.config.main.every((id) => this.placed.some((p) => p.id === id));
  }

  get instructions(): string {
    return this.holding
      ? 'Escolha um lugar bonito no prato.'
      : this.mainPlaced
        ? 'Decore como quiser, ou escolha "Pronto".'
        : 'Monte o prato do seu jeito.';
  }

  get controls(): string {
    return this.holding ? 'Setas: mover   A: colocar   B: devolver' : '< >: escolher   A: pegar';
  }

  get progress(): number {
    const want = this.config.main.length + this.config.extras.length;
    return this.placed.length / Math.max(1, want);
  }

  update(dtMs: number, held: (button: ButtonName) => boolean): void {
    if (this.complete || !this.holding) return;
    const dx = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
    const dy = (held('down') ? 1 : 0) - (held('up') ? 1 : 0);
    if (!dx && !dy) return;
    let x = this.x + (dx * Plate.SPEED * dtMs) / 1000;
    let y = this.y + (dy * Plate.SPEED * dtMs) / 1000;
    // Keep it on the plate (an ellipse in 0–1 space, radius 0.42).
    const ox = x - 0.5;
    const oy = y - 0.5;
    const r = Math.hypot(ox, oy);
    if (r > 0.42) {
      x = 0.5 + (ox / r) * 0.42;
      y = 0.5 + (oy / r) * 0.42;
    }
    this.x = x;
    this.y = y;
  }

  press(button: ButtonName): void {
    if (this.complete) return;
    if (this.holding) {
      if (button === 'a') {
        this.placed.push({ id: this.holding, x: this.x, y: this.y });
        this.holding = null;
        this.cursor = 0;
        this.emit('place');
      } else if (button === 'b') {
        this.holding = null;
      }
      return;
    }
    const tray = this.tray;
    const n = tray.length;
    if (button === 'left' || button === 'up') this.cursor = (this.cursor - 1 + n) % n;
    else if (button === 'right' || button === 'down') this.cursor = (this.cursor + 1) % n;
    else if (button === 'a') {
      const item = tray[this.cursor];
      if (item === DONE_ITEM) this.finish();
      else if (item) {
        this.holding = item;
        this.emit('pick');
      }
    }
    if (this.tray.length === 0) this.finish();
  }

  protected evaluate() {
    const extras = this.config.extras.length
      ? this.placed.filter((p) => this.config.extras.includes(p.id)).length /
        this.config.extras.length
      : 1;
    let spread = 1;
    this.placed.forEach((a, i) => {
      for (const b of this.placed.slice(i + 1)) {
        if (Math.hypot(a.x - b.x, a.y - b.y) < 0.08) spread = 0.6;
      }
    });
    const score = 0.7 + 0.2 * extras + 0.1 * spread;
    return { score, completion: 1, accuracy: spread };
  }
}

// --- registry ---------------------------------------------------------------------------------

type Factory = (config: CookingTechniqueConfig, ctx: TechniqueContext) => CookingTechnique;

function factory<T extends TechniqueId>(
  make: (config: TechniqueOf<T>, ctx: TechniqueContext) => CookingTechnique,
): Factory {
  return (config, ctx) => make(config as TechniqueOf<T>, ctx);
}

export interface TechniqueInfo {
  /** Name in the recipe book ("Cortar"). */
  name: string;
  /** What the chef explains the first time (shown once, then from the pause menu). */
  intro: string;
  create: Factory;
}

/** Every technique, by id. A recipe only references ids and gives each its own config. */
export const TECHNIQUES: Readonly<Record<TechniqueId, TechniqueInfo>> = {
  select_ingredients: {
    name: 'Escolher ingredientes',
    intro: 'Escolha os ingredientes certos na bancada. Os outros ficam guardados.',
    create: factory<'select_ingredients'>((c, x) => new SelectIngredients(c, x)),
  },
  cut: {
    name: 'Cortar',
    intro: 'Mova a faca até a linha e corte. Quanto mais perto da linha, mais bonito.',
    create: factory<'cut'>((c, x) => new Cut(c, x)),
  },
  squeeze: {
    name: 'Espremer',
    intro: 'Segure A para espremer e solte quando o suco chegar na marca.',
    create: factory<'squeeze'>((c, x) => new Squeeze(c, x)),
  },
  mix: {
    name: 'Misturar',
    intro: 'Siga as setas para mexer, sem pressa.',
    create: factory<'mix'>((c, x) => new Mix(c, x)),
  },
  season: {
    name: 'Temperar',
    intro: 'Segure A para temperar e solte na faixa certa.',
    create: factory<'season'>((c, x) => new Season(c, x)),
  },
  heat_control: {
    name: 'Controlar o fogo',
    intro: 'Suba ou desça o fogo para manter a temperatura dentro da faixa.',
    create: factory<'heat_control'>((c, x) => new HeatControl(c, x)),
  },
  add_ingredients: {
    name: 'Adicionar em ordem',
    intro: 'Cada ingrediente tem a sua vez na panela.',
    create: factory<'add_ingredients'>((c, x) => new AddIngredients(c, x)),
  },
  flip: {
    name: 'Grelhar e virar',
    intro: 'Vire quando a marca chegar na faixa dourada.',
    create: factory<'flip'>((c, x) => new Flip(c, x)),
  },
  mash: {
    name: 'Amassar',
    intro: 'Aperte ou segure A para amassar.',
    create: factory<'mash'>((c, x) => new Mash(c, x)),
  },
  assemble: {
    name: 'Montar camadas',
    intro: 'Escolha a próxima camada e solte quando a marca estiver no centro.',
    create: factory<'assemble'>((c, x) => new Assemble(c, x)),
  },
  plate: {
    name: 'Empratar',
    intro: 'Pegue cada parte e coloque no prato do seu jeito.',
    create: factory<'plate'>((c, x) => new Plate(c, x)),
  },
  pour: {
    name: 'Despejar',
    intro: 'Segure A para despejar e solte na marca.',
    create: factory<'pour'>((c, x) => new Pour(c, x)),
  },
};

export function createTechnique(
  config: CookingTechniqueConfig,
  ctx: TechniqueContext,
): CookingTechnique {
  return TECHNIQUES[config.technique].create(config, ctx);
}

/** The equipment a step needs (a kitchen without it cannot prepare the recipe). */
export function equipmentFor(config: CookingTechniqueConfig): Equipment | null {
  switch (config.technique) {
    case 'select_ingredients':
      return null;
    case 'cut':
      return 'board';
    case 'squeeze':
    case 'season':
    case 'mash':
      return 'bowl';
    case 'mix':
      return config.vessel === 'pot' ? 'pot' : 'bowl';
    case 'heat_control':
      return 'stove';
    case 'add_ingredients':
      return config.vessel === 'bowl' ? 'bowl' : 'stove';
    case 'flip':
      return 'grill';
    case 'pour':
      return 'pot';
    case 'assemble':
    case 'plate':
      return 'plate';
  }
}

/** Ingredient / item ids a config refers to (for validation). */
export function idsIn(config: CookingTechniqueConfig): string[] {
  switch (config.technique) {
    case 'select_ingredients':
      return [...config.pick.map((p) => p.id), ...config.decoys];
    case 'cut':
    case 'squeeze':
    case 'season':
    case 'flip':
      return [config.ingredient];
    case 'mash':
      return [config.ingredient, config.result];
    case 'mix':
      return [...config.ingredients, config.result];
    case 'heat_control':
      return [...config.ingredients, ...(config.cooked ? [config.cooked] : [])];
    case 'add_ingredients':
      return [...config.ingredients, ...config.orders.flat()];
    case 'assemble':
      return [...config.layers];
    case 'plate':
      return [...config.main, ...config.extras];
    case 'pour':
      return [config.liquid];
  }
}
