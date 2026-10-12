// Keep this deliberately parallel to dsp/autopan.dsp. The DSP has no JS sine:
// this parabolic correction is the shared curve for its audio and its glass.
export const SHAPE_NAMES = ["Sine", "Triangle", "Saw up", "Saw down", "Square", "Random S&H"];

export const fract = (x) => x - Math.floor(x);
export function sine(phase) {
  const xs = 2 * fract(phase) - 1;
  const b = 4 * xs * (1 - Math.abs(xs));
  return -(0.225 * (b * Math.abs(b) - b) + b);
}
export const triangle = (phase) => 1 - 4 * Math.abs(fract(phase) - 0.5);

/** DSP-equivalent shape anchors: default sine and triangle peak on beat one. */
export function shapeValue(shape, phase) {
  switch (Math.round(shape)) {
    case 0: return sine(phase + 0.25);
    case 1: return triangle(phase + 0.5);
    case 2: return 2 * fract(phase) - 1;
    case 3: return 1 - 2 * fract(phase);
    case 4: return fract(phase) >= 0.5 ? 1 : -1;
    default: {
      // Same integer LCG family as the Faust S&H path, indexed by cycle.
      let state = 0;
      const turns = Math.max(0, Math.floor(phase) + 1);
      for (let i = 0; i < turns; i++) state = (Math.imul(state, 1664525) + 1013904223) | 0;
      return 2 * (state / 2147483648) - 1;
    }
  }
}

/** A display-rate reproduction of the DSP's first-order shape smoothing. */
export function shapePoints(shape, phase = 0, smooth = 0, count = 160) {
  const points = [];
  let y = shapeValue(shape, phase);
  // The face cannot know the audio sample rate; 480 display substeps preserve
  // the curve's direction and hard-edge / soft-edge distinction.
  const pole = smooth <= 0 ? 0 : Math.exp(-1 / Math.max(1, smooth * 40 * count));
  for (let i = 0; i <= count; i++) {
    const x = i / count;
    const target = shapeValue(shape, x + phase);
    y = smooth <= 0 ? target : target + pole * (y - target);
    points.push([x, y]);
  }
  return points;
}
