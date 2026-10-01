// Sample processing for the Drum Kit's "magic": a recipe (an ordered list of steps) applied to a sound with
// ffmpeg. Every step is an exact no-op at its default (a step that would change nothing adds nothing to
// the filter chain), the result is deterministic (same input and recipe, same bytes), and the output is a
// 48 kHz 24-bit WAV, the only format the engine's Worker decodes.
//
// THE RECIPE (JSON, applied in order):
//   { step: "trim",      start: 0..1, end: 0..1 }                 fractions of the sound; (0, 1) does nothing
//   { step: "reverse" }
//   { step: "pitch",     semitones: -24..24, keepLength?: bool }  by playback rate (asetrate), so the length changes;
//                                                                 keepLength uses Rubber Band and keeps it
//   { step: "stretch",   ratio: 0.25..4 }                         LENGTH ratio (2 = twice as long) by Rubber Band; 1 does nothing
//   { step: "fade",      inMs, outMs }                            0 and 0 do nothing
//   { step: "filter",    lowpassHz?, highpassHz? }                a missing one does nothing
//   { step: "normalize", peakDb: -12..0 }                         peak level; measured in a first pass (see below)
//   { step: "fx",        name, params?, bpm? }                    an Edit-list effect by its type name (trancegate, gate,
//                                                                 sweep, delay, compressor, bitcrush, reverb) through
//                                                                 `effectFilter`, with that effect's own parameters
//
// Everything is ONE ffmpeg run except a recipe with a `normalize` step: a peak cannot be normalised
// without measuring, so the part of the chain before it is run once to measure the peak (volumedetect), and
// the final run adds the gain. Nothing is approximated: every step above is an ffmpeg filter.
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { probe } from "@creation-studio/core";
import { z } from "zod";
import { effectFilter } from "./render.ts";
import { Effect } from "./schema.ts";

const run = promisify(execFile);

export const RATE = 48000;

const Frac = z.number().min(0).max(1);
export const RecipeStep = z.discriminatedUnion("step", [
  z.object({ step: z.literal("trim"), start: Frac.default(0), end: Frac.default(1) }),
  z.object({ step: z.literal("reverse") }),
  z.object({ step: z.literal("pitch"), semitones: z.number().min(-24).max(24).default(0), keepLength: z.boolean().optional() }),
  z.object({ step: z.literal("stretch"), ratio: z.number().min(0.25).max(4).default(1) }),
  z.object({ step: z.literal("fade"), inMs: z.number().min(0).max(5000).default(0), outMs: z.number().min(0).max(5000).default(0) }),
  z.object({ step: z.literal("filter"), lowpassHz: z.number().min(20).max(20000).optional(), highpassHz: z.number().min(20).max(20000).optional() }),
  z.object({ step: z.literal("normalize"), peakDb: z.number().min(-12).max(0).default(-1) }),
  z.object({ step: z.literal("fx"), name: z.enum(["trancegate", "gate", "sweep", "delay", "compressor", "bitcrush", "reverb"]), params: z.record(z.unknown()).default({}), bpm: z.number().min(20).max(400).default(145) }),
]);
export type RecipeStep = z.infer<typeof RecipeStep>;
export const Recipe = z.array(RecipeStep).max(24);
export type Recipe = z.infer<typeof Recipe>;

const num = (x: number) => Number(x.toFixed(6)).toString();

/** How long the sound is (seconds) after a step, so a later step that needs it (fx sweep) can be built. Pure. */
export function lengthAfter(step: RecipeStep, seconds: number): number {
  switch (step.step) {
    case "trim":
      return Math.max(0, (step.end - step.start) * seconds);
    case "pitch":
      return step.keepLength === true || step.semitones === 0 ? seconds : seconds / 2 ** (step.semitones / 12);
    case "stretch":
      return seconds * step.ratio;
    default:
      return seconds;
  }
}

/**
 * The filter chain for a recipe, as a list of ffmpeg filters, for a sound `seconds` long. `gainDb` is the gain the
 * `normalize` step applies (measured by the caller); without it a normalize step adds nothing. A step at its
 * default adds nothing. Pure, so it is tested without ffmpeg.
 */
