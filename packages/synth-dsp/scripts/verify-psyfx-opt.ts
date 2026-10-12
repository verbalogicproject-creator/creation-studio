// Local, sample-aligned before/after evidence through the DAW engine. No golden updates.
// node --import tsx packages/synth-dsp/scripts/verify-psyfx-opt.ts <saved-module-dir> [--quick]
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { applyCommands, compileSong, songEvents, Sound, parsePsyfxSeq, seedOf, type Song } from "../../synth/src/index.ts";
import { EngineCore, type ModuleCode } from "../../synth/src/engine/core.ts";
import { installedModules, loadModules, loadModuleCode } from "../../synth/src/node/faust.ts";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { psyfxAudition, psyfxPhrase } from "../../../apps/web/scripts/audition-psyfx-phrases.ts";
import { AUDITIONS, psyfxProgram, renderPsyfx, SR } from "./audition-psyfx.ts";
import { fx2Song } from "./audition-psyfxseq.ts";

const saved = process.argv[2];
if (!saved) throw new Error("Give the saved baseline module directory");
const before: ModuleCode = { module: new WebAssembly.Module(fs.readFileSync(path.join(saved, "dsp-module.wasm"))),
  meta: JSON.parse(fs.readFileSync(path.join(saved, "dsp-meta.json"), "utf8")) };
