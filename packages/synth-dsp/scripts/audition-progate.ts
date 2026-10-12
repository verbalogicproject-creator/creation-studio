// Eight isolated factory preset/bypass renders. The source is generated, never a user song.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Song, ModulePreset, applyCommands, type Song as SongType } from "../../synth/src/index.ts";
import { renderSongToFile } from "../../synth/src/node/render.ts";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { builtinKitSample } from "../../synth/src/node/faust.ts";

const SR = 48000, BEATS = 16, SECONDS = BEATS * 60 / 145, outDir = path.resolve("auditions/progate");
fs.mkdirSync(outDir, { recursive: true });
const presets = fs.readdirSync("apps/web/public/presets/progate").sort().map((f) => ModulePreset.parse(JSON.parse(fs.readFileSync(`apps/web/public/presets/progate/${f}`, "utf8"))));
const main = new Float32Array(Math.ceil(SECONDS * SR)), key = new Float32Array(main.length);
for (let n = 0; n < main.length; n++) {
  const t = n / SR, sixteenth = (t * 145 / 60 * 4) % 1, hit = sixteenth < .07 ? Math.exp(-sixteenth * 28) : 0;
  main[n] = (0.003 + .28 * hit) * (Math.sin(2 * Math.PI * 105 * t) + .25 * Math.sin(2 * Math.PI * 6300 * t));
  key[n] = hit * Math.sin(2 * Math.PI * 95 * t);
}
const assets = new Map([["main", encodeWav([main, main], SR, { format: "f32" })], ["key", encodeWav([key, key], SR, { format: "f32" })]]);
function fixture(): SongType {
  return Song.parse({ schemaVersion: 2, id: "progate-audition", title: "Pro Gate audition", created: "2026-10-12", updated: "2026-10-12", loop: { enabled: false, start: 0, end: BEATS }, channels: [{ id: "main", name: "Generated main", kind: "audio" }, { id: "key", name: "Generated key", kind: "audio", volDb: -96 }], patterns: [{ id: "main", name: "Main", kind: "audio", channel: "main", lengthBeats: BEATS, asset: { id: "main", provider: "local-synth", licence: "Apache-2.0" } }, { id: "key", name: "Key", kind: "audio", channel: "key", lengthBeats: BEATS, asset: { id: "key", provider: "local-synth", licence: "Apache-2.0" } }], lanes: [{ id: "main-lane", blocks: [{ id: "main-block", pattern: "main", start: 0, length: BEATS }] }, { id: "key-lane", blocks: [{ id: "key-block", pattern: "key", start: 0, length: BEATS }] }] });
}
function metrics(file: string) {
  const wav = decodeWav(fs.readFileSync(file)); let power = 0, peak = 0, count = 0;
  for (const c of wav.channels) for (const x of c) { power += x*x; peak = Math.max(peak, Math.abs(x)); count++; }
  const run = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
  const match = /I:\s+(-?[\d.]+)\s+LUFS/.exec(run.stderr.slice(run.stderr.lastIndexOf("Integrated loudness")));
  return { lufs: match ? Number(match[1]) : null, peakDb: 20*Math.log10(peak), crestDb: 20*Math.log10(peak/Math.sqrt(power/count)) };
}
const rows = [];
for (const preset of presets) {
  const address = { owner: { kind: "channel" as const, id: "main" }, patch: "inserts" as const, node: "progate" };
  let wet = applyCommands(fixture(), [{ op: "add_insert", owner: address.owner, patch: "inserts", node: { id: "progate", module: preset.module, params: {} } }, { op: "apply_preset", address, preset }]).song;
  if (preset.id === "trance-chop") wet = applyCommands(wet, [{ op: "set_key", address, from: { kind: "channel", id: "key" }, tap: "pre" }]).song;
  const bypass = applyCommands(wet, [{ op: "set_bypass", address, on: true }]).song;
  const opts = { to: BEATS, sampleRate: SR, format: "f32" as const, tailSeconds: 0, resolveSample: (id: string) => assets.get(id) ?? builtinKitSample(id) };
  const wetFile = path.join(outDir, `${preset.id}.wav`), bypassFile = path.join(outDir, `${preset.id}-bypass.wav`);
  renderSongToFile(wet, wetFile, opts); renderSongToFile(bypass, bypassFile, opts);
  rows.push({ id: preset.id, wet: metrics(wetFile), bypass: metrics(bypassFile), wetFile, bypassFile });
}
fs.writeFileSync(path.join(outDir, "measurements.json"), JSON.stringify({ sampleRate: SR, beats: BEATS, bpm: 145, source: "generated 16th transient/noise phrase", rows }, null, 2) + "\n");
console.log(JSON.stringify(rows, null, 2));
