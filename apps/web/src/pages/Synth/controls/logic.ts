// The value maths of the Synth tab's controls, with no DOM and no React, so vitest can run it in
// Node. A control is a value with a range (a ParamSpec), a taper (how the value sits along the
// travel), and gestures that move it: drag, fine drag, keys, typed entry, double tap.
//
// Value ↔ position and value → text come from @creation-studio/synth (toTrack, fromTrack,
// formatValue, stepOf), so a knob, a slider and the engine agree on where 2.8 kHz sits and what it
// prints. What lives here is what those don't cover: the gestures, the fader's dB taper and the
// meter's peak hold.
import { formatValue, fromTrack, stepOf, toTrack, type NumberSpec } from '@creation-studio/synth'
import { noteText, parseNoteName } from './note.ts'

/** A parameter's range as a control needs it. */
export type ParamSpec = NumberSpec & {
  default: number;
  /** Arrow-key and stepper size in the parameter's own units (0.5 dB). Omit for a hundredth of the travel. */
  step?: number;
  /** Shift+arrow size (0.1 dB). Defaults to a fifth of `step`. */
  fineStep?: number;
  /** PageUp/PageDown size (3 dB). Defaults to ten steps. */
  pageStep?: number;
  /** Decimals kept in the value. Defaults follow the unit. */
  decimals?: number;
  /** A dB amount that is a DEPTH, not a level (the duck): read "3.0 dB down", never "+3.0 dB". */
  depth?: boolean;
  /** A pitch in Hz: "show" prints the nearest note and cents beside the value and accepts a note name when typing; "accept" only accepts the name (a filter cutoff). */
  note?: "show" | "accept";
};

/** How a value sits along the control's travel (0 to 1). */
export type Taper = { toPos(value: number): number; fromPos(pos: number): number };

export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
export const clamp01 = (v: number) => clamp(v, 0, 1);

// ---------- ranges, snapping ----------

export function decimalsOf(spec: ParamSpec): number {
  if (spec.integer === true) return 0;
  if (spec.decimals !== undefined) return spec.decimals;
  switch (spec.unit) {
    case "%":
      return 0;
    case "Hz":
    case "dB":
    case "ms":
      return 1;
    case "s":
      return 3;
    default:
      return 2;
  }
}

const nearest = (list: readonly number[], v: number) => list.reduce((best, c) => (Math.abs(c - v) < Math.abs(best - v) ? c : best));

/** Snap to the legal values: the nearest choice, a whole number, or the parameter's decimals (`extra` more in fine mode). */
export function snapValue(v: number, spec: ParamSpec, extra = 0): number {
  if (!Number.isFinite(v)) return spec.default;
  if (spec.choices !== undefined && spec.choices.length > 0) return nearest(spec.choices, v);
  if (spec.integer === true) return Math.round(v);
  return Number(v.toFixed(decimalsOf(spec) + extra));
}

/** Clamp into the range, then snap. */
export function clampValue(v: number, spec: ParamSpec, extra = 0): number {
  return snapValue(clamp(v, spec.min, spec.max), spec, extra);
}

// ---------- tapers ----------

/** Linear, or logarithmic for frequencies: the synth package's toTrack/fromTrack. */
export function linearTaper(spec: NumberSpec): Taper {
  return { toPos: (v) => toTrack(v, spec), fromPos: (p) => fromTrack(p, spec) };
}

/** A logarithmic track for any positive range (times, and frequencies whose unit is not Hz): equal ratios are equal distances. */
export function logTaper(spec: NumberSpec): Taper {
  const lo = Math.max(spec.min, 1e-9);
  const span = Math.log(spec.max / lo);
  return {
    toPos: (v) => (v <= lo || span <= 0 ? 0 : clamp01(Math.log(v / lo) / span)),
    fromPos: (p) => lo * Math.exp(clamp01(p) * span),
  };
}

