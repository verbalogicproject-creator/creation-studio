// Chop a long file of one-shots into hits. A free drum kit often comes as ONE mp3: kicks, snares and hats one after another,
// separated by silence. `chopHits` finds the silences with ffmpeg's `silencedetect`, turns the gaps into regions, drops the
// specks and the near-silent ones, trims each region to its onset, and measures a few cheap things about each hit so a type can
// be GUESSED (kick, snare, clap, closed hat, open hat, cymbal, perc, other). The guess is a guess: it comes with a confidence
// and the page lets the user correct it. Nothing here spends money; every number is DSP, not a model's opinion.
//
// The parts are pure so they test without ffmpeg: `parseSilence` (ffmpeg's stderr to gaps), `regionsFromGaps`, `trimToOnset`,
// `hitFeatures` (an FFT and an envelope over decoded samples), `guessType`. Only `decodeMono`, `detectSilence` and `cutHitToWav` run ffmpeg.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { probe } from "@creation-studio/core";
import { OUT_ARGS, RATE } from "./process.ts";

const run = promisify(execFile);

export type Gap = { start: number; end?: number };
export type Region = { start: number; end: number };

export type HitFeatures = {
  /** Seconds, after the onset trim. */
  length: number;
  /** Spectral centroid in Hz over the first 170 ms (8192 samples at 48 kHz) from the onset. */
  centroid: number;
  /** Share of the energy below 150 Hz, 0..1. */
  lowShare: number;
  /** Share of the energy above 5 kHz, 0..1. */
  highShare: number;
  /** Seconds from the loudest moment until the envelope is 30 dB below it (the hit's length if it never gets there). */
  decay: number;
  /** How many separate bursts the first 60 ms hold (a clap has several, a snare one). */
  bursts: number;
};

export type HitType = "kick" | "snare" | "clap" | "hat-closed" | "hat-open" | "cymbal" | "perc" | "other";
export const HIT_TYPES: readonly HitType[] = ["kick", "snare", "clap", "hat-closed", "hat-open", "cymbal", "perc", "other"];
export const HIT_TYPE_NAMES: Record<HitType, string> = { kick: "Kick", snare: "Snare", clap: "Clap", "hat-closed": "Closed hat", "hat-open": "Open hat", cymbal: "Cymbal", perc: "Perc", other: "Other" };
export type Guess = { type: HitType; confidence: number };

export type Hit = { index: number; start: number; end: number; peakDb: number; features: HitFeatures };
export type ChopOptions = { thresholdDb?: number; minGapMs?: number; max?: number };

export const DEFAULTS = { thresholdDb: -40, minGapMs: 80, max: 128, minHitMs: 30, floorDb: -50, onsetDb: -45, onsetPadMs: 2 } as const;

// ---------- silencedetect ----------

/** ffmpeg's `silencedetect` lines in stderr: `silence_start: 1.5` and `silence_end: 2.1 | silence_duration: 0.6`. */
export function parseSilence(stderr: string): Gap[] {
  const gaps: Gap[] = [];
  for (const line of stderr.split(/\r?\n/)) {
    const s = /silence_start:\s*(-?[\d.]+(?:e-?\d+)?)/.exec(line);
    if (s !== null) {
      gaps.push({ start: Math.max(0, Number(s[1])) });
      continue;
    }
    const e = /silence_end:\s*(-?[\d.]+(?:e-?\d+)?)/.exec(line);
    if (e !== null && gaps.length > 0 && gaps[gaps.length - 1]!.end === undefined) gaps[gaps.length - 1]!.end = Number(e[1]);
  }
  return gaps;
}

/** The sound between the gaps: from the start of the file (or the end of a gap) to the start of the next gap (or the end of the file). */
export function regionsFromGaps(gaps: readonly Gap[], duration: number): Region[] {
  const out: Region[] = [];
  let at = 0;
  for (const g of gaps) {
    if (g.start > at) out.push({ start: at, end: Math.min(g.start, duration) });
    if (g.end === undefined) return out.filter((r) => r.end > r.start); // silent to the end of the file
    at = Math.max(at, g.end);
  }
  if (duration > at) out.push({ start: at, end: duration });
  return out.filter((r) => r.end > r.start);
}

export const toDb = (x: number): number => (x > 1e-9 ? 20 * Math.log10(x) : -180);

/** The largest absolute sample in [a, b) seconds. */
export function peakOf(x: Float32Array, rate: number, a: number, b: number): number {
  let m = 0;
  const from = Math.max(0, Math.floor(a * rate)), to = Math.min(x.length, Math.ceil(b * rate));
  for (let i = from; i < to; i++) {
    const v = Math.abs(x[i]!);
    if (v > m) m = v;
  }
  return m;
}

