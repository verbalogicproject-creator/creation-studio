// Note names and MIDI numbers. C4 = 60 (scientific pitch notation, as in MIDI export).

const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** "G1" → 31, "C#4" → 61, "Bb2" → 46. Numbers pass through. */
export function toMidi(note: string | number): number {
  if (typeof note === "number") return note;
  const m = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(note.trim());
  if (!m) throw new Error(`Not a note name: ${note}`);
  const [, letter, accidental, octave] = m;
  return SEMITONE[letter!.toUpperCase()]! + (accidental === "#" ? 1 : accidental === "b" ? -1 : 0) + (Number(octave) + 1) * 12;
}

export function noteName(midi: number): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