/** Fader position (0 to 1) against dB: 0 is minus infinity, 0.2 is -24, 0.4 is -12, 0.6 is -6, 0.8 is unity, 1 is +6. */
export const FADER_POINTS: readonly (readonly [number, number])[] = [
  [0, -96],
  [0.2, -24],
  [0.4, -12],
  [0.6, -6],
  [0.8, 0],
  [1, 6],
];

/** Below this a fader reads "−∞ dB". */
export const MINUS_INF_DB = -90;

export function dbTaper(points: readonly (readonly [number, number])[] = FADER_POINTS): Taper {
  const first = points[0]!, last = points[points.length - 1]!;
  return {
    toPos(db) {
      if (!(db > first[1])) return first[0];
      if (db >= last[1]) return last[0];
      for (let i = 1; i < points.length; i++) {
        const [p0, d0] = points[i - 1]!, [p1, d1] = points[i]!;
        if (db <= d1) return p0 + ((db - d0) / (d1 - d0)) * (p1 - p0);
      }
      return last[0];
    },
    fromPos(pos) {
      const p = clamp01(pos);
      for (let i = 1; i < points.length; i++) {
        const [p0, d0] = points[i - 1]!, [p1, d1] = points[i]!;
        if (p <= p1) return d0 + ((p - p0) / (p1 - p0)) * (d1 - d0);
      }
      return last[1];
    },
  };
}

export const positionOf = (value: number, spec: ParamSpec, taper: Taper = linearTaper(spec)) => clamp01(taper.toPos(value));
export const valueAt = (pos: number, spec: ParamSpec, taper: Taper = linearTaper(spec), extra = 0) =>
  clampValue(taper.fromPos(clamp01(pos)), spec, extra);

// ---------- drag ----------

/** Full range over this many pixels of vertical travel. */
export const DRAG_TRAVEL = 200;
/** Fine mode: one tenth of the speed. */
export const FINE_FACTOR = 0.1;
/** A press that moves less than this (in total) is a tap, not a drag. */
export const TAP_SLOP = 4;

/** Move a position by `amount` pixels toward the maximum (up for a knob, right for a horizontal fader). */
export function dragPosition(pos: number, amount: number, opts: { travel?: number; fine?: boolean } = {}): number {
  const travel = opts.travel !== undefined && opts.travel > 0 ? opts.travel : DRAG_TRAVEL;
  return clamp01(pos + (amount / travel) * (opts.fine === true ? FINE_FACTOR : 1));
}

/** The value after dragging `amount` pixels from `startValue`, in one go. Gestures use dragMove, which handles fine mode switching mid-drag. */
export function dragValue(startValue: number, amount: number, spec: ParamSpec, opts: { travel?: number; fine?: boolean; taper?: Taper } = {}): number {
  const taper = opts.taper ?? linearTaper(spec);
  return valueAt(dragPosition(positionOf(startValue, spec, taper), amount, opts), spec, taper, opts.fine === true ? 1 : 0);
}

// ---------- taps ----------

export type Tap = { t: number; x: number; y: number };
export const DOUBLE_TAP_MS = 350;
export const DOUBLE_TAP_PX = 24;
export const TAP_MS = 350;

/** Two taps close enough in time and place. `prev` is the earlier tap, if any. */
export function isDoubleTap(prev: Tap | undefined, next: Tap, opts: { ms?: number; px?: number } = {}): boolean {
  if (prev === undefined) return false;
  const dt = next.t - prev.t;
  if (dt < 0 || dt > (opts.ms ?? DOUBLE_TAP_MS)) return false;
  return Math.hypot(next.x - prev.x, next.y - prev.y) <= (opts.px ?? DOUBLE_TAP_PX);
}

/** A press that came up soon and near where it went down. */
export function isTap(down: Tap, up: Tap, opts: { ms?: number; px?: number } = {}): boolean {
  return up.t - down.t <= (opts.ms ?? TAP_MS) && Math.hypot(up.x - down.x, up.y - down.y) <= (opts.px ?? TAP_SLOP * 2);
}

// ---------- one drag gesture, as pure state ----------

