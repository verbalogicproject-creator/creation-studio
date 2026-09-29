// Helpers for the offline audition scripts: render the committed Faust modules in Node (no browser),
// measure loudness with ffmpeg, and a few small DSP analysis functions. Not shipped to the web app.
//
// Rendering follows the M1 spike: FaustPolyDspGenerator.createOfflineProcessor with the committed
// dsp-module.wasm + mixer-module.wasm, blocks of 128 frames, keyOn/keyOff between blocks. Events are
// therefore quantised DOWN to the block they fall in (at most 2.67 ms at 48 kHz); `quantise()` gives
// the times that were actually played, for anything that has to line up with them (the duck).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error faustwasm ships no types for the deep ESM path
import { FaustPolyDspGenerator } from "@grame/faustwasm/dist/esm/index.js";
import { encodeWav, type WavFormat } from "../../synth/src/core/wav.ts";

export const SAMPLE_RATE = 48000;
export const BLOCK = 128;
export const BPM = 145;
export const BEAT = 60 / BPM;

const wamRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public/wam");

export interface AuditionNote {
  /** Seconds from the start of the render. */
  start: number;
  duration: number;
  /** MIDI note number. */
  pitch: number;
  /** 0..1 */
  velocity: number;
}

export type Params = Record<string, number>;

interface Loaded {
  id: string;
  voices: number;
  meta: string;
  name: string;
  module: WebAssembly.Module;
  mixer: WebAssembly.Module;
}

const cache = new Map<string, Promise<Loaded>>();

/** Compile a committed module once (apps/web/public/wam/<id>/). */
export function loadModule(id: string): Promise<Loaded> {
  let hit = cache.get(id);
  if (!hit) {
    hit = (async () => {
      const dir = join(wamRoot, id);
      if (!existsSync(join(dir, "dsp-module.wasm"))) throw new Error(`no committed module ${id} in ${dir}`);
      const descriptor = JSON.parse(readFileSync(join(dir, "descriptor.json"), "utf8"));
      const metaText = readFileSync(join(dir, "dsp-meta.json"), "utf8");
      return {
        id,
        voices: descriptor.faustMeta?.voices ?? 1,
        meta: metaText,
        name: JSON.parse(metaText).name as string,
        module: await WebAssembly.compile(readFileSync(join(dir, "dsp-module.wasm"))),
        mixer: await WebAssembly.compile(readFileSync(join(dir, "mixer-module.wasm"))),
      };
    })();
    cache.set(id, hit);
  }
  return hit;
}

export interface Voice {
  keyOn(pitch: number, velocity: number): void;
  keyOff(pitch: number): void;
  /** Render the next `frames` (a multiple of BLOCK is not required; the tail is a partial block). */
  next(): Float32Array[];
}

async function instantiate(mod: Loaded, params: Params) {
  const factory = { module: mod.module, json: mod.meta, soundfiles: {} };
  const gen = new FaustPolyDspGenerator();
  const dsp = await gen.createOfflineProcessor(SAMPLE_RATE, BLOCK, mod.voices, factory, mod.mixer);
  for (const [name, value] of Object.entries(params)) dsp.setParamValue(`/${mod.name}/${name}`, value);
  dsp.start();
  const outs = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  return {
    dsp,
    block(): Float32Array[] {
      dsp.compute([], outs);
      return outs;
    },
  };
}

/** The start of the 128-frame block an event at `seconds` lands in, as a frame count. */
export function quantiseFrames(seconds: number): number {
  return Math.floor(Math.round(seconds * SAMPLE_RATE * 1e6) / 1e6 / BLOCK) * BLOCK;
}

/** Seconds actually played for an event requested at `seconds`. */
export function quantise(seconds: number): number {
  return quantiseFrames(seconds) / SAMPLE_RATE;
}

/**
 * Render notes through a module. Returns [left, right] Float32Arrays of `seconds` length.
 * `params` are the module's hslider names (cutoff, reso, level ...) set on every voice.
 */
