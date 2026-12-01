import type { Expression } from '../../protocol/events';
import './face.css';

interface FaceProps {
  expression: Expression;
  speaking: boolean;
  animation: { name: string; id: number } | null;
  onTouch: () => void;
}

/** How BMO looks, for screen readers (pt-BR). */
const EXPRESSION_LABELS: Record<Expression, string> = {
  neutral: 'tranquilo',
  happy: 'feliz',
  sad: 'triste',
  surprised: 'surpreso',
  sleepy: 'com sono',
};

/** Placeholder face drawn with SVG. Swap for real artwork later; the props stay the same. */
export function Face({ expression, speaking, animation, onTouch }: FaceProps) {
  return (
    <svg
      // Re-keying restarts the CSS animation when the same one is requested twice.
      key={animation?.id ?? 0}
      className={`face ${animation ? `anim-${animation.name}` : ''}`}
      viewBox="0 0 400 240"
      onPointerDown={onTouch}
      role="img"
      aria-label={`BMO está ${EXPRESSION_LABELS[expression]}`}
    >
      <Eyes expression={expression} />
      <Mouth expression={expression} speaking={speaking} />
    </svg>
  );
}

function Eyes({ expression }: { expression: Expression }) {
  if (expression === 'sleepy' || expression === 'happy') {
    const d = expression === 'sleepy' ? 'M -18 0 L 18 0' : 'M -18 6 Q 0 -14 18 6';
    return (
      <g className="stroke">
        <path transform="translate(130 95)" d={d} />
        <path transform="translate(270 95)" d={d} />
      </g>
    );
  }
  const r = expression === 'surprised' ? 16 : 11;
  return (
    <g className="fill">
      <circle cx={130} cy={95} r={r} />
      <circle cx={270} cy={95} r={r} />
      {expression === 'sad' && (
        <g className="stroke">
          <path d="M 108 70 L 146 62" />
          <path d="M 292 70 L 254 62" />
        </g>
      )}
    </g>
  );
}

function Mouth({ expression, speaking }: { expression: Expression; speaking: boolean }) {
  if (speaking) return <ellipse className="fill mouth-talk" cx={200} cy={160} rx={22} ry={14} />;
  const paths: Record<Expression, string> = {
    neutral: 'M 170 160 L 230 160',
    happy: 'M 160 150 Q 200 195 240 150',
    sad: 'M 165 172 Q 200 140 235 172',
    surprised: 'M 185 160 a 15 15 0 1 0 30 0 a 15 15 0 1 0 -30 0',
    sleepy: 'M 180 165 Q 200 158 220 165',
  };
  return <path className="stroke" d={paths[expression]} />;
}
