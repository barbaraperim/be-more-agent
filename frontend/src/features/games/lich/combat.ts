import {
  ARENA,
  ATTACKS,
  LICH,
  LIMITS,
  PHASE_ONE_PATTERN,
  PLAYER,
  type AttackDefinition,
  type CombatTuning,
} from './content';

/**
 * The Lich fight, Phase I ("O Guerreiro Contra a Morte"): pure simulation, no Phaser. The
 * scene feeds it the buttons every frame and draws what it holds. Nothing here is saved:
 * projectiles, books and timers live only while the fight runs (checkpoints are per phase,
 * see encounter.ts).
 *
 * Fixed-size pools (projectiles, books, marks) keep the Raspberry Pi steady at 30 FPS.
 */

export interface Vec {
  x: number;
  y: number;
}
export type Facing = 'up' | 'down' | 'left' | 'right';

export const FACING_VECTORS: Readonly<Record<Facing, Vec>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export interface FightInput {
  /** Held directions, as a vector (-1..1 each axis). */
  move: Vec;
  /** Pressed this frame. */
  attack: boolean;
  dodge: boolean;
}

export type FightEvent =
  | 'swing'
  | 'hit'
  | 'deflect'
  | 'hurt'
  | 'dodge'
  | 'telegraph'
  | 'volley'
  | 'wave'
  | 'books'
  | 'gaze_hit'
  | 'command'
  | 'window'
  | 'book_down'
  | 'player_down'
  | 'phase_end';

export interface PlayerState {
  x: number;
  y: number;
  facing: Facing;
  moving: boolean;
  halves: number;
  /** Ms into the current swing, or -1. */
  swingMs: number;
  swingLanded: boolean;
  /** Ms into the current dodge, or -1. */
  dodgeMs: number;
  dodgeDir: Vec;
  dodgeCooldownMs: number;
  /** Invulnerability after a hit (ms left). */
  hurtMs: number;
}

export interface Projectile {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

export interface Book {
  active: boolean;
  x: number;
  y: number;
  ageMs: number;
  lifeMs: number;
  speed: number;
}

/** A marked circle: harmless while warning, then it hits (Olhar do Vazio). */
export interface Mark {
  active: boolean;
  x: number;
  y: number;
  r: number;
  /** Ms of warning left; then `activeMs` of damage. */
  warnMs: number;
  activeMs: number;
}

export interface Wave {
  active: boolean;
  radius: number;
  speed: number;
  thickness: number;
  /** Centre angles of the safe gaps (radians) and their width. */
  gaps: number[];
  gapWidth: number;
}

/** Comando: Caia — everything is hit except the safe circles. */
export interface Command {
  active: boolean;
  safe: Vec[];
  safeRadius: number;
  warnMs: number;
  activeMs: number;
  shout: string;
}

export type LichMode = 'idle' | 'telegraph' | 'attack' | 'window';

export interface LichState {
  x: number;
  y: number;
  hp: number;
  mode: LichMode;
  /** Ms left in the current mode (idle, telegraph, window). */
  timerMs: number;
  attack: AttackDefinition | null;
  patternIndex: number;
  hitCooldownMs: number;
  /** Attack bookkeeping (volleys fired, gaze rounds done...). */
  step: number;
  stepTimerMs: number;
}

export interface FightState {
  tuning: CombatTuning;
  player: PlayerState;
  lich: LichState;
  projectiles: Projectile[];
  books: Book[];
  marks: Mark[];
  wave: Wave;
  command: Command;
  /** 'defeat' (Luís fell) or 'phase_end' (the Lich lost half his health). */
  over: 'defeat' | 'phase_end' | null;
  /** Health at which Phase I ends. */
  phaseEndHp: number;
  timeMs: number;
}

export type Rng = () => number;

export function attackById(id: string): AttackDefinition | undefined {
  return ATTACKS.find((a) => a.id === id);
}

export function createFight(tuning: CombatTuning, lichHp: number = LICH.maxHp): FightState {
  return {
    tuning,
    player: {
      ...ARENA.playerStart,
      facing: 'up',
      moving: false,
      halves: tuning.maxHalves,
      swingMs: -1,
      swingLanded: false,
      dodgeMs: -1,
      dodgeDir: { x: 0, y: -1 },
      dodgeCooldownMs: 0,
      hurtMs: 0,
    },
    lich: {
      ...ARENA.lichHome,
      hp: lichHp,
      mode: 'idle',
      timerMs: 1600,
      attack: null,
      patternIndex: 0,
      hitCooldownMs: 0,
      step: 0,
      stepTimerMs: 0,
    },
    projectiles: Array.from({ length: LIMITS.projectiles }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      r: 3,
    })),
    books: Array.from({ length: LIMITS.books }, () => ({
      active: false,
      x: 0,
      y: 0,
      ageMs: 0,
      lifeMs: 0,
      speed: 0,
    })),
    marks: Array.from({ length: LIMITS.zones }, () => ({
      active: false,
      x: 0,
      y: 0,
      r: 0,
      warnMs: 0,
      activeMs: 0,
    })),
    wave: { active: false, radius: 0, speed: 0, thickness: 0, gaps: [], gapWidth: 0 },
    command: { active: false, safe: [], safeRadius: 0, warnMs: 0, activeMs: 0, shout: '' },
    over: null,
    phaseEndHp: Math.ceil(LICH.maxHp * LICH.phaseOneEndsAt),
    timeMs: 0,
  };
}

