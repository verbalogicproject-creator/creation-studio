// SPDX-License-Identifier: Apache-2.0
// Ported from SAG-synth src/core/ahdsr.ts (Copyright 2026 Eyal Nof, Apache-2.0).
// Changes: own Ahdsr type instead of SAG's VoiceConfig paths; the Tone-specific filter-link
// helpers are dropped; ahdsrLevel() added so JS modulators and tests can evaluate the curve.
//
// Stages: attack (linear to the peak) → hold (the peak) → decay to sustain, shaped by
// `decayCurve` → sustain → release. `hold` exists for the psytrance bass: attack 0 is the
// click, 20–80 ms of hold is the body behind it, and the decay slope is the character.

export type DecayCurve = "linear" | "exponential" | "logarithmic";

export interface Ahdsr {
  attack: number; // seconds
  hold: number;
  decay: number;
  decayCurve: DecayCurve;
  sustain: number; // 0..1
  release: number;
}

/** Points in a logarithmic decay curve (drawn or scheduled as linear segments). */
export const LOG_DECAY_POINTS = 32;

/** The level at fraction x of a logarithmic decay is 1 − x^3 of the way from peak to sustain. */
export const LOG_DECAY_EXPONENT = 3;

/** How fast an exponential decay closes in: e^-5 ≈ 0.7% of the drop is left at the stage end. */
const EXP_RATE = 5;

/** Logarithmic decay from `from` to `to`, `points` values, both ends included: slow, then fast. */
export function logDecayCurve(from: number, to: number, points = LOG_DECAY_POINTS): number[] {
  const count = Math.max(2, Math.floor(points));
  const values: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = i / (count - 1);
    values.push(to + (from - to) * (1 - Math.pow(x, LOG_DECAY_EXPONENT)));
  }
  return values;
}

/** When the decay starts after note-on: the attack as actually run (a retrigger shortens it) plus the hold. */
export function decayStart(attackRun: number, hold: number): number {
  return attackRun + Math.max(0, hold);
}

/**
 * When a sustain-0 envelope reaches silence after note-on. A voice can stop computing here;
 * leaving the hold out would cut a psytrance note while it is still at its peak.
 */
export function silentAfter(env: Pick<Ahdsr, "attack" | "hold" | "decay">): number {
  return env.attack + Math.max(0, env.hold) + env.decay;
}

/** The attack actually run on a retrigger: from the current level, at the rate of a full attack. */
export function attackFrom(current: number, attack: number): number {
  if (current <= 0) return attack;
  return Math.max(0, 1 - current) * attack;
}

/** Shape of a decay at fraction x (0..1): 1 at the start, 0 at the end. */
function decayShape(x: number, curve: DecayCurve): number {
  if (curve === "linear") return 1 - x;
  if (curve === "logarithmic") return 1 - Math.pow(x, LOG_DECAY_EXPONENT);
  return (Math.exp(-EXP_RATE * x) - Math.exp(-EXP_RATE)) / (1 - Math.exp(-EXP_RATE));
}

/**
 * The envelope level at `t` seconds after note-on, with the note released at `releaseAt`
 * (seconds after note-on; omit while held). The release runs from wherever the level is.
 */
export function ahdsrLevel(env: Ahdsr, t: number, releaseAt?: number): number {
  const held = (time: number): number => {
    if (time < 0) return 0;
    if (time < env.attack) return time / env.attack;
    const d0 = decayStart(env.attack, env.hold);
    if (time < d0) return 1;
    if (time < d0 + env.decay) return env.sustain + (1 - env.sustain) * decayShape((time - d0) / env.decay, env.decayCurve);
    return env.sustain;
  };
  if (releaseAt === undefined || t < releaseAt) return held(t);
  if (env.release <= 0) return 0;
  const x = (t - releaseAt) / env.release;
  return x >= 1 ? 0 : held(releaseAt) * decayShape(x, env.decayCurve);
}
