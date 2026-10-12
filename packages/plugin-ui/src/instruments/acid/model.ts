// Acid's pure maths (IF): the filter ride across one bar of sixteen steps, and the plan for "Play the line". No React, no
// DOM: the face and its tests use these.

/** One step of the line as the face reads it from the song's pattern (undefined is a rest). */
export type LineStep = { pitch: number; accent: boolean; slide: boolean } | undefined;

export type RideValues = { cutoff: number; envMod: number; accent: number; decay: number; decaySync: number };

export const RIDE_LO = 200, RIDE_HI = 12000;

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** One sixteenth in seconds at a tempo. */
export const sixteenth = (bpm: number) => 15 / Math.max(1, bpm);

/** The decay's time constant: the sixteenths when Decay sync is set (it rules, the Decay knob dims), else the Decay knob. */
export const decayTau = (v: Pick<RideValues, "decay" | "decaySync">, step: number) => (v.decaySync > 0 ? v.decaySync * step / 3 : v.decay / 5);

/** The highest the envelope takes the cutoff (before any accent kick). */
export const ridePeak = (v: Pick<RideValues, "cutoff" | "envMod">) => Math.min(RIDE_HI, v.cutoff * (1 + 6 * v.envMod));

/** Hz to 0 (200 Hz) .. 1 (12 kHz) on the glass's log axis. */
export const rideNorm = (hz: number) => Math.log(clamp(hz, RIDE_LO, RIDE_HI) / RIDE_LO) / Math.log(RIDE_HI / RIDE_LO);

/** A note that the step before it slides into does not restart the envelope (the bar wraps round). */
export const restarts = (steps: readonly LineStep[], i: number) => {
  const s = steps[i], prev = steps[(i + steps.length - 1) % steps.length];
  return s !== undefined && !(prev?.slide === true);
};

export const RIDE_SAMPLES = 12;

/**
 * The cutoff across the bar, `RIDE_SAMPLES` points per step as [position 0..1, Hz]. A 303-style sketch: every note that does
 * not slide in restarts the filter envelope; an accent adds a sharper extra kick that builds when accents come close
 * together; the envelope decays by `decayTau`. `marks` are the steps whose accent spikes.
 */
export function rideAt(steps: readonly LineStep[], v: RideValues, step: number): { points: [number, number][]; marks: number[] } {
  const n = steps.length || 16, points: [number, number][] = [], marks: number[] = [];
  const tau = Math.max(1e-3, decayTau(v, step));
  let env = 0, build = 0;
  for (let i = 0; i < n; i++) {
    const s = steps[i];
    if (restarts(steps, i)) {
      env = 1;
      build = s!.accent ? Math.min(1, build * 0.6 + v.accent) : build * 0.4;
      if (s!.accent) marks.push(i);
    }
    for (let k = 0; k < RIDE_SAMPLES; k++) {
      const t = k / RIDE_SAMPLES * step, e = env * Math.exp(-t / tau), a = build * Math.exp(-t / (step / 4));
      points.push([(i + k / RIDE_SAMPLES) / n, Math.min(RIDE_HI, v.cutoff * (1 + 6 * v.envMod * e + 4 * a))]);
    }
    env *= Math.exp(-step / tau);
  }
  return { points, marks };
}

/** The pattern's steps as the line reads them. */
export const lineOf = (cells: readonly ({ pitch: number; accent: boolean; slide: boolean } | undefined)[]): LineStep[] =>
  cells.map((n) => (n ? { pitch: n.pitch, accent: n.accent, slide: n.slide } : undefined));

// ---------- playing the line ----------

/** How long a note that does not slide sounds, as a share of its step. */
export const GATE = 0.8;

export type Tick = {
  /** A note still held that must stop before this one starts (the same pitch again). */
  offFirst?: number;
  on?: { pitch: number; accent: boolean };
  /** The held note that stops once the new one has started: a slide is legato. A rest stops it. */
  offAfter?: number;
  /** The note held after this tick. */
  held: number | undefined;
  /** Stop the note after `GATE` of the step (a note that does not slide). */
  gated: boolean;
};

/** What to do at step `i` of the line given the note still held from before. */
export function tickPlan(steps: readonly LineStep[], i: number, held: number | undefined): Tick {
  const s = steps[i];
  if (!s) return { ...(held !== undefined ? { offAfter: held } : {}), held: undefined, gated: false };
  return {
    ...(held === s.pitch ? { offFirst: held } : {}),
    on: { pitch: s.pitch, accent: s.accent },
    ...(held !== undefined && held !== s.pitch ? { offAfter: held } : {}),
    held: s.pitch,
    gated: !s.slide,
  };
}

/** True when the line has a note to play. */
export const hasNotes = (steps: readonly LineStep[]) => steps.some((s) => s !== undefined);
