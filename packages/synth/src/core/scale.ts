// SPDX-License-Identifier: Apache-2.0
// Ported from SAG-synth src/core/scale.ts (Copyright 2026 Eyal Nof, Apache-2.0).
// Changes: a minimal NumberSpec instead of SAG's ParamSpec union; formatValue covers numbers.
//
// Value ↔ control position (0..1), and value → text. Both are facts about the parameter,
// not the widget: a cutoff knob and a cutoff slider put 2.8 kHz in the same place and print
// the same string.

export interface NumberSpec {
  min: number;
  max: number;
  unit?: string;
  integer?: boolean;
  /** Legal values; a control snaps to the nearest. */
  choices?: readonly number[];
}

/** Frequencies get a logarithmic track (a linear 20–20000 Hz track puts everything useful in the bottom tenth). */
export function isLogarithmic(spec: NumberSpec): boolean {
  return spec.unit === "Hz" && spec.min > 0;
}

/** Where a value sits along its control's travel, 0..1. */
export function toTrack(value: number, spec: NumberSpec): number {
  return Math.min(Math.max(toTrackUnclamped(value, spec), 0), 1);
}

/** The same position, allowed past 0..1, to draw modulation that overshoots a parameter's range. */
export function toTrackUnclamped(value: number, spec: NumberSpec): number {
  if (!isLogarithmic(spec)) return spec.max === spec.min ? 0 : (value - spec.min) / (spec.max - spec.min);
  if (value <= 0) return 0;
  return Math.log(value / spec.min) / Math.log(spec.max / spec.min);
}

/** The value at a position; rounds integer parameters and snaps to `choices`. */
export function fromTrack(position: number, spec: NumberSpec): number {
  const ratio = Math.min(Math.max(position, 0), 1);
  const raw = isLogarithmic(spec) ? spec.min * (spec.max / spec.min) ** ratio : spec.min + ratio * (spec.max - spec.min);
  if (spec.choices !== undefined) {
    return spec.choices.reduce((best, choice) => (Math.abs(choice - raw) < Math.abs(best - raw) ? choice : best));
  }
  return spec.integer === true ? Math.round(raw) : raw;
}

/** What a control prints. Precision follows the unit: 0.004 s must not read as 0. */
export function formatValue(value: number | undefined, spec: NumberSpec): string {
  if (value === undefined) return "—";
  const unit = spec.unit === undefined ? "" : ` ${spec.unit}`;
  if (spec.integer === true) return `${value}${unit}`;
  if (spec.unit === "Hz") return value >= 1000 ? `${(value / 1000).toFixed(2)} kHz` : `${value >= 100 ? Math.round(value) : value.toFixed(1)}${unit}`;
  if (spec.unit === "s") return `${value.toFixed(3)}${unit}`;
  return `${value.toFixed(2)}${unit}`;
}

/** One arrow press or fine-drag detent: a hundredth of the travel, or one step when discrete. */
export function stepOf(spec: NumberSpec): number {
  return spec.integer === true ? 1 : (spec.max - spec.min) / 100;
}

/** "16n" → "1/16", "8n." → "1/8 dotted", "4nt" → "1/4 triplet", "1n" → "1 bar". */
export function subdivisionLabel(subdivision: string): string {
  const match = /^(\d+)n(\.?)(t?)$/.exec(subdivision);
  if (match === null) return subdivision;
  const [, denominator, dotted, triplet] = match;
  const base = denominator === "1" ? "1 bar" : `1/${denominator}`;
  return `${base}${dotted === "." ? " dotted" : ""}${triplet === "t" ? " triplet" : ""}`;
}
