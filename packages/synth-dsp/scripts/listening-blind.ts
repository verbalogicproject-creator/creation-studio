// Blind, loudness-matched listening renders (pre-G06 lane L4, T1).
//   Set A: every Psy Bass factory Sound plays the same 2-bar rolling phrase at 145 BPM, dry.
//   Set B: Polish's four characters on the same 2-bar full-mix loop (the Psy template, no master chain otherwise).
// Each set is measured (integrated LUFS and true peak, ffmpeg ebur128), gain-matched to its quietest
// render (lowered further only if a true peak would pass -1 dBTP), then shuffled into A1.wav, A2.wav ... B1.wav ...
// WAVs go to ~/Downloads/listening-2026-10-18/; the key goes ONLY to docs/workers/reports/listening-key.json.
//   node --import tsx packages/synth-dsp/scripts/listening-blind.ts
// Local Faust renders only: no network, no money.
import { spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Song, psyPattern } from "../../synth/src/index.ts";
import { renderSongToFile, wamDir } from "../../synth/src/node/index.ts";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { encodeWav } from "../../synth/src/core/wav.ts";

const SR = 48000, BPM = 145, BARS = 2, BEATS = BARS * 4;
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const soundsDir = path.join(root, "apps/web/public/sounds/psybass");
const outDir = path.join(os.homedir(), "Downloads/listening-2026-10-18");
const keyFile = path.join(root, "docs/workers/reports/listening-key.json");

export const TRUE_PEAK_CEILING_DB = -1;
export const MATCH_TOLERANCE_LU = 0.5;

export interface Measured { lufs: number; truePeakDb: number }

/**
 * Gains (dB) that bring every render to one loudness: the quietest, or lower where that would still leave
 * a true peak above the ceiling. Gains are never positive, so no render is boosted into clipping.
 */
export function matchGains(items: readonly Measured[], ceilingDb = TRUE_PEAK_CEILING_DB): { targetLufs: number; gains: number[] } {
  if (!items.length) throw new Error("Nothing to match");
  for (const m of items) if (!Number.isFinite(m.lufs) || !Number.isFinite(m.truePeakDb)) throw new Error("A render has no measurable programme");
  const targetLufs = Math.min(...items.map((m) => Math.min(m.lufs, m.lufs + (ceilingDb - m.truePeakDb))));
  return { targetLufs, gains: items.map((m) => targetLufs - m.lufs) };
}

/** Fisher-Yates with a crypto source, so the order is not reproducible from the script. */
export function shuffled<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

