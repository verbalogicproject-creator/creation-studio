// Six repeatable, isolated preset auditions through the offline song engine, with bypass
// references and BS.1770/crest/reduction measurements. No samples, network or user songs.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Song, ModulePreset, applyCommands, type Song as SongType } from "../../synth/src/index.ts";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong, sampleAssets } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules, loadSamples, builtinKitSample } from "../../synth/src/node/faust.ts";
import { renderSongToFile } from "../../synth/src/node/render.ts";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { unroll } from "../../synth/src/unroll.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { timeProbe } from "./procomp-fixture.ts";

const SR = 48000, BEATS = 16, SECONDS = BEATS * 60 / 145;
const outDir = path.resolve("auditions/procomp");
fs.mkdirSync(outDir, { recursive: true });
const presets = fs.readdirSync("apps/web/public/presets/procomp").sort().map((file) => ModulePreset.parse(JSON.parse(fs.readFileSync(`apps/web/public/presets/procomp/${file}`, "utf8"))));

// Synthetic voiced phrase for a leveler, and a tone with transient bursts for safety.
const voiced = new Float32Array(Math.ceil(SECONDS * SR));
const bursts = new Float32Array(voiced.length);
for (let n = 0; n < voiced.length; n++) {
  const t = n / SR, phrase = t % 1.1;
  const env = Math.sin(Math.PI * Math.min(1, phrase / 0.75)) ** 2;
  const level = 0.05 + 0.48 * (0.5 + 0.5 * Math.sin(t * 1.7));
  voiced[n] = level * env * (Math.sin(2 * Math.PI * 165 * t) + 0.4 * Math.sin(2 * Math.PI * 330 * t) + 0.18 * Math.sin(2 * Math.PI * 990 * t));
  bursts[n] = (t % 0.5 < 0.025 ? 1.25 : 0.25) * Math.sin(2 * Math.PI * 997 * t);
}
const assets = new Map([ ["voiced", encodeWav([voiced, voiced], SR, { format: "f32" })], ["bursts", encodeWav([bursts, bursts], SR, { format: "f32" })] ]);
const resolveSample = (id: string) => assets.get(id) ?? builtinKitSample(id);

function fixture(id: string): { song: SongType; owner: { kind: "channel"; id: string } | { kind: "master" }; source: string } {
  const song = psyTemplate();
  song.loop.enabled = false;
  song.lanes[0]!.blocks[0]!.length = BEATS;
  song.buses = [];
  song.master.inserts = { nodes: [], edges: [], macros: [] };
  for (const channel of song.channels) { channel.inserts = { nodes: [], edges: [], macros: [] }; channel.sends = []; delete channel.duckFrom; }
  if (id === "vocal-style-leveler" || id === "limiter-safety") {
    const asset = id === "vocal-style-leveler" ? "voiced" : "bursts";
    const next = Song.parse({ ...song, channels: [{ id: "audio", name: "Generated fixture", kind: "audio" }],
      patterns: [{ id: "source", name: asset, kind: "audio", channel: "audio", lengthBeats: BEATS, asset: { id: asset, provider: "local-synth", licence: "Apache-2.0" } }],
      lanes: [{ id: "L1", blocks: [{ id: "block", pattern: "source", start: 0, length: BEATS }] }],
    });
    return { song: next, owner: { kind: "channel", id: "audio" }, source: asset === "voiced" ? "generated voiced phrase (not a human vocal)" : "997 Hz tone, +1.94 dBFS bursts" };
  }
  if (id === "bass-sidechain-duck") {
    // The key stays pre-fader, audible mix contains bass only. No note-scheduled duck.
    song.channels.find((c) => c.id === "kick")!.volDb = -96;
    song.channels.find((c) => c.id === "drums")!.mute = true;
    song.channels.find((c) => c.id === "bass")!.volDb = 0;
    return { song, owner: { kind: "channel", id: "bass" }, source: "solo Psy Bass, pre-fader Kick key; kick fader -96 dB" };
  }
  if (id === "drum-punch" || id === "parallel-smash") song.channels.find((c) => c.id === "bass")!.mute = true;
  return { song, owner: { kind: "master" }, source: id === "bus-glue" ? "isolated four-bar kick / Psy Bass / drums bus" : "isolated four-bar kick and drums bus" };
}
function metrics(file: string) {
  const data = decodeWav(fs.readFileSync(file));
  let power = 0, peak = 0, count = 0;
  for (const channel of data.channels) for (const x of channel) { power += x * x; peak = Math.max(peak, Math.abs(x)); count++; }
  const rms = Math.sqrt(power / count);
  const run = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`ffmpeg measurement failed: ${run.stderr}`);
  const summary = run.stderr.slice(run.stderr.lastIndexOf("Integrated loudness"));
  const match = /I:\s+(-?[\d.]+)\s+LUFS/.exec(summary);
  if (!match) throw new Error("No integrated loudness in ffmpeg output");
  return { lufs: Number(match[1]), peakDb: 20 * Math.log10(peak), crestDb: 20 * Math.log10(peak / rms) };
}
function reductions(song: SongType, key: string) {
  const compiled = compileSong(song, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(song), resolveSample) }, SR);
  const end = Math.ceil(SECONDS * SR) + compiled.latency;
  core.push(songEvents(song, compiled, 0, BEATS, SR, unroll(song)));
  const block = [new Float32Array(128), new Float32Array(128)];
  let sum = 0, max = 0, count = 0;
  for (let at = 0; at < end; at += 128) {
    core.render(at, Math.min(128, end - at), block);
    const db = -20 * Math.log10(Math.max(1e-6, 1 - (core.appliedValue(key, "reduction") ?? 0)));
    sum += db; max = Math.max(max, db); count++;
  }
  return { meanDb: sum / count, maxDb: max, latency: compiled.latency, keyOn: core.appliedValue(key, "key_on") };
}

const rows = [];
for (const preset of presets) {
  const f = fixture(preset.id);
  const address = { owner: f.owner, patch: "inserts" as const, node: "procomp" };
  let wet = applyCommands(f.song, [{ op: "add_insert", owner: f.owner, patch: "inserts", node: { id: "procomp", module: preset.module, params: {} } }, { op: "apply_preset", address, preset }]).song;
  if (preset.id === "bass-sidechain-duck") wet = applyCommands(wet, [{ op: "set_key", address, from: { kind: "channel", id: "kick" }, tap: "pre" }]).song;
  const bypass = applyCommands(wet, [{ op: "set_bypass", address, on: true }]).song;
  const opts = { to: BEATS, sampleRate: SR, format: "f32" as const, tailSeconds: 0, resolveSample };
  const wetFile = path.join(outDir, `${preset.id}.wav`), bypassFile = path.join(outDir, `${preset.id}-bypass.wav`);
  renderSongToFile(wet, wetFile, opts); renderSongToFile(bypass, bypassFile, opts);
  const row = { id: preset.id, source: f.source, wet: metrics(wetFile), bypass: metrics(bypassFile), reduction: reductions(wet, `${f.owner.kind === "master" ? "master" : f.owner.id}/procomp`), wetFile, bypassFile };
  rows.push(row); console.log(JSON.stringify(row));
}
const timing = [[0.1, 10], [10, 120], [100, 500]].map(([a, r]) => timeProbe(a!, r!));
fs.writeFileSync(path.join(outDir, "measurements.json"), JSON.stringify({ sampleRate: SR, beats: BEATS, bpm: 145, timing, rows }, null, 2) + "\n");
