import type { AssistantStateName, Expression } from '../../protocol/events';
import { faceLook, type Eyes, type Mouth } from './look';
import './face.css';

interface FaceProps {
  expression: Expression;
  speaking: boolean;
  animation: { name: string; id: number } | null;
  assistantState?: AssistantStateName;
  /** Just started resting: a yawn before the eyes close (docs/rest-mode.md). */
  yawning?: boolean;
  onTouch: () => void;
}

const LEFT = 130;
const RIGHT = 270;
const EYE_Y = 95;

/** Placeholder face drawn with SVG. Swap for real artwork later; the props stay the same. */
export function Face({
  expression,
  speaking,
  animation,
  assistantState,
  yawning = false,
  onTouch,
}: FaceProps) {
  const base = faceLook(expression, assistantState, speaking);
  const look = yawning
    ? { ...base, eyes: 'closed' as const, mouth: 'open' as const, blink: false, label: 'bocejando' }
    : base;
  return (
    <svg
      // Re-keying restarts the CSS animation when the same one is requested twice.
      key={animation?.id ?? 0}
      className={`face ${animation ? `anim-${animation.name}` : ''} face-${assistantState ?? 'idle'}`}
      viewBox="0 0 400 240"
      onPointerDown={onTouch}
      role="img"
      aria-label={`BMO está ${look.label}`}
    >
      <g className={look.blink ? 'eyes blink' : 'eyes'}>
        <EyesShape eyes={look.eyes} />
      </g>
      {look.brows && (
        <g className="stroke">
          <path d="M 108 70 L 146 62" />
          <path d="M 292 70 L 254 62" />
        </g>
      )}
      <MouthShape mouth={look.mouth} />
      {look.offline && <OfflineIcon />}
    </svg>
  );
}

function EyesShape({ eyes }: { eyes: Eyes }) {
  switch (eyes) {
    case 'closed':
    case 'happy': {
      const d = eyes === 'closed' ? 'M -18 0 L 18 0' : 'M -18 6 Q 0 -14 18 6';
      return (
        <g className="stroke">
          <path transform={`translate(${LEFT} ${EYE_Y})`} d={d} />
          <path transform={`translate(${RIGHT} ${EYE_Y})`} d={d} />
        </g>
      );
    }
    case 'attentive':
      // Bigger eyes with a highlight: BMO is listening.
      return (
        <g>
          {[LEFT, RIGHT].map((x) => (
            <g key={x}>
              <circle className="fill" cx={x} cy={EYE_Y} r={15} />
              <circle className="highlight" cx={x + 5} cy={EYE_Y - 5} r={4} />
            </g>
          ))}
        </g>
      );
    case 'up':
      // Looking up and to the side: thinking.
      return (
        <g className="fill eyes-up">
          <circle cx={LEFT + 6} cy={EYE_Y - 14} r={10} />
          <circle cx={RIGHT + 6} cy={EYE_Y - 14} r={10} />
        </g>
      );
    case 'confused':
      // Asymmetric: one round eye, one squint.
      return (
        <g>
          <circle className="fill" cx={LEFT} cy={EYE_Y} r={13} />
          <path
            className="stroke"
            d={`M ${RIGHT - 16} ${EYE_Y + 2} L ${RIGHT + 16} ${EYE_Y - 6}`}
          />
        </g>
      );
    case 'wide':
    case 'open': {
      const r = eyes === 'wide' ? 16 : 11;
      return (
        <g className="fill">
          <circle cx={LEFT} cy={EYE_Y} r={r} />
          <circle cx={RIGHT} cy={EYE_Y} r={r} />
        </g>
      );
    }
  }
}

const MOUTHS: Record<Exclude<Mouth, 'talk'>, string> = {
  flat: 'M 170 160 L 230 160',
  smile: 'M 160 150 Q 200 195 240 150',
  frown: 'M 165 172 Q 200 140 235 172',
  open: 'M 185 160 a 15 15 0 1 0 30 0 a 15 15 0 1 0 -30 0',
  sleepy: 'M 180 165 Q 200 158 220 165',
  small: 'M 192 160 a 8 8 0 1 0 16 0 a 8 8 0 1 0 -16 0',
  side: 'M 195 163 Q 212 158 228 154',
  wavy: 'M 168 162 Q 180 152 192 162 T 216 162 T 236 160',
};

function MouthShape({ mouth }: { mouth: Mouth }) {
  if (mouth === 'talk') {
    return <ellipse className="fill mouth-talk" cx={200} cy={160} rx={22} ry={14} />;
  }
  return <path className="stroke" d={MOUTHS[mouth]} />;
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
