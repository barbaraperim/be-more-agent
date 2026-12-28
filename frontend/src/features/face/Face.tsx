import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { AssistantStateName, Expression } from '../../protocol/events';
import { canFlee, FLEE, fleeFrom, hitEye, toViewBox, type FleeOffset } from './flee';
import { faceLook, FLEEING, POKED, type Brows, type Extra, type Eyes, type Mouth } from './look';
import './face.css';

interface FaceProps {
  expression: Expression;
  speaking: boolean;
  animation: { name: string; id: number } | null;
  assistantState?: AssistantStateName;
  /** Just started resting: a yawn before the eyes close (docs/rest-mode.md). */
  yawning?: boolean;
  onTouch: () => void;
  /** A tap makes him dodge away from the finger (the main face; not the music mode's). */
  fleeOnTouch?: boolean;
}

const LEFT = 130;
const RIGHT = 270;
const EYE_Y = 95;

/**
 * BMO's face, drawn with SVG after the sheet of faces Rosto-01 … Rosto-24 (docs/faces.md).
 * Each look is a set of parts: eyes, brows, mouth and a few extras (blush, tears...).
 */
export function Face({
  expression,
  speaking,
  animation,
  assistantState,
  yawning = false,
  onTouch,
  fleeOnTouch = false,
}: FaceProps) {
  const [flee, setFlee] = useState<FleeOffset | null>(null);
  const [poke, setPoke] = useState<Side | null>(null);
  const back = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unpoke = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (back.current) clearTimeout(back.current);
      if (unpoke.current) clearTimeout(unpoke.current);
    },
    [],
  );
  // Busy (listening, thinking, talking) or resting: he stops dodging and comes back.
  const free = canFlee(assistantState) && !yawning;
  const fleeing = flee !== null && free;
  const poked = poke !== null && free ? poke : null;
  const touch = (e: PointerEvent<SVGSVGElement>) => {
    onTouch();
    if (!fleeOnTouch || !free) return;
    const at = toViewBox({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect());
    if (back.current) clearTimeout(back.current);
    back.current = setTimeout(() => setFlee(null), FLEE.returnMs);
    // A finger right in his eye: "ai!", that eye squeezed shut (he stays where he is).
    const eye = hitEye(at, fleeing ? flee : null);
    if (eye !== null) {
      setPoke(eye);
      if (unpoke.current) clearTimeout(unpoke.current);
      unpoke.current = setTimeout(() => setPoke(null), FLEE.pokeMs);
      return;
    }
    setPoke(null);
    setFlee((now) => fleeFrom(at, fleeing ? now : null));
  };
  const base = faceLook(expression, assistantState, speaking);
  const shown =
    poked !== null
      ? { ...base, ...POKED, blink: false }
      : fleeing
        ? { ...base, ...FLEEING, blink: false }
        : base;
  const look = yawning
    ? {
        ...shown,
        eyes: 'closed' as const,
        mouth: 'open' as const,
        brows: 'none' as const,
        extras: [],
        blink: false,
        label: 'bocejando',
      }
    : shown;
  const offset = fleeing ? flee : null;
  return (
    <svg
      // Re-keying restarts the CSS animation when the same one is requested twice.
      key={animation?.id ?? 0}
      className={`face ${animation ? `anim-${animation.name}` : ''} face-${assistantState ?? 'idle'}`}
      viewBox="0 0 400 240"
      onPointerDown={touch}
      role="img"
      aria-label={`BMO está ${look.label}`}
    >
      <g
        className={offset ? 'face-body fleeing' : 'face-body'}
        style={{
          transform: offset
            ? `translate(${offset.x}px, ${offset.y}px) rotate(${offset.rotate}deg)`
            : undefined,
        }}
      >
        {look.extras.map((e) => (BEHIND.has(e) ? <ExtraShape key={e} extra={e} /> : null))}
        <g
          className={look.blink ? 'eyes blink' : 'eyes'}
          transform={
            offset && poked === null ? `translate(${offset.look.x} ${offset.look.y})` : undefined
          }
        >
          {([-1, 1] as const).map((side) => (
            <g key={side} transform={`translate(${side < 0 ? LEFT : RIGHT} ${EYE_Y})`}>
              <g className={`eye eye-${look.eyes}`}>
                <EyeShape eyes={poked === side ? 'wince' : look.eyes} side={side} />
              </g>
            </g>
          ))}
        </g>
        {look.brows !== 'none' && <BrowsShape brows={look.brows} />}
        <MouthShape mouth={look.mouth} dimple={offset && offset.x < 0 ? 1 : -1} />
        {look.extras.map((e) => (BEHIND.has(e) ? null : <ExtraShape key={e} extra={e} />))}
      </g>
      {look.offline && <OfflineIcon />}
    </svg>
  );
}