export type Drag = {
  /** The unsnapped position, so slow drags aren't stalled by snapping. */
  pos: number;
  value: number;
  startValue: number;
  /** Total pixels the pointer has moved since going down. */
  travelled: number;
  down: Tap;
};

export function dragStart(value: number, spec: ParamSpec, taper: Taper, down: Tap): Drag {
  return { pos: positionOf(value, spec, taper), value, startValue: value, travelled: 0, down };
}

/** One pointer move of `amount` pixels toward the maximum. Movement inside the tap slop doesn't change the value. */
export function dragMove(d: Drag, amount: number, spec: ParamSpec, taper: Taper, opts: { travel?: number; fine?: boolean } = {}): Drag {
  const before = d.travelled, after = before + Math.abs(amount);
  if (after <= TAP_SLOP) return { ...d, travelled: after };
  const counted = before >= TAP_SLOP ? amount : Math.sign(amount) * (after - TAP_SLOP);
  const pos = dragPosition(d.pos, counted, opts);
  return { ...d, pos, value: valueAt(pos, spec, taper, opts.fine === true ? 1 : 0), travelled: after };
}

export type DragEnd =
  /** The drag ended on a new value: commit it once. */
  | { kind: "commit"; value: number }
  /** A double tap: back to the default. */
  | { kind: "reset"; value: number }
  /** A single tap: remember it, a second one may follow. */
  | { kind: "tap"; tap: Tap }
  | { kind: "none" };

export function dragEnd(d: Drag, up: Tap, prevTap: Tap | undefined, spec: ParamSpec): DragEnd {
  if (d.travelled > TAP_SLOP) return d.value !== d.startValue ? { kind: "commit", value: d.value } : { kind: "none" };
  if (!isTap(d.down, up)) return { kind: "none" };
  // The gap that counts is from the first tap's release to this tap's press.
  return isDoubleTap(prevTap, { t: d.down.t, x: up.x, y: up.y }) ? { kind: "reset", value: spec.default } : { kind: "tap", tap: up };
}

// ---------- keys ----------

export type NudgeKind = "up" | "down" | "pageUp" | "pageDown" | "home" | "end";

export function keyToNudge(key: string): NudgeKind | undefined {
  switch (key) {
    case "ArrowUp":
    case "ArrowRight":
      return "up";
    case "ArrowDown":
    case "ArrowLeft":
      return "down";
    case "PageUp":
      return "pageUp";
    case "PageDown":
      return "pageDown";
    case "Home":
      return "home";
    case "End":
      return "end";
    default:
      return undefined;
  }
}

/** The value-space step, when the parameter has one: an explicit `step`, or 1 for whole numbers. */
export function valueStep(spec: ParamSpec): number | undefined {
  return spec.step ?? (spec.integer === true ? stepOf(spec) : undefined);
}

/** One key press. Arrows move one step (a hundredth of the travel unless the parameter sets a step), Shift makes it fine, PageUp/PageDown move ten steps, Home/End go to the ends. */
export function nudge(value: number, kind: NudgeKind, spec: ParamSpec, opts: { fine?: boolean; taper?: Taper } = {}): number {
  if (kind === "home") return clampValue(spec.min, spec);
  if (kind === "end") return clampValue(spec.max, spec);
  const dir = kind === "up" || kind === "pageUp" ? 1 : -1;
  const page = kind === "pageUp" || kind === "pageDown";
  const fine = opts.fine === true;

  if (spec.choices !== undefined && spec.choices.length > 0) {
    const list = [...spec.choices].sort((a, b) => a - b);
    const at = list.indexOf(nearest(list, value));
    return list[clamp(at + dir * (page ? 10 : 1), 0, list.length - 1)]!;
  }

  const step = valueStep(spec);
  if (step !== undefined) {
    const small = spec.fineStep ?? (spec.integer === true ? step : step / 5);
    const grid = fine && !page ? small : step;
    const amount = page ? (spec.pageStep ?? step * 10) : grid;
    // Land on the grid, so 0.1 dB steps don't drift into 0.30000000000000004.
    return clampValue(Math.round((value + dir * amount) / grid) * grid, spec, fine ? 1 : 0);
  }

  const taper = opts.taper ?? linearTaper(spec);
  const amount = page ? 0.1 : fine ? 0.001 : 0.01;
  return valueAt(positionOf(value, spec, taper) + dir * amount, spec, taper, fine ? 1 : 0);
}