// --- geometry ------------------------------------------------------------------------------

/** Keeps a point on the arena floor (an ellipse), with a margin. */
export function clampToArena(p: Vec, margin: number = PLAYER.radius): Vec {
  const rx = ARENA.rx - margin;
  const ry = ARENA.ry - margin;
  const dx = p.x - ARENA.center.x;
  const dy = p.y - ARENA.center.y;
  const k = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (k <= 1) return p;
  const s = 1 / Math.sqrt(k);
  return { x: ARENA.center.x + dx * s, y: ARENA.center.y + dy * s };
}

/** A random point on the floor (for marks and safe spots). */
export function randomFloorPoint(rng: Rng, margin = 20): Vec {
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(rng());
  return {
    x: ARENA.center.x + Math.cos(a) * r * (ARENA.rx - margin),
    y: ARENA.center.y + Math.sin(a) * r * (ARENA.ry - margin),
  };
}

const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}

/** The sword's hit circle for the current facing. */
export function swordPoint(p: PlayerState): Vec {
  const v = FACING_VECTORS[p.facing];
  return { x: p.x + v.x * PLAYER.swingReach, y: p.y - 6 + v.y * PLAYER.swingReach };
}

export function isInvulnerable(p: PlayerState): boolean {
  return p.dodgeMs >= 0 || p.hurtMs > 0;
}

export function isSwingActive(p: PlayerState): boolean {
  return p.swingMs >= PLAYER.swingActive[0] && p.swingMs <= PLAYER.swingActive[1];
}

// --- the step ------------------------------------------------------------------------------

/** Advances the fight by `dtMs`. Returns what happened (sounds, feedback). */
export function stepFight(s: FightState, input: FightInput, dtMs: number, rng: Rng): FightEvent[] {
  const events: FightEvent[] = [];
  if (s.over) return events;
  const dt = Math.min(dtMs, 50); // a hiccup never teleports anything through Luís
  s.timeMs += dt;
  stepPlayer(s, input, dt, events);
  stepLich(s, dt, rng, events);
  stepHazards(s, dt, events);
  if (s.lich.hp <= s.phaseEndHp && !s.over) {
    s.over = 'phase_end';
    clearHazards(s);
    events.push('phase_end');
  }
  return events;
}

