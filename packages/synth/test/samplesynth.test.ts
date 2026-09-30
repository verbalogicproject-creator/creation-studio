// The Sample Synth: the native chromatic sampler (engine/samplesynth.ts).
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileSong, decodeWav, EngineCore, RenderAhead, RING, FLAG, createShared, views, load, sampleAssets, Song, songEvents, structureKey, synthData, SYNTH_PARAMS, TEMPO_SYNCED, psyPattern, type EngineEvent, type Program, type SampleData } from "../src/index.ts";
import { installedModules, loadModules, loadSamples, renderSongToFile } from "../src/node/index.ts";

const SR = 48000;
const sine = (hz: number, seconds: number, rate = SR, amp = 0.5): SampleData => ({ rate, channels: [Float32Array.from({ length: Math.round(seconds * rate) }, (_, k) => amp * Math.sin((2 * Math.PI * hz * k) / rate))] });
const constant = (seconds: number, amp = 0.5, rate = SR): SampleData => ({ rate, channels: [new Float32Array(Math.round(seconds * rate)).fill(amp)] });
const peak = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const rms = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / Math.max(1, to - from));
const maxStep = (x: Float32Array, from = 1, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
const hash = (...xs: Float32Array[]) => { const h = createHash("sha256"); for (const x of xs) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest("hex").slice(0, 16); };
function freqOf(x: Float32Array, from: number, to: number, sr = SR): number {
  const z: number[] = [];
  for (let k = from + 1; k < to; k++) if (x[k - 1]! < 0 && x[k]! >= 0) z.push(k - x[k]! / (x[k]! - x[k - 1]!));
  return z.length < 2 ? NaN : ((z.length - 1) * sr) / (z[z.length - 1]! - z[0]!);
}

function synth(sample: SampleData, o: { root?: number; loop?: boolean; params?: Record<string, number> } = {}): Program {
  return { modules: {}, buffers: 1, output: 0, units: [{ kind: "samplesynth", key: "s", type: "samplesynth", out: 0, sample: "x", root: o.root ?? 60, loop: o.loop ?? false }], samples: { x: sample }, params: { s: o.params ?? {} } };
}
const on = (frame: number, note: number, vel = 100, slide = false): EngineEvent => ({ frame, key: "s", midi: [0x90, note, vel], ...(slide ? { slide: true } : {}) });
const off = (frame: number, note: number): EngineEvent => ({ frame, key: "s", midi: [0x80, note, 0] });
const set = (frame: number, param: string, value: number): EngineEvent => ({ frame, key: "s", param, value });
function render(program: Program, events: EngineEvent[], frames: number, chunk = 512) {
  const core = new EngineCore(program, SR);
  core.push(events);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { out, core };
}

const STEP = Math.round((15 / 145) * SR); // one 1/16 at 145 BPM, in frames
const stepAt = (k: number) => Math.round((k * 15 * SR) / 145);

describe("the Sample Synth's pitch", () => {
  it("a 440 Hz sample with root 69 played at 72 gives 523.25 Hz within 0.2 percent, and at its root 440 Hz", () => {
    const p = synth(sine(440, 2), { root: 69, params: { sustain: 1 } });
    const a = render(p, [on(0, 72)], SR).out[0]!;
    expect(Math.abs(freqOf(a, 4800, 40000) / 523.2511 - 1)).toBeLessThan(0.002);
    const b = render(p, [on(0, 69)], SR).out[0]!;
    expect(Math.abs(freqOf(b, 4800, 40000) / 440 - 1)).toBeLessThan(0.002);
  });
  it("accounts for the sample's own rate (a 44.1 kHz sample in a 48 kHz engine) and the tune parameter", () => {
    const p = synth(sine(440, 2, 44100), { root: 69, params: { sustain: 1 } });
    expect(Math.abs(freqOf(render(p, [on(0, 69)], SR).out[0]!, 4800, 40000) / 440 - 1)).toBeLessThan(0.002);
    const t = synth(sine(440, 2), { root: 69, params: { tune: 12, sustain: 1 } });
    expect(Math.abs(freqOf(render(t, [on(0, 69)], SR).out[0]!, 4800, 40000) / 880 - 1)).toBeLessThan(0.002);
  });
  it("start, end and reverse choose the region", () => {
    const ramp: SampleData = { rate: SR, channels: [Float32Array.from({ length: 10000 }, (_, k) => k / 10000)] };
    const fwd = render(synth(ramp, { params: { start: 0.5, end: 1, sustain: 1 } }), [on(0, 60, 127)], 6000).out[0]!;
    expect(fwd[1000]!).toBeGreaterThan(0.3);
    const rev = render(synth(ramp, { params: { reverse: 1, sustain: 1 } }), [on(0, 60, 127)], 6000).out[0]!;
    expect(rev[200]!).toBeGreaterThan(rev[4000]!);
    expect(peak(render(synth(ramp, { params: { start: 0.5, end: 0.5 } }), [on(0, 60)], 2000).out[0]!)).toBe(0);
  });
});

describe("voices", () => {
  it("never sounds more than 6 voices, and a stolen voice fades out in 5 ms without a step", () => {
    const p = synth(constant(3), { params: { attack: 0.02, sustain: 1, velocity: 0 } });
    const events = Array.from({ length: 9 }, (_, i) => on(i * 480, 60 + i));
    const { out, core } = render(p, events, 24000, 128);
    expect(core.stats.activeVoices).toBe(6);
    // Nothing in the stream is steeper than one 5 ms linear fade of a voice at its full level (0.5 / 240 per frame),
    // plus the attack ramp of the new voice (0.5 / 960 per frame).
    expect(maxStep(out[0]!)).toBeLessThan((0.5 / 240) * 1.05 + (0.5 / 960) * 1.05);
  });
  it("a note-off starts the release: the tail is gone after the release time, and a longer release lasts longer", () => {
    const at = (release: number) => render(synth(constant(3), { params: { release, sustain: 1, velocity: 0 } }), [on(0, 60), off(24000, 60)], 48000).out[0]!;
    const short = at(0.05), long = at(0.4);
    expect(rms(short, 23000, 24000)).toBeGreaterThan(0.4);
    expect(peak(short, 24000 + 2600, 48000)).toBeLessThan(1e-6);
    expect(peak(long, 24000 + 5000, 24000 + 12000)).toBeGreaterThan(0.05);
    expect(peak(long, 24000 + 20000, 48000)).toBeLessThan(1e-6);
    expect(long[24000 + 9600]!).toBeGreaterThan(0.2); // linear release: half-way through it the level is about half
    expect(long[24000 + 9600]!).toBeLessThan(0.3);
  });
  it("a one-shot sample ends by itself without a click", () => {
    const { out } = render(synth(constant(0.1), { params: { sustain: 1, attack: 0.01 } }), [on(0, 60)], 12000);
    expect(peak(out[0]!, 4800 + 200)).toBe(0);
    expect(maxStep(out[0]!)).toBeLessThan(0.5 / 90); // the end fade is 2 ms (96 frames)
  });
});

describe("loop mode", () => {
  it("is seamless: no step at the seam, for a sample whose period does not fit the loop", () => {
    const hz = 440.7, amp = 0.5;
    const p = synth(sine(hz, 0.25), { loop: true, params: { sustain: 1, velocity: 0 } });
    const { out } = render(p, [on(0, 60)], 3 * SR);
    // The raw sine's steepest step is amp * 2 pi f / sr; the seam may not exceed it by more than the crossfade's blend.
    expect(maxStep(out[0]!, 2400)).toBeLessThan(amp * 2 * Math.PI * hz / SR * 1.25);
    expect(rms(out[0]!, 2 * SR, 3 * SR)).toBeGreaterThan(0.2);
    const once = render(synth(sine(hz, 0.25), { params: { sustain: 1, velocity: 0 } }), [on(0, 60)], 3 * SR).out[0]!;
    expect(peak(once, SR)).toBe(0); // one-shot: silent after its end
  });
  it("loops a region (start..end), and a loop plays until the release ends it", () => {
    const p = synth(sine(440, 1), { loop: true, params: { start: 0.25, end: 0.5, sustain: 1, release: 0.05 } });
    const { out } = render(p, [on(0, 60), off(2 * SR, 60)], 3 * SR);
    expect(rms(out[0]!, SR, 2 * SR)).toBeGreaterThan(0.1);
    expect(peak(out[0]!, 2 * SR + 4000)).toBe(0);
  });
});

describe("the tempo-synced envelope", () => {
  const p = (extra: Record<string, number> = {}, loop = true) => synth(constant(2), { loop, params: { sync: 1, bpm: 145, attack: 0.002, sync_decay: 0.3, sync_release: 0.25, sustain: 0.8, velocity: 0, ...extra } });
  it("a chunk one 1/16 long played on every 16th never overlaps the next note: silence at each step edge", () => {
    const chunk = constant(15 / 145, 0.5);
    const prog = synth(chunk, { params: { sync: 1, bpm: 145, sustain: 1, sync_release: 0.2, velocity: 0 } });
    const events: EngineEvent[] = [];
    for (let k = 0; k < 16; k++) events.push(on(stepAt(k), 60 + (k % 5)), off(stepAt(k) + STEP + 500, 60 + (k % 5)));
    const { out } = render(prog, events, stepAt(16) + 100);
    for (let k = 1; k < 16; k++) expect(peak(out[0]!, stepAt(k) - 3, stepAt(k)), `edge ${k}`).toBeLessThan(2e-3);
    expect(rms(out[0]!, stepAt(3) + 100, stepAt(3) + 2000)).toBeGreaterThan(0.1);
  });
  it("a looping sample with a held gate is cut by the forced release before the next step", () => {
    const events: EngineEvent[] = [];
    for (let k = 0; k < 8; k++) events.push(on(stepAt(k), 60)); // no note-offs at all
    const { out, core } = render(p(), events, stepAt(8) + 100);
    for (let k = 1; k < 8; k++) expect(peak(out[0]!, stepAt(k) - 3, stepAt(k)), `edge ${k}`).toBeLessThan(2e-3);
    expect(core.stats.activeVoices).toBeLessThanOrEqual(1);
  });
  it("a slide across a step re-arms the envelope: the note is not cut at the step it began in", () => {
    const slid = render(p(), [on(0, 60), on(Math.round(0.6 * STEP), 67, 100, true)], 3 * STEP).out[0]!;
    const plain = render(p(), [on(0, 60)], 3 * STEP).out[0]!;
    expect(peak(plain, STEP + 200, 2 * STEP)).toBeLessThan(1e-3);
    expect(rms(slid, STEP + 200, STEP + 1500)).toBeGreaterThan(0.1);
    expect(peak(slid, Math.round(1.6 * STEP) + 100, 3 * STEP)).toBeLessThan(1e-3); // it ends one step after the slide
  });
  it("sync off equals the free envelope (the sync settings do nothing), and sync on differs", () => {
    const base = { sustain: 0.6, decay: 0.05, release: 0.3, velocity: 0.5 };
    const ev = [on(0, 60), off(9000, 60), on(20000, 64)];
    const free = render(synth(constant(2), { loop: true, params: base }), ev, 60000).out[0]!;
    const syncOff = render(synth(constant(2), { loop: true, params: { ...base, sync: 0, bpm: 90, sync_decay: 0.9, sync_release: 0.9 } }), ev, 60000).out[0]!;
    const syncOn = render(synth(constant(2), { loop: true, params: { ...base, sync: 1, bpm: 145 } }), ev, 60000).out[0]!;
    expect(hash(syncOff)).toBe(hash(free));
    expect(hash(syncOn)).not.toBe(hash(free));
  });
  it("no jumps when the times change during a note (the envelope integrates)", () => {
    const ev = [on(0, 60), set(9000, "attack", 0.3), set(12000, "decay", 2), set(15000, "release", 0.002), set(18000, "hold", 1), set(21000, "sustain", 0.2), off(30000, 60), set(30500, "release", 1)];
    const { out } = render(synth(constant(2), { params: { attack: 0.02, decay: 0.05, sustain: 0.5, velocity: 0 } }), ev, 60000);
    expect(maxStep(out[0]!)).toBeLessThan(0.002);
  });
  it("the host sends the tempo: samplesynth is tempo-synced and gets its bpm parameter from the song", () => {
    expect(TEMPO_SYNCED.has("samplesynth")).toBe(true);
    const song = synthSong("kit:psy-starter/zap", 2);
    const c = compileSong(song, installedModules());
    const ev = songEvents(song, c, 0, 1, SR);
    expect(ev.filter((e) => e.key === "lead/inst" && e.param === "bpm")).toEqual([{ frame: 0, key: "lead/inst", param: "bpm", value: 145, rampFrames: 0 }]);
  });
});

describe("filter and determinism", () => {
  const events = (): EngineEvent[] => [on(0, 60), on(6000, 64), on(6000, 67), set(8000, "cutoff", 900), off(12000, 60), on(15000, 62, 90), on(17000, 71, 120, true), set(18000, "env_amount", 2000), off(21000, 71), on(26000, 50), set(27000, "sync", 1), on(30000, 72), set(33000, "level", -6)];
  const prog = (loop: boolean) => synth(sine(330, 0.3, 44100), { loop, root: 55, params: { cutoff: 4000, reso: 0.5, env_amount: 1500, filter_decay: 0.1, release: 0.08, decay: 0.1, sustain: 0.5, tune: 0.3 } });
  it("gives the same samples for any chunk size (64 to 4096), one-shot and looping", () => {
    for (const loop of [false, true]) {
      const hashes = [64, 128, 500, 512, 1024, 4096].map((chunk) => { const { out } = render(prog(loop), events(), 50000, chunk); return hash(out[0]!, out[1]!); });
      expect(new Set(hashes).size, `loop ${loop}`).toBe(1);
    }
  });
  it("the low-pass darkens the sound, env_link follows the amplitude envelope, and an open filter is a bypass", () => {
    const chirp: SampleData = { rate: SR, channels: [Float32Array.from({ length: SR }, (_, k) => Math.sin(k * k * 0.0003) * 0.4)] };
    const open = render(synth(chirp, { params: { sustain: 1 } }), [on(0, 60)], 20000).out[0]!;
    const dark = render(synth(chirp, { params: { sustain: 1, cutoff: 300 } }), [on(0, 60)], 20000).out[0]!;
    expect(rms(dark, 5000, 20000)).toBeLessThan(0.5 * rms(open, 5000, 20000));
    const fresh = render(synth(chirp, { params: { sustain: 1, cutoff: 20000, env_amount: 0 } }), [on(0, 60)], 20000).out[0]!;
    expect(hash(fresh)).toBe(hash(open));
    const linked = render(synth(chirp, { params: { sustain: 1, cutoff: 200, env_amount: 6000, env_link: 1, attack: 0.3 } }), [on(0, 60)], 30000).out[0]!;
    const free = render(synth(chirp, { params: { sustain: 1, cutoff: 200, env_amount: 6000, env_link: 0, filter_decay: 0.05, attack: 0.3 } }), [on(0, 60)], 30000).out[0]!;
    expect(hash(linked)).not.toBe(hash(free));
  });
  it("glide: a slid note moves to the new pitch over the glide time", () => {
    const p = synth(sine(440, 4), { root: 69, params: { glide: 0.1, sustain: 1 } });
    const { out } = render(p, [on(0, 69), on(24000, 81, 100, true)], 48000);
    expect(Math.abs(freqOf(out[0]!, 10000, 23000) / 440 - 1)).toBeLessThan(0.003);
    expect(Math.abs(freqOf(out[0]!, 40000, 47000) / 880 - 1)).toBeLessThan(0.01);
    const mid = freqOf(out[0]!, 24000, 25500);
    expect(mid).toBeGreaterThan(450);
    expect(mid).toBeLessThan(870);
  });
});

// ---------- in a song ----------
const node = (sample: string, data: Record<string, unknown> = {}, params: Record<string, number> = {}) => ({ id: "inst", module: { id: "samplesynth", version: "0.1.0" }, state: { params, data: { sample: { id: sample, provider: "creation-studio", licence: "LicenseRef-Creation-Studio-Original" }, root: 60, ...data } } });
function synthSong(sample: string, bars: number, params: Record<string, number> = {}) {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  const n = (id: string, pitch: number, start: number, dur = 0.25, slide = false) => ({ id, pitch, start, duration: dur, velocity: 0.9, slide });
  const melody = [60, 63, 67, 70, 72, 70, 67, 63].flatMap((pitch, i) => [n(`a${i}`, pitch, i * 0.5, 0.25), n(`b${i}`, pitch + 12 * (i % 2), i * 0.5 + 0.25, 0.25, i % 4 === 3)]);
  return Song.parse({
    schemaVersion: 1, id: "ss", title: "Sample synth", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.1.0" } }] } },
      { id: "lead", name: "Lead", kind: "instrument", instrument: { nodes: [node(sample, {}, { sync: 1, sustain: 0.7, ...params })] }, volDb: -6 },
    ],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, lead: melody } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: bars * 4 }] }],
  });
}
const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !g[name]) { g[name] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
  expect(h).toBe(g[name]);
}

