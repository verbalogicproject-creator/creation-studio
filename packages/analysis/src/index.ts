// Deterministic measurements of a take: key, tempo and beats (our own DSP, dsp.ts), loudness,
// true peak, clipping and tail silence (ffmpeg). `STUDIO_ANALYSIS=essentia` uses essentia.js instead, for cross-checks only: it
// is AGPL, so it is a dev dependency and is not shipped. Gemini is only asked for qualities; numbers
// come from here (Gemini gave two different keys and tempos for the same file; see LABS.md).
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { assetPath, getAsset, listAssets, updateAsset, type Asset } from "@creation-studio/core";

const run = promisify(execFile);
const require = createRequire(import.meta.url);

import { analyseKey, analyseTempo } from "./dsp.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let essentia: any;
function ess() {
  if (!essentia) {
    const { Essentia, EssentiaWASM } = require("essentia.js");
    essentia = new Essentia(EssentiaWASM);
  }
  return essentia;
}

export type Analysis = {
  key: string;            // e.g. "D major"
  keyStrength: number;    // 0..1
  bpm: number;
  bpmConfidence: number;  // 0..1: how much stronger the beat grid is than the rest of the onset envelope
  beats: number[];        // seconds
  lufs: number | null;
  truePeakDb: number | null;
  clippedSamples: number;
  tailSilence: number;    // seconds of silence at the end
  duration: number;
  analyzedAt: string;
};

async function decodeMono(file: string, maxSeconds = 240): Promise<Float32Array> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-i", file, "-t", String(maxSeconds), "-ac", "1", "-ar", "44100", "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 29 });
  const b = stdout as unknown as Buffer;
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
}

async function ffmpegQa(file: string) {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true,astats=metadata=0,silencedetect=n=-50dB:d=0.3", "-f", "null", "-"], { maxBuffer: 1 << 26 });
  const lufs = /Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+) LUFS/.exec(stderr);
  const tp = /True peak:\s*\n\s*Peak:\s*(-?[\d.]+|-inf) dBFS/.exec(stderr);
  // astats "Peak count" per channel ≈ samples at full scale; >2 in a row usually means clipping.
  const clipped = [...stderr.matchAll(/Peak count:\s*(\d+)/g)].map((m) => Number(m[1]));
  const dur = /Duration: (\d+):(\d+):([\d.]+)/.exec(stderr);
  const duration = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : 0;
  const starts = [...stderr.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const lastStart = starts.at(-1);
  const openEnded = lastStart !== undefined && (ends.length < starts.length || (ends.at(-1) ?? 0) >= duration - 0.05);
  return {
    lufs: lufs ? Number(lufs[1]) : null,
    truePeakDb: tp && tp[1] !== "-inf" ? Number(tp[1]) : null,
    clippedSamples: clipped.length ? Math.max(...clipped) : 0,
    tailSilence: openEnded && lastStart !== undefined ? Number((duration - lastStart).toFixed(2)) : 0,
    duration,
  };
}

export async function analyze(file: string): Promise<Analysis> {
  const [signal, qa] = await Promise.all([decodeMono(file), ffmpegQa(file)]);
  if (process.env.STUDIO_ANALYSIS !== "essentia") {
    const k = analyseKey(signal), t = analyseTempo(signal);
    return { key: `${k.key} ${k.scale}`, keyStrength: k.strength, bpm: t.bpm, bpmConfidence: t.confidence, beats: t.beats, ...qa, analyzedAt: new Date().toISOString() };
  }
  const e = ess();
  const v = e.arrayToVector(signal);
  const k = e.KeyExtractor(v);
  const r = e.RhythmExtractor2013(v);
  const beats = Array.from(e.vectorToArray(r.ticks) as Float32Array).map((t) => Number(t.toFixed(3)));
  v.delete?.();
  return {
    key: `${k.key} ${k.scale}`,
    keyStrength: Number(k.strength.toFixed(2)),
    bpm: Number(r.bpm.toFixed(1)),
    bpmConfidence: Number(Math.min(1, r.confidence / 5).toFixed(2)),
    beats,
    ...qa,
    analyzedAt: new Date().toISOString(),
  };
}

// ---------- Comparing what was asked with what was measured ----------

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS: Record<string, string> = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", "D♭": "C#", "E♭": "D#", "G♭": "F#", "A♭": "G#", "B♭": "A#", "C♯": "C#", "D♯": "D#", "F♯": "F#", "G♯": "G#", "A♯": "A#" };

