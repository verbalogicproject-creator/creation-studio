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

// 1 is done (2026-10-02): the table is the package's own (`packages/synth/src/vowels.ts`, the Csound bass and tenor rows with levels and bandwidths).
export { vowel, VOWEL_LETTERS, VOWEL_TABLE_NAMES, VOWEL_TABLES, type VowelLetter, type VowelTable } from "@creation-studio/synth";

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
