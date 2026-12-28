/**
 * Two even lines for a short centred text that does not fit on one (the final question: "Você
 * quer constituir / minha rede de afetos?", not "…minha rede de / afetos?"). Only the break
 * changes, never the words. `width` measures a line as it will be drawn. One line when it
 * fits; the text as it is when no two-line split fits (the renderer wraps it).
 */
export function balancedBreak(
  text: string,
  maxWidth: number,
  width: (s: string) => number,
): string {
  if (width(text) <= maxWidth) return text;
  const words = text.split(' ');
  let best: string | null = null;
  let bestWidest = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const widest = Math.max(width(a), width(b));
    if (widest <= maxWidth && widest < bestWidest) {
      best = `${a}\n${b}`;
      bestWidest = widest;
    }
  }
  return best ?? text;
}
