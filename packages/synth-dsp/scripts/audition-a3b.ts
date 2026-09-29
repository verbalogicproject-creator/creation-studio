// Audition files for task A3b (the Lite effects): kick and bass with EQ boosts, the bass compressor, a stab
// through the delay, the same stab through Zita and through Space, and the master limiter pushed 6 dB.
//   npx tsx packages/synth-dsp/scripts/audition-a3b.ts      writes packages/synth-dsp/auditions/a3b/*.wav
// The songs are rendered through the real graph compiler and engine (compileSong, songEvents, EngineCore), so
// the sends, the return buses, the tempo events and the master limiter are the ones the app uses.
// The WAV files are not committed (auditions/a3b/.gitignore); the README lists them.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { fmt, peak, toDb, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 145;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a3b");
mkdirSync(out, { recursive: true });

const inst = (type: string, params: Record<string, number> = {}) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.2.0" }, state: { params } }] });
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
type Note = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean };

function build(o: { bars: number; bassInserts?: unknown[]; kickInserts?: unknown[]; buses?: unknown[]; sends?: unknown[]; master?: unknown[]; stab?: boolean; volDb?: number; bassMute?: boolean; bassParams?: Record<string, number> }) {
  const p = psyPattern({ idPrefix: "p", bars: o.bars });
  const stab: Note[] = Array.from({ length: o.bars }, (_, bar) => [
    { id: `s${bar}a`, pitch: 55, start: bar * 4, duration: 0.2, velocity: 1, slide: false },
    { id: `s${bar}b`, pitch: 58, start: bar * 4 + 1.5, duration: 0.2, velocity: 0.9, slide: false },
    { id: `s${bar}c`, pitch: 62, start: bar * 4 + 2.75, duration: 0.2, velocity: 0.9, slide: false },
  ]).flat();
  return Song.parse({
    schemaVersion: 1, id: "a3b", title: "A3b", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), volDb: o.volDb ?? 0, inserts: { nodes: o.kickInserts ?? [] } },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass", o.bassParams ?? {}), volDb: (o.volDb ?? 0) - 3, mute: !!o.bassMute, duckFrom: { channel: "kick", depthDb: 3 }, inserts: { nodes: o.bassInserts ?? [] } },
      ...(o.stab ? [{ id: "stab", name: "Stab", kind: "instrument", instrument: inst("psybass", { wave: 0.6, cutoff: 1200, env_amount: 3500, reso: 0.5, decay: 0.15, sustain: 0, release: 0.05 }), volDb: -4, sends: o.sends ?? [] }] : []),
    ],
    buses: o.buses ?? [],
    master: { inserts: { nodes: o.master ?? [] } },
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: o.bars * 4, notes: { kick: p.kick, bass: p.bass, stab: o.stab ? stab : [] } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: o.bars * 4 }] }],
  });
}

