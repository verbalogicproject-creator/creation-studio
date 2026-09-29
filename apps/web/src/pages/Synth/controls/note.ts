// Note names beside frequencies (insight E7): "48 Hz" is "G1 −36c". No DOM, no React. A kick's tune
// is a pitch, so the panel shows the nearest note and how many cents it is off, and the number
// entry accepts a note name ("F1", "f#1", "Bb2") in place of Hz.
import { midiToHz, noteName } from "@creation-studio/synth";

export type NearNote = {
  /** The nearest MIDI note (C4 = 60). */
  midi: number;
  /** "G#1". */
  name: string;
  /** How far the frequency is above (+) or below (-) that note, in cents, rounded. */
  cents: number;
  /** The note's own frequency. */
  hz: number;
};

const A4 = 440;

/** The nearest equal-tempered note to a frequency, or undefined when it is not a positive number in MIDI range. */
export function nearestNote(hz: number): NearNote | undefined {
  if (!Number.isFinite(hz) || hz <= 0) return undefined;
  const exact = 69 + 12 * Math.log2(hz / A4);
  const midi = Math.round(exact);
  if (midi < 0 || midi > 127) return undefined;
  const cents = Math.round((exact - midi) * 100);
  return { midi, name: noteName(midi), cents, hz: midiToHz(midi) };
}

/** "G1", or "G1 +12c" / "G1 −36c" when it is off by a whole cent or more. */
export function noteText(hz: number): string | undefined {
  const n = nearestNote(hz);
  if (n === undefined) return undefined;
  if (n.cents === 0) return n.name;
  return `${n.name} ${n.cents > 0 ? "+" : "−"}${Math.abs(n.cents)}c`;
}

const NOTE = /^([a-g])\s?([#b♯♭]?)\s?(-?\d{1,2})$/;
const SEMITONE: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** A note name in Hz: "F1" is 43.65, "f#1" 46.25, "Bb1" 58.27. undefined when the text is not a note name. */
export function parseNoteName(text: string): number | undefined {
  const m = NOTE.exec(text.trim().toLowerCase());
  if (m === null) return undefined;
  const accidental = m[2] === "#" || m[2] === "♯" ? 1 : m[2] === "b" || m[2] === "♭" ? -1 : 0;
  const midi = SEMITONE[m[1]!]! + accidental + (Number(m[3]) + 1) * 12;
  if (midi < 0 || midi > 127) return undefined;
  return midiToHz(midi);
}
