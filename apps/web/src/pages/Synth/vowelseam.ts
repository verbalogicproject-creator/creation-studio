// THE SEAM between this page and the Vowel effect (task B15). Everything the syllable code needs from the module and from
// the vowel table comes through this one file, so the switch to the real ones is a change HERE and nowhere else:
//
//   1. The table. Now: a local copy of the Csound bass and tenor tables (docs/synth/research/wob-gap-report-2026-10-02.md, A1; F1 and F2 only).
//      Later: delete VOWEL_TABLES and `vowel` below and write `export { vowel, type VowelLetter, type VowelTable } from "@creation-studio/synth"`
//      (Worker A's `packages/synth/src/vowels.ts`, `vowel(letter, table)`).
//   2. The ports. Now: VOWEL_FIXTURE, a descriptor with exactly the contract's ports. Later: nothing to change: `vowelFacts()` already prefers the
//      real descriptor (`/wam/vowel/descriptor.json`, once loaded into the modules store) and falls back to the fixture. Tests keep using the fixture.
//
// The ranges below are the CONTRACT: f1 200 to 1000 Hz (log), f2 500 to 2500 Hz (log), mouth 0.5 to 2, bite 0 to 1, mix 0 to 1, level in dB.
import { moduleFacts, type ModuleFacts, type ModuleParam } from "./modules.ts";

export type VowelLetter = "a" | "e" | "i" | "o" | "u";
export type VowelTable = "bass" | "tenor";
export const VOWEL_LETTERS: readonly VowelLetter[] = ["a", "e", "i", "o", "u"];
export const VOWEL_TABLE_NAMES: readonly VowelTable[] = ["bass", "tenor"];

/** First and second formant in Hz (Csound manual, "Bass" and "Tenor"). */
export const VOWEL_TABLES: Record<VowelTable, Record<VowelLetter, { f1: number; f2: number }>> = {
  bass: { a: { f1: 600, f2: 1040 }, e: { f1: 400, f2: 1620 }, i: { f1: 250, f2: 1750 }, o: { f1: 400, f2: 750 }, u: { f1: 350, f2: 600 } },
  tenor: { a: { f1: 650, f2: 1080 }, e: { f1: 400, f2: 1700 }, i: { f1: 290, f2: 1870 }, o: { f1: 400, f2: 800 }, u: { f1: 350, f2: 600 } },
};

/** A vowel's formants in Hz. */
export const vowel = (letter: VowelLetter, table: VowelTable): { f1: number; f2: number } => VOWEL_TABLES[table][letter];

/** The module's id in the song. */
export const VOWEL_MODULE = "vowel";

const slider = (name: string, min: number, max: number, def: number, extra: Partial<ModuleParam> = {}): ModuleParam => ({ name, address: `/Vowel/${name}`, type: "slider", min, max, default: def, step: undefined, unit: undefined, curve: "lin", ...extra });

/** The contract's descriptor: exactly these ports. Tests use it; the page uses it until the real descriptor has loaded. */
export const VOWEL_FIXTURE: ModuleFacts = {
  id: VOWEL_MODULE,
  name: "Vowel",
  voices: undefined,
  cpuPerVoice: undefined,
  cpuPerInstance: undefined,
  licence: undefined,
  parameters: [
    slider("f1", 200, 1000, 400, { unit: "Hz", curve: "log" }),
    slider("f2", 500, 2500, 1000, { unit: "Hz", curve: "log" }),
    slider("mouth", 0.5, 2, 1, { step: 0.01 }),
    slider("bite", 0, 1, 0.3, { step: 0.01 }),
    slider("mix", 0, 1, 1, { step: 0.01 }),
    slider("level", -24, 12, 0, { unit: "dB", step: 0.5 }),
  ],
};

/** The Vowel module's facts: the real descriptor when it has loaded, else the fixture. */
export const vowelFacts = (): ModuleFacts => moduleFacts(VOWEL_MODULE) ?? VOWEL_FIXTURE;

/** The range of one port of the Vowel module (f1 and f2 are the ones the syllable path moves). */
export function vowelPort(name: "f1" | "f2", facts: ModuleFacts = vowelFacts()): { min: number; max: number } {
  const p = facts.parameters.find((x) => x.name === name) ?? VOWEL_FIXTURE.parameters.find((x) => x.name === name)!;
  return { min: p.min, max: p.max };
}