export async function renderNotes(id: string, notes: readonly AuditionNote[], seconds: number, params: Params = {}): Promise<Float32Array[]> {
  const mod = await loadModule(id);
  const { dsp, block } = await instantiate(mod, params);
  const total = Math.ceil((seconds * SAMPLE_RATE) / BLOCK) * BLOCK;
  const events: { frame: number; on: boolean; pitch: number; velocity: number }[] = [];
  for (const n of notes) {
    events.push({ frame: quantiseFrames(n.start), on: true, pitch: n.pitch, velocity: n.velocity });
    // A note is at least one block long so its on and off never land in the same block.
    events.push({ frame: Math.max(quantiseFrames(n.start + n.duration), quantiseFrames(n.start) + BLOCK), on: false, pitch: n.pitch, velocity: 0 });
  }
  // Off before on at the same frame, so a re-struck pitch is released first.
  events.sort((a, b) => a.frame - b.frame || Number(a.on) - Number(b.on));
  const left = new Float32Array(total), right = new Float32Array(total);
  let e = 0;
  for (let frame = 0; frame < total; frame += BLOCK) {
    while (e < events.length && events[e]!.frame <= frame) {
      const ev = events[e++]!;
      if (ev.on) dsp.keyOn(0, ev.pitch, Math.round(ev.velocity * 127));
      else dsp.keyOff(0, ev.pitch, 0);
    }
    const out = block();
    left.set(out[0]!, frame);
    right.set(out[1] ?? out[0]!, frame);
  }
  dsp.stop();
  return [left.subarray(0, Math.round(seconds * SAMPLE_RATE)), right.subarray(0, Math.round(seconds * SAMPLE_RATE))];
}

/**
 * Percent of one core per voice: `voices` held notes, a 10 s render timed after a 2 s warm-up so the
 * JIT has run. (Render time / audio time) / voices. Node on this phone, so the number is relative:
 * compare two modules in the same run.
 */
export async function cpuPerVoice(id: string, params: Params = {}, voices = 4, seconds = 10): Promise<number> {
  const mod = await loadModule(id);
  const { dsp, block } = await instantiate(mod, params);
  for (let v = 0; v < voices; v += 1) dsp.keyOn(0, 31 + v * 2, 110);
  const blocks = (s: number) => Math.ceil((s * SAMPLE_RATE) / BLOCK);
  for (let i = 0; i < blocks(2); i += 1) block();
  const t0 = performance.now();
  for (let i = 0; i < blocks(seconds); i += 1) block();
  const ms = performance.now() - t0;
  dsp.stop();
  return (ms / (blocks(seconds) * BLOCK / SAMPLE_RATE * 1000) / voices) * 100;
}

// ---------------------------------------------------------------------------------------------
// Files and loudness

export function writeWav(path: string, channels: readonly Float32Array[], format: WavFormat = "s16"): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodeWav(channels, SAMPLE_RATE, { format }));
}

export function toDb(x: number): number {
  return x > 0 ? 20 * Math.log10(x) : -Infinity;
}

export function peak(x: Float32Array): number {
  let p = 0;
  for (let i = 0; i < x.length; i += 1) p = Math.max(p, Math.abs(x[i]!));
  return p;
}

export function gainBy(x: Float32Array, gain: number): Float32Array {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += 1) y[i] = x[i]! * gain;
  return y;
}

let scratch: string | undefined;
/** Integrated loudness (LUFS, ITU BS.1770 via ffmpeg ebur128) of a mono signal at 48 kHz. */
export function lufs(x: Float32Array): number {
  scratch ??= mkdtempSync(join(process.env.AUDITION_TMP ?? tmpdir(), "audition-"));
  const file = join(scratch, "measure.wav");
  writeFileSync(file, encodeWav([x], SAMPLE_RATE, { format: "f32" }));
  const out = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const summary = out.slice(out.lastIndexOf("Integrated loudness"));
  const m = /I:\s+(-?[\d.]+|-inf)\s+LUFS/.exec(summary);
  return m ? (m[1] === "-inf" ? -Infinity : Number(m[1])) : NaN;
}

export function cleanup(): void {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = undefined;
}