const after = loadModuleCode("psyfx");
const outDir = path.resolve(import.meta.dirname, "../../../auditions/fxopt");
fs.mkdirSync(outDir, { recursive: true });
function render(song: Song, seconds: number, code: ModuleCode) {
  const compiled = compileSong(song, installedModules());
  const modules = { ...loadModules(compiled.types), psyfx: code };
  const core = new EngineCore({ ...compiled.program, modules }, SR);
  core.push(songEvents(song, compiled, 0, song.loop.end, SR));
  const frames = Math.round(seconds * SR), out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 128) core.render(at, Math.min(128, frames - at), out, at);
  return out;
}
export function difference(a: Float32Array[], b: Float32Array[]) {
  let signal = 0, delta = 0, peakDelta = 0, nonfinite = 0, denormals = 0;
  for (let c = 0; c < a.length; c++) {
    if (a[c]!.length !== b[c]!.length) throw new Error("Unaligned audio");
    for (let i = 0; i < a[c]!.length; i++) {
      const x = a[c]![i]!, y = b[c]![i]!;
      if (!Number.isFinite(y)) nonfinite++;
      if (y !== 0 && Math.abs(y) < 1.1754943508222875e-38) denormals++;
      signal += x * x; delta += (x - y) ** 2; peakDelta = Math.max(peakDelta, Math.abs(x - y));
    }
  }
  return { differenceDb: delta === 0 ? "-Infinity" : 10 * Math.log10(delta / signal), peakDelta, nonfinite, denormals,
    beforeSha256: hash(a), afterSha256: hash(b) };
}
function hash(audio: Float32Array[]) {
  const h = createHash("sha256");
  for (const c of audio) h.update(Buffer.from(c.buffer, c.byteOffset, c.byteLength));
  return h.digest("hex");
}
const rows: { id: string; seconds: number; differenceDb: number | string; peakDelta: number; nonfinite: number; denormals: number }[] = [];
function compare(id: string, seconds: number, a: Float32Array[], b: Float32Array[]) {
  const row = { id, seconds, ...difference(a, b) };
  rows.push(row); console.log(JSON.stringify(row));
  for (const [label, audio] of [["before", a], ["after", b]] as const) {
    const dir = path.join(outDir, label); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.wav`), encodeWav(audio, SR, { format: "f32" }));
  }
}
for (const a of AUDITIONS) compare(a.file.slice(0, -4), a.seconds,
  renderPsyfx(a.params, a.seconds, a.notes, [], 4, before), renderPsyfx(a.params, a.seconds, a.notes, [], 4, after));
for (const on of [false, true]) {
  const song = fx2Song(on), seconds = 8 * 60 / 145 + 0.2;
  compare(`psyfxseq-${on ? "on" : "off"}`, seconds, render(song, seconds, before), render(song, seconds, after));
}
// Replay the existing psyfxseq.json fixture against each binary, rather than
// comparing only the separate musical FX2 audition. No UPDATE_GOLDENS writes.
function goldenAudio(code: ModuleCode) {
  const pitch = [0, 12, -7, 24, -12, 7, 0, 19, -24, 5, 12, 0, 7, -5, 24, 0];
  const pattern = parsePsyfxSeq({ swing: 0.3, lanes: { pitch, filter: pitch.map((_, i) => i / 15), fx: pitch.map((_, i) => 1 - i / 15),
    gate: pitch.map((_, i) => i % 4 === 3 ? 0 : 1), prob: pitch.map((_, i) => i % 3 ? 1 : 0.5) } });
  const p = psyfxProgram({ mode: 4, white: 0, pink: 0, tone: 0.8, tone_shape: 0, pitch_start: 0, pitch_end: 0,
    cutoff_start: 1000, cutoff_end: 1000, amp_start: 1, amp_end: 1, seq_on: 1, seq_swing: 0.3,
    mod1_source: 5, mod1_dest: 0, mod1_amount: 1, mod2_source: 6, mod2_dest: 1, mod2_amount: 0.6,
    mod3_source: 7, mod3_dest: 3, mod3_amount: 0.5, phaser: 0.35 }, 1, code);
  const unit = p.units[0]!;
  if (unit.kind === "instrument") unit.seq = { pattern, seed: seedOf("42:i") };
  p.seqClock = { tempo: [{ beat: 0, bpm: 145 }], loop: { enabled: false, start: 0, end: 4 } };
  const core = new EngineCore(p, SR), frames = Math.round(4 * 60 / 145 * SR);
  core.push([{ frame: 0, key: "i", midi: [0x90, 60, 110] }]);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 128) core.render(at, Math.min(128, frames - at), out, at);
  return out;
}
const goldenBefore = goldenAudio(before), goldenAfter = goldenAudio(after);
const golden = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../test/goldens/psyfxseq.json"), "utf8"));
if (hash(goldenBefore) !== golden.sha256 || hash(goldenAfter) !== golden.sha256) throw new Error("Existing sequencer golden changed");
compare("golden-psyfxseq", 4 * 60 / 145, goldenBefore, goldenAfter);
if (!process.argv.includes("--quick")) {
  const soundDir = path.resolve(import.meta.dirname, "../../../apps/web/public/sounds/psyfx");
  for (const file of fs.readdirSync(soundDir).filter((f) => f.endsWith(".json")).sort()) {
    const sound = Sound.parse(JSON.parse(fs.readFileSync(path.join(soundDir, file), "utf8")));
    const song = psyfxAudition(applyCommands(fx2Song(false), [{ op: "apply_sound", channel: "fx", sound }]).song, "fx", sound, false);
    const phrase = psyfxPhrase(sound), seconds = phrase.endBeat * 60 / 145 + phrase.tailSeconds;
    compare(sound.id, seconds, render(song, seconds, before), render(song, seconds, after));
  }
  // Exercise all wet/filter states, the longest release, both feedback extremes,
  // live edits from bypass, voice stealing and 60 seconds after the last note.
  for (const feedback of [-0.95, 0.95]) {
    const params = { mode: 4, release: 4, reso: 1, drive: 24, feedback, sub: 1, tone: 1, ring: 1,
      crackle: 1, white: 1, pink: 1, phaser: 1, flanger: 1, chorus: 1, shifter: 1, comb_vox: 1,
      fx_depth_start: 1, fx_depth_end: 1, length: 0.0625, level: 6 };
    const edits = Array.from({ length: 9 }, (_, mode) => ({ frame: Math.round(mode * 0.15 * SR), key: "i", param: "filter_mode", value: mode }));
    const notes = [{ start: 0, duration: 1.5, pitch: 60 }, { start: 0.5, duration: 1, pitch: 72 }];
    compare(`tail-${feedback}`, 61.5, renderPsyfx(params, 61.5, notes, edits, 1, before), renderPsyfx(params, 61.5, notes, edits, 1, after));
  }
}
fs.writeFileSync(path.join(outDir, process.argv.includes("--quick") ? "quick-difference.json" : "difference.json"), JSON.stringify(rows, null, 2) + "\n");
if (rows.some((r) => r.nonfinite || r.denormals || (typeof r.differenceDb === "number" && r.differenceDb > -60))) process.exitCode = 1;
