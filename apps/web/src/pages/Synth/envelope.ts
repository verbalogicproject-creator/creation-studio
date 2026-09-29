// The geometry of the AHDSR envelope editor: envelope values <-> points on a canvas, hit testing,
// dragging and keys, clamping. No DOM, no React, so vitest checks it in Node.
//
// The drawing follows the design (components.md, spec 4): attack, hold and decay are widths that
// are shares of the inner canvas width; the sustain plateau is a fixed share; release is a share;
// the sustain level is the height of the decay's end point. Four round handles: attack end, hold
// end (only when the module has a hold), decay end (which also sets the sustain level) and
// release end. Times sit on a log track, so 1 ms and 100 ms are both easy to reach.
//
// Values are in the module's units (seconds, 0..1). A canvas is `width` x `height` in its own
// units (an SVG viewBox) with `pad` around the drawing.

export type Stage = "attack" | "hold" | "decay" | "sustain" | "release";
/** The four draggable points, in keyboard order. */
export type Handle = "attack" | "hold" | "decay" | "release";

export type EnvValues = { attack: number; hold?: number; decay: number; sustain: number; release: number };
export type Range = { min: number; max: number };
/** The allowed range of each time. Sustain is always 0..1. `hold` is present when the module has a hold. */
export type EnvRanges = { attack: Range; hold?: Range; decay: Range; release: Range };
export type Size = { width: number; height: number; pad?: number };
export type Pt = { x: number; y: number };

export type EnvPoints = {
  /** Where the note starts: level 0. */
  start: Pt;
  attack: Pt;
  hold?: Pt;
  /** The end of the decay, at the sustain level. */
  decay: Pt;
  /** The end of the flat sustain plateau (the note-off). */
  plateauEnd: Pt;
  release: Pt;
};

export const DEFAULT_PAD = 16;
/** Radius of the touch target around a handle: 22 gives the design's 44 x 44. */
export const HIT_RADIUS = 22;
export const HANDLE_RADIUS = 7;

/** How wide each stage can grow, as a share of the drawing. Attack, hold, decay and release move; the plateau is fixed. */
const SHARE: Record<Exclude<Stage, "sustain"> | "plateau", number> = { attack: 0.22, hold: 0.16, decay: 0.26, plateau: 0.14, release: 0.22 };
/** A stage at its minimum still has this share of its width, so its handle never sits on the one before it. */
const FLOOR = 0.12;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const inner = (size: Size) => {
  const pad = size.pad ?? DEFAULT_PAD;
  return { pad, w: Math.max(1, size.width - 2 * pad), h: Math.max(1, size.height - 2 * pad) };
};

/** Where a time sits along its stage, 0..1: log when the range starts above zero, straight otherwise (a hold may start at 0). */
export function positionOf(value: number, range: Range): number {
  if (range.max <= range.min) return 0;
  if (range.min > 0) return clamp(Math.log(Math.max(value, range.min) / range.min) / Math.log(range.max / range.min), 0, 1);
  return clamp((value - range.min) / (range.max - range.min), 0, 1);
}

/** The time at a position along its stage, 0..1. The inverse of positionOf. */
export function valueAtPosition(pos: number, range: Range): number {
  const p = clamp(pos, 0, 1);
  if (range.min > 0) return range.min * (range.max / range.min) ** p;
  return range.min + p * (range.max - range.min);
}

/** Widths of the stages as shares of the drawing, normalised so the drawing always spans the canvas. */
function shares(hasHold: boolean) {
  const total = SHARE.attack + (hasHold ? SHARE.hold : 0) + SHARE.decay + SHARE.plateau + SHARE.release;
  return { attack: SHARE.attack / total, hold: hasHold ? SHARE.hold / total : 0, decay: SHARE.decay / total, plateau: SHARE.plateau / total, release: SHARE.release / total };
}

const stageWidth = (value: number, range: Range, share: number, w: number) => share * w * (FLOOR + (1 - FLOOR) * positionOf(value, range));
/** The time whose stage is `width` wide. */
const stageValue = (width: number, range: Range, share: number, w: number) => valueAtPosition((width / (share * w) - FLOOR) / (1 - FLOOR), range);

const levelToY = (level: number, size: Size) => {
  const { pad, h } = inner(size);
  return pad + (1 - clamp(level, 0, 1)) * h;
};
const yToLevel = (y: number, size: Size) => {
  const { pad, h } = inner(size);
  return clamp(1 - (y - pad) / h, 0, 1);
};

/** The points of the curve for these values. */
export function layout(values: EnvValues, ranges: EnvRanges, size: Size): EnvPoints {
  const { pad, w } = inner(size);
  const hasHold = ranges.hold !== undefined && values.hold !== undefined;
  const s = shares(hasHold);
  const base = levelToY(0, size), top = levelToY(1, size), sus = levelToY(values.sustain, size);
  const start = { x: pad, y: base };
  const attack = { x: start.x + stageWidth(values.attack, ranges.attack, s.attack, w), y: top };
  const hold = hasHold ? { x: attack.x + stageWidth(values.hold!, ranges.hold!, s.hold, w), y: top } : undefined;
  const decay = { x: (hold ?? attack).x + stageWidth(values.decay, ranges.decay, s.decay, w), y: sus };
  const plateauEnd = { x: decay.x + s.plateau * w, y: sus };
  const release = { x: plateauEnd.x + stageWidth(values.release, ranges.release, s.release, w), y: base };
  return { start, attack, ...(hold === undefined ? {} : { hold }), decay, plateauEnd, release };
}