function parseKey(s: string): { pc: number; minor: boolean } | null {
  const m = /\b([A-G](?:#|b|♯|♭)?)[\s-]*(major|minor|maj|min)\b/i.exec(s.replace("-flat", "b").replace("-sharp", "#").replace(/ flat/i, "b").replace(/ sharp/i, "#"));
  if (!m) return null;
  const name = FLATS[m[1]] ?? m[1].toUpperCase().replace("B", "B");
  const pc = NOTES.indexOf(name.charAt(0).toUpperCase() + name.slice(1));
  return pc < 0 ? null : { pc, minor: /^min/i.test(m[2]) };
}

/** Pull the asked BPM and key out of a prompt ("70 BPM in G major"). */
export function askedFromPrompt(prompt: string): { bpm: number | null; key: string | null } {
  const b = /\b(\d{2,3})\s*BPM\b/i.exec(prompt);
  const k = /\b([A-G](?:#|b|♯|♭)?(?:[\s-](?:flat|sharp))?)\s+(major|minor)\b/i.exec(prompt);
  return { bpm: b ? Number(b[1]) : null, key: k ? `${k[1]} ${k[2].toLowerCase()}` : null };
}

export type Match = "match" | "close" | "off";

/** Tempo match that tolerates the classic half/double-time ambiguity (140 measured = 2 × 70 asked). */
export function tempoMatch(asked: number, measured: number): { verdict: Match; note: string } {
  for (const [f, label] of [[1, ""], [2, " (double time)"], [0.5, " (half time)"], [1.5, " (3:2)"], [2 / 3, " (2:3)"]] as const) {
    const err = Math.abs(measured - asked * f) / (asked * f);
    if (err <= 0.04) return { verdict: f === 1 ? "match" : "close", note: `${measured} ≈ ${f === 1 ? "" : `${f === 2 ? "2 ×" : f === 0.5 ? "½ ×" : `${f.toFixed(2)} ×`} `}${asked}${label}` };
  }
  return { verdict: "off", note: `${measured} vs ${asked} asked` };
}

/** Key match: same, or a close neighbour (relative major/minor, a fifth apart), or off. */
export function keyMatch(asked: string, measured: string): { verdict: Match; note: string } {
  const a = parseKey(asked);
  const m = parseKey(measured);
  if (!a || !m) return { verdict: "off", note: `${measured} vs ${asked}` };
  // Relative keys share notes: compare as major-equivalent pitch classes.
  const rel = (k: { pc: number; minor: boolean }) => (k.minor ? (k.pc + 3) % 12 : k.pc);
  if (a.pc === m.pc && a.minor === m.minor) return { verdict: "match", note: `${measured} ✓` };
  if (rel(a) === rel(m)) return { verdict: "close", note: `${measured} is the relative ${m.minor ? "minor" : "major"} of ${asked}` };
  const d = (rel(m) - rel(a) + 12) % 12;
  if (d === 7 || d === 5) return { verdict: "close", note: `${measured} is a fifth from ${asked} (one note apart)` };
  if (a.pc === m.pc) return { verdict: "close", note: `${measured} is the parallel ${m.minor ? "minor" : "major"} of ${asked}` };
  return { verdict: "off", note: `${measured} vs ${asked} asked` };
}

/** Deterministic part of a scorecard. */
export function compare(prompt: string, a: Analysis) {
  const asked = askedFromPrompt(prompt);
  const issues: string[] = [];
  if (a.truePeakDb !== null && a.truePeakDb > -0.5) issues.push(`true peak ${a.truePeakDb} dBFS (risk of distortion after MP3)`);
  if (a.clippedSamples > 20) issues.push(`${a.clippedSamples} samples at full scale (clipping)`);
  if (a.tailSilence > 1.5) issues.push(`${a.tailSilence} s of silence at the end`);
  return {
    asked,
    tempo: asked.bpm ? tempoMatch(asked.bpm, a.bpm) : null,
    key: asked.key ? keyMatch(asked.key, a.key) : null,
    issues,
  };
}

// ---------- Library integration ----------


/** Analyze a library take and store the numbers (bpm, key, meta.analysis, meta.scorecard). */
export async function analyzeAsset(id: string): Promise<Asset> {
  const a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  const m = await analyze(assetPath(a));
  const card = compare(a.prompt, m);
  const { beats, ...rest } = m;
  return updateAsset(id, { bpm: m.bpm, key: m.key, meta: { analysis: { ...rest, beatCount: beats.length, firstBeats: beats.slice(0, 64) }, scorecard: card } });
}

/** Analyze every take that hasn't been analyzed yet. */
export async function analyzeLibrary(onEach: (a: Asset) => void = () => {}): Promise<number> {
  let n = 0;
  for (const a of listAssets({ limit: 5000 })) {
    if (a.meta?.analysis) continue;
    onEach(await analyzeAsset(a.id));
    n++;
  }
  return n;
}
export * from "./python.ts";
export * from "./groove.ts";
export * from "./gate.ts";
export { analyseTempo, analyseKey } from "./dsp.ts";
export * from "./report.ts";
export * from "./listen.ts";
export * from "./listen/musical.ts";
export * from "./listen/diff.ts";
export * from "./listen/region.ts";
export * from "./fingerprint/index.ts";
