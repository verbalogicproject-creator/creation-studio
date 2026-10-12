// Psy Bass's pure maths (IF): the amp envelope over one sixteenth, the filter line on a log axis, and the four glass
// handles' mapping from a point on the glass to parameter values. No React, no DOM: the face and its tests use these.

/** The amp envelope's parameters as the face reads them. `sync` locks decay and release to shares of one sixteenth. */
export type Amp = { attack: number; hold: number; decay: number; sustain: number; release: number; sync: boolean; syncDecay: number; syncRelease: number };

/** The filter as the face reads it. `link` makes the filter follow the amp envelope. */
export type Filter = { cutoff: number; amount: number; link: boolean; attack: number; hold: number; decay: number };

/** The stage times of one note, in seconds from its start (`gate` is where the release begins). */
export type Stages = { a: number; h: number; d: number; s: number; r: number; gate: number };

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** One sixteenth in seconds at a tempo. */
export const sixteenth = (bpm: number) => 15 / Math.max(1, bpm);

/** The amp envelope's stage times (locked: decay and release are shares of what attack and hold leave of the sixteenth). */
export function stages(v: Amp, step: number): Stages {
  if (v.sync) {
    const rem = Math.max(0, step - v.attack - v.hold);
    const r = v.syncRelease * rem;
    return { a: v.attack, h: v.hold, d: v.syncDecay * rem, s: v.sustain, r, gate: step - r };
  }
  return { a: v.attack, h: v.hold, d: v.decay, s: v.sustain, r: v.release, gate: Math.max(v.attack + v.hold, step * 0.75) };
}

/** The amp level (0 to 1) at time `t` within a note. */
export function levelAt(t: number, st: Stages): number {
  if (t < st.a) return st.a > 0 ? t / st.a : 1;
  if (t < st.a + st.h) return 1;
  if (t < st.gate) return st.s + (1 - st.s) * Math.exp(-(t - st.a - st.h) / Math.max(1e-4, st.d / 4));
  const atGate = levelAt(st.gate - 1e-6, { ...st, gate: Infinity });
  return st.r <= 0 ? 0 : atGate * Math.max(0, 1 - (t - st.gate) / st.r);
}

/** The filter envelope's level (0 to 1) at time `t`: the amp's while linked, else its own attack, hold and decay. */
export function filterLevelAt(t: number, f: Filter, st: Stages): number {
  if (f.link) return levelAt(t, st);
  return t < f.attack ? (f.attack > 0 ? t / f.attack : 1) : t < f.attack + f.hold ? 1 : Math.exp(-(t - f.attack - f.hold) / Math.max(1e-4, f.decay / 4));
}

export const FILTER_LO = 40, FILTER_HI = 8000;

/** The cutoff over a note in Hz, clipped to the axis. */
export const cutoffAt = (t: number, f: Filter, st: Stages) => Math.min(FILTER_HI, Math.max(FILTER_LO, f.cutoff + f.amount * filterLevelAt(t, f, st)));

/** Hz to 0 (40 Hz) .. 1 (8 kHz) on the glass's log axis. */
export const filterNorm = (hz: number) => Math.log(clamp(hz, FILTER_LO, FILTER_HI) / FILTER_LO) / Math.log(FILTER_HI / FILTER_LO);

// ---------- the handles ----------

export type HandleId = "attack" | "hold" | "decay" | "release";

/** The parameters a handle's gesture opens (decay and release are shares when locked). */
export function handleParams(id: HandleId, sync: boolean): string[] {
  switch (id) {
    case "attack": return ["attack"];
    case "hold": return ["hold"];
    case "decay": return [sync ? "sync_decay" : "decay", "sustain"];
    case "release": return [sync ? "sync_release" : "release"];
  }
}

export type Limits = (param: string) => readonly [number, number];

/**
 * What a handle dragged to time `t` (seconds into the note) and `level` (0 to 1) writes. `k` is 1, or less for a fine drag:
 * the result moves from `from` (the values when the drag began) by that share of the way.
 */
export function moveHandle(id: HandleId, t: number, level: number, v: Amp, step: number, limits: Limits, k = 1, from: Amp = v): Record<string, number> {
  const st = stages(v, step);
  const put = (param: string, target: number, was: number) => { const [lo, hi] = limits(param); return clamp(was + (target - was) * k, lo, hi); };
  const time = Math.max(0, t);
  switch (id) {
    case "attack": return { attack: put("attack", time, from.attack) };
    case "hold": return { hold: put("hold", time - v.attack, from.hold) };
    case "decay": {
      const start = st.a + st.h, sustain = { sustain: put("sustain", level, from.sustain) };
      return v.sync
        ? { sync_decay: put("sync_decay", (time - start) / Math.max(1e-4, step - start), from.syncDecay), ...sustain }
        : { decay: put("decay", time - start, from.decay), ...sustain };
    }
    case "release": {
      if (v.sync) { const rem = Math.max(1e-4, step - st.a - st.h); return { sync_release: put("sync_release", (step - time) / rem, from.syncRelease) }; }
      return { release: put("release", time - st.gate, from.release) };
    }
  }
}

/** Where each handle sits on the glass: time in the note, and level. They stay inside the sixteenth. */
export function handlePlaces(v: Amp, step: number): Record<HandleId, { t: number; level: number }> {
  const st = stages(v, step), cap = (t: number) => Math.min(step, t);
  return {
    attack: { t: cap(st.a), level: 1 },
    hold: { t: cap(st.a + st.h), level: 1 },
    decay: { t: cap(st.a + st.h + st.d), level: st.s },
    release: v.sync ? { t: st.gate, level: levelAt(st.gate - 1e-6, st) } : { t: cap(st.gate + st.r), level: 0 },
  };
}

/** The readout's words: locked shares as percent, else the times. */
export function envelopeWords(v: Amp, time: (s: number) => string): string {
  return v.sync ? `Decay ${Math.round(v.syncDecay * 100)} %, release ${Math.round(v.syncRelease * 100)} %` : `Decay ${time(v.decay)}, release ${time(v.release)}`;
}

// ---------- the waveform choice (0.4.0) ----------

/** The main voice's waveform segments. They sit on top of the old `wave` and `pulse_width` and the new `supersaw`, so old songs keep their meaning. */
export const WAVE_CHOICES = ["Saw", "Square", "Super"] as const;

/**
 * Which segment is lit: Super when the super-saw is mostly up; else Saw for wave 0 and Square for wave 1 at pulse width 0.5.
 * Any other blend (a half pulse, a narrow pulse) lights none: it still plays, the knobs show it. -1 is "none".
 */
export function waveChoiceOf(wave: number, pulseWidth: number, supersaw: number): number {
  if (supersaw >= 0.5) return 2;
  if (supersaw > 0.01) return -1;
  if (wave <= 0.01) return 0;
  if (wave >= 0.99 && pulseWidth >= 0.49) return 1;
  return -1;
}

/** What a segment writes: Saw is wave 0, Square is wave 1 at pulse width 0.5, Super is supersaw 1 (the wave knobs keep their values under it). */
export function waveChoiceWrites(i: number): Record<string, number> {
  if (i === 0) return { wave: 0, supersaw: 0 };
  if (i === 1) return { wave: 1, pulse_width: 0.5, supersaw: 0 };
  return { supersaw: 1 };
}
