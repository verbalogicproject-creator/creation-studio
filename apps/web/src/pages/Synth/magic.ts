// "Add the magic": editing a pad's processing recipe in the page, and the commands that apply it. The
// recipe contract is in packages/edit/src/process.ts; this file mirrors its steps as data (defaults and the
// controls each step shows) and has no DOM. Processing itself runs on the server.
import type { Command, Song } from "@creation-studio/synth";
import { KIT_LICENCE, padsOf, setPadCommand, type PadSample } from "./drumkit.ts";
import type { ParamSpec } from "./controls/logic.ts";
import type { RecipeStepJson } from "./samplesApi.ts";

export type StepName = "trim" | "reverse" | "pitch" | "stretch" | "fade" | "filter" | "normalize" | "fx";
export type FxName = "trancegate" | "gate" | "sweep" | "delay" | "compressor" | "bitcrush" | "reverb";

/** One control of a step: a knob (a number, in `spec`'s range) or a switch (true or false). */
export type StepControl = { key: string; label: string; kind: "knob"; spec: ParamSpec; log?: boolean } | { key: string; label: string; kind: "switch" };

const k = (key: string, label: string, min: number, max: number, def: number, unit?: string, o: Partial<ParamSpec> & { log?: boolean } = {}): StepControl => {
  const { log, ...rest } = o;
  return { key, label, kind: "knob", spec: { min, max, default: def, ...(unit === undefined ? {} : { unit }), ...rest }, ...(log === true ? { log } : {}) };
};

export const STEP_LABELS: Record<StepName, string> = { trim: "Trim", reverse: "Reverse", pitch: "Pitch", stretch: "Stretch", fade: "Fade", filter: "Filter", normalize: "Normalize", fx: "Effect" };
export const STEP_NAMES = Object.keys(STEP_LABELS) as StepName[];
export const FX_NAMES: readonly FxName[] = ["trancegate", "gate", "sweep", "delay", "compressor", "bitcrush", "reverb"];
export const FX_LABELS: Record<FxName, string> = { trancegate: "Trance gate", gate: "Gate", sweep: "Filter sweep", delay: "Delay", compressor: "Compressor", bitcrush: "Bitcrush", reverb: "Reverb" };

/** The controls of the effect `name`, with the effect's own parameter shape (Edit list, packages/edit/src/schema.ts). */
export const FX_CONTROLS: Record<FxName, StepControl[]> = {
  trancegate: [k("division", "Division", 1, 32, 8, undefined, { integer: true }), k("duty", "On time", 0.05, 0.95, 0.5, undefined, { decimals: 2 }), k("depth", "Depth", 0, 1, 1, undefined, { decimals: 2 })],
  gate: [k("thresholdDb", "Threshold", -80, 0, -40, "dB")],
  sweep: [{ key: "highpass", label: "High-pass", kind: "switch" }, k("from", "From", 20, 20000, 8000, "Hz", { log: true }), k("to", "To", 20, 20000, 400, "Hz", { log: true })],
  delay: [k("beats", "Time", 0.0625, 4, 0.75, undefined, { decimals: 3 }), k("feedback", "Feedback", 0, 0.9, 0.35, undefined, { decimals: 2 }), k("mix", "Mix", 0, 1, 0.3, undefined, { decimals: 2 })],
  compressor: [k("thresholdDb", "Threshold", -60, 0, -18, "dB"), k("ratio", "Ratio", 1, 20, 3, undefined, { log: true, decimals: 1 })],
  bitcrush: [k("bits", "Bits", 1, 16, 8, undefined, { decimals: 1 }), k("mix", "Mix", 0, 1, 0.6, undefined, { decimals: 2 })],
  reverb: [{ key: "hall", label: "Hall", kind: "switch" }, k("mix", "Mix", 0, 1, 0.25, undefined, { decimals: 2 })],
};

/** The controls each step shows. An `fx` step's controls depend on its `name`, see stepControls. */
export const STEP_CONTROLS: Record<Exclude<StepName, "fx">, StepControl[]> = {
  trim: [k("start", "Start", 0, 1, 0, undefined, { decimals: 3 }), k("end", "End", 0, 1, 1, undefined, { decimals: 3 })],
  reverse: [],
  pitch: [k("semitones", "Semitones", -24, 24, 0, "st", { integer: true }), { key: "keepLength", label: "Keep length", kind: "switch" }],
  stretch: [k("ratio", "Length ×", 0.25, 4, 1, undefined, { log: true, decimals: 2 })],
  fade: [k("inMs", "Fade in", 0, 2000, 0, "ms", { integer: true }), k("outMs", "Fade out", 0, 2000, 0, "ms", { integer: true })],
  filter: [k("highpassHz", "High-pass", 20, 20000, 20, "Hz", { log: true, integer: true }), k("lowpassHz", "Low-pass", 20, 20000, 20000, "Hz", { log: true, integer: true })],
  normalize: [k("peakDb", "Peak", -12, 0, -1, "dB")],
};

export const stepControls = (step: RecipeStepJson): StepControl[] => (step.step === "fx" ? FX_CONTROLS[(step.name as FxName) ?? "trancegate"] ?? [] : (STEP_CONTROLS[step.step as Exclude<StepName, "fx">] ?? []));

/** A new step with its default values (the ones that change nothing where the contract allows). `bpm` is the song's tempo, for effects that use it. */
export function newStep(name: StepName, bpm = 145): RecipeStepJson {
  switch (name) {
    case "trim":
      return { step: "trim", start: 0, end: 1 };
    case "reverse":
      return { step: "reverse" };
    case "pitch":
      return { step: "pitch", semitones: 0 };
    case "stretch":
      return { step: "stretch", ratio: 1 };
    case "fade":
      return { step: "fade", inMs: 0, outMs: 0 };
    case "filter":
      return { step: "filter" };
    case "normalize":
      return { step: "normalize", peakDb: -1 };
    case "fx":
      return { step: "fx", name: "trancegate", params: {}, bpm };
  }
}