export function recipeChain(recipe: Recipe, seconds: number, opts: { gainDb?: number } = {}): string[] {
  const chain: string[] = [`aresample=${RATE}`];
  let length = seconds;
  for (const step of recipe) {
    switch (step.step) {
      case "trim":
        if (step.start > 0 || step.end < 1) chain.push(`atrim=start=${num(step.start * length)}:end=${num(step.end * length)}`, "asetpts=PTS-STARTPTS");
        break;
      case "reverse":
        chain.push("areverse");
        break;
      case "pitch":
        if (step.semitones !== 0) chain.push(step.keepLength === true ? `rubberband=pitch=${num(2 ** (step.semitones / 12))}:transients=mixed` : `asetrate=${Math.round(RATE * 2 ** (step.semitones / 12))}`, ...(step.keepLength === true ? [] : [`aresample=${RATE}`]));
        break;
      case "stretch":
        if (step.ratio !== 1) chain.push(`rubberband=tempo=${num(1 / step.ratio)}:transients=mixed`);
        break;
      case "fade":
        if (step.inMs > 0) chain.push(`afade=t=in:d=${num(step.inMs / 1000)}`);
        // A fade-out is a fade-in of the reversed sound: no need to know where the sound ends.
        if (step.outMs > 0) chain.push("areverse", `afade=t=in:d=${num(step.outMs / 1000)}`, "areverse");
        break;
      case "filter":
        if (step.highpassHz !== undefined) chain.push(`highpass=f=${num(step.highpassHz)}`);
        if (step.lowpassHz !== undefined) chain.push(`lowpass=f=${num(step.lowpassHz)}`);
        break;
      case "normalize":
        if (opts.gainDb !== undefined && opts.gainDb !== 0) chain.push(`volume=${num(opts.gainDb)}dB`);
        break;
      case "fx": {
        const e = Effect.parse({ type: step.name, ...step.params });
        chain.push(effectFilter(e, { bpm: step.bpm, offset: 0, duration: Math.max(0.05, length), id: `magic${chain.length}` }));
        break;
      }
    }
    length = lengthAfter(step, length);
  }
  return chain;
}

export const OUT_ARGS = ["-ar", String(RATE), "-c:a", "pcm_s24le", "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact"];

async function peakDb(input: string, chain: string[]): Promise<number | undefined> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", input, "-af", [...chain, "volumedetect"].join(","), "-f", "null", "-"], { maxBuffer: 1 << 26 });
  const m = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(stderr);
  return m === null || m[1] === "-inf" ? undefined : Number(m[1]);
}

/** Apply a recipe to a sound. Writes a 48 kHz 24-bit WAV to `output`. */
export async function processSample(input: string, recipeInput: unknown, output: string): Promise<{ seconds: number; steps: number }> {
  const recipe = Recipe.parse(recipeInput);
  const source = await probe(input);
  if (!(source.duration > 0)) throw new Error("That sound has no audio in it.");
  const at = recipe.findIndex((s) => s.step === "normalize");
  let gainDb: number | undefined;
  if (at >= 0) {
    const peak = await peakDb(input, recipeChain(recipe.slice(0, at), source.duration));
    const step = recipe[at] as Extract<RecipeStep, { step: "normalize" }>;
    gainDb = peak === undefined ? 0 : Number((step.peakDb - peak).toFixed(6));
  }
  const chain = recipeChain(recipe, source.duration, { gainDb });
  const channels = source.channels > 2 ? ["-ac", "2"] : [];
  try {
    await run("ffmpeg", ["-v", "error", "-y", "-i", input, "-af", chain.join(","), ...channels, ...OUT_ARGS, output], { maxBuffer: 1 << 26 });
  } catch (err) {
    fs.rmSync(output, { force: true });
    throw new Error(`Processing failed: ${(err as { stderr?: string }).stderr?.slice(-300) ?? (err as Error).message}`);
  }
  const done = await probe(output);
  return { seconds: done.duration, steps: recipe.length };
}

/** Cut [start, end] seconds out of a sound into a 48 kHz 24-bit WAV (a slice of a take). */
export async function cutToWav(input: string, start: number, end: number, output: string): Promise<void> {
  if (!(end > start)) throw new Error("A slice needs an end after its start.");
  await run("ffmpeg", ["-v", "error", "-y", "-ss", num(start), "-t", num(end - start), "-i", input, "-af", `aresample=${RATE}`, ...OUT_ARGS, output], { maxBuffer: 1 << 26 });
}

/** Convert any audio ffmpeg can read to a 48 kHz 24-bit WAV (the format the engine decodes). */
export async function toWav(input: string, output: string): Promise<void> {
  await run("ffmpeg", ["-v", "error", "-y", "-i", input, "-af", `aresample=${RATE}`, ...OUT_ARGS, output], { maxBuffer: 1 << 26 });
}
