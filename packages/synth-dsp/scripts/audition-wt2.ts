// Audition set wt2 (WT2): a sweep through five tables, position 0 to 1 over four bars at 145 BPM, one held A2, soloed (one oscillator, nothing else).
//   node --import tsx packages/synth-dsp/scripts/audition-wt2.ts
// Files go to auditions/wt2/ at the repo root (git-ignored). Mono, 16 bit, 48 kHz, no gain applied after the engine; levels are printed.
// Three shipped AKWF tables and two generated ones, played through the real engine (EngineCore) with the tables loaded as the transport does.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore, type EngineEvent, type Program } from "../../synth/src/engine/core.ts";
import { wavetableData } from "../../synth/src/engine/wavetable.ts";
import { loadSamples } from "../../synth/src/node/faust.ts";
import { fmt, lufs, peak, toDb, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 145, BLOCK = 128, BEATS = 16;
const frames = Math.round(BEATS * 60 / BPM * SR);
const out = join(dirname(fileURLToPath(import.meta.url)), "../../../auditions/wt2");
mkdirSync(out, { recursive: true });

const TABLES: { file: string; ref: { kind: "factory" | "asset"; id: string } }[] = [
  { file: "akwf-fm-2", ref: { kind: "asset", id: "wt:akwf/fm-2" } },
  { file: "akwf-overtone", ref: { kind: "asset", id: "wt:akwf/overtone" } },
  { file: "akwf-distorted", ref: { kind: "asset", id: "wt:akwf/distorted" } },
  { file: "gen-fm-r3", ref: { kind: "factory", id: "fm-r3" } },
  { file: "gen-growl-5", ref: { kind: "factory", id: "growl-5" } },
];

for (const t of TABLES) {
  const samples = loadSamples(t.ref.kind === "asset" ? [t.ref.id] : []);
  const data = wavetableData({ data: { osc1Table: t.ref, osc2Table: { kind: "factory", id: "sine" } } });
  const program: Program = {
    modules: {}, buffers: 1, output: 0, samples,
    units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data }],
    params: { i: { amp_sustain: 1, osc1_level: 0.8, osc2_level: 0, osc1_pos: 0 } },
  };
  const core = new EngineCore(program, SR);
  const events: EngineEvent[] = [{ frame: 0, key: "i", midi: [0x90, 45, 100], slide: false }];
  // The position is a ramp written as a parameter event every block: a smooth sweep, 0 to 1 over the four bars.
  for (let at = 0; at < frames; at += BLOCK) events.push({ frame: at, key: "i", param: "osc1_pos", value: at / frames });
  events.push({ frame: frames - 2400, key: "i", midi: [0x80, 45, 0], slide: false });
  core.push(events);
  const left = new Float32Array(frames), right = new Float32Array(frames), bufs = [left, right];
  for (let at = 0; at < frames; at += BLOCK) core.render(at, Math.min(BLOCK, frames - at), bufs, at);
  writeWav(join(out, `${t.file}.wav`), [left]);
  console.log(`${t.file.padEnd(16)} peak ${fmt(toDb(peak(left)))} dBFS, loudness ${fmt(lufs(left))} LUFS, ${(frames / SR).toFixed(2)} s`);
}
