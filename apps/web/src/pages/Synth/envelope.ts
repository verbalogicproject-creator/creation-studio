// The geometry of the AHDSR envelope editor: envelope values <-> points on a canvas, hit testing,
// dragging and keys, clamping. No DOM, no React, so vitest checks it in Node.
//
// The drawing follows the design (components.md, spec 4): four round handles (attack end, hold end,
// decay end which also sets the sustain level, release end) on a curve drawn from the values.
//
// TIME AXIS. Stage widths are LINEAR in time, on a window that fits the current envelope with
// headroom (fitWindow: twice the total of attack, hold, decay and release, never under 40 ms). A short
// psytrance envelope (tens to hundreds of ms) therefore fills the canvas and 30 px of drag is a few
// tens of ms, not a jump of a decade. The window is fixed for the length of a gesture and recomputed
// when it ends, so the curve never moves under the finger. A stage never draws narrower than MIN_STAGE
// units, so a 1 ms attack is still a point you can grab; a drag is RELATIVE (it starts from the value
// the stage has), so that minimum causes no jump. Fine mode moves a tenth as far per pixel.
//
// The hold handle is drawn as a small tab above the curve (HOLD_TAB units up) so that with hold 0 it
// does not sit on the attack handle: each has its own hit area.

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
  /** Tempo sync only: where the release HANDLE sits (the start of the release ramp), because the ramp's end is fixed at the step's end. */
  releaseGrip?: Pt;
};

export const DEFAULT_PAD = 16;
/** Radius of the touch target around a handle: 22 gives the design's 44 x 44. */
export const HIT_RADIUS = 22;
export const HANDLE_RADIUS = 7;
/** How far above the curve the hold tab is drawn. */
export const HOLD_TAB = 12;
/** A drag in fine mode moves this fraction as far. */
export const FINE_FACTOR = 0.1;
/** The narrowest a stage is drawn, in canvas units. */
export const MIN_STAGE = 9;
/** The sustain plateau's share of the drawing width. */
const PLATEAU = 0.14;
/** The shortest window, seconds. */
const MIN_WINDOW = 0.04;
/** The window is this many times the envelope's own length. */
const HEADROOM = 2;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const inner = (size: Size) => {
  const pad = size.pad ?? DEFAULT_PAD;
  return { pad, w: Math.max(1, size.width - 2 * pad), h: Math.max(1, size.height - 2 * pad) };
};

/** Where a time sits along its parameter range, 0..1 (log when the range starts above zero). Used by the keys, not by the drawing. */
export function positionOf(value: number, range: Range): number {
  if (range.max <= range.min) return 0;
  if (range.min > 0) return clamp(Math.log(Math.max(value, range.min) / range.min) / Math.log(range.max / range.min), 0, 1);
  return clamp((value - range.min) / (range.max - range.min), 0, 1);
}

/** The time at a position along its parameter range, 0..1. The inverse of positionOf. */
export function valueAtPosition(pos: number, range: Range): number {
  const p = clamp(pos, 0, 1);
  if (range.min > 0) return range.min * (range.max / range.min) ** p;
  return range.min + p * (range.max - range.min);
}

/** The seconds the canvas spans for these values: the envelope's own length with headroom. Recomputed when a gesture ends. */
export function fitWindow(values: EnvValues): number {
  return Math.max(MIN_WINDOW, HEADROOM * (values.attack + (values.hold ?? 0) + values.decay + values.release));
}

/** Canvas units per second, and the width the four time stages may use in all. */
function scale(size: Size, window: number) {
  const { w } = inner(size);
  const timeWidth = w * (1 - PLATEAU);
  return { timeWidth, perSecond: timeWidth / window, plateau: w * PLATEAU };
}

const stageWidth = (t: number, perSecond: number) => Math.max(MIN_STAGE, t * perSecond);

const levelToY = (level: number, size: Size) => {
  const { pad, h } = inner(size);
  return pad + (1 - clamp(level, 0, 1)) * h;
};

/** The points of the curve for these values, on the window (default: the fitted one). */
export function layout(values: EnvValues, ranges: EnvRanges, size: Size, window = fitWindow(values)): EnvPoints {
  const { pad } = inner(size);
  const k = scale(size, window);
  const hasHold = ranges.hold !== undefined && values.hold !== undefined;
  const base = levelToY(0, size), top = levelToY(1, size), sus = levelToY(values.sustain, size);
  const start = { x: pad, y: base };
  const attack = { x: start.x + stageWidth(values.attack, k.perSecond), y: top };
  const hold = hasHold ? { x: attack.x + stageWidth(values.hold!, k.perSecond), y: top } : undefined;
  const decay = { x: (hold ?? attack).x + stageWidth(values.decay, k.perSecond), y: sus };
  const plateauEnd = { x: decay.x + k.plateau, y: sus };
  const release = { x: plateauEnd.x + stageWidth(values.release, k.perSecond), y: base };
  return { start, attack, ...(hold === undefined ? {} : { hold }), decay, plateauEnd, release };
}