/** Integrated loudness and true peak of a stereo signal, via ffmpeg ebur128. */
export function measure(channels: readonly Float32Array[]): Measured {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "listening-"));
  try {
    const file = path.join(dir, "m.wav");
    fs.writeFileSync(file, encodeWav(channels, SR, { format: "f32" }));
    const run = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr.slice(-300)}`);
    const summary = run.stderr.slice(run.stderr.lastIndexOf("Summary:"));
    const i = /I:\s+(-?[\d.]+)\s+LUFS/.exec(summary), p = /Peak:\s+(-?[\d.]+)\s+dBFS/.exec(summary);
    if (!i || !p) throw new Error("ffmpeg gave no loudness summary");
    return { lufs: Number(i[1]), truePeakDb: Number(p[1]) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const applyGain = (channels: Float32Array[], db: number) => { const g = 10 ** (db / 20); return channels.map((c) => c.map((x) => x * g)); };

// ---------------------------------------------------------------------------------------------
// Renders

const version = (id: string) => JSON.parse(fs.readFileSync(path.join(wamDir, id, "descriptor.json"), "utf8")).version as string;
const inst = (id: string, params: Record<string, number> = {}, data: Record<string, unknown> = {}) => ({ nodes: [{ id: "inst", module: { id, version: version(id) }, state: { params, data } }] });
const renderOpts = { to: BEATS, sampleRate: SR, format: "f32" as const, tailSeconds: 0 };
let scratchDir = "";

function render(song: Song): Float32Array[] {
  const file = path.join(scratchDir, "r.wav");
  renderSongToFile(song, file, renderOpts);
  return decodeWav(fs.readFileSync(file)).channels;
}

interface Sound { id: string; name: string; params: Record<string, number>; connections?: unknown[] }
const loadSounds = (): Sound[] => fs.readdirSync(soundsDir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(fs.readFileSync(path.join(soundsDir, f), "utf8")) as Sound);

const base = { schemaVersion: 1, created: "2026-10-18", updated: "2026-10-18", tempo: [{ beat: 0, bpm: BPM }], loop: { enabled: false, start: 0, end: BEATS } };

function bassSong(sound: Sound): Song {
  const pattern = psyPattern({ idPrefix: "blind", bars: BARS, style: "roll" });
  const bass = pattern.bass.map((n) => ({ ...n, accent: false, slide: false }));
  return Song.parse({ ...base, id: "blind-bass", title: "Blind bass", master: { volDb: 0 },
    channels: [{ id: "bass", name: "Psy Bass", kind: "instrument", instrument: inst("psybass", sound.params), volDb: 0 }],
    connections: sound.connections ?? [],
    patterns: [{ id: "groove", name: "Rolling bass", kind: "midi", lengthBeats: BEATS, notes: { bass } }],
    lanes: [{ id: "lane", blocks: [{ id: "block", pattern: "groove", start: 0, length: BEATS }] }] });
}

/** The Psy template's two bars (as in audition-polish), optionally with Polish on the master. */
function mixSong(character?: number): Song {
  const notes = psyPattern({ idPrefix: "blind", bars: BARS });
  const steps = BEATS * 4;
  const drums = Array.from({ length: steps }, (_, s) => ({ id: `hat${s}`, pitch: s % 4 === 2 ? 39 : 38, start: s / 4, duration: 0.125, velocity: s % 4 === 2 ? 0.65 : 0.5, accent: false, slide: false }));
  for (let start = 1; start < BEATS; start += 2) drums.push({ id: `snare${start}`, pitch: 36, start, duration: 0.25, velocity: 0.8, accent: false, slide: false });
  const pads = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map((file) => ({ asset: { id: `kit:psy-starter/${file}`, provider: "kit", licence: "LicenseRef-Creation-Studio-Original" } }));
  const melody = Array.from({ length: BEATS * 2 }, (_, s) => ({ id: `melody${s}`, pitch: [67, 70, 74, 77, 79, 77, 74, 70][s % 8]!, start: s / 2 + 0.25, duration: 0.18, velocity: 0.7, accent: s % 4 === 3, slide: false }));
  const inserts = character === undefined ? undefined : { nodes: [{ id: "polish", module: { id: "polish", version: version("polish") }, state: { params: { character, amount: 1, auto_gain: 1, oversample: 1 } } }], edges: [{ id: "in", kind: "audio", from: { node: "in", port: "out" }, to: { node: "polish", port: "in" } }, { id: "out", kind: "audio", from: { node: "polish", port: "out" }, to: { node: "out", port: "in" } }] };
  return Song.parse({ ...base, id: "blind-mix", title: "Blind mix",
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick", { decay: 0.12 }), volDb: -6 },
      { id: "bass", name: "Psy Bass", kind: "instrument", instrument: inst("psybass", { sync: 1, attack: 0.001, hold: 0.025, sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200, env_link: 1 }), volDb: -9, duckFrom: { channel: "kick", depthDb: 3 } },
      { id: "drums", name: "Drums", kind: "instrument", instrument: inst("drumkit", { "pad3/choke": 1, "pad4/choke": 1 }, { pads }), volDb: -18 },
      { id: "acid", name: "Acid melody", kind: "instrument", instrument: inst("acid", { cutoff: 1800, reso: 0.55, env_amount: 0.45 }), volDb: -18 },
    ],
    patterns: [{ id: "groove", name: "Master groove", kind: "midi", lengthBeats: BEATS, notes: { kick: notes.kick, bass: notes.bass, drums, acid: melody } }],
    lanes: [{ id: "lane", blocks: [{ id: "block", pattern: "groove", start: 0, length: BEATS }] }],
    master: { volDb: 0, ...(inserts ? { inserts } : {}) } });
}

interface Item { set: "A" | "B"; label: string; what: string; channels: Float32Array[]; measured: Measured }

function build(set: "A" | "B", entries: { what: string; song: Song }[]): Item[] {
  const rendered = entries.map((e) => { const channels = render(e.song); return { ...e, channels, measured: measure(channels) }; });
  const { gains } = matchGains(rendered.map((r) => r.measured));
  return shuffled(rendered.map((r, i) => ({ r, gain: gains[i]! }))).map(({ r, gain }, n) => {
    const matched = applyGain(r.channels, gain);
    return { set, label: `${set}${n + 1}`, what: r.what, channels: matched, measured: measure(matched), raw: r.measured, gainDb: gain } as Item & { raw: Measured; gainDb: number };
  });
}

function main(): void {
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "listening-render-"));
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  const characters = ["Tight", "Warm", "Dense", "Clean"];
  const sets = [
    build("A", loadSounds().map((s) => ({ what: `Psy Bass Sound: ${s.id} (${s.name})`, song: bassSong(s) }))),
    build("B", characters.map((c, i) => ({ what: `Polish character: ${c}, amount 1, auto gain on`, song: mixSong(i) }))),
  ];
  const key: Record<string, unknown> = {};
  const spread = (xs: number[]) => (Math.max(...xs) - Math.min(...xs));
  const summary: Record<string, unknown> = {};
  for (const items of sets) {
    for (const it of items as (Item & { raw: Measured; gainDb: number })[]) {
      fs.writeFileSync(path.join(outDir, `${it.label}.wav`), encodeWav(it.channels, SR, { format: "s24" }));
      key[it.label] = { what: it.what, rawLufs: it.raw.lufs, rawTruePeakDb: it.raw.truePeakDb, gainDb: it.gainDb, matchedLufs: it.measured.lufs, matchedTruePeakDb: it.measured.truePeakDb };
    }
    const all = items as (Item & { raw: Measured })[];
    summary[items[0]!.set] = { size: items.length, spreadBeforeLu: spread(all.map((i) => i.raw.lufs)), spreadAfterLu: spread(all.map((i) => i.measured.lufs)), maxTruePeakDb: Math.max(...all.map((i) => i.measured.truePeakDb)) };
  }
  fs.writeFileSync(keyFile, JSON.stringify({ made: "2026-10-18", bpm: BPM, bars: BARS, ceilingDbTP: TRUE_PEAK_CEILING_DB, summary, key }, null, 2) + "\n");
  fs.rmSync(scratchDir, { recursive: true, force: true });
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