// --- eyes ---------------------------------------------------------------------------------

type Side = -1 | 1;

/** Draw for the right eye (outer side = +x); the left eye gets the mirror image. */
function Mirror({ side, children }: { side: Side; children: ReactNode }) {
  return side < 0 ? <g transform="scale(-1 1)">{children}</g> : <>{children}</>;
}

/** One eye, in its own coordinates (centered on 0,0). */
function EyeShape({ eyes, side }: { eyes: Eyes; side: Side }) {
  switch (eyes) {
    case 'dot':
      return <ellipse className="fill" rx={11} ry={13} />;
    case 'wince': // poked: squeezed shut, a little wrinkled swirl
      return (
        <path
          className="stroke fine"
          d="M -18 -4 Q -10 -12 -2 -5 Q 6 2 14 -6 M -14 6 Q -6 -1 3 5 Q 10 10 17 4"
        />
      );
    case 'wide':
      return <ellipse className="fill" rx={15} ry={17} />;
    case 'content':
      return <path className="stroke" d="M -12 -12 C -12 16 12 16 12 -12" />;
    case 'closed':
      return <path className="stroke" d="M -18 0 L 18 0" />;
    case 'confused':
      // Asymmetric: one round eye, one squint.
      return side < 0 ? (
        <circle className="fill" r={13} />
      ) : (
        <path className="stroke" d="M -16 2 L 16 -6" />
      );
    case 'worried':
      return (
        <>
          <ellipse className="fill" rx={12} ry={18} />
          <ellipse className="white" cx={4} cy={-8} rx={4} ry={5.5} />
          <ellipse className="tear" cy={16} rx={7.5} ry={4.5} />
        </>
      );
    case 'sideEye':
      // Half-lidded, both looking the same way.
      return (
        <>
          <path className="stroke thin" d="M -30 -9 L 28 -9 M -28 6 L 26 6" />
          <ellipse className="fill" cx={-16} cy={-1.5} rx={7.5} ry={6.5} />
        </>
      );
    case 'ponder':
      return (
        <>
          <ellipse className="fill" rx={9.5} ry={11} />
          <Mirror side={side}>
            <path className="stroke fine" d="M -15 13 L -9 19" />
          </Mirror>
        </>
      );
    case 'teary':
      return <path className="stroke" d="M -20 -4 Q 0 16 20 -4" />;
    case 'squeeze':
      return <path className="stroke thick" d="M -18 6 Q 0 -10 18 6" />;
    case 'sparkle':
      return (
        <>
          <circle className="fill" r={30} />
          <ellipse className="white" cx={-4} cy={-8} rx={16} ry={14} />
          <circle className="white" cx={12} cy={11} r={5.5} />
          <circle className="white" cx={3} cy={16} r={2.5} />
        </>
      );
    case 'hungry':
      return (
        <>
          <ellipse className="fill" cy={-3} rx={8} ry={9} />
          <path className="stroke fine" d="M -11 12 Q 0 2 11 12" />
        </>
      );
    case 'calm':
      return (
        <>
          <ellipse className="fill" rx={9} ry={15} />
          <Mirror side={side}>
            <path className="stroke fine" d="M -9 20 Q -16 18 -20 11 M -5 26 Q -15 26 -22 19" />
          </Mirror>
        </>
      );
    case 'shocked':
      // Startled: one eye jumped up, both shaking.
      return (
        <g transform={side < 0 ? 'translate(0 8)' : 'translate(0 -22)'}>
          <ellipse className="fill" rx={10} ry={15} transform="rotate(-14)" />
          <path className="stroke fine" d="M -18 30 L -9 23 L -8 29 L 2 21 L 3 27 L 13 20" />
        </g>
      );
    case 'sly':
      return (
        <>
          <ellipse className="fill" cx={5} cy={3} rx={10} ry={11} />
          <path className="stroke thin" d="M -17 2 Q -11 -12 5 -10" />
        </>
      );
    case 'chevron':
      return (
        <Mirror side={side}>
          <path className="stroke thick" d="M 14 -22 L -12 0 L 14 22" />
        </Mirror>
      );
    case 'star':
      return <path className="star" d={STAR} />;
    case 'heart':
      return <PixelArt art={HEART} size={7} />;
    case 'ring':
      return <circle className="ring" r={29} />;
    case 'twinkle':
      return <path className="twinkle" d={TWINKLE} />;
    case 'spiral':
      return <path className="stroke spiral" d={SPIRAL} />;
  }
}