/** The handles that exist for these points, in keyboard order (attack, hold, decay, release). */
export const handlesOf = (points: EnvPoints): Handle[] => (["attack", "hold", "decay", "release"] as const).filter((h) => points[h] !== undefined);

/** Where a handle is DRAWN (and grabbed): the hold handle is a tab above the curve, the others sit on it. */
export function displayPoint(points: EnvPoints, handle: Handle): Pt {
  if (handle === "release" && points.releaseGrip !== undefined) return points.releaseGrip;
  const p = points[handle]!;
  return handle === "hold" ? { x: p.x, y: p.y - HOLD_TAB } : p;
}

/** The handle nearest to (x, y) within `radius`, or undefined. Where two are equally near, the earlier one wins. */
export function hitTest(points: EnvPoints, x: number, y: number, radius = HIT_RADIUS): Handle | undefined {
  let best: Handle | undefined;
  let bestD = Infinity;
  for (const h of handlesOf(points)) {
    const p = displayPoint(points, h);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= radius && d < bestD - 1e-9) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

/**
 * Move a handle by (dx, dy) canvas units and return the new values. RELATIVE to `values`, on the given
 * window (keep it fixed during a gesture). Only the stage the handle ends changes (the decay handle
 * also moves the sustain level). Times are clamped into their range and into the room left on the
 * canvas; fine mode moves a tenth as far.
 */
export function dragBy(handle: Handle, dx: number, dy: number, values: EnvValues, ranges: EnvRanges, size: Size, window: number, fine = false): EnvValues {
  const k = scale(size, window);
  const f = fine ? FINE_FACTOR : 1;
  const { h } = inner(size);
  const at = layout(values, ranges, size, window);
  const stageOf = { attack: "attack", hold: "hold", decay: "decay", release: "release" } as const;
  const stage = stageOf[handle];
  const range = ranges[stage];
  if (range === undefined || values[stage] === undefined) return values;
  // The room left for this stage: the canvas end, less what comes after it.
  const after = handle === "attack" ? [values.hold, values.decay, values.release] : handle === "hold" ? [values.decay, values.release] : handle === "decay" ? [values.release] : [];
  const later = after.reduce<number>((sum, t) => sum + (t === undefined ? 0 : stageWidth(t, k.perSecond)), 0) + (handle === "release" ? 0 : k.plateau);
  const begin = handle === "attack" ? at.start.x : handle === "hold" ? at.attack.x : handle === "decay" ? (at.hold ?? at.attack).x : at.plateauEnd.x;
  const end = (size.pad ?? DEFAULT_PAD) + inner(size).w;
  const room = Math.max(MIN_STAGE, end - begin - later);
  const seconds = clamp(values[stage]! + (dx * f) / k.perSecond, range.min, Math.max(range.min, Math.min(range.max, room / k.perSecond)));
  const next = { ...values, [stage]: seconds } as EnvValues;
  return handle === "decay" ? { ...next, sustain: clamp(values.sustain - (dy * f) / h, 0, 1) } : next;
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

// ---------- tempo sync ----------
//
// With `sync` on (psybass 0.3.0) the whole envelope is ONE STEP, a 1/16 note = 15000 / bpm ms, and the canvas
// spans exactly that step. Attack and hold are times (ms, clamped so they fit the step). Decay and release are
// SHARES (0..1) of the time left after attack and hold: decay is sync_decay * rem and release is sync_release * rem,
// the sustain level holds between them, and when the two shares add up to more than 1 the release wins and the
// decay is shortened (as the module does). The release ramp always ends at the step's end, so its handle sits at the
// START of the ramp and dragging it left lengthens the release. `EnvValues.decay` and `.release` hold the shares here.

/** One step in seconds: a 1/16 note at `bpm`. */
export const stepSeconds = (bpm: number): number => 15 / Math.max(1, bpm);

/** "1/16 · 103 ms @ 145": the label under the graph. */
export function stepLabel(bpm: number): string {
  const ms = Math.round(stepSeconds(bpm) * 1000);
  const b = Number.isInteger(bpm) ? String(bpm) : bpm.toFixed(1);
  return `1/16 · ${ms} ms @ ${b}`;
}

/** The decay share that counts: the release wins when the shares add up to more than 1. */
export const effectiveDecayShare = (decay: number, release: number): number => Math.min(clamp(decay, 0, 1), 1 - clamp(release, 0, 1));

/** The time left after attack and hold, in seconds (never negative). */
const remaining = (step: number, v: EnvValues) => Math.max(0, step - v.attack - (v.hold ?? 0));

/** The points of the curve in sync mode: the whole canvas width is `step` seconds. */
export function layoutSync(values: EnvValues, ranges: EnvRanges, size: Size, step: number): EnvPoints {
  const { pad, w } = inner(size);
  const hasHold = ranges.hold !== undefined && values.hold !== undefined;
  const perSecond = w / step;
  const base = levelToY(0, size), top = levelToY(1, size), sus = levelToY(values.sustain, size);
  const start = { x: pad, y: base };
  const attack = { x: pad + clamp(values.attack, 0, step) * perSecond, y: top };
  const hold = hasHold ? { x: attack.x + clamp(values.hold!, 0, step - values.attack) * perSecond, y: top } : undefined;
  const rem = remaining(step, values) * perSecond;
  const from = (hold ?? attack).x;
  const decay = { x: from + effectiveDecayShare(values.decay, values.release) * rem, y: sus };
  const plateauEnd = { x: pad + w - clamp(values.release, 0, 1) * rem, y: sus };
  const release = { x: pad + w, y: base };
  return { start, attack, ...(hold === undefined ? {} : { hold }), decay, plateauEnd, release, releaseGrip: plateauEnd };
}

/**
 * Move a handle by (dx, dy) canvas units in sync mode. Attack and hold move in seconds (hold and attack may not pass
 * the step); the decay handle moves the decay share (and the sustain level with dy), the release handle the release
 * share (left = longer). Fine mode moves a tenth as far. Relative, like dragBy.
 */
export function dragBySync(handle: Handle, dx: number, dy: number, values: EnvValues, ranges: EnvRanges, size: Size, step: number, fine = false): EnvValues {
  const { w, h } = inner(size);
  const f = fine ? FINE_FACTOR : 1;
  const perSecond = w / step;
  const remW = Math.max(1, remaining(step, values) * perSecond);
  switch (handle) {
    case "attack":
      return { ...values, attack: clamp(values.attack + (dx * f) / perSecond, ranges.attack.min, Math.max(ranges.attack.min, Math.min(ranges.attack.max, step - (values.hold ?? 0)))) };
    case "hold":
      return ranges.hold === undefined || values.hold === undefined ? values : { ...values, hold: clamp(values.hold + (dx * f) / perSecond, ranges.hold.min, Math.max(ranges.hold.min, Math.min(ranges.hold.max, step - values.attack))) };
    case "decay":
      return { ...values, decay: clamp(values.decay + (dx * f) / remW, 0, 1 - clamp(values.release, 0, 1)), sustain: clamp(values.sustain - (dy * f) / h, 0, 1) };
    case "release":
      return { ...values, release: clamp(values.release - (dx * f) / remW, 0, 1) };
  }
}

/** A key on a focused handle in sync mode: decay and release move a fiftieth of the step's remainder; attack and hold as in free mode. */
export function nudgeHandleSync(handle: Handle, key: EnvKey, fine: boolean, values: EnvValues, ranges: EnvRanges): EnvValues {
  if (handle === "attack" || handle === "hold") return nudgeHandle(handle, key, fine, values, ranges);
  const step = fine ? 0.004 : 0.02;
  if (handle === "decay" && (key === "ArrowUp" || key === "ArrowDown")) return { ...values, sustain: clamp(values.sustain + (key === "ArrowUp" ? step : -step), 0, 1) };
  if (key === "ArrowUp" || key === "ArrowDown") return values;
  const dir = key === "ArrowRight" ? 1 : -1;
  return handle === "decay" ? { ...values, decay: clamp(values.decay + dir * step, 0, 1 - clamp(values.release, 0, 1)) } : { ...values, release: clamp(values.release - dir * step, 0, 1) };
}

/** The time axis of a graph: free (a window that fits the envelope) or one tempo step. */
export type Axis = { mode: "free"; window: number } | { mode: "sync"; step: number };
export const layoutAxis = (values: EnvValues, ranges: EnvRanges, size: Size, axis: Axis): EnvPoints => (axis.mode === "sync" ? layoutSync(values, ranges, size, axis.step) : layout(values, ranges, size, axis.window));
export const dragAxis = (handle: Handle, dx: number, dy: number, values: EnvValues, ranges: EnvRanges, size: Size, axis: Axis, fine = false): EnvValues =>
  axis.mode === "sync" ? dragBySync(handle, dx, dy, values, ranges, size, axis.step, fine) : dragBy(handle, dx, dy, values, ranges, size, axis.window, fine);