/** A region's start moved to its onset: the first sample above `onsetDb` of the region's own peak, minus a couple of ms (never before the region). */
export function trimToOnset(x: Float32Array, rate: number, r: Region, onsetDb: number = DEFAULTS.onsetDb, padMs: number = DEFAULTS.onsetPadMs): Region {
  const peak = peakOf(x, rate, r.start, r.end);
  if (peak <= 0) return r;
  const limit = peak * 10 ** (onsetDb / 20);
  const from = Math.max(0, Math.floor(r.start * rate)), to = Math.min(x.length, Math.ceil(r.end * rate));
  let first = from;
  for (let i = from; i < to; i++) {
    if (Math.abs(x[i]!) > limit) {
      first = i;
      break;
    }
  }
  return { start: Math.min(r.end, Math.max(r.start, first / rate - padMs / 1000)), end: r.end };
}

// ---------- features ----------

/** In-place radix-2 FFT (size a power of two). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci, ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

const FFT_SIZE = 8192;

/** Separate bursts in a short stretch of absolute-peak values: a peak counts when the dip before it is at least 4 dB under both it and the burst before. */
function countBursts(fast: readonly number[]): number {
  const top = Math.max(0, ...fast);
  if (top <= 0) return 1;
  let bursts = 1, prevPeak = fast[0]!, dip = Infinity, climbing = false;
  for (let i = 1; i < fast.length; i++) {
    const v = fast[i]!, before = fast[i - 1]!;
    if (v < before) {
      if (climbing) {
        // `before` was a peak
        if (before > top * 0.25 && dip < Infinity && dip < Math.min(prevPeak, before) * 0.63) {
          bursts += 1;
          prevPeak = before;
        } else prevPeak = Math.max(prevPeak, before);
        dip = v;
        climbing = false;
      }
      dip = Math.min(dip, v);
    } else if (v > before) climbing = true;
  }
  return bursts;
}

/** Cheap features of the sound in [start, end) seconds (already trimmed to its onset). */
export function hitFeatures(x: Float32Array, rate: number, start: number, end: number): HitFeatures {
  const from = Math.max(0, Math.floor(start * rate)), to = Math.min(x.length, Math.max(from + 1, Math.floor(end * rate)));
  const length = (to - from) / rate;
  const re = new Float64Array(FFT_SIZE), im = new Float64Array(FFT_SIZE);
  const used = Math.min(FFT_SIZE, to - from);
  for (let i = 0; i < used; i++) re[i] = x[from + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, used - 1)));
  fft(re, im);
  const binHz = rate / FFT_SIZE;
  let total = 0, weighted = 0, low = 0, high = 0;
  for (let k = 1; k < FFT_SIZE / 2; k++) {
    const e = re[k]! * re[k]! + im[k]! * im[k]!, f = k * binHz;
    total += e;
    weighted += e * f;
    if (f < 150) low += e;
    if (f > 5000) high += e;
  }
  // the envelope: RMS in 5 ms hops
  const hop = Math.max(1, Math.round(rate * 0.005));
  const env: number[] = [];
  for (let i = from; i < to; i += hop) {
    let s = 0, c = 0;
    for (let k = i; k < Math.min(to, i + hop); k++, c++) s += x[k]! * x[k]!;
    env.push(Math.sqrt(s / Math.max(1, c)));
  }
  let top = 0;
  env.forEach((v, i) => {
    if (v > env[top]!) top = i;
  });
  const floor = (env[top] ?? 0) * 10 ** (-30 / 20);
  let at = env.length;
  for (let i = top + 1; i < env.length; i++) {
    if (env[i]! < floor) {
      at = i;
      break;
    }
  }
  const decay = Math.min(length, Math.max(0, (at - top) * 0.005));
  const h2 = Math.max(1, Math.round(rate * 0.002)), fast: number[] = [];
  for (let i = from; i < Math.min(to, from + Math.round(rate * 0.06)); i += h2) {
    let m = 0;
    for (let k = i; k < Math.min(to, i + h2); k++) m = Math.max(m, Math.abs(x[k]!));
    fast.push(m);
  }
  return { length, centroid: total > 0 ? weighted / total : 0, lowShare: total > 0 ? low / total : 0, highShare: total > 0 ? high / total : 0, decay, bursts: countBursts(fast) };
}

// ---------- the type guess ----------

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** 1 inside [lo, hi], falling to 0 over `soft` beyond either end. */
const within = (x: number, lo: number, hi: number, soft: number) => (x < lo ? clamp01(1 - (lo - x) / soft) : x > hi ? clamp01(1 - (x - hi) / soft) : 1);

/**
 * A guess of what a hit is, from its features. Each type scores 0..1 on how well the features fit; the best wins, and the confidence is
 * that score, pulled down when the runner-up is close. It is NEVER certain (the confidence stops at 0.9): a snare and a clap, a perc and a
 * tom, an open hat and a short crash are close neighbours, and the page lets the user correct any guess.
 */