function stepPlayer(s: FightState, input: FightInput, dt: number, events: FightEvent[]): void {
  const p = s.player;
  const sec = dt / 1000;
  p.hurtMs = Math.max(0, p.hurtMs - dt);
  p.dodgeCooldownMs = Math.max(0, p.dodgeCooldownMs - dt);
  const len = Math.hypot(input.move.x, input.move.y);
  const move = len > 0 ? { x: input.move.x / len, y: input.move.y / len } : { x: 0, y: 0 };

  if (input.dodge && p.dodgeMs < 0 && p.dodgeCooldownMs <= 0 && p.swingMs < 0) {
    p.dodgeMs = 0;
    p.dodgeDir = len > 0 ? move : FACING_VECTORS[p.facing];
    p.dodgeCooldownMs = PLAYER.dodgeMs + PLAYER.dodgeCooldownMs;
    events.push('dodge');
  }
  if (input.attack && p.swingMs < 0 && p.dodgeMs < 0) {
    p.swingMs = 0;
    p.swingLanded = false;
    events.push('swing');
  }

  let next: Vec = { x: p.x, y: p.y };
  if (p.dodgeMs >= 0) {
    next = {
      x: p.x + p.dodgeDir.x * PLAYER.dodgeSpeed * sec,
      y: p.y + p.dodgeDir.y * PLAYER.dodgeSpeed * sec,
    };
    p.dodgeMs += dt;
    if (p.dodgeMs >= PLAYER.dodgeMs) p.dodgeMs = -1;
  } else if (p.swingMs < 0 && len > 0) {
    next = { x: p.x + move.x * PLAYER.speed * sec, y: p.y + move.y * PLAYER.speed * sec };
  }
  p.moving = p.swingMs < 0 && p.dodgeMs < 0 && len > 0;
  if (p.swingMs < 0 && len > 0) {
    p.facing =
      Math.abs(move.x) > Math.abs(move.y)
        ? move.x < 0
          ? 'left'
          : 'right'
        : move.y < 0
          ? 'up'
          : 'down';
  }
  // The Lich's body is solid: Luís slides around it.
  const l = s.lich;
  const minD = LICH.radius + PLAYER.radius;
  const d = dist(next, l);
  if (d < minD) {
    const k = d > 0.01 ? minD / d : 1;
    next = { x: l.x + (next.x - l.x) * k, y: l.y + (next.y - l.y) * k + (d > 0.01 ? 0 : minD) };
  }
  const clamped = clampToArena(next);
  p.x = clamped.x;
  p.y = clamped.y;

  if (p.swingMs >= 0) {
    if (isSwingActive(p)) swingHits(s, events);
    p.swingMs += dt;
    if (p.swingMs >= PLAYER.swingMs) p.swingMs = -1;
  }
}

function swingHits(s: FightState, events: FightEvent[]): void {
  const p = s.player;
  const tip = swordPoint(p);
  for (const b of s.books) {
    if (b.active && dist(tip, b) <= PLAYER.swingRadius + 5) {
      b.active = false;
      events.push('book_down');
    }
  }
  const l = s.lich;
  if (p.swingLanded || dist(tip, l) > PLAYER.swingRadius + LICH.radius) return;
  p.swingLanded = true;
  if (l.mode === 'window' && l.hitCooldownMs <= 0) {
    l.hp = Math.max(0, l.hp - LICH.swordDamage);
    l.hitCooldownMs = LICH.hitCooldownMs;
    events.push('hit');
  } else if (l.mode !== 'window') {
    events.push('deflect');
  }
}

function hurtPlayer(s: FightState, events: FightEvent[]): void {
  const p = s.player;
  if (isInvulnerable(p) || p.halves <= 0) return;
  p.halves = Math.max(0, p.halves - s.tuning.damageHalves);
  p.hurtMs = PLAYER.hurtMs;
  events.push('hurt');
  if (p.halves <= 0) {
    s.over = 'defeat';
    clearHazards(s);
    events.push('player_down');
  }
}

export function clearHazards(s: FightState): void {
  s.projectiles.forEach((x) => (x.active = false));
  s.books.forEach((x) => (x.active = false));
  s.marks.forEach((x) => (x.active = false));
  s.wave.active = false;
  s.command.active = false;
}

// --- the Lich -------------------------------------------------------------------------------

