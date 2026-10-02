// The syllable generator (task B15): three letters become a painted path, y = formant 1 and z = formant 2, ready to be a ShapeLayer that a
// note-clock shape plays on every note. Pure; no DOM.
//
// A word is start + vowel + ending. Start W is "oo" (u), Y is "ee" (i); the vowel is A E I O U; the ending is none, W (u) or Y (i).
// "wow" = u -> o -> u, "yo" = i -> o, "yaw" = i -> a -> u.
//
// Timing (beats, from the note-on):
//   * the START LEG is START_LEG_SECONDS (25 ms) turned into beats at the song's tempo. It does NOT scale with the step: the first
//     tens of milliseconds decide whether an ear hears a "w" or a "y" (gap report, A1). It is held under 40 % of the step so a slow
//     tempo or a very short step cannot let it swallow the word.
//   * then the VOWEL is held,
//   * and an ending takes the LAST THIRD of the step (ENDING_SHARE): the vowel holds to two thirds, the line reaches the ending at the end.
//
// Values are normalised 0..1 over the f1 and f2 ports through the shared converter (`specOf`, `toUnit`: the same track the engine's cable uses
// to turn the shape back into Hz), so a log port is a log track. The engine interpolates points linearly in that unit space, so:
//   * glide "pitch": two points per leg. Straight in unit space = straight in log frequency (equal ratios per unit of time).
//   * glide "hz": the leg is cut into HZ_GLIDE_SEGMENTS pieces whose values lie on a straight line in Hz (converted to unit space), so the
//     engine's straight pieces follow a straight-in-Hz glide to within a small bow.
import type { ShapePoint } from "@creation-studio/synth";
import { fromUnit, specOf, toUnit, type ConnSpec } from "@creation-studio/synth";
import { vowel, vowelPort, type VowelLetter, type VowelTable } from "./vowelseam.ts";

// PLACEHOLDERS until the user answers by ear from the audition (three questions: which table, which start letter, which glide).
export const DEFAULT_TABLE: VowelTable = "bass";
export const DEFAULT_START: StartLetter = "y";
export const DEFAULT_GLIDE: Glide = "pitch";

export type StartLetter = "w" | "y";
export type EndingLetter = "none" | "w" | "y";
export type Glide = "hz" | "pitch";
export type StepName = "1/8" | "1/16" | "1/12";

/** The vowel each start and ending letter stands for. */
export const LETTER_VOWEL: Record<"w" | "y", VowelLetter> = { w: "u", y: "i" };
export const START_LETTERS: readonly StartLetter[] = ["w", "y"];
export const ENDING_LETTERS: readonly EndingLetter[] = ["none", "w", "y"];
/** The step lengths in beats: 1/8 and 1/16 of a bar of four beats are an eighth and a sixteenth; 1/12 is twelve to the bar, an eighth triplet. */
export const STEP_BEATS: Record<StepName, number> = { "1/8": 0.5, "1/16": 0.25, "1/12": 1 / 3 };
export const STEP_NAMES: readonly StepName[] = ["1/8", "1/16", "1/12"];

export const START_LEG_SECONDS = 0.025;
/** Largest share of the step the start leg may take. */
export const START_LEG_MAX_SHARE = 0.4;
/** The share of the step an ending takes (the last third). */
export const ENDING_SHARE = 1 / 3;
/** Pieces per leg for a straight-in-Hz glide. */
export const HZ_GLIDE_SEGMENTS = 8;

export type SyllableOptions = {
  table?: VowelTable;
  glide?: Glide;
  /** The step in beats (STEP_BEATS). */
  step: number;
  bpm: number;
  /** The ports' ranges; the Vowel descriptor's (or the fixture's) when omitted. */
  ports?: { f1: { min: number; max: number }; f2: { min: number; max: number } };
};

export type SyllablePath = { y: ShapePoint[]; z: ShapePoint[]; lengthBeats: number; /** The start leg in beats after the clamp. */ legBeats: number };

/** The word as text, letters as the keys say them: "yaw". */
export const wordText = (start: StartLetter, v: VowelLetter, ending: EndingLetter): string => `${start}${v}${ending === "none" ? "" : ending}`;

/** The start leg in beats at a tempo, before the clamp. */
export const startLegBeats = (bpm: number): number => (START_LEG_SECONDS * Math.max(1, bpm)) / 60;

const round = (v: number, d = 6) => Number(v.toFixed(d));
const point = (beat: number, value: number): ShapePoint => ({ beat: round(beat), value: round(Math.min(1, Math.max(0, value))), curve: "linear", tension: 0 });

type Key = { beat: number; hz: number };

/** One axis: keys in Hz at beats, to points in unit space; a straight-in-Hz glide gets extra points. */
function axisPoints(keys: readonly Key[], spec: ConnSpec, glide: Glide): ShapePoint[] {
  const out: ShapePoint[] = [];
  keys.forEach((k, i) => {
    const prev = keys[i - 1];
    if (prev !== undefined && glide === "hz" && prev.hz !== k.hz && k.beat > prev.beat) {
      for (let s = 1; s < HZ_GLIDE_SEGMENTS; s++) {
        const f = s / HZ_GLIDE_SEGMENTS;
        out.push(point(prev.beat + (k.beat - prev.beat) * f, toUnit(spec, prev.hz + (k.hz - prev.hz) * f)));
      }
    }
    out.push(point(k.beat, toUnit(spec, k.hz)));
  });
  return out;
}

/** The path of one syllable: points for y (formant 1) and z (formant 2) over `lengthBeats` (the step). */
export function syllablePath(start: StartLetter, v: VowelLetter, ending: EndingLetter, opts: SyllableOptions): SyllablePath {
  const table = opts.table ?? DEFAULT_TABLE;
  const glide = opts.glide ?? DEFAULT_GLIDE;
  const length = opts.step;
  const leg = Math.min(startLegBeats(opts.bpm), length * START_LEG_MAX_SHARE);
  const ports = opts.ports ?? { f1: vowelPort("f1"), f2: vowelPort("f2") };
  const s = vowel(LETTER_VOWEL[start], table), m = vowel(v, table);
  const frames: { beat: number; f1: number; f2: number }[] = [{ beat: 0, ...s }, { beat: leg, ...m }];
  if (ending === "none") frames.push({ beat: length, ...m });
  else {
    const e = vowel(LETTER_VOWEL[ending], table);
    frames.push({ beat: length * (1 - ENDING_SHARE), ...m }, { beat: length, ...e });
  }
  const f1 = specOf({ min: ports.f1.min, max: ports.f1.max, unit: "Hz", curve: "log" });
  const f2 = specOf({ min: ports.f2.min, max: ports.f2.max, unit: "Hz", curve: "log" });
  return {
    y: axisPoints(frames.map((f) => ({ beat: f.beat, hz: f.f1 })), f1, glide),
    z: axisPoints(frames.map((f) => ({ beat: f.beat, hz: f.f2 })), f2, glide),
    lengthBeats: length,
    legBeats: leg,
  };
}

/** A point's value back in Hz through the same track (for tests and for the editor's readout). */
export const pointHz = (value: number, port: { min: number; max: number }): number => fromUnit(specOf({ min: port.min, max: port.max, unit: "Hz", curve: "log" }), value);
