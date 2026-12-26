import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { assistantStates, expressions, type Expression } from '../../protocol/events';
import { Face } from './Face';

const draw = (expression: Expression, extra: Partial<Parameters<typeof Face>[0]> = {}) =>
  renderToStaticMarkup(
    <Face
      expression={expression}
      speaking={false}
      animation={null}
      onTouch={() => {}}
      {...extra}
    />,
  );

describe('BMO face drawing', () => {
  it('draws every expression in every assistant state', () => {
    for (const e of expressions) {
      for (const s of assistantStates) {
        const svg = draw(e, { assistantState: s });
        expect(svg).toMatch(/^<svg[^>]+aria-label="BMO está [^"]+"/);
        expect(svg).not.toContain('undefined');
        expect(svg).not.toContain('NaN');
      }
    }
  });

  it('gives each open mouth its own clip, even with two faces on screen', () => {
    const page = renderToStaticMarkup(
      <>
        <Face expression="laughing" speaking={false} animation={null} onTouch={() => {}} />
        <Face expression="starry" speaking={false} animation={null} onTouch={() => {}} />
      </>,
    );
    const ids = [...page.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(page).toContain(`clip-path="url(#${id})"`);
  });

  it('yawns with closed eyes and nothing else on the face', () => {
    const svg = draw('crying', { yawning: true });
    expect(svg).toContain('BMO está bocejando');
    expect(svg).not.toContain('streams');
  });

  it('keeps the small cloud when offline', () => {
    expect(draw('neutral', { assistantState: 'offline' })).toContain('offline-icon');
  });
});