function stepLich(s: FightState, dt: number, rng: Rng, events: FightEvent[]): void {
  const l = s.lich;
  l.hitCooldownMs = Math.max(0, l.hitCooldownMs - dt);
  // Float towards where he should be (lower while vulnerable), with a slow sway.
  const target = l.mode === 'window' ? ARENA.lichVulnerable : ARENA.lichHome;
  const sway = l.mode === 'window' ? 0 : Math.sin(s.timeMs / 700) * 10;
  const k = Math.min(1, dt / 220);
  l.x += (target.x + sway - l.x) * k;
  l.y += (target.y - l.y) * k;

  if (l.mode === 'idle' || l.mode === 'window') {
    l.timerMs -= dt;
    if (l.timerMs > 0) return;
    if (l.mode === 'window') {
      l.mode = 'idle';
      l.timerMs = LICH.idleMs;
      return;
    }
    const id = PHASE_ONE_PATTERN[l.patternIndex % PHASE_ONE_PATTERN.length] ?? 'chamas';
    l.patternIndex += 1;
    const attack = attackById(id);
    if (!attack) return;
    l.attack = attack;
    l.mode = 'telegraph';
    l.timerMs = attack.telegraphMs * s.tuning.telegraphScale;
    l.step = 0;
    l.stepTimerMs = 0;
    prepare(s, attack, rng);
    events.push('telegraph');
    return;
  }

  const a = l.attack;
  if (!a) {
    l.mode = 'idle';
    l.timerMs = LICH.idleMs;
    return;
  }
  if (l.mode === 'telegraph') {
    l.timerMs -= dt;
    if (l.timerMs > 0) return;
    l.mode = 'attack';
    l.stepTimerMs = 0;
    begin(s, a, events);
    return;
  }
  // mode === 'attack'
  if (attackFinished(s, a, dt, rng, events)) openWindow(s, a, events);
}

/** Warnings placed during the telegraph (so the player can read them in time). */
function prepare(s: FightState, a: AttackDefinition, rng: Rng): void {
  const warn = a.telegraphMs * s.tuning.telegraphScale;
  if (a.kind === 'gaze') placeMarks(s, a, warn, rng);
  if (a.kind === 'wave') {
    const start = rng() * Math.PI * 2;
    s.wave.gaps = Array.from({ length: a.gaps }, (_, i) => start + (i * Math.PI * 2) / a.gaps);
    s.wave.gapWidth = a.gapWidth;
  }
  if (a.kind === 'command') {
    const safe: Vec[] = [];
    for (let tries = 0; safe.length < a.safeSpots && tries < 40; tries++) {
      const p = randomFloorPoint(rng, a.safeRadius + 10);
      if (safe.every((q) => dist(p, q) > 90) && dist(p, ARENA.lichHome) > 40) safe.push(p);
    }
    s.command = {
      active: true,
      safe,
      safeRadius: a.safeRadius,
      warnMs: warn,
      activeMs: a.activeMs,
      shout: a.shout,
    };
  }
}

function placeMarks(
  s: FightState,
  a: Extract<AttackDefinition, { kind: 'gaze' }>,
  warnMs: number,
  rng: Rng,
): void {
  const p = s.player;
  for (let i = 0; i < a.marks; i++) {
    const m = s.marks.find((x) => !x.active);
    if (!m) return;
    const spot =
      i === 0
        ? { x: p.x, y: p.y }
        : clampToArena({ x: p.x + (rng() - 0.5) * 120, y: p.y + (rng() - 0.5) * 70 }, a.radius);
    Object.assign(m, {
      active: true,
      x: spot.x,
      y: spot.y,
      r: a.radius,
      warnMs,
      activeMs: a.activeMs,
    });
  }
}

function begin(s: FightState, a: AttackDefinition, events: FightEvent[]): void {
  const speed = s.tuning.enemySpeed;
  if (a.kind === 'wave') {
    Object.assign(s.wave, {
      active: true,
      radius: 6,
      speed: a.speed * speed,
      thickness: a.thickness,
    });
    events.push('wave');
  } else if (a.kind === 'books') {
    for (let i = 0; i < a.count; i++) {
      const b = s.books.find((x) => !x.active);
      if (!b) break;
      const angle = Math.PI * (0.15 + (0.7 * i) / Math.max(1, a.count - 1));
      Object.assign(b, {
        active: true,
        x: s.lich.x + Math.cos(angle) * 34,
        y: s.lich.y + Math.sin(angle) * 20,
        ageMs: 0,
        lifeMs: a.lifeMs,
        speed: a.speed * speed,
      });
    }
    events.push('books');
  } else if (a.kind === 'command') {
    events.push('command');
  }
}