/** The handles that exist for these points, in keyboard order (attack, hold, decay, release). */
export const handlesOf = (points: EnvPoints): Handle[] => (["attack", "hold", "decay", "release"] as const).filter((h) => points[h] !== undefined);

/** The handle nearest to (x, y) within `radius`, or undefined. Where two are equally near, the earlier one wins. */
export function hitTest(points: EnvPoints, x: number, y: number, radius = HIT_RADIUS): Handle | undefined {
  let best: Handle | undefined;
  let bestD = Infinity;
  for (const h of handlesOf(points)) {
    const p = points[h]!;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= radius && d < bestD - 1e-9) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

/**
 * Move a handle to (x, y) and return the new values. Only the stage the handle ends is changed (the
 * decay handle also changes the sustain level); every result is clamped into its range.
 */
export function dragHandle(handle: Handle, x: number, y: number, values: EnvValues, ranges: EnvRanges, size: Size): EnvValues {
  const { w } = inner(size);
  const hasHold = ranges.hold !== undefined && values.hold !== undefined;
  const s = shares(hasHold);
  const at = layout(values, ranges, size);
  switch (handle) {
    case "attack":
      return { ...values, attack: stageValue(x - at.start.x, ranges.attack, s.attack, w) };
    case "hold":
      return hasHold ? { ...values, hold: stageValue(x - at.attack.x, ranges.hold!, s.hold, w) } : values;
    case "decay":
      return { ...values, decay: stageValue(x - (at.hold ?? at.attack).x, ranges.decay, s.decay, w), sustain: yToLevel(y, size) };
    case "release":
      return { ...values, release: stageValue(x - at.plateauEnd.x, ranges.release, s.release, w) };
  }
}

/** Clamp every time into its range and the sustain into 0..1. */
export function clampValues(values: EnvValues, ranges: EnvRanges): EnvValues {
  const time = (v: number, r: Range) => clamp(v, r.min, r.max);
  return {
    attack: time(values.attack, ranges.attack),
    ...(values.hold === undefined || ranges.hold === undefined ? {} : { hold: time(values.hold, ranges.hold) }),
    decay: time(values.decay, ranges.decay),
    sustain: clamp(values.sustain, 0, 1),
    release: time(values.release, ranges.release),
  };
}

/** The stages whose value differs between two sets. */
export function changedStages(a: EnvValues, b: EnvValues): Stage[] {
  return (["attack", "hold", "decay", "sustain", "release"] as const).filter((k) => a[k] !== b[k]);
}

export type EnvKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * A key on a focused handle: left and right shorten or lengthen its stage (a fiftieth of the track,
 * a fifth of that with Shift); up and down raise or lower the sustain level on the decay handle.
 * Other keys, and up/down on the other handles, change nothing.
 */
export function nudgeHandle(handle: Handle, key: EnvKey, fine: boolean, values: EnvValues, ranges: EnvRanges): EnvValues {
  const step = fine ? 0.004 : 0.02;
  if (key === "ArrowUp" || key === "ArrowDown") {
    if (handle !== "decay") return values;
    return { ...values, sustain: clamp(values.sustain + (key === "ArrowUp" ? step : -step), 0, 1) };
  }
  const dir = key === "ArrowRight" ? 1 : -1;
  const stage = handle;
  const range = ranges[stage];
  const current = values[stage];
  if (range === undefined || current === undefined) return values;
  return { ...values, [stage]: valueAtPosition(positionOf(current, range) + dir * step, range) } as EnvValues;
}

const f = (n: number) => Number(n.toFixed(2));

/** The curve as an SVG path: start, attack, hold, decay, plateau, release. */
export function curvePath(points: EnvPoints): string {
  const order = [points.start, points.attack, points.hold, points.decay, points.plateauEnd, points.release].filter((p): p is Pt => p !== undefined);
  return order.map((p, i) => `${i === 0 ? "M" : "L"}${f(p.x)} ${f(p.y)}`).join(" ");
}

/** The area under the curve, closed along the baseline. */
export function fillPath(points: EnvPoints): string {
  return `${curvePath(points)} L${f(points.release.x)} ${f(points.start.y)} Z`;
}

/** Grid: `cols` vertical and `rows` horizontal lines inside the padding. */
export function gridLines(size: Size, cols = 8, rows = 3): { x: number[]; y: number[] } {
  const { pad, w, h } = inner(size);
  return {
    x: Array.from({ length: cols + 1 }, (_, i) => f(pad + (w * i) / cols)),
    y: Array.from({ length: rows + 1 }, (_, i) => f(pad + (h * i) / rows)),
  };
}

/** A canvas point from a pointer position: `rect` is the element's box on the screen, the canvas is `size` units. */
export function toCanvas(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }, size: Size): Pt {
  return {
    x: rect.width > 0 ? ((clientX - rect.left) / rect.width) * size.width : 0,
    y: rect.height > 0 ? ((clientY - rect.top) / rect.height) * size.height : 0,
  };
}