describe("the Sample Synth in a song", () => {
  it("compiles to a samplesynth unit; the node is installed as native; the sample is collected by sampleAssets", () => {
    const song = synthSong("kit:psy-starter/zap", 2), compiled = compileSong(song, installedModules());
    expect(compiled.program.units.find((u) => u.kind === "samplesynth")).toMatchObject({ kind: "samplesynth", key: "lead/inst", type: "samplesynth", sample: "kit:psy-starter/zap", root: 60, loop: false });
    expect(installedModules().get("samplesynth")).toMatchObject({ native: "samplesynth", instrument: true });
    expect(sampleAssets(song)).toEqual(["kit:psy-starter/zap"]);
    expect(synthData({ data: {} })).toEqual({ sample: null, root: 60, loop: false });
    expect(synthData({ data: { sample: { id: "a" }, root: 72, loop: "forward" } })).toEqual({ sample: "a", root: 72, loop: true });
  });
  it("a parameter edit is a value change; another sample is a change of structure", () => {
    const a = compileSong(synthSong("kit:psy-starter/zap", 1), installedModules());
    expect(structureKey(compileSong(synthSong("kit:psy-starter/zap", 1, { cutoff: 900 }), installedModules()))).toBe(structureKey(a));
    expect(structureKey(compileSong(synthSong("kit:psy-starter/rim", 1), installedModules()))).not.toBe(structureKey(a));
  });
  it("renders a 2-bar melody on the starter kit's zap as a chromatic instrument (golden), and the song exports", () => {
    const song = synthSong("kit:psy-starter/zap", 2);
    const c = compileSong(song, installedModules());
    const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples: loadSamples(sampleAssets(song)) }, SR);
    for (let w = 0; w < 8; w++) core.push(songEvents(song, c, w, w + 1, SR));
    const frames = Math.round((SR * 8 * 60) / 145);
    const out = [new Float32Array(frames), new Float32Array(frames)];
    for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
    expect(peak(out[0]!)).toBeGreaterThan(0.05);
    golden("samplesynth-zap-2bars", hash(out[0]!, out[1]!));
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ss-")), "s.wav");
    const r = renderSongToFile(song, file, { tailSeconds: 1 });
    expect(r.peakDb).toBeGreaterThan(-30);
    expect(decodeWav(fs.readFileSync(file)).channels).toHaveLength(2);
  });
  it("RenderAhead gets the sample later and rebuilds (a Sample Synth counts as wanting the sample)", () => {
    const infos = installedModules(), v = views(createShared(65536));
    const song = synthSong("kit:psy-starter/zap", 1);
    const ra = new RenderAhead(v, { song, modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 });
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 32768);
    ra.step();
    expect(ra.addSamples({ other: sine(100, 0.1) }, 0)).toBe(false);
    expect(ra.addSamples(loadSamples(sampleAssets(song)), 0)).toBe(true);
    ra.step();
    expect(load(v, RING.WRITTEN)).toBeGreaterThanOrEqual(32768);
  });
  it("the parameter table is what the descriptor lists", () => {
    const d = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public/wam/samplesynth/descriptor.json"), "utf8"));
    expect(d.parameters.map((x: { address: string }) => x.address)).toEqual(Object.keys(SYNTH_PARAMS));
  });
});