function render(song: Song, tail: number): Float32Array[] {
  const compiled = compileSong(song, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  const beats = song.patterns[0]!.lengthBeats;
  core.push(songEvents(song, compiled, 0, beats + tail * BPM / 60, SR));
  const skip = compiled.latency, frames = Math.round((beats * 60 / BPM + tail) * SR);
  const o = [new Float32Array(frames + skip), new Float32Array(frames + skip)];
  for (let at = 0; at < frames + skip; at += 512) core.render(at, Math.min(512, frames + skip - at), o, at);
  return o.map((c) => c.subarray(skip)); // the master's look-ahead is dropped so the file starts on the beat
}
const files: string[] = [];
const save = (name: string, ch: Float32Array[], mono = true) => {
  const pk = Math.max(peak(ch[0]!), peak(ch[1]!));
  const g = pk > 0.9 ? 0.9 / pk : 1;
  writeWav(join(out, name), mono ? [Float32Array.from(ch[0]!, (v, k) => ((v + ch[1]![k]!) / 2) * g)] : ch.map((c) => c.map((v) => v * g)), "s16");
  files.push(name);
  return pk;
};
const rmsOf = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

// 1 and 2. Dry, and with EQ boosts.
save("01-dry-kick-bass.wav", render(build({ bars: 4 }), 0.4));
save("02-eq-boosts.wav", render(build({
  bars: 4,
  kickInserts: [node("eq", "eq3", { low_gain: 4, low_freq: 70, high_gain: 6, high_freq: 5000 })],
  bassInserts: [node("eq", "eq3", { low_gain: 5, low_freq: 90, mid_gain: -4, mid_freq: 400, high_gain: 8, high_freq: 3000 })],
}), 0.4));

// 3. Bass compressor: off (ratio 1), mix 50 %, mix 100 %. Same make-up, so the difference is the compression.
const comp = (mix: number, ratio: number) => [node("cmp", "comp", { threshold: -26, ratio, knee: 6, attack: 5, release: 80, makeup: 6, mix })];
save("03-bass-comp-off.wav", render(build({ bars: 4, bassInserts: comp(1, 1) }), 0.4));
save("03-bass-comp-mix50.wav", render(build({ bars: 4, bassInserts: comp(0.5, 6) }), 0.4));
save("03-bass-comp-mix100.wav", render(build({ bars: 4, bassInserts: comp(1, 6) }), 0.4));

// 4. A stab through the delay: 1/16 ping-pong and dotted 1/8 ping-pong (stereo files).
const delayBus = (sync: number) => [{ id: "echo", name: "Delay", kind: "return", inserts: { nodes: [node("d", "delay", { sync, feedback: 0.5, pingpong: 1, fb_lowpass: 5000, fb_highpass: 200 })] } }];
const echoSend = [{ bus: "echo", levelDb: -4 }];
save("04-stab-delay-1-16-pingpong.wav", render(build({ bars: 2, bassMute: true, stab: true, buses: delayBus(5), sends: echoSend }), 2), false);
save("04-stab-delay-dotted-1-8-pingpong.wav", render(build({ bars: 2, bassMute: true, stab: true, buses: delayBus(4), sends: echoSend }), 2), false);

// 5. The same stab through Zita and Space at the same decay (2 s), the loudness of the reverb tail matched.
const verb = (type: string, params: Record<string, number>) => [{ id: "verb", name: "Reverb", kind: "return", inserts: { nodes: [node("r", type, params)] } }];
const verbSend = [{ bus: "verb", levelDb: -3 }];
const zita = render(build({ bars: 2, bassMute: true, stab: true, buses: verb("zita", { wet: 1, rt60_mid: 2, rt60_low: 2, predelay: 20, low_cut: 120 }), sends: verbSend }), 3);
let spaceLevel = 0, space = render(build({ bars: 2, bassMute: true, stab: true, buses: verb("space", { wet: 1, decay: 2, predelay: 20, low_cut: 120, level: spaceLevel }), sends: verbSend }), 3);
// Match the RMS of the last 2 s (the reverb tail, no dry sound in it) by changing Ss level once.
const match = 20 * Math.log10(rmsOf(zita[0]!.subarray(-2 * SR)) / rmsOf(space[0]!.subarray(-2 * SR)));
spaceLevel = Math.max(-40, Math.min(6, match));
space = render(build({ bars: 2, bassMute: true, stab: true, buses: verb("space", { wet: 1, decay: 2, predelay: 20, low_cut: 120, level: spaceLevel }), sends: verbSend }), 3);
save("05-stab-zita-decay-2s.wav", zita, false);
save("05-stab-space-decay-2s.wav", space, false);

// 6. The master limiter pushed 6 dB: both channels +6 dB, ceiling -1 dB, and the same without the limiter.
const pushed = { bars: 4, volDb: 6 };
const noLim = render(build(pushed), 0.4), lim = render(build({ ...pushed, master: [node("lim", "limiter", { ceiling: -1, release: 80 })] }), 0.4);
const pkNo = Math.max(peak(noLim[0]!), peak(noLim[1]!)), pkLim = Math.max(peak(lim[0]!), peak(lim[1]!));
save("06-master-pushed-6dB-no-limiter.wav", noLim);
save("06-master-pushed-6dB-limiter-1dB.wav", lim);

console.log(`Space level to match the RMS of Zita tail: ${fmt(spaceLevel)} dB (the two reverbs at the same decay differ by that much)`);
console.log(`Pushed 6 dB: peak without the limiter ${fmt(toDb(pkNo))} dBFS (the file is scaled to -0.9 dBFS to fit), with the limiter ${fmt(toDb(pkLim))} dBFS`);
console.log(`written to ${out}:\n${files.join("\n")}`);
