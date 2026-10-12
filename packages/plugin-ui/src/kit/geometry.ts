// The knob's arcs: 270 degrees of travel, from the lower left round the top to the lower right. Pure maths.
export const SWEEP = 270;
export const START_DEG = -135;

/** The point on a circle at an angle measured clockwise from straight up. */
export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

export const angleOf = (norm: number) => START_DEG + Math.min(1, Math.max(0, norm)) * SWEEP;

/** An SVG arc path between two 0..1 positions on the travel (empty when they are the same). */
export function arcPath(cx: number, cy: number, r: number, n0: number, n1: number): string {
  const a = Math.min(n0, n1), b = Math.max(n0, n1);
  if (b - a < 1e-4) return "";
  const [x0, y0] = polar(cx, cy, r, angleOf(a));
  const [x1, y1] = polar(cx, cy, r, angleOf(b));
  const large = (b - a) * SWEEP > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