/** True when the attack is over (the window opens). */
function attackFinished(
  s: FightState,
  a: AttackDefinition,
  dt: number,
  rng: Rng,
  events: FightEvent[],
): boolean {
  const l = s.lich;
  switch (a.kind) {
    case 'volley': {
      l.stepTimerMs -= dt;
      if (l.stepTimerMs > 0) return false;
      if (l.step >= a.volleys) return true;
      fireVolley(s, a, l.step);
      events.push('volley');
      l.step += 1;
      l.stepTimerMs = a.intervalMs;
      return false;
    }
    case 'wave':
      return !s.wave.active;
    case 'books':
      return true;
    case 'gaze': {
      if (s.marks.some((m) => m.active)) return false;
      l.step += 1;
      if (l.step >= a.rounds) return true;
      placeMarks(s, a, a.telegraphMs * s.tuning.telegraphScale * 0.8, rng);
      return false;
    }
    case 'command':
      return !s.command.active;
  }
}

function fireVolley(
  s: FightState,
  a: Extract<AttackDefinition, { kind: 'volley' }>,
  index: number,
): void {
  const speed = a.speed * s.tuning.enemySpeed;
  for (let i = 0; i < a.perVolley; i++) {
    const shot = s.projectiles.find((x) => !x.active);
    if (!shot) return;
    // Downward half-ring first, so there is always room to move sideways.
    const angle = (i / a.perVolley) * Math.PI * 2 + index * a.spin;
    Object.assign(shot, {
      active: true,
      x: s.lich.x,
      y: s.lich.y - 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: 3,
    });
  }
}

function openWindow(s: FightState, a: AttackDefinition, events: FightEvent[]): void {
  const l = s.lich;
  l.mode = 'window';
  l.timerMs = a.windowMs * s.tuning.windowScale;
  l.attack = null;
  events.push('window');
}

// --- hazards -------------------------------------------------------------------------------

function stepHazards(s: FightState, dt: number, events: FightEvent[]): void {
  const p = s.player;
  const sec = dt / 1000;
  const feet = { x: p.x, y: p.y };
  for (const shot of s.projectiles) {
    if (!shot.active) continue;
    shot.x += shot.vx * sec;
    shot.y += shot.vy * sec;
    const dx = (shot.x - ARENA.center.x) / (ARENA.rx + 30);
    const dy = (shot.y - ARENA.center.y) / (ARENA.ry + 40);
    if (dx * dx + dy * dy > 1) shot.active = false;
    else if (dist(shot, feet) < shot.r + PLAYER.radius) {
      shot.active = false;
      hurtPlayer(s, events);
    }
  }
  for (const b of s.books) {
    if (!b.active) continue;
    b.ageMs += dt;
    if (b.ageMs >= b.lifeMs) {
      b.active = false;
      continue;
    }
    const d = dist(b, feet);
    if (d > 0.01) {
      const wobble = Math.sin((s.timeMs + b.lifeMs * 7) / 300) * 0.6;
      b.x += ((feet.x - b.x) / d + wobble * ((feet.y - b.y) / d)) * b.speed * sec;
      b.y += ((feet.y - b.y) / d - wobble * ((feet.x - b.x) / d)) * b.speed * sec;
    }
    if (d < PLAYER.radius + 5) {
      b.active = false;
      hurtPlayer(s, events);
    }
  }
  for (const m of s.marks) {
    if (!m.active) continue;
    if (m.warnMs > 0) {
      m.warnMs -= dt;
      if (m.warnMs <= 0) events.push('gaze_hit');
      continue;
    }
    if (dist(m, feet) < m.r) hurtPlayer(s, events);
    m.activeMs -= dt;
    if (m.activeMs <= 0) m.active = false;
  }
  const w = s.wave;
  if (w.active) {
    w.radius += w.speed * sec;
    const l = ARENA.lichHome;
    const d = dist(feet, l);
    if (Math.abs(d - w.radius) < w.thickness / 2) {
      const angle = Math.atan2(feet.y - l.y, feet.x - l.x);
      const safe = w.gaps.some((g) => angleDiff(angle, g) < w.gapWidth / 2);
      if (!safe) hurtPlayer(s, events);
    }
    if (w.radius > 260) w.active = false;
  }
  const c = s.command;
  if (c.active) {
    if (c.warnMs > 0) {
      c.warnMs -= dt;
    } else {
      if (!c.safe.some((q) => dist(q, feet) < c.safeRadius)) hurtPlayer(s, events);
      c.activeMs -= dt;
      if (c.activeMs <= 0) c.active = false;
    }
  }
}
