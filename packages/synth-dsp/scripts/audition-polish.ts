// Offline EngineCore psytrance master, each character at Amount .5 and 1.
// No network, sample packs or user songs. Only built-in original kit samples.
// Write auditions/polish/*.wav and BS.1770 loudness-matched evidence/table.
// node --import tsx packages/synth-dsp/scripts/audition-polish.ts
import fs from "node:fs";
import path from "node:path";
import { Song, psyPattern } from "../../synth/src/index.ts";
import { renderSongToFile, wamDir } from "../../synth/src/node/index.ts";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { LoudnessMeter } from "../../analysis/src/live/loudness.ts";

const SR = 48000, BPM = 145, BEATS = 32;
const outDir = path.resolve("auditions/polish");
fs.mkdirSync(outDir, { recursive: true });
const version = (id: string) => JSON.parse(fs.readFileSync(path.join(wamDir, id, "descriptor.json"), "utf8")).version as string;
const inst = (id: string, params: Record<string, number> = {}, data: Record<string, unknown> = {}) => ({ nodes: [{ id: "inst", module: { id, version: version(id) }, state: { params, data } }] });
const notes = psyPattern({ idPrefix: "polish", bars: 2 });
const drums = Array.from({ length: 32 }, (_, s) => ({ id: `hat${s}`, pitch: s % 4 === 2 ? 39 : 38, start: s / 4, duration: 0.125, velocity: s % 4 === 2 ? 0.65 : 0.5, accent: false, slide: false }));
for (const start of [1, 3, 5, 7]) drums.push({ id: `snare${start}`, pitch: 36, start, duration: 0.25, velocity: 0.8, accent: false, slide: false });
const pads = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map((file) => ({ asset: { id: `kit:psy-starter/${file}`, provider: "kit", licence: "LicenseRef-Creation-Studio-Original" } }));
// Acid is the melody; Psy Bass owns the rolling 1/16 bassline.
const melody = Array.from({ length: 16 }, (_, s) => ({ id: `melody${s}`, pitch: [67, 70, 74, 77, 79, 77, 74, 70][s % 8]!, start: s / 2 + 0.25, duration: 0.18, velocity: 0.7, accent: s % 4 === 3, slide: false }));
const song = Song.parse({ schemaVersion: 1, id: "polish-audition", title: "Polish master audition", created: "2026-10-13", updated: "2026-10-13", tempo: [{ beat: 0, bpm: BPM }],
  channels: [
    { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick", { decay: 0.12 }), volDb: -6 },
    { id: "bass", name: "Psy Bass", kind: "instrument", instrument: inst("psybass", { sync: 1, attack: 0.001, hold: 0.025, sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200, env_link: 1 }), volDb: -9, duckFrom: { channel: "kick", depthDb: 3 } },
    { id: "drums", name: "Drums", kind: "instrument", instrument: inst("drumkit", { "pad3/choke": 1, "pad4/choke": 1 }, { pads }), volDb: -18 },
    { id: "acid", name: "Acid melody", kind: "instrument", instrument: inst("acid", { cutoff: 1800, reso: 0.55, env_amount: 0.45 }), volDb: -18 },
  ],
  patterns: [{ id: "groove", name: "Master groove", kind: "midi", lengthBeats: 8, notes: { kick: notes.kick, bass: notes.bass, drums, acid: melody } }],
  lanes: [{ id: "lane", blocks: [{ id: "block", pattern: "groove", start: 0, length: BEATS }] }],
  loop: { enabled: false, start: 0, end: BEATS }, master: { volDb: 0 },
});
const read = (file: string) => decodeWav(fs.readFileSync(file)).channels;
const loudness = (channels: Float32Array[]) => {
  const meter = new LoudnessMeter(SR);
  for (let n = 0; n < channels[0]!.length; n++) meter.push(channels[0]![n]!, channels[1]![n]!);
  const lufs = meter.read().integratedLufs;
  if (lufs === null) throw new Error("Audition has no measurable programme");
  return lufs;
};
const opts = { to: BEATS, sampleRate: SR, format: "f32" as const, tailSeconds: 0 };
const dryFile = path.join(outDir, "dry.wav");
renderSongToFile(song, dryFile, opts);
const dry = read(dryFile), target = loudness(dry);
const rows = [{ file: "dry.wav", character: "Dry", amount: 0, rawLufs: target, matchedLufs: target, matchDb: 0 }];
for (const [character, name] of ["Tight", "Warm", "Dense", "Clean"].entries()) for (const amount of [0.5, 1]) {
  const wetSong = Song.parse({ ...song, master: { ...song.master, inserts: { nodes: [{ id: "polish", module: { id: "polish", version: version("polish") }, state: { params: { character, amount, auto_gain: 1, oversample: 1 } } }], edges: [{ id: "in", kind: "audio", from: { node: "in", port: "out" }, to: { node: "polish", port: "in" } }, { id: "out", kind: "audio", from: { node: "polish", port: "out" }, to: { node: "out", port: "in" } }] } } });
  const filename = `${name.toLowerCase()}-${amount === 1 ? "100" : "50"}.wav`;
  const file = path.join(outDir, filename);
  renderSongToFile(wetSong, file, opts);
  const wet = read(file), rawLufs = loudness(wet), matchDb = target - rawLufs;
  const gain = 10 ** (matchDb / 20);
  const matched = wet.map((c) => c.map((x) => x * gain));
  fs.writeFileSync(file, encodeWav(matched, SR, { format: "f32" }));
  const row = { file: filename, character: name, amount, rawLufs, matchedLufs: loudness(matched), matchDb };
  rows.push(row); console.log(JSON.stringify(row));
}
fs.writeFileSync(path.join(outDir, "measurements.json"), JSON.stringify({ sampleRate: SR, bpm: BPM, beats: BEATS, quality: "HQ 2x", method: "Offline song engine; analysis LoudnessMeter BS.1770 K-weighting, gated integrated LUFS; final constant-gain match to dry", rows }, null, 2) + "\n");