// ---------------------------------------------------------------------------------------------
// Analysis

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k += 1) {
        const a = i + k, b = i + k + len / 2;
        const tr = re[b]! * cr - im[b]! * ci, ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr; im[b] = im[a]! - ti;
        re[a] = re[a]! + tr; im[a] = im[a]! + ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}

/** Average power spectrum (Hann, 4096 frames, hop 2048). Bin k is k * SAMPLE_RATE / 4096 Hz. */
export function powerSpectrum(x: Float32Array, size = 4096): Float64Array {
  const power = new Float64Array(size / 2 + 1);
  const re = new Float64Array(size), im = new Float64Array(size);
  const win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  let frames = 0;
  for (let at = 0; at + size <= x.length; at += size / 2) {
    for (let i = 0; i < size; i += 1) { re[i] = x[at + i]! * win[i]!; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k <= size / 2; k += 1) power[k]! += re[k]! * re[k]! + im[k]! * im[k]!;
    frames += 1;
  }
  if (frames) for (let k = 0; k < power.length; k += 1) power[k]! /= frames;
  return power;
}

/** Power-weighted mean frequency (Hz) of the average spectrum. */
export function spectralCentroid(x: Float32Array): number {
  const p = powerSpectrum(x);
  const hz = SAMPLE_RATE / 4096;
  let num = 0, den = 0;
  for (let k = 1; k < p.length; k += 1) { num += k * hz * p[k]!; den += p[k]!; }
  return den ? num / den : 0;
}

/** Level of the 30-120 Hz band in dB (relative to full scale, sine-ish scaling: only differences matter). */
export function bandLevelDb(x: Float32Array, lo = 30, hi = 120): number {
  const p = powerSpectrum(x);
  const hz = SAMPLE_RATE / 4096;
  let sum = 0;
  for (let k = Math.ceil(lo / hz); k <= Math.floor(hi / hz); k += 1) sum += p[k]!;
  return 10 * Math.log10(sum + 1e-30);
}

/** Second-order Butterworth biquad (low or high pass), direct form II transposed. */
function biquad(x: Float32Array, kind: "lp" | "hp", freq: number): Float32Array {
  const w = (2 * Math.PI * freq) / SAMPLE_RATE, cos = Math.cos(w), alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b = kind === "lp" ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  const a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  const [b0, b1, b2] = [b[0]! / a0, b[1]! / a0, b[2]! / a0];
  const y = new Float32Array(x.length);
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i += 1) {
    const v = x[i]!;
    const o = b0 * v + z1;
    z1 = b1 * v - a1 * o + z2;
    z2 = b2 * v - a2 * o;
    y[i] = o;
  }
  return y;
}

/** 30-120 Hz band-pass, 4th order each side. Use for time-domain low-end energy. */
export function lowBand(x: Float32Array, lo = 30, hi = 120): Float32Array {
  return biquad(biquad(biquad(biquad(x, "hp", lo), "hp", lo), "lp", hi), "lp", hi);
}

/** RMS of x over [fromSec, toSec). */
export function rms(x: Float32Array, fromSec: number, toSec: number): number {
  const a = Math.max(0, Math.round(fromSec * SAMPLE_RATE)), b = Math.min(x.length, Math.round(toSec * SAMPLE_RATE));
  let s = 0;
  for (let i = a; i < b; i += 1) s += x[i]! * x[i]!;
  return b > a ? Math.sqrt(s / (b - a)) : 0;
}

/** Largest |x[n] - x[n-1]| over [fromSec, toSec). */
export function maxJump(x: Float32Array, fromSec: number, toSec: number): number {
  const a = Math.max(1, Math.round(fromSec * SAMPLE_RATE)), b = Math.min(x.length, Math.round(toSec * SAMPLE_RATE));
  let m = 0;
  for (let i = a; i < b; i += 1) m = Math.max(m, Math.abs(x[i]! - x[i - 1]!));
  return m;
}

export function fmt(x: number, digits = 1): string {
  return Number.isFinite(x) ? x.toFixed(digits) : x > 0 ? "+inf" : "-inf";
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function auditionDir(date: string): string {
  return join("/storage/emulated/0/Download/creation-studio-auditions", date);
}

export function ffmpeg(args: string[]): void {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
}