export function guessType(f: HitFeatures): Guess {
  const bright = clamp01((f.highShare - 0.15) / 0.35) * 0.6 + clamp01((f.centroid - 3000) / 3000) * 0.4;
  const scores: Record<HitType, number> = {
    kick: f.lowShare >= 0.3 || f.centroid < 450 ? clamp01((f.lowShare - 0.15) / 0.5) * 0.6 + within(f.centroid, 0, 450, 600) * 0.4 : 0,
    // a snare has a noisy top (some energy above 5 kHz); a rim or a stick click does not, so it falls to perc
    snare: f.bursts <= 2 ? within(f.centroid, 1200, 5500, 1500) * within(f.decay, 0.04, 0.45, 0.04) * clamp01(1 - f.lowShare * 2.5) * (1 - bright * 0.8) * (0.5 + 0.5 * clamp01(f.highShare / 0.08)) : 0,
    clap: f.bursts >= 3 ? within(f.centroid, 1000, 5000, 1500) * within(f.decay, 0.04, 0.6, 0.2) * clamp01(1 - f.lowShare * 3) : 0,
    "hat-closed": bright * within(f.decay, 0, 0.1, 0.1) * within(f.length, 0, 0.35, 0.2),
    "hat-open": bright * within(f.decay, 0.1, 0.45, 0.2) * within(f.length, 0.2, 1.0, 0.4),
    cymbal: bright * clamp01((f.decay - 0.3) / 0.3) * clamp01((f.length - 0.8) / 0.6),
    perc: within(f.centroid, 300, 3500, 800) * within(f.length, 0.03, 0.6, 0.3) * 0.55,
    other: 0.2,
  };
  const ranked = (Object.entries(scores) as [HitType, number][]).sort((a, b) => b[1] - a[1]);
  const [best, second] = [ranked[0]!, ranked[1]!];
  const margin = best[1] - second[1];
  return { type: best[0], confidence: Math.round(Math.min(0.9, best[1] * (0.5 + Math.min(0.5, margin * 2))) * 100) / 100 };
}

// ---------- ffmpeg ----------

/** Decode any audio ffmpeg reads to mono 32-bit float at 48 kHz. */
export async function decodeMono(input: string): Promise<Float32Array> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-i", input, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 29 });
  const buf = stdout as unknown as Buffer;
  const copy = new Uint8Array(buf.length - (buf.length % 4));
  copy.set(buf.subarray(0, copy.length));
  return new Float32Array(copy.buffer);
}

/** The silences of a file as ffmpeg's `silencedetect` reports them (it writes to stderr). */
export async function detectSilence(input: string, thresholdDb: number, minGapMs: number): Promise<Gap[]> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", input, "-af", `silencedetect=noise=${thresholdDb}dB:d=${minGapMs / 1000}`, "-f", "null", "-"], { maxBuffer: 1 << 26 });
  return parseSilence(stderr);
}

/** Pure part of `chopHits`: regions to hits, given the decoded samples. */
export function hitsFromRegions(x: Float32Array, rate: number, regions: readonly Region[], opts: ChopOptions = {}): Hit[] {
  const max = opts.max ?? DEFAULTS.max;
  const hits: Hit[] = [];
  for (const r of regions) {
    if (hits.length >= max) break;
    if (r.end - r.start < DEFAULTS.minHitMs / 1000) continue;
    const peak = peakOf(x, rate, r.start, r.end);
    const peakDb = toDb(peak);
    if (peakDb < DEFAULTS.floorDb) continue;
    const t = trimToOnset(x, rate, r);
    if (t.end - t.start < DEFAULTS.minHitMs / 1000) continue;
    hits.push({ index: hits.length, start: round(t.start), end: round(t.end), peakDb: Math.round(peakDb * 10) / 10, features: roundFeatures(hitFeatures(x, rate, t.start, t.end)) });
  }
  return hits;
}

const round = (s: number) => Math.round(s * 1e5) / 1e5;
const roundFeatures = (f: HitFeatures): HitFeatures => ({ length: round(f.length), centroid: Math.round(f.centroid), lowShare: Math.round(f.lowShare * 1000) / 1000, highShare: Math.round(f.highShare * 1000) / 1000, decay: round(f.decay), bursts: f.bursts });

/** Find the hits in a file: silence detection, regions, onset trim, features. */
export async function chopHits(inputFile: string, opts: ChopOptions = {}): Promise<Hit[]> {
  const thresholdDb = opts.thresholdDb ?? DEFAULTS.thresholdDb, minGapMs = opts.minGapMs ?? DEFAULTS.minGapMs;
  const [gaps, samples, info] = await Promise.all([detectSilence(inputFile, thresholdDb, minGapMs), decodeMono(inputFile), probe(inputFile)]);
  const duration = Math.min(info.duration, samples.length / RATE) || samples.length / RATE;
  return hitsFromRegions(samples, RATE, regionsFromGaps(gaps, duration), opts);
}

/** One hit as a 48 kHz 24-bit WAV with a 2 ms fade in and out, so a cut never clicks. */
export async function cutHitToWav(input: string, start: number, end: number, output: string, fadeMs = 2): Promise<void> {
  if (!(end > start)) throw new Error("A hit needs an end after its start.");
  const len = end - start, fade = Math.min(fadeMs / 1000, len / 2);
  const n = (x: number) => Number(x.toFixed(6)).toString();
  await run("ffmpeg", ["-v", "error", "-y", "-ss", n(start), "-t", n(len), "-i", input, "-af", `aresample=${RATE},afade=t=in:d=${n(fade)},afade=t=out:st=${n(Math.max(0, len - fade))}:d=${n(fade)}`, ...OUT_ARGS, output], { maxBuffer: 1 << 26 });
}
