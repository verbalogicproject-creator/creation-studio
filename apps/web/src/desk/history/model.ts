// The History window's pure parts (DK5): the ring of spectra, the surface geometry update, the mode choice and the hover maths.
// No DOM, no React, no three.
import { noteText } from "../../pages/Synth/controls/note.ts";

export const ROWS = 256;
export const BANDS = 128;
/** One row every 80 ms: 256 rows are about 20 s. */
export const ROW_MS = 80;
export const FLOOR_DB = -90;
export const F_MIN = 20;
export const F_MAX = 20000;

/** The last `rows` spectra. Row 0 of `at` is the newest. */
export class SpectrumRing {
  readonly data: Float32Array;
  /** Spectra pushed since the start (also the version: it changes with every push). */
  pushed = 0;
  constructor(readonly rows = ROWS, readonly bands = BANDS) {
    this.data = new Float32Array(rows * bands).fill(FLOOR_DB);
  }
  get count(): number { return Math.min(this.pushed, this.rows); }
  push(bands: ArrayLike<number>): void {
    const at = (this.pushed % this.rows) * this.bands;
    for (let i = 0; i < this.bands; i++) { const v = bands[i]; this.data[at + i] = v !== undefined && Number.isFinite(v) ? v : FLOOR_DB; }
    this.pushed++;
  }
  /** The row `age` steps back (0 = newest) as a view into the ring, or undefined when it is older than the ring holds. */
  at(age: number): Float32Array | undefined {
    if (age < 0 || age >= this.count) return undefined;
    const slot = (((this.pushed - 1 - age) % this.rows) + this.rows) % this.rows;
    return this.data.subarray(slot * this.bands, (slot + 1) * this.bands);
  }
  clear(): void { this.data.fill(FLOOR_DB); this.pushed = 0; }
}

/** 0..1 of a level, -90..0 dB. */
export const levelOf = (db: number): number => Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB));

/** Frequency of band `i` (its centre), 128 log bands from 20 Hz to 20 kHz. */
export const bandHz = (i: number, bands = BANDS): number => F_MIN * (F_MAX / F_MIN) ** ((i + 0.5) / bands);

export type Mode = "surface" | "ridges" | "flat";
export type ModeChoice = { mode: Mode; forced: boolean; reason?: string };

/** Flat is forced under reduced motion and without WebGL, and says why; otherwise the chosen mode stands. */
export function chooseMode(wanted: Mode, env: { reducedMotion: boolean; webgl: boolean }): ModeChoice {
  if (wanted === "flat") return { mode: "flat", forced: false };
  if (env.reducedMotion) return { mode: "flat", forced: true, reason: "Flat view: your system asks for reduced motion." };
  if (!env.webgl) return { mode: "flat", forced: true, reason: "Flat view: this browser has no WebGL." };
  return { mode: wanted, forced: false };
}

/** Is WebGL there? Checked once with a throwaway canvas. */
export function hasWebGL(doc: Document | undefined = typeof document === "undefined" ? undefined : document): boolean {
  if (!doc) return false;
  try {
    const c = doc.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch { return false; }
}

/** The surface is `width` wide (frequency), `depth` deep (time) and `height` tall (level), centred on x and z. */
export const SURFACE = { width: 2, depth: 1.4, height: 0.5 } as const;

/** A fresh position array: x and z fixed (x: log frequency, z: age, newest at +depth/2 in front), y at the floor. */
export function surfacePositions(rows = ROWS, bands = BANDS): Float32Array {
  const p = new Float32Array(rows * bands * 3);
  for (let r = 0; r < rows; r++) for (let b = 0; b < bands; b++) {
    const o = (r * bands + b) * 3;
    p[o] = (b / (bands - 1) - 0.5) * SURFACE.width;
    p[o + 2] = (0.5 - r / (rows - 1)) * SURFACE.depth;
  }
  return p;
}

/** Triangle indices of the grid. */
export function surfaceIndex(rows = ROWS, bands = BANDS): Uint32Array {
  const idx = new Uint32Array((rows - 1) * (bands - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) for (let b = 0; b < bands - 1; b++) {
    const a = r * bands + b, c = a + bands;
    idx[k++] = a; idx[k++] = c; idx[k++] = a + 1;
    idx[k++] = a + 1; idx[k++] = c; idx[k++] = c + 1;
  }
  return idx;
}

/**
 * Rewrite the level (y) of the rows in `position` that the ring's pushes since `since` changed. Row r of the surface is the
 * spectrum r steps back, so a push moves every row one step: all rows change, and only the y values are written (x and z are
 * fixed). With no new push nothing is written. Returns the number of rows written (0 when nothing was pushed since `since`; the caller then keeps `since` and nothing is allocated).
 */
export function updateSurface(position: Float32Array, ring: SpectrumRing, since: number): number {
  if (ring.pushed === since) return 0;
  // Every row moved (or is new): rows beyond the data stay at the floor.
  for (let r = 0; r < ring.rows; r++) {
    const row = ring.at(r);
    for (let b = 0; b < ring.bands; b++) position[(r * ring.bands + b) * 3 + 1] = (row ? levelOf(row[b]!) : 0) * SURFACE.height;
  }
  return ring.rows;
}

export type Hover = { hz: number; note: string | undefined; db: number; secondsAgo: number };

/** Frequency of a pointer x position (0..1 across the plot, log axis). */
export const hzOfX = (x: number): number => F_MIN * (F_MAX / F_MIN) ** Math.min(1, Math.max(0, x));
/** The band under x (0..1). */
export const bandOfX = (x: number, bands = BANDS): number => Math.min(bands - 1, Math.max(0, Math.floor(Math.min(1, Math.max(0, x)) * bands)));

/** What the pointer reads at a frequency position `f` (0..1, log axis) and a row `age`. */
export function hoverAt(ring: SpectrumRing, f: number, age: number, rowMs = ROW_MS): Hover | undefined {
  const row = ring.at(age);
  if (!row) return undefined;
  const band = bandOfX(f, ring.bands);
  const hz = hzOfX((band + 0.5) / ring.bands);
  return { hz, note: noteText(hz), db: row[band]!, secondsAgo: (age * rowMs) / 1000 };
}

/** Flat and Ridges: time runs left (old) to right (new); `t` is 0..1 across the plot. */
export const ageOfT = (t: number, rows = ROWS): number => Math.min(rows - 1, Math.max(0, Math.round((1 - t) * (rows - 1))));
