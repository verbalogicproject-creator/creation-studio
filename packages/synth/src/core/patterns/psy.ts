// SPDX-License-Identifier: Apache-2.0
// Ported from SAG-synth src/core/patterns/psy.ts (Copyright 2026 Eyal Nof, Apache-2.0).
// Changes: notes carry MIDI pitch numbers (names are still accepted); `id` instead of `noteId`.
//
// The psytrance bassline is a rhythm around the kick: the kick takes the first 16th of every
// beat and the bass fills the rest, so they never share the sub range at the same instant.
// - roll:   K B B B, bass on 16ths 2, 3, 4 of every beat (twelve notes a bar)
// - gallop: K . B B, bass on 16ths 3 and 4
// The first bass note after each kick is ~30% softer (and darker when velocity drives the
// filter), which gives the roll its forward lean. Notes are short (gate 0.5–0.75 of a 16th)
// so each is silent before the next starts.

import { toMidi } from "../notes.ts";

export type PsyStyle = "roll" | "gallop";

export interface PatternNote {
  id: string;
  /** Beats from the pattern start. */
  start: number;
  duration: number;
  /** MIDI note number. */
  pitch: number;
  /** 0..1 */
  velocity: number;
}

export interface PsyPatternOptions {
  /** Default G1 (~49 Hz), inside the usual F1–A1 range. */
  root?: string | number;
  style?: PsyStyle;
  /** 1–16 bars. Default 1. */
  bars?: number;
  beatsPerBar?: number;
  /** Fraction of a 16th each bass note lasts. Default 0.6. */
  gate?: number;
  velocity?: number;
  /** The first bass note of each beat, relative to `velocity`. Default 0.7. */
  firstVelocityRatio?: number;
  /** Push the first bass note after each kick this many beats late, to clear the kick's tail (10 ms ≈ 0.024 beats at 145 BPM). */
  firstNudge?: number;
  /** The kick notes' pitch (the kick module plays its own tune). Default C3. */
  kickNote?: string | number;
  /** Ids are `${idPrefix}-b-<beat>-<step>` and `${idPrefix}-k-<beat>`, so they are stable. */
  idPrefix: string;
}

export interface PsyPattern {
  bass: PatternNote[];
  kick: PatternNote[];
  /** Beats the pattern spans; the natural loop end. */
  length: number;
}

const SIXTEENTH = 0.25;

/** Which 16ths of a beat (0 = the kick's) carry bass. */
const STEPS: Record<PsyStyle, readonly number[]> = { roll: [1, 2, 3], gallop: [2, 3] };

export function psyPattern(options: PsyPatternOptions): PsyPattern {
  const root = toMidi(options.root ?? "G1");
  const style = options.style ?? "roll";
  const bars = clampInt(options.bars ?? 1, 1, 16);
  const beatsPerBar = clampInt(options.beatsPerBar ?? 4, 1, 16);
  const gate = clamp(options.gate ?? 0.6, 0.05, 1);
  const velocity = clamp(options.velocity ?? 1, 0, 1);
  const firstRatio = clamp(options.firstVelocityRatio ?? 0.7, 0, 1);
  // At most half the note, so a nudged note never ends up zero or negative in length.
  const nudge = clamp(options.firstNudge ?? 0, 0, (SIXTEENTH * gate) / 2);
  const kickNote = toMidi(options.kickNote ?? "C3");
  const beats = bars * beatsPerBar;

  const bass: PatternNote[] = [];
  const kick: PatternNote[] = [];
  for (let beat = 0; beat < beats; beat += 1) {
    kick.push({ id: `${options.idPrefix}-k-${beat}`, start: beat, duration: SIXTEENTH, pitch: kickNote, velocity: 1 });
    STEPS[style].forEach((step, index) => {
      const first = index === 0;
      bass.push({
        id: `${options.idPrefix}-b-${beat}-${step}`,
        start: beat + step * SIXTEENTH + (first ? nudge : 0),
        // A nudged note keeps its end where it was, so it cannot run into the next 16th.
        duration: SIXTEENTH * gate - (first ? nudge : 0),
        pitch: root,
        velocity: round(first ? velocity * firstRatio : velocity),
      });
    });
  }
  return { bass, kick, length: beats };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampInt(value: number, min: number, max: number): number {
  return clamp(Math.round(value), min, max);
}

/** Six decimals: 0.7 * 1 is saved as 0.7, not 0.7000000000000001. */
function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
