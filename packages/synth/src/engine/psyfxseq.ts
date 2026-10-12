// FX2: song-position sequencer. Our own MIT code; no mutable RNG or clock.
import { z } from "zod";
import { hash01 } from "./random-hash.ts";
import { beatAt, secondsAt, songPosition, type TempoMap } from "../time.ts";

export const SEQ_RATES = ["1/16", "1/8", "1/32", "1/8T", "1/16T"] as const;
export const SEQ_BEATS = [0.25, 0.5, 0.125, 1 / 3, 1 / 6] as const;
const bounded = (min: number, max: number, def: number) => z.number().finite().transform((n) => Math.max(min, Math.min(max, n))).default(def);
const lane = (min: number, max: number) => z.array(bounded(min, max, 0)).max(64).default([]);
export const PsyfxSeq = z.object({
  steps: bounded(16, 64, 16).transform(Math.round),
  rate: z.enum(SEQ_RATES).default("1/16"),
  swing: bounded(0, 0.75, 0),
  lanes: z.object({ pitch: lane(-24, 24), filter: lane(0, 1), gate: lane(0, 1), fx: lane(0, 1), prob: lane(0, 1) }).default({}),
}).transform((p) => ({ ...p, lanes: {
  pitch: Array.from({ length: p.steps }, (_, i) => p.lanes.pitch[i] ?? 0),
  filter: Array.from({ length: p.steps }, (_, i) => p.lanes.filter[i] ?? 0),
  gate: Array.from({ length: p.steps }, (_, i) => p.lanes.gate[i] ?? 0),
  fx: Array.from({ length: p.steps }, (_, i) => p.lanes.fx[i] ?? 0),
  prob: Array.from({ length: p.steps }, (_, i) => p.lanes.prob[i] ?? 1),
} }));
export type PsyfxPattern = z.output<typeof PsyfxSeq>;
/** Missing or invalid input is a silent 16-step pattern. Never throws in the engine. */
export function parsePsyfxSeq(data: unknown): PsyfxPattern {
  const parsed = PsyfxSeq.safeParse(data);
  return parsed.success ? parsed.data : PsyfxSeq.parse({});
}
export type PsyfxSeqPlan = { key: string; pattern: PsyfxPattern; seed: number };
export type SeqValues = { step: number; bar: number; pitch: number; filter: number; fx: number; gate: number; prob: number; passed: boolean; nextBeat: number };
/** Odd steps start swing × one step late; pairs keep their exact total length. BPM is irrelevant in beat space. */
export function seqAt(pattern: PsyfxPattern, songBeat: number, _bpm: number, seed: number): SeqValues {
  const beat = Math.max(0, Number.isFinite(songBeat) ? songBeat : 0);
  const rate = SEQ_BEATS[SEQ_RATES.indexOf(pattern.rate)]!;
  let ordinal = Math.floor(beat / rate + 1e-10);
  if (ordinal % 2 && beat + 1e-10 < (ordinal + pattern.swing) * rate) ordinal--;
  const step = ordinal % pattern.steps;
  const start = (ordinal + (ordinal % 2 ? pattern.swing : 0)) * rate;
  const bar = Math.floor((start + 1e-10) / 4);
  // seed includes the song seed and full node address; the ordinal distinguishes
  // repeats inside one bar (e.g. a 16-step 1/32 pattern repeats twice per bar).
  const prob = pattern.lanes.prob[step] ?? 1;
  const passed = prob === 1 || (prob > 0 && hash01(seed, bar, ordinal) < prob);
  return { step, bar, pitch: pattern.lanes.pitch[step] ?? 0, filter: pattern.lanes.filter[step] ?? 0,
    fx: pattern.lanes.fx[step] ?? 0, prob, passed, gate: passed ? pattern.lanes.gate[step] ?? 0 : 0,
    nextBeat: (ordinal + 1 + ((ordinal + 1) % 2 ? pattern.swing : 0)) * rate };
}

/** Real parameter values override the stored pattern's timing; lanes stay in data. */
export function seqWithParams(pattern: PsyfxPattern, params: Record<string, number>): PsyfxPattern {
  const finite = (name: string, def: number) => Number.isFinite(params[name]) ? params[name]! : def;
  return { ...pattern,
    steps: Math.round(Math.max(16, Math.min(64, finite("seq_steps", pattern.steps)))),
    rate: SEQ_RATES[Math.round(Math.max(0, Math.min(4, finite("seq_rate", SEQ_RATES.indexOf(pattern.rate)))))]!,
    swing: Math.max(0, Math.min(0.75, finite("seq_swing", pattern.swing))),
  };
}
export type PsyfxSeqClock = { tempo: TempoMap; loop: { enabled: boolean; start: number; end: number } };
/** Quantise once to frames. The half-sample selects the step whose rounded start is this sample. */
export function seqFrame(pattern: PsyfxPattern, frame: number, sr: number, clock: PsyfxSeqClock, seed: number) {
  const beat = beatAt(clock.tempo, Math.max(0, frame + 0.5) / sr);
  const pos = songPosition(beat, clock.loop);
  const value = seqAt(pattern, pos, 0, seed);
  let nextBeat = beat + value.nextBeat - pos;
  const loop = clock.loop;
  if (loop.enabled && loop.end > loop.start) {
    const seam = beat < loop.end ? loop.end : beat + loop.end - pos;
    nextBeat = Math.min(nextBeat, seam);
  }
  const nextFrame = Math.max(frame + 1, Math.round(secondsAt(clock.tempo, nextBeat) * sr));
  return { value, nextFrame };
}