// ---------- typed entry ----------

export type EntryResult = { ok: true; value: number; clamped: boolean } | { ok: false; reason: string };

/** Suffixes that scale a typed number, by the parameter's unit. */
const UNIT_SUFFIXES: Record<string, Record<string, number>> = {
  Hz: { hz: 1, khz: 1000, k: 1000 },
  dB: { db: 1 },
  ms: { ms: 1, s: 1000 },
  s: { s: 1, ms: 0.001 },
};

export function entryExample(spec: ParamSpec): string {
  switch (spec.unit) {
    case "Hz":
      return spec.note === undefined ? "1200, 1.2k or 1.2 kHz" : "48, 1.2k, 1.2 kHz or a note like F1";
    case "dB":
      return "-3 or -3 dB";
    case "%":
      return "35 or 35%";
    case "ms":
      return "120 or 0.12 s";
    default:
      return spec.integer === true ? "12" : "0.5";
  }
}

/** What the number-entry field accepts: "1200", "1.2k", "1.2 kHz", "-3 dB", "35%", "−inf". Out-of-range numbers are clamped and flagged. */
export function parseEntry(text: string, spec: ParamSpec, taper: Taper = linearTaper(spec)): EntryResult {
  const cleaned = text.trim().toLowerCase().replace(/[−–—]/g, "-").replace(/\s+/g, " ");
  if (cleaned === "") return { ok: false, reason: `Type a value, like ${entryExample(spec)}.` };
  const unitWord = spec.unit === undefined ? "a number" : spec.unit;

  if (/^-?\s?(inf|infinity|∞)(\s?db)?$/.test(cleaned)) {
    return spec.unit === "dB" && cleaned.startsWith("-")
      ? { ok: true, value: clampValue(spec.min, spec), clamped: false }
      : { ok: false, reason: `Try ${entryExample(spec)}.` };
  }

  if (spec.unit === "Hz" && spec.note !== undefined) {
    const hz = parseNoteName(cleaned);
    if (hz !== undefined) return { ok: true, value: clampValue(hz, spec, 1), clamped: hz < spec.min || hz > spec.max };
  }

  const m = /^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s?(.*)$/.exec(cleaned);
  if (m === null) return { ok: false, reason: `That isn't ${spec.unit === undefined ? "a number" : "a value in " + unitWord}. Try ${entryExample(spec)}.` };
  const number = Number(m[1]!.replace(",", "."));
  if (!Number.isFinite(number)) return { ok: false, reason: `That isn't a number. Try ${entryExample(spec)}.` };
  const suffix = m[2]!.trim();

  let value = number;
  if (suffix === "%") {
    if (spec.unit !== "%") {
      // A percentage of the control's travel.
      const pos = number / 100;
      const inside = pos >= 0 && pos <= 1;
      return { ok: true, value: valueAt(pos, spec, taper), clamped: !inside };
    }
  } else if (suffix !== "") {
    const scale = spec.unit === undefined ? undefined : UNIT_SUFFIXES[spec.unit]?.[suffix] ?? (suffix === spec.unit.toLowerCase() ? 1 : undefined);
    if (scale === undefined) return { ok: false, reason: `That doesn't look like ${unitWord}. Try ${entryExample(spec)}.` };
    value = number * scale;
  }

  const value2 = clampValue(value, spec, 1);
  return { ok: true, value: value2, clamped: value < spec.min || value > spec.max };
}

// ---------- text ----------