/** The value of a control in a step (its default when the step does not carry it). */
export function valueOf(step: RecipeStepJson, c: StepControl): number | boolean {
  const from = step.step === "fx" ? ((step.params as Record<string, unknown> | undefined) ?? {}) : step;
  const key = step.step === "fx" && c.kind === "switch" ? (c.key === "hall" ? "size" : c.key) : c.key;
  const v = from[key];
  if (c.kind === "switch") return step.step === "fx" ? (c.key === "hall" ? v === "hall" : c.key === "highpass" ? step.params && (step.params as Record<string, unknown>).mode === "highpass" : v === true) : v === true;
  return typeof v === "number" ? v : c.spec.default;
}

/** Set one control. A filter's cutoffs go back to "not set" at their open ends, so a default step stays a no-op. */
export function setControl(recipe: RecipeStepJson[], index: number, c: StepControl, value: number | boolean): RecipeStepJson[] {
  return recipe.map((s, i) => {
    if (i !== index) return s;
    if (s.step === "fx") {
      const params = { ...((s.params as Record<string, unknown>) ?? {}) };
      if (c.kind === "switch") {
        if (c.key === "hall") params.size = value === true ? "hall" : "room";
        else if (c.key === "highpass") params.mode = value === true ? "highpass" : "lowpass";
        else params[c.key] = value;
      } else params[c.key] = value;
      return { ...s, params };
    }
    const next = { ...s, [c.key]: value };
    if (s.step === "filter") {
      if (next.lowpassHz === 20000) delete next.lowpassHz;
      if (next.highpassHz === 20) delete next.highpassHz;
    }
    return next;
  });
}

/** Change the effect of an fx step (its parameters start over: they belong to the effect). */
export const setFxName = (recipe: RecipeStepJson[], index: number, name: FxName): RecipeStepJson[] =>
  recipe.map((s, i) => {
    if (i !== index || s.step !== "fx") return s;
    // A sweep needs both ends; the others take their defaults from the effect.
    return { ...s, name, params: name === "sweep" ? { mode: "lowpass", from: 8000, to: 400 } : {} };
  });

export const addStep = (recipe: RecipeStepJson[], name: StepName, bpm = 145): RecipeStepJson[] => [...recipe, newStep(name, bpm)];
export const removeStep = (recipe: RecipeStepJson[], index: number): RecipeStepJson[] => recipe.filter((_, i) => i !== index);
/** Move a step one place up (-1) or down (1). Out of range changes nothing. */
export function moveStep(recipe: RecipeStepJson[], index: number, dir: -1 | 1): RecipeStepJson[] {
  const to = index + dir;
  if (index < 0 || index >= recipe.length || to < 0 || to >= recipe.length) return recipe;
  const next = [...recipe];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** One line for a step: "Pitch +7 st", "Reverse", "Effect: Trance gate". */
export function describeStep(s: RecipeStepJson): string {
  switch (s.step) {
    case "pitch":
      return `Pitch ${Number(s.semitones) > 0 ? "+" : ""}${s.semitones ?? 0} st${s.keepLength === true ? ", keep length" : ""}`;
    case "stretch":
      return `Stretch ×${s.ratio ?? 1}`;
    case "fx":
      return `Effect: ${FX_LABELS[s.name as FxName] ?? String(s.name)}`;
    case "trim":
      return `Trim ${Math.round(Number(s.start ?? 0) * 100)}–${Math.round(Number(s.end ?? 1) * 100)} %`;
    default:
      return STEP_LABELS[s.step as StepName] ?? s.step;
  }
}

// ---------- the pad's original, and the commands ----------

/**
 * The sound a recipe starts from: when the pad carries a recipe, the original it was made from (`parentAsset`); otherwise
 * the pad's own asset (a slice's or a converted copy's `parentAsset` is its take, not something to process from). Applying again always starts here.
 */
export const originalOf = (pad: PadSample): string => (pad.recipe !== undefined && pad.asset.parentAsset !== undefined ? pad.asset.parentAsset : pad.asset.id);

const KIT = /^kit:/;
/** The pad reference for an original id (a kit sound, or a library asset). */
export const originalRef = (id: string): PadSample["asset"] => (KIT.test(id) ? { id, provider: "kit", licence: KIT_LICENCE } : { id, provider: "library" });

/** Apply: put the processed asset on the pad with the recipe and the original as its parent: ONE command. */
export function applyMagicCommand(song: Song, channelId: string, pad: number, ref: PadSample["asset"], recipe: RecipeStepJson[]): Command | undefined {
  const current = padsOf(song, channelId)[pad - 1];
  if (current === null || current === undefined) return undefined;
  const original = originalOf(current);
  return setPadCommand(song, channelId, pad, { asset: { ...ref, parentAsset: original }, ...(current.name === undefined ? {} : { name: current.name }), recipe: recipe as PadSample["recipe"] });
}

/** Revert to the original: the pad goes back to the sound it was made from, with no recipe. undefined when it was never processed. */
export function revertMagicCommand(song: Song, channelId: string, pad: number): Command | undefined {
  const current = padsOf(song, channelId)[pad - 1];
  if (current === null || current === undefined || current.recipe === undefined || current.asset.parentAsset === undefined) return undefined;
  return setPadCommand(song, channelId, pad, { asset: originalRef(current.asset.parentAsset), ...(current.name === undefined ? {} : { name: current.name }) });
}
