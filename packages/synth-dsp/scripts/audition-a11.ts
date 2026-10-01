// Audition files for task A11 (Room, our own reverb): the same stab and the same drum groove through Zita, Space and Room at a
// matched decay (2 s) and a matched tail loudness (Space and Room are trimmed to Zita's tail RMS with their `level`).
//   npx tsx packages/synth-dsp/scripts/audition-a11.ts      writes packages/synth-dsp/auditions/a11/*.wav (not committed)
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong, sampleAssets } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules, loadSamples } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { fmt, peak, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 145, DECAY = 2;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a11");
mkdirSync(out, { recursive: true });

const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const pad = (name: string) => ({ asset: { id: `kit:psy-starter/${name}`, provider: "creation-studio" }, name });
const kitNode = { id: "inst", module: { id: "drumkit", version: "0.1.0" }, state: { params: {}, data: { pads: ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map(pad) } } };
type Note = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean };
const n = (id: string, pitch: number, start: number, velocity = 0.9): Note => ({ id, pitch, start, duration: 0.2, velocity, slide: false });

function build(kind: "stab" | "groove", reverb: string, params: Record<string, number>) {
  const bars = 2, p = psyPattern({ idPrefix: "p", bars });
  const stab = Array.from({ length: bars }, (_, b) => [n(`s${b}a`, 55, b * 4, 1), n(`s${b}b`, 58, b * 4 + 1.5), n(`s${b}c`, 62, b * 4 + 2.75)]).flat();
  const drums = Array.from({ length: bars * 4 }, (_, b) => [n(`o${b}`, 39, b + 0.5), n(`c${b}`, 38, b + 0.75, 0.6), ...(b % 2 === 1 ? [n(`sn${b}`, 36, b)] : [])]).flat();
  const groove = kind === "groove";
  return Song.parse({
    schemaVersion: 1, id: "a11", title: "A11", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] }, mute: !groove },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass")] }, volDb: -3, mute: !groove, duckFrom: { channel: "kick", depthDb: 3 } },
      { id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [kitNode] }, volDb: -4, mute: !groove, sends: groove ? [{ bus: "verb", levelDb: -6 }] : [] },
      { id: "stab", name: "Stab", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { wave: 0.6, cutoff: 1200, env_amount: 3500, reso: 0.5, decay: 0.15, sustain: 0, release: 0.05 })] }, volDb: -4, mute: groove, sends: [{ bus: "verb", levelDb: -3 }] },
    ],
    buses: [{ id: "verb", name: "Reverb", kind: "return", inserts: { nodes: [node("r", reverb, { wet: 1, predelay: 20, low_cut: 120, ...params })] } }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: bars * 4, notes: { kick: p.kick, bass: p.bass, stab, drums } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: bars * 4 }] }],
  });
}
function render(song: Song, tail: number): Float32Array[] {
  const compiled = compileSong(song, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(song)) }, SR);
  const beats = song.patterns[0]!.lengthBeats;
  core.push(songEvents(song, compiled, 0, beats + (tail * BPM) / 60, SR));
  const frames = Math.round(((beats * 60) / BPM + tail) * SR);
  const o = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), o, at);
  return o;
}
const rmsOf = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const files: string[] = [];
const save = (name: string, ch: Float32Array[]) => {
  const g = Math.max(peak(ch[0]!), peak(ch[1]!)) > 0.9 ? 0.9 / Math.max(peak(ch[0]!), peak(ch[1]!)) : 1;
  writeWav(join(out, name), ch.map((c) => c.map((v) => v * g)), "s16");
  files.push(name);
};

const reverbs: [string, Record<string, number>][] = [["zita", { rt60_mid: DECAY, rt60_low: DECAY }], ["space", { decay: DECAY }], ["room", { decay: DECAY }]];
for (const kind of ["stab", "groove"] as const) {
  const tail = 3, ref = render(build(kind, "zita", reverbs[0]![1]), tail);
  const target = rmsOf(ref[0]!.subarray(-2 * SR));
  save(`${kind}-zita-decay-${DECAY}s.wav`, ref);
  for (const [type, params] of reverbs.slice(1)) {
    // The last 2 s are the reverb tail only for the stab (the groove loops its dry sound to the end of its bars, then the tail runs); trim by the tail of both.
    const first = render(build(kind, type, params), tail);
    const trim = Math.max(-40, Math.min(6, 20 * Math.log10(target / rmsOf(first[0]!.subarray(-2 * SR)))));
    const done = render(build(kind, type, { ...params, level: trim }), tail);
    save(`${kind}-${type}-decay-${DECAY}s.wav`, done);
    console.log(`${kind}: ${type} trimmed ${fmt(trim)} dB to match Zita's tail RMS`);
  }
}
console.log(`written to ${out}:\n${files.join("\n")}`);