/** "−1.5 dB", "+1.2 dB", "0.0 dB", "−∞ dB". */
export function formatDb(db: number, decimals = 1): string {
  if (db <= MINUS_INF_DB) return "−∞ dB";
  const body = Math.abs(db).toFixed(decimals);
  const sign = Number(body) === 0 ? "" : db < 0 ? "−" : "+";
  return `${sign}${body} dB`;
}

/** The tape text for a value. Fine mode adds a decimal. Everything but dB and % is the synth package's formatValue. */
export function formatParam(value: number | undefined, spec: ParamSpec, opts: { fine?: boolean } = {}): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  const fine = opts.fine === true;
  if (spec.unit === "dB" && spec.depth === true) return value <= 0 ? "off" : `${value.toFixed(fine ? 2 : 1)} dB down`;
  if (spec.unit === "dB") return formatDb(value, fine ? 2 : 1);
  if (spec.unit === "%") return `${value.toFixed(fine ? 1 : 0)} %`;
  if (spec.unit === "s" && spec.integer !== true && spec.choices === undefined) return formatSeconds(value, fine);
  if (fine && spec.integer !== true && spec.choices === undefined) {
    if (spec.unit === "Hz") return value >= 1000 ? `${(value / 1000).toFixed(3)} kHz` : `${value.toFixed(2)} Hz`;
    return `${value.toFixed(decimalsOf(spec) + 1)}${spec.unit === undefined ? "" : ` ${spec.unit}`}`;
  }
  const text = formatValue(value, spec);
  // A pitch also names its note: "48.0 Hz · G1 −36c". Fine mode leaves it off (the tape shows one more decimal).
  if (spec.unit === "Hz" && spec.note === "show") {
    const note = noteText(value);
    if (note !== undefined) return `${text} · ${note}`;
  }
  return text;
}

/** Times under a second read in milliseconds ("0.5 ms", "120 ms"), longer ones in seconds. */
export function formatSeconds(seconds: number, fine = false): string {
  const ms = seconds * 1000;
  if (Math.abs(seconds) >= 1) return `${seconds.toFixed(fine ? 3 : 2)} s`;
  if (Math.abs(ms) < 10 || fine) return `${ms.toFixed(1)} ms`;
  return `${Math.round(ms)} ms`;
}

/** The number in the entry field (no unit; the unit sits beside the field). */
export function entryText(value: number, spec: ParamSpec): string {
  if (spec.unit === "dB" && value <= MINUS_INF_DB) return "−∞";
  return String(Number(value.toFixed(decimalsOf(spec) + 1)));
}

// ---------- meters ----------

/** Peak level (linear, 1 = 0 dBFS) to dBFS. */
export const levelToDb = (level: number) => (level > 1e-6 ? 20 * Math.log10(level) : -120);
export const METER_FLOOR_DB = -60;
/** Where a peak level fills a meter (0 to 1): -60 dBFS at the bottom, 0 dBFS at the top. */
export const meterFraction = (level: number) => clamp01((levelToDb(level) - METER_FLOOR_DB) / -METER_FLOOR_DB);
/** At or over full scale. */
export const isClipLevel = (level: number) => level >= 1;

export type PeakState = { peak: number; heldAt: number; at: number };
export const PEAK_HOLD_MS = 2000;

/** Peak hold: the line stays at the highest fill for two seconds, then falls. */
export function holdPeak(state: PeakState | undefined, fill: number, now: number, holdMs = PEAK_HOLD_MS, fallPerSec = 0.6): PeakState {
  if (state === undefined || fill >= state.peak) return { peak: fill, heldAt: now, at: now };
  const released = state.heldAt + holdMs;
  if (now <= released) return { ...state, at: now };
  const fallen = (fallPerSec * (now - Math.max(state.at, released))) / 1000;
  return { peak: Math.max(fill, state.peak - fallen), heldAt: state.heldAt, at: now };
}

/** Quick to rise, slow to fall: what a meter bar shows. */
export const smoothFill = (previous: number, fill: number, release = 0.85) => (fill >= previous ? fill : previous * release + fill * (1 - release));

