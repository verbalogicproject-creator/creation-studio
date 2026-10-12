// Vowel formant tables as data (task A15). Pure, not schema: the Vowel effect's ports are f1, f2 and mouth; this says where a vowel sits.
//
// Source: the Csound manual, "Formant Values" (https://csound.com/manual/misc/formants/), the Bass and Tenor rows for a, e, i, o, u. Each row gives
// five formants with a level in dB (F1 is 0 dB) and a bandwidth in Hz; the first three are kept. (Not the Peterson & Barney averages.)
//
// How the Vowel module uses them (packages/synth-dsp/dsp/vowel.dsp): the page writes `f1` and `f2` from `vowel(letter, table)`; the module's third
// formant is not a port, it sits at mouth x (2350 + 0.15 x f2) Hz, and the three levels are fixed (0, -10, -15 dB). `f3`, `level` and `bw` stay in the
// table so a later module version, or a page that wants the exact row, can use them.

export type VowelLetter = "a" | "e" | "i" | "o" | "u";
export type VowelTable = "bass" | "tenor";
export const VOWEL_LETTERS: readonly VowelLetter[] = ["a", "e", "i", "o", "u"];
export const VOWEL_TABLE_NAMES: readonly VowelTable[] = ["bass", "tenor"];

export type Vowel = {
  /** Formants in Hz. */
  f1: number; f2: number; f3: number;
  /** Levels in dB relative to formant 1 (F1 is 0). */
  level: [number, number, number];
  /** Bandwidths in Hz. */
  bw: [number, number, number];
};

import { VOWEL_TABLES } from "@creation-studio/synth-dsp/vowel-tables";
export { VOWEL_TABLES };

/** One vowel of a table: formants, levels and bandwidths (a fresh copy). */
export function vowel(letter: VowelLetter, table: VowelTable): Vowel {
  const v = VOWEL_TABLES[table][letter];
  return { ...v, level: [...v.level], bw: [...v.bw] };
}