function star(points: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / points - Math.PI / 2;
    pts.push(`${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

function spiral(turns: number, radius: number): string {
  const end = turns * 2 * Math.PI;
  const pts: string[] = [];
  for (let t = 0; t <= end; t += 0.25) {
    const r = (radius * t) / end;
    pts.push(`${(r * Math.cos(t)).toFixed(1)} ${(r * Math.sin(t)).toFixed(1)}`);
  }
  return `M ${pts.join(' L ')}`;
}

const STAR = star(5, 36, 15);
const TWINKLE = 'M 0 -38 Q 5 -5 38 0 Q 5 5 0 38 Q -5 5 -38 0 Q -5 -5 0 -38 Z';
const SPIRAL = spiral(3, 30);

// Pixel art (Rosto-21): one character per pixel. K outline, R red, D dark red, W shine,
// G mouth.
const HEART = [
  '.KKK...KKK.',
  'KRRRK.KRRRK',
  'KRWRRKRRRRK',
  'KRRRRRRRRRK',
  'KRRRRRRRRRK',
  '.KRRRRRRRK.',
  '..KDRRRDK..',
  '...KDDDK...',
  '....KDK....',
  '.....K.....',
];
const PIXEL_MOUTH = ['.KK.', 'KGGK', 'KGGK', '.KK.'];
const PIXEL_BLUSH = ['.KK..KK.', 'K..KK..K'];
const PIXEL_CLASS: Record<string, string> = {
  K: 'px-ink',
  R: 'px-red',
  D: 'px-dark',
  W: 'white',
  G: 'mouth-in',
};

/** Pixel art centered on 0,0: one path per color. */
function PixelArt({ art, size }: { art: string[]; size: number }) {
  const w = (art[0]?.length ?? 0) * size;
  const h = art.length * size;
  const paths: Record<string, string> = {};
  art.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '.') return;
      const px = x * size - w / 2;
      const py = y * size - h / 2;
      paths[c] = `${paths[c] ?? ''}M ${px} ${py} h ${size} v ${size} h ${-size} Z `;
    }),
  );
  return (
    <g className="pixels">
      {Object.entries(paths).map(([c, d]) => (
        <path key={c} className={PIXEL_CLASS[c]} d={d} />
      ))}
    </g>
  );
}

// --- brows --------------------------------------------------------------------------------

/** Brows for the right eye (outer side = +x), mirrored for the left. */
const BROWS: Record<Exclude<Brows, 'none'>, { d: string; className: string }> = {
  angry: { d: 'M 22 -44 L -22 -22', className: 'stroke' }, // 07, 10
  worried: { d: 'M 24 -34 Q -4 -34 -16 -50', className: 'stroke fine' }, // 06
  ponder: { d: 'M 26 -27 Q 4 -31 -20 -21', className: 'stroke fine' }, // 09
  arched: { d: 'M 36 -26 Q -4 -30 -12 -60', className: 'stroke thin' }, // 11
  cry: { d: 'M 6 -44 L -28 -20', className: 'stroke thin' }, // 12
  calm: { d: 'M 32 -28 Q 14 -46 -10 -42', className: 'stroke fine' }, // 15
};

function BrowsShape({ brows }: { brows: Exclude<Brows, 'none'> }) {
  const { d, className } = BROWS[brows];
  return (
    <g className="brows">
      <path className={className} transform={`translate(${LEFT} ${EYE_Y}) scale(-1 1)`} d={d} />
      <path className={className} transform={`translate(${RIGHT} ${EYE_Y})`} d={d} />
      {brows === 'worried' && (
        // Rosto-06: a second, nervous line over one eye.
        <path
          className="stroke fine"
          transform={`translate(${RIGHT} ${EYE_Y})`}
          d="M 30 -42 Q 12 -44 4 -56"
        />
      )}
    </g>
  );
}

// --- mouths -------------------------------------------------------------------------------

/** Line mouths. */
const LINES: Partial<Record<Mouth, string>> = {
  gentle: 'M 163 150 Q 200 184 237 150',
  smile: 'M 152 148 Q 200 198 248 148',
  frown: 'M 163 170 Q 200 138 237 170',
  bigFrown: 'M 155 190 C 163 136 237 136 245 190',
  arch: 'M 172 180 C 176 144 224 144 228 180',
  wavy: 'M 168 162 Q 180 152 192 162 T 216 162 T 236 160',
  sleepy: 'M 180 165 Q 200 158 220 165',
  open: 'M 185 160 a 15 15 0 1 0 30 0 a 15 15 0 1 0 -30 0',
};

interface Open {
  d: string;
  /** Bottom of the teeth band (the top of the mouth is white down to here). */
  teeth?: number;
  tongue?: { cx: number; cy: number; rx: number; ry: number };
}

// 02: also the talking mouth.
const LAUGH: Open = {
  d: 'M 167 146 H 233 C 233 172 219 188 200 188 C 181 188 167 172 167 146 Z',
  teeth: 157,
  tongue: { cx: 200, cy: 195, rx: 28, ry: 22 },
};

/** Open mouths: dark inside, teeth and tongue clipped to the outline. */
const OPEN: Partial<Record<Mouth, Open>> = {
  laugh: LAUGH,
  shout: {
    d: 'M 158 164 C 158 142 180 142 200 148 C 220 142 242 142 242 164 C 242 186 222 192 200 188 C 178 192 158 186 158 164 Z',
    teeth: 156,
    tongue: { cx: 184, cy: 195, rx: 32, ry: 21 },
  },
  wail: {
    d: 'M 158 170 C 158 150 242 150 242 170 C 242 190 228 198 200 194 C 172 198 158 190 158 170 Z',
    teeth: 162,
    tongue: { cx: 216, cy: 200, rx: 32, ry: 21 },
  },
  wobble: {
    d: 'M 184 174 C 184 160 228 160 228 174 C 228 188 218 194 206 190 C 194 194 184 188 184 174 Z',
    teeth: 168,
    tongue: { cx: 198, cy: 195, rx: 17, ry: 13 },
  },
  wide: {
    d: 'M 160 156 C 175 148 188 154 200 158 C 212 154 225 148 240 156 C 240 178 222 192 200 192 C 178 192 160 178 160 156 Z',
    teeth: 166,
    tongue: { cx: 200, cy: 199, rx: 30, ry: 22 },
  },
  gulp: {
    d: 'M 181 194 C 178 172 189 160 201 160 C 213 160 223 172 220 194 C 211 186 190 186 181 194 Z',
    tongue: { cx: 203, cy: 192, rx: 14, ry: 9 },
  },
  oh: {
    d: 'M 185 172 a 15 19 0 1 0 30 0 a 15 19 0 1 0 -30 0 Z',
    teeth: 162,
  },
  oval: { d: 'M 189 176 a 11 16 0 1 0 22 0 a 11 16 0 1 0 -22 0 Z' },
  tiny: { d: 'M 189 166 a 11 6 0 1 0 22 0 a 11 6 0 1 0 -22 0 Z' },
  // "ai!": a poked eye (a rounded mouth, tilted, the tongue filling its lower half)
  ouch: {
    d: 'M 186 166 C 184 152 208 146 214 156 L 222 182 C 226 196 200 204 194 190 Z',
    tongue: { cx: 208, cy: 192, rx: 20, ry: 15 },
  },
};

/** `dimple`: the smirk's dimple side, the one he runs away from (-1 left, 1 right). */
function MouthShape({ mouth, dimple = -1 }: { mouth: Mouth; dimple?: Side }) {
  switch (mouth) {
    case 'talk':
      return (
        <g className="mouth-talk">
          <OpenMouth {...LAUGH} />
        </g>
      );
    case 'cat': // 05: a shy smile between two little brackets
      return <path className="stroke thin" d={CAT} />;
    case 'tongue': // 14: a little smile, drooling
      return (
        <>
          <ellipse
            className="tongue"
            cx={212}
            cy={172}
            rx={7}
            ry={11}
            transform="rotate(-18 212 172)"
          />
          <path className="stroke thin" d="M 180 154 Q 200 182 220 154" />
        </>
      );
    case 'horseshoe': // 17
      return (
        <g className="horseshoe">
          <path className="edge" d="M 184 198 C 184 164 216 164 216 198" />
          <path className="inside" d="M 184 198 C 184 164 216 164 216 198" />
          <path className="shine" d="M 194 170 Q 200 167 206 170" />
        </g>
      );
    case 'squiggle': // 24
      return (
        <g className="horseshoe squiggle">
          <path className="edge" d="M 178 178 Q 200 160 222 178" />
          <path className="inside" d="M 178 178 Q 200 160 222 178" />
        </g>
      );
    case 'smirk': // dodging a tap: thin, shallow, a little ")" dimple on the side he runs away from
      return (
        <path
          className="stroke thin"
          d="M 170 158 Q 200 172 240 155 M 160 149 Q 168 158 161 167"
          transform={dimple > 0 ? 'translate(400 0) scale(-1 1)' : undefined}
        />
      );
    case 'kiss': // 19: "3"
      return <path className="stroke thin" d={KISS} />;
    case 'pixel': // 21
      return (
        <g transform="translate(200 178)">
          <PixelArt art={PIXEL_MOUTH} size={6} />
        </g>
      );
    default: {
      const open = OPEN[mouth];
      if (open) return <OpenMouth {...open} />;
      return <path className="stroke" d={LINES[mouth]} />;
    }
  }
}

const CAT = 'M 172 146 Q 180 156 173 167 M 176 157 Q 200 174 224 157 M 228 146 Q 220 156 227 167';
const KISS =
  'M 189 160 C 205 154 215 162 210 172 C 207 178 202 179 196 179 C 204 179 214 184 211 194 C 208 204 196 205 188 200';

function OpenMouth({ d, teeth, tongue }: Open) {
  // Several faces can be on screen at once (the music mode): ids must be unique.
  const id = `mouth${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <g className="open-mouth">
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      <path className="mouth-in" d={d} />
      <g clipPath={`url(#${id})`}>
        {teeth !== undefined && <rect className="white" x={0} y={0} width={400} height={teeth} />}
        {tongue && <ellipse className="tongue" {...tongue} />}
      </g>
      <path className="mouth-edge" d={d} />
    </g>
  );
}

// --- extras -------------------------------------------------------------------------------

/** Drawn under the eyes (the others go on top of everything). */
const BEHIND: ReadonlySet<Extra> = new Set(['streams', 'blushGreen', 'blushPink']);

function ExtraShape({ extra }: { extra: Extra }) {
  switch (extra) {
    case 'blushGreen': // 05
      return (
        <g className="blush blush-green">
          <ellipse cx={LEFT - 30} cy={EYE_Y + 40} rx={20} ry={12} />
          <ellipse cx={RIGHT + 30} cy={EYE_Y + 40} rx={20} ry={12} />
        </g>
      );
    case 'blushPink': // 13
      return (
        <g className="blush blush-pink">
          <ellipse cx={LEFT - 56} cy={EYE_Y + 44} rx={18} ry={11} />
          <ellipse cx={RIGHT + 56} cy={EYE_Y + 44} rx={18} ry={11} />
        </g>
      );
    case 'drops': // 11: little triangle tears on both cheeks
      return (
        <g className="drops">
          {[LEFT - 52, RIGHT + 52].flatMap((x) =>
            [132, 154, 176].map((y) => (
              <path
                key={`${x}-${y}`}
                d={`M ${x} ${y - 7} L ${x + 7} ${y + 5} L ${x - 7} ${y + 5} Z`}
              />
            )),
          )}
        </g>
      );
    case 'streams': // 12
      return (
        <g className="streams">
          <path d={stream(LEFT)} />
          <path d={stream(RIGHT)} />
        </g>
      );
    case 'gloom': // 22: gloomy lines in the corner
      return <path className="gloom" d="M 8 0 V 100 M 28 0 V 100 M 48 0 V 100" />;
    case 'pixelBlush': // 21
      return (
        <g className="pixel-blush">
          <g transform={`translate(${LEFT - 48} ${EYE_Y + 40})`}>
            <PixelArt art={PIXEL_BLUSH} size={4} />
          </g>
          <g transform={`translate(${RIGHT + 48} ${EYE_Y + 40})`}>
            <PixelArt art={PIXEL_BLUSH} size={4} />
          </g>
        </g>
      );
  }
}

/** A wavy stream of tears from an eye down to the bottom of the screen. */
function stream(cx: number): string {
  const top = EYE_Y + 2;
  const left: string[] = [];
  const right: string[] = [];
  for (let y = top; y <= 248; y += 8) {
    const wave = 4 * Math.sin((y - top) / 9);
    const half = 15 + Math.min(5, (y - top) / 12);
    left.push(`${(cx - half + wave).toFixed(1)} ${y}`);
    right.unshift(`${(cx + half + wave).toFixed(1)} ${y}`);
  }
  return `M ${left.join(' L ')} L ${right.join(' L ')} Z`;
}

/** A tiny cloud with a slash: no internet (BMO still works offline). */
function OfflineIcon() {
  return (
    <g className="offline-icon" transform="translate(360 24)">
      <title>sem internet</title>
      <path d="M -14 4 a 6 6 0 0 1 2 -11 a 8 8 0 0 1 15 -2 a 6 6 0 0 1 9 7 a 5 5 0 0 1 -2 6 Z" />
      <path d="M -14 -12 L 14 10" />
    </g>
  );
}
