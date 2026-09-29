// Audition files for the Drum Kit: each starter-kit sound alone, and an 8-bar psytrance groove at 145 BPM
// (kick, rolling bass and the kit: 16th closed hats, off-beat open hats, snare on 2 and 4 with a clap on 4),
// dry and with a little reverb, and the cost of the busy bar.
//   npx tsx packages/synth-dsp/scripts/audition-kit.ts       writes packages/synth-dsp/auditions/kit/*.wav
// The WAV files are not committed (auditions/kit/.gitignore); the README lists them.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong, sampleAssets } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, kitsDir, loadModules, loadSamples } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { fmt, peak, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 145, BARS = 8;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/kit");
mkdirSync(out, { recursive: true });
const NAMES = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"];

// 1. Each sound alone (the WAV as it is in the kit).
for (const n of NAMES) copyFileSync(join(kitsDir, "psy-starter", `${n}.wav`), join(out, `sound-${n}.wav`));

// 2. The groove.
const pad = (name: string) => ({ asset: { id: `kit:psy-starter/${name}`, provider: "creation-studio", licence: "LicenseRef-Creation-Studio-Original" }, name });
const node = (id: string, type: string, params: Record<string, number> = {}, data: Record<string, unknown> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params, data } });
function groove(reverb: boolean, drums = true) {
  const p = psyPattern({ idPrefix: "p", bars: BARS });
  const n = (id: string, pitch: number, start: number, velocity: number) => ({ id, pitch, start, duration: 0.1, velocity, slide: false });
  const notes = [];
  for (let b = 0; b < BARS * 4; b++) {
    notes.push(n(`c${b}a`, 38, b, b % 4 === 0 ? 0.75 : 0.6), n(`c${b}b`, 38, b + 0.25, 0.4), n(`o${b}`, 39, b + 0.5, 0.85), n(`c${b}d`, 38, b + 0.75, 0.55));
    if (b % 4 === 1 || b % 4 === 3) notes.push(n(`s${b}`, 36, b, 0.9));
    if (b % 4 === 3) notes.push(n(`k${b}`, 37, b, 0.7));
    if (b % 16 === 0) notes.push(n(`x${b}`, 40, b, 0.7));
    if (b % 16 === 15) notes.push(n(`r${b}`, 42, b + 0.5, 0.6), n(`z${b}`, 43, b + 0.75, 0.6));
  }
  return Song.parse({
    schemaVersion: 1, id: "kit", title: "Kit groove", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] } },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass")] }, volDb: -3, duckFrom: { channel: "kick", depthDb: 3 } },
      ...(drums ? [{ id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [node("inst", "drumkit", { "pad3/choke": 1, "pad4/choke": 1, "pad3/level": -3, "pad4/level": -5, "pad1/tune": 1 }, { pads: ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map(pad) })] }, volDb: -3, sends: reverb ? [{ bus: "verb", levelDb: -14 }] : [] }] : []),
    ],
    buses: reverb ? [{ id: "verb", name: "Reverb", kind: "return", inserts: { nodes: [node("r", "zita", { wet: 1, rt60_mid: 1.4, rt60_low: 1.4, predelay: 15, low_cut: 200 })] } }] : [],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: BARS * 4, notes: { kick: p.kick, bass: p.bass, drums: drums ? notes : [] } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: BARS * 4 }] }],
  });
}
function render(song: Song, tail = 1.2) {
  const compiled = compileSong(song, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(song)) }, SR);
  const frames = Math.round((BARS * 4 * 60 / BPM + tail) * SR);
  core.push(songEvents(song, compiled, 0, BARS * 4 + tail * BPM / 60, SR));
  const o = [new Float32Array(frames), new Float32Array(frames)];
  const t0 = performance.now();
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), o, at);
  return { o, ms: performance.now() - t0, seconds: frames / SR, core };
}
const save = (name: string, ch: Float32Array[]) => {
  const pk = Math.max(peak(ch[0]!), peak(ch[1]!)), g = pk > 0.9 ? 0.9 / pk : 1;
  writeWav(join(out, name), ch.map((c) => c.map((v) => v * g)), "s16");
};

const dry = render(groove(false)), wet = render(groove(true)), noDrums = render(groove(false, false));
// Cost: the fastest of five alternating renders each (the first ones are warm-up), so the JIT and the phone's noise do not decide it.
const fastest = (song: Song, other: Song) => { let a = Infinity, b = Infinity; for (let i = 0; i < 5; i++) { a = Math.min(a, render(song).ms); b = Math.min(b, render(other).ms); } return [a, b] as const; };
const [msDry, msNo] = fastest(groove(false), groove(false, false));
save("groove-8bars-dry.wav", dry.o);
save("groove-8bars-reverb.wav", wet.o);
save("groove-8bars-no-drums-reference.wav", noDrums.o);
console.log(`Groove render cost (Node, one core): with drums ${fmt((msDry / (dry.seconds * 1000)) * 100, 2)} % of the audio time, without ${fmt((msNo / (dry.seconds * 1000)) * 100, 2)} %; the kit costs ${fmt(((msDry - msNo) / (dry.seconds * 1000)) * 100, 2)} % of a core over a busy 8-bar groove (16th hats, open hats, snare, clap, crash), most voices sounding at once: ${dry.core.stats.maxActiveVoices - 0} voices of all instruments at the peak`);
console.log(`Peak ${fmt(20 * Math.log10(Math.max(peak(dry.o[0]!), peak(dry.o[1]!))))} dBFS dry (files are scaled to -0.9 dBFS if higher)`);
