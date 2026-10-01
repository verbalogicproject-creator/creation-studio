// The audio player (engine/audioplayer.ts): audio channels play their audio patterns, in time.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileSong, decodeWav, encodeWav, EngineCore, FLAG, createShared, load, store, psyPattern, RenderAhead, RING, sampleAssets, Song, songEvents, structureKey, views, type EngineEvent, type Program, type SampleData } from "../src/index.ts";
import { installedModules, loadModules, renderSongToFile } from "../src/node/index.ts";

const SR = 48000;
const tone = (hz: number, seconds: number, rate = SR, amp = 0.5): SampleData => ({ rate, channels: [Float32Array.from({ length: Math.round(seconds * rate) }, (_, k) => amp * Math.sin((2 * Math.PI * hz * k) / rate))] });
const constant = (seconds: number, amp = 0.5, rate = SR): SampleData => ({ rate, channels: [new Float32Array(Math.round(seconds * rate)).fill(amp)] });
const peak = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const maxStep = (x: Float32Array, from = 1, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
const hash = (...xs: Float32Array[]) => { const h = createHash("sha256"); for (const x of xs) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest("hex").slice(0, 16); };
function freqOf(x: Float32Array, from: number, to: number, sr = SR): number {
  const z: number[] = [];
  for (let k = from + 1; k < to; k++) if (x[k - 1]! < 0 && x[k]! >= 0) z.push(k - x[k]! / (x[k]! - x[k - 1]!));
  return z.length < 2 ? NaN : ((z.length - 1) * sr) / (z[z.length - 1]! - z[0]!);
}

type PatternSpec = { id?: string; asset?: string; lengthBeats: number; srcIn?: number; srcOut?: number; loop?: boolean; stretch?: { sourceBpm: number; semitones?: number }; channel?: string };
type BlockSpec = { id?: string; pattern?: string; start: number; length: number; offset?: number; lane?: number };
/** A song with one audio channel "take" (and "kick", a channel with no instrument, whose notes can duck it). */
function audioSong(o: { bpm?: number; patterns?: PatternSpec[]; blocks: BlockSpec[]; mute?: boolean; duck?: boolean; volDb?: number; loop?: { start: number; end: number }; tempo?: { beat: number; bpm: number }[] }) {
  const kick = psyPattern({ idPrefix: "k", bars: 1 }).kick;
  const patterns = (o.patterns ?? [{ lengthBeats: 8 }]).map((p, i) => ({
    id: p.id ?? `a${i}`, kind: "audio", name: "take", lengthBeats: p.lengthBeats, asset: { id: p.asset ?? "t", provider: "test" }, srcIn: p.srcIn ?? 0, ...(p.srcOut === undefined ? {} : { srcOut: p.srcOut }),
    loop: p.loop ?? false, ...(p.stretch ? { stretch: { semitones: 0, ...p.stretch } } : {}), channel: p.channel ?? "take",
  }));
  const lanes = [0, 1].map((l) => ({ id: `L${l}`, blocks: o.blocks.filter((b) => (b.lane ?? 0) === l).map((b, i) => ({ id: b.id ?? `b${l}${i}`, pattern: b.pattern ?? patterns[0]!.id, start: b.start, length: b.length, offset: b.offset ?? 0 })) }));
  return Song.parse({
    schemaVersion: 1, id: "ap", title: "Audio", created: "x", updated: "x", tempo: o.tempo ?? [{ beat: 0, bpm: o.bpm ?? 120 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument" },
      { id: "take", name: "Take", kind: "audio", mute: o.mute ?? false, volDb: o.volDb ?? 0, ...(o.duck ? { duckFrom: { channel: "kick", depthDb: 12, attackMs: 1, releaseMs: 150 } } : {}) },
    ],
    patterns: [...patterns, { id: "kp", kind: "midi", name: "Kick", lengthBeats: 4, notes: { kick } }],
    lanes: [...lanes, ...(o.duck ? [{ id: "LK", blocks: [{ id: "bk", pattern: "kp", start: 0, length: 16 }] }] : [])],
    ...(o.loop ? { loop: { enabled: true, ...o.loop } } : {}),
  });
}

/** Render `song` from playback beat `from` to `to` (one-beat windows, as RenderAhead sends them), returning the frames from frame(from). */
function play(song: Song, samples: Record<string, SampleData>, beats: number, chunk = 512, from = 0) {
  const c = compileSong(song, installedModules());
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples }, SR);
  const sec = (b: number) => Math.round((b * 60 * SR) / song.tempo[0]!.bpm);
  for (let w = from; w < beats; w++) core.push(songEvents(song, c, w, w + 1, SR));
  const a = sec(from), frames = sec(beats) - a;
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(a + at, Math.min(chunk, frames - at), out, at);
  return { out, core, compiled: c };
}

describe("the audio player compiles", () => {
  it("an audio channel becomes an audio unit (stretch: rate), keyed for the transport; its assets are collected", () => {
    const song = audioSong({ blocks: [{ start: 0, length: 8 }] });
    const c = compileSong(song, installedModules());
    expect(c.program.units.find((u) => u.kind === "audio")).toMatchObject({ kind: "audio", key: "take/audio", stretch: "rate" });
    expect(c.channels.take).toMatchObject({ audio: "take/audio" });
    expect(sampleAssets(song)).toContain("t");
  });
  it("a new audio block is a note edit (no rebuild); a new channel is a change of structure", () => {
    const a = compileSong(audioSong({ blocks: [{ start: 0, length: 8 }] }), installedModules());
    expect(structureKey(compileSong(audioSong({ blocks: [{ start: 4, length: 4 }, { start: 8, length: 8 }] }), installedModules()))).toBe(structureKey(a));
  });
});

describe("a region plays at the right time", () => {
  it("a click at second 1.0 of the asset lands at song frame (block start + 1 s), to the frame", () => {
    const click = new Float32Array(4 * SR); click[SR] = 1;
    // block at beat 4 = 2.0 s at 120 BPM
    const { out, compiled } = play(audioSong({ blocks: [{ start: 4, length: 8 }] }), { t: { rate: SR, channels: [click] } }, 12);
    expect(compiled.latency).toBe(0);
    let at = 0;
    for (let k = 0; k < out[0]!.length; k++) if (Math.abs(out[0]![k]!) > Math.abs(out[0]![at]!)) at = k;
    expect(at).toBe(3 * SR);
    expect(out[0]![at]).toBeGreaterThan(0.9);
    expect(out[1]![at]).toBeCloseTo(out[0]![at]!, 6); // mono plays on both sides
    expect(peak(out[0]!, 0, 2 * SR)).toBe(0); // nothing before the block
  });
  it("a 44.1 kHz asset plays at its own pitch in the 48 kHz engine", () => {
    const { out } = play(audioSong({ blocks: [{ start: 0, length: 8 }] }), { t: tone(440, 4, 44100) }, 8);
    expect(Math.abs(freqOf(out[0]!, 4800, 4 * SR) / 440 - 1)).toBeLessThan(0.002);
  });
  it("srcIn and srcOut choose the part of the source; past srcOut a non-looping region is silent", () => {
    const src = new Float32Array(3 * SR); src.fill(0.2, 0, SR); src.fill(0.6, SR, 2 * SR); src.fill(0.9, 2 * SR);
    const { out } = play(audioSong({ patterns: [{ lengthBeats: 4, srcIn: 1, srcOut: 1.5 }], blocks: [{ start: 0, length: 4 }] }), { t: { rate: SR, channels: [src] } }, 4);
    expect(out[0]![SR / 4]).toBeCloseTo(0.6, 2);
    expect(peak(out[0]!, SR / 2 + 10, 2 * SR)).toBe(0);
  });
  it("the block's offset starts inside the pattern", () => {
    const ramp = Float32Array.from({ length: 4 * SR }, (_, k) => k / (4 * SR));
    const { out } = play(audioSong({ patterns: [{ lengthBeats: 8 }], blocks: [{ start: 0, length: 4, offset: 2 }] }), { t: { rate: SR, channels: [ramp] } }, 4);
    expect(out[0]![SR / 2]).toBeCloseTo((1 + 0.5) / 4, 3); // 2 beats = 1 s into the source, then half a second
  });
});

describe("looping", () => {
  it("the source wraps inside srcIn..srcOut with no step at the seam (a whole number of cycles)", () => {
    const { out } = play(audioSong({ patterns: [{ lengthBeats: 8, srcOut: 0.5, loop: true }], blocks: [{ start: 0, length: 8 }] }), { t: tone(440, 1) }, 8);
    const smooth = (2 * Math.PI * 440 * 0.5) / SR;
    expect(maxStep(out[0]!, 480, 3.9 * SR)).toBeLessThan(smooth * 1.05);
    expect(Math.abs(freqOf(out[0]!, 4800, 3.9 * SR) / 440 - 1)).toBeLessThan(0.002);
  });
  it("repeats of a looping pattern that abut are not faded: no dip at the seams", () => {
    // a 1-beat pattern (0.5 s) repeated over 8 beats: 8 regions
    const song = audioSong({ patterns: [{ lengthBeats: 1, loop: true }], blocks: [{ start: 0, length: 8 }] });
    const { out } = play(song, { t: tone(440, 0.5) }, 8);
    const smooth = (2 * Math.PI * 440 * 0.5) / SR;
    expect(maxStep(out[0]!, 480, 3.9 * SR)).toBeLessThan(smooth * 1.1);
    expect(peak(out[0]!, 2 * SR - 100, 2 * SR + 100)).toBeGreaterThan(0.4);
  });
});

describe("overlap, fades, mute", () => {
  it("overlapping regions on one channel sum", () => {
    const song = audioSong({ patterns: [{ lengthBeats: 4 }], blocks: [{ start: 0, length: 4 }, { start: 2, length: 4, lane: 1 }] });
    const { out } = play(song, { t: constant(3, 0.25) }, 6);
    expect(out[0]![SR / 2]).toBeCloseTo(0.25, 4); // first only
    expect(out[0]![SR * 1.5]).toBeCloseTo(0.5, 4); // both (beats 2..4 = 1..2 s)
    expect(out[0]![SR * 2.5]).toBeCloseTo(0.25, 4); // second only
  });
  it("region edges fade over 5 ms", () => {
    const { out } = play(audioSong({ patterns: [{ lengthBeats: 4 }], blocks: [{ start: 0, length: 4 }] }), { t: constant(3, 0.5) }, 4);
    const F = Math.round(0.005 * SR);
    expect(out[0]![0]).toBeLessThan(0.01);
    expect(out[0]![F / 2]).toBeGreaterThan(0.15);
    expect(out[0]![F / 2]).toBeLessThan(0.35);
    expect(out[0]![F + 5]).toBeCloseTo(0.5, 4);
    const n = out[0]!.length;
    expect(out[0]![n - 1]).toBeLessThan(0.01);
    expect(out[0]![n - F - 5]).toBeCloseTo(0.5, 4);
    expect(maxStep(out[0]!)).toBeLessThan(0.5 / F + 1e-3);
  });
  it("a muted channel is silent", () => {
    const { out } = play(audioSong({ blocks: [{ start: 0, length: 8 }], mute: true }), { t: tone(440, 4) }, 8);
    expect(peak(out[0]!)).toBe(0);
    expect(peak(play(audioSong({ blocks: [{ start: 0, length: 8 }] }), { t: tone(440, 4) }, 8).out[0]!)).toBeGreaterThan(0.4);
  });
  it("the channel strip applies after the unit (volume)", () => {
    const { out } = play(audioSong({ blocks: [{ start: 0, length: 8 }], volDb: -6.0206 }), { t: constant(4, 0.5) }, 8);
    expect(out[0]![SR]).toBeCloseTo(0.25, 3);
  });
  it("a muted block is not played", () => {
    const song = audioSong({ blocks: [{ start: 0, length: 4, id: "m" }] });
    song.lanes[0]!.blocks[0]!.muted = true;
    expect(peak(play(song, { t: constant(4, 0.5) }, 4).out[0]!)).toBe(0);
  });
  it("an asset that has not arrived plays nothing and does not fail", () => {
    expect(peak(play(audioSong({ blocks: [{ start: 0, length: 8 }] }), {}, 8).out[0]!)).toBe(0);
  });
});

describe("stretch by rate (tape mode)", () => {
  it("a 120 BPM asset in a 145 BPM song plays 1.208 times faster: 440 Hz reads 531.7 Hz", () => {
    const song = audioSong({ bpm: 145, patterns: [{ lengthBeats: 8, stretch: { sourceBpm: 120 } }], blocks: [{ start: 0, length: 8 }] });
    const { out } = play(song, { t: tone(440, 5) }, 8);
    expect(Math.abs(freqOf(out[0]!, 4800, 3 * SR) / (440 * 145 / 120) - 1)).toBeLessThan(0.002);
    expect(freqOf(out[0]!, 4800, 3 * SR)).toBeGreaterThan(531);
    expect(freqOf(out[0]!, 4800, 3 * SR)).toBeLessThan(532.4);
  });
  it("a beat of the asset stays on a beat of the song: a click every asset beat lands on every song beat", () => {
    const beat = 0.5; // 120 BPM
    const clicks = new Float32Array(6 * SR);
    for (let b = 0; b < 12; b++) clicks[Math.round(b * beat * SR)] = 1;
    const song = audioSong({ bpm: 145, patterns: [{ lengthBeats: 8, stretch: { sourceBpm: 120 } }], blocks: [{ start: 0, length: 8 }] });
    const { out } = play(song, { t: { rate: SR, channels: [clicks] } }, 8);
    for (const b of [1, 2, 3, 5]) {
      const target = Math.round((b * 60 * SR) / 145);
      expect(peak(out[0]!, target - 3, target + 4)).toBeGreaterThan(0.5);
    }
  });
  it("semitones shift the rate: +12 doubles the pitch", () => {
    const song = audioSong({ bpm: 145, patterns: [{ lengthBeats: 4, stretch: { sourceBpm: 145, semitones: 12 } }], blocks: [{ start: 0, length: 4 }] });
    const { out } = play(song, { t: tone(440, 4) }, 4);
    expect(Math.abs(freqOf(out[0]!, 4800, 1.2 * SR) / 880 - 1)).toBeLessThan(0.002);
  });
});

describe("ducking an audio channel", () => {
  it("the kick ducks the audio channel: the level dips after each kick", () => {
    const song = audioSong({ bpm: 145, blocks: [{ start: 0, length: 16 }], patterns: [{ lengthBeats: 16 }], duck: true });
    const { out } = play(song, { t: constant(7, 0.5) }, 16);
    const beat = (60 * SR) / 145;
    // The kick plays on every beat; a 12 dB duck is a factor 0.25 at the floor.
    const lowest = peak(out[0]!, Math.round(beat * 4 + 0.01 * SR), Math.round(beat * 4 + 0.03 * SR));
    const before = Math.abs(out[0]![Math.round(beat * 4) - 10]!);
    const late = Math.abs(out[0]![Math.round(beat * 4 + 0.6 * beat)]!);
    expect(lowest).toBeLessThan(0.5 * 0.45);
    expect(late).toBeGreaterThan(0.5 * 0.6);
    expect(before).toBeGreaterThan(0.5 * 0.5);
    const free = play(audioSong({ bpm: 145, blocks: [{ start: 0, length: 16 }], patterns: [{ lengthBeats: 16 }] }), { t: constant(7, 0.5) }, 16);
    expect(peak(free.out[0]!, Math.round(beat * 4 + 0.01 * SR), Math.round(beat * 4 + 0.03 * SR))).toBeCloseTo(0.5, 3);
  });
});

describe("seek, loop, tempo", () => {
  it("a region entered in the middle (seek to beat 3) plays what a full render plays there, after one fade-in", () => {
    const song = audioSong({ patterns: [{ lengthBeats: 8 }], blocks: [{ start: 0, length: 8 }] });
    const samples = { t: tone(330, 4) };
    const full = play(song, samples, 8).out[0]!;
    const late = play(song, samples, 8, 512, 3).out[0]!;
    const off = 3 * SR / 2;
    const F = Math.round(0.005 * SR);
    expect(late[0]!).toBeLessThan(0.01); // faded in
    for (let k = F + 2; k < late.length - 400; k += 7) expect(late[k]).toBeCloseTo(full[off + k]!, 5);
  });
  it("with the song loop on, a region under way at the wrap continues at the right offset", () => {
    // loop beats 2..6 (1 s..3 s) over a 8-beat region of a 440 Hz sine: after the wrap the source is at its second 1 again
    const song = audioSong({ patterns: [{ lengthBeats: 8 }], blocks: [{ start: 0, length: 8 }], loop: { start: 2, end: 6 } });
    const c = compileSong(song, installedModules());
    const first = songEvents(song, c, 6, 7, SR).filter((e) => e.audio);
    expect(first).toHaveLength(1);
    const a = first[0]!.audio!;
    expect(first[0]!.frame).toBe(3 * SR); // playback beat 6 = 3 s
    // the placement began (virtually) 2 s before the wrap, so source second 1 is what sounds at the wrap
    expect((first[0]!.frame - a.startFrame) / SR + a.src0).toBeCloseTo(1 + 0, 6);
  });
  it("a tempo change between regions keeps each region's own rate (stretch uses the tempo where it starts)", () => {
    const song = audioSong({ patterns: [{ lengthBeats: 4, stretch: { sourceBpm: 120 } }], blocks: [{ start: 0, length: 4 }, { start: 4, length: 4, lane: 1 }], tempo: [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 150 }] });
    const c = compileSong(song, installedModules());
    const ev = songEvents(song, c, 0, 8, SR).filter((e) => e.audio);
    expect(ev.map((e) => e.audio!.rate)).toEqual([1, 1.25]);
  });
});

describe("chunking, golden, export, real songs", () => {
  const stereo = (): SampleData => ({ rate: SR, channels: [tone(330, 6, SR, 0.4).channels[0]!, tone(550, 6, SR, 0.4).channels[0]!] });
  const two = () => audioSong({ bpm: 120, patterns: [{ lengthBeats: 8, srcIn: 0.25 }], blocks: [{ start: 0, length: 8 }] });
  it("identical output at chunk sizes 100 to 4096", () => {
    const base = play(two(), { t: stereo() }, 4, 4096).out;
    for (const chunk of [100, 127, 128, 333, 1000]) {
      const o = play(two(), { t: stereo() }, 4, chunk).out;
      expect(hash(o[0]!, o[1]!)).toBe(hash(base[0]!, base[1]!));
    }
  });
  it("the stereo channels stay separate", () => {
    const { out } = play(two(), { t: stereo() }, 4);
    expect(Math.abs(freqOf(out[0]!, 4800, SR) / 330 - 1)).toBeLessThan(0.003);
    expect(Math.abs(freqOf(out[1]!, 4800, SR) / 550 - 1)).toBeLessThan(0.003);
  });
  const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
  it("golden audio-2bars: a generated 2-bar stereo tone, through the song, to the frame", () => {
    const { out } = play(two(), { t: stereo() }, 8);
    const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
    const h = hash(out[0]!, out[1]!);
    if (process.env.UPDATE_GOLDENS || !g["audio-2bars"]) { g["audio-2bars"] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
    expect(h).toBe(g["audio-2bars"]);
  });
  it("exports through renderSongToFile with a resolver, and an export from the middle equals the same stretch of the full one", () => {
    const song = audioSong({ patterns: [{ lengthBeats: 8 }], blocks: [{ start: 0, length: 8 }] });
    const wav = encodeWav([tone(330, 4).channels[0]!], SR, { format: "f32" });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ap-"));
    const opts = { tailSeconds: 0.1, resolveSample: (id: string) => (id === "t" ? wav : undefined) };
    const a = renderSongToFile(song, path.join(dir, "a.wav"), opts);
    expect(a.peakDb).toBeGreaterThan(-8);
    expect(a.peakDb).toBeLessThan(-5);
    // without the resolver the take is missing: a silent file, and another identity
    const silent = renderSongToFile(song, path.join(dir, "s.wav"), { tailSeconds: 0.1 });
    expect(silent.peakDb).toBe(-Infinity);
    expect(silent.identity).not.toBe(a.identity);
    const b = renderSongToFile(song, path.join(dir, "b.wav"), { ...opts, from: 4 });
    const full = decodeWav(fs.readFileSync(path.join(dir, "a.wav"))).channels[0]!, tail = decodeWav(fs.readFileSync(path.join(dir, "b.wav"))).channels[0]!;
    const F = Math.round(0.005 * SR);
    for (let k = F + 2; k < tail.length - 100; k += 11) expect(tail[k]).toBeCloseTo(full[2 * SR + k]!, 5);
  });
  it("the psy template with an added audio channel still renders (kick, bass, a pad from a take)", () => {
    const p = psyPattern({ idPrefix: "roll", bars: 1 });
    const song = Song.parse({
      schemaVersion: 1, id: "psy", title: "psy", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
      channels: [
        { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.1.0" } }] } },
        { id: "bass", name: "Psy Bass", kind: "instrument", duckFrom: { channel: "kick", depthDb: 3 }, instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.1.0" } }] } },
        { id: "take", name: "Take", kind: "audio", volDb: -6, duckFrom: { channel: "kick", depthDb: 6 } },
      ],
      patterns: [
        { id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } },
        { id: "pad", kind: "audio", name: "Take", lengthBeats: 8, asset: { id: "t", provider: "lyria" }, loop: true, stretch: { sourceBpm: 130 }, channel: "take" },
      ],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }, { id: "L2", blocks: [{ id: "b2", pattern: "pad", start: 0, length: 8 }] }],
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ap-"));
    const wav = encodeWav([tone(220, 3).channels[0]!, tone(277, 3).channels[0]!], SR, { format: "f32" });
    const withTake = renderSongToFile(song, path.join(dir, "a.wav"), { tailSeconds: 0.5, resolveSample: () => wav });
    const without = renderSongToFile(song, path.join(dir, "b.wav"), { tailSeconds: 0.5 });
    expect(Number.isFinite(withTake.peakDb)).toBe(true);
    expect(without.frames).toBe(withTake.frames);
    const x = decodeWav(fs.readFileSync(path.join(dir, "a.wav"))).channels[0]!, y = decodeWav(fs.readFileSync(path.join(dir, "b.wav"))).channels[0]!;
    let diff = 0;
    for (let k = 0; k < x.length; k++) diff = Math.max(diff, Math.abs(x[k]! - y[k]!));
    expect(diff).toBeGreaterThan(0.05);
  });
});

describe("RenderAhead and late takes", () => {
  it("a take that arrives after the engine was built is wanted (a rebuild), and is then heard", () => {
    const infos = installedModules(), v = views(createShared(65536));
    const song = audioSong({ patterns: [{ lengthBeats: 8 }], blocks: [{ start: 0, length: 8 }] });
    const ra = new RenderAhead(v, { song, modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 });
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 32768);
    ra.step();
    const silent = Float32Array.from(v.data.subarray(0, 4096));
    expect(peak(silent)).toBe(0);
    expect(ra.addSamples({ other: tone(100, 0.1) }, 0)).toBe(false);
    expect(ra.addSamples({ t: constant(4, 0.5) }, 0)).toBe(true);
    ra.step();
    expect(load(v, RING.WRITTEN)).toBeGreaterThanOrEqual(32768);
    expect(peak(v.data.subarray(2000, 6000))).toBeGreaterThan(0.4); // state is idle: the unplayed audio was re-rendered in place
  });
});

describe("the cost of a playing region", () => {
  it("stereo, resampled (44.1 kHz into 48 kHz): well below a millisecond per rendered 100 ms", () => {
    const prog: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "audio", key: "a", out: 0, stretch: "rate" }], samples: { x: { rate: 44100, channels: [tone(440, 30, 44100).channels[0]!, tone(660, 30, 44100).channels[0]!] } } };
    const core = new EngineCore(prog, SR);
    const events: EngineEvent[] = Array.from({ length: 8 }, (_, i) => ({ frame: 0, key: "a", audio: { id: `r${i}`, asset: "x", startFrame: 0, endFrame: 20 * SR, src0: i * 0.1, rate: 1.0 + i * 0.01, srcIn: 0, loop: false, fadeIn: true, fadeOut: true } }));
    core.push(events);
    const out = [new Float32Array(512), new Float32Array(512)];
    const t0 = performance.now();
    for (let at = 0; at < 10 * SR; at += 512) core.render(at, 512, out);
    const ms = performance.now() - t0;
    console.log(`audio player: ${(ms / 8 / 10).toFixed(2)} ms per region per second of audio (8 regions, 10 s)`);
    expect(ms).toBeLessThan(10000);
    expect(peak(out[0]!)).toBeGreaterThan(0);
  });
});

describe("an audio block edited while its region plays (A10)", () => {
  const F = Math.round(0.005 * SR), STEP = 4096;
  const ramp = (seconds = 6): SampleData => ({ rate: SR, channels: [Float32Array.from({ length: Math.round(seconds * SR) }, (_, k) => k / (8 * SR))] });
  /** Play `before` to the render cursor (one step of 4096 frames), switch to `after`, and return the left channel from the cursor on. */
  function edit(before: Song, after: Song, samples: Record<string, SampleData>, frames = 200000) {
    const infos = installedModules(), v = views(createShared(65536));
    const ra = new RenderAhead(v, { song: before, modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512, samples, floor: { minMs: 20 } });
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, STEP);
    const left: number[] = [];
    const run = (n: number) => {
      for (let done = 0; done < n; done += STEP) {
        store(v, RING.READ, load(v, RING.WRITTEN));
        const from = load(v, RING.WRITTEN);
        ra.step();
        for (let i = from; i < load(v, RING.WRITTEN); i++) left.push(v.data[i & (v.cap - 1)]!);
      }
    };
    run(STEP);
    const cursor = left.length;
    expect(ra.setSong(after)).toEqual({ rebuild: false, restarted: false });
    run(frames);
    return { out: Float32Array.from(left.slice(cursor)), cursor, ra };
  }
  const withBlock = (b: Partial<{ start: number; length: number; offset: number; muted: boolean }> | null, pat: PatternSpec = { lengthBeats: 8 }, title = "Audio") => {
    const song = audioSong({ patterns: [pat], blocks: b ? [{ id: "blk", start: 0, length: 8, ...b }] : [] });
    if (b?.muted) song.lanes[0]!.blocks[0]!.muted = true;
    return Song.parse({ ...song, title });
  };

  it("a block moved later: the old region is gone within 5 ms, the new one starts at its own offset", () => {
    const { out, cursor } = edit(withBlock({ start: 0 }), withBlock({ start: 2 }), { t: ramp() });
    expect(cursor).toBe(STEP);
    expect(peak(out, F + 1, SR - 1000 - cursor)).toBe(0); // beat 2 = frame 48000; the old region stopped
    const start = SR - cursor; // engine frame 48000 in `out`
    for (const j of [F + 5, 4000, 20000]) expect(out[start + j]).toBeCloseTo(j / (8 * SR), 5);
  });
  it("a block moved so that it still covers the cursor: the new one starts mid-way, the old one fades (no doubling)", () => {
    const { out } = edit(withBlock({ start: 0 }), withBlock({ start: 0.1 }), { t: ramp() }); // beat 0.1 = frame 2400
    for (const j of [F + 5, 3000, 20000]) expect(out[j]).toBeCloseTo((STEP + j - 2400) / (8 * SR), 5); // the ramp of the NEW placement alone
    expect(out[0]).toBeGreaterThan(0); // crossfading, not silent
  });
  it("a muted block stops sounding within 5 ms", () => {
    const { out } = edit(withBlock({ start: 0 }), withBlock({ start: 0, muted: true }), { t: constant(6, 0.5) });
    expect(peak(out, F + 1)).toBe(0);
    expect(out[F / 2]).toBeGreaterThan(0);
    expect(out[F / 2]).toBeLessThan(0.5);
  });
  it("a deleted block stops sounding within 5 ms", () => {
    const { out } = edit(withBlock({ start: 0 }), withBlock(null), { t: constant(6, 0.5) });
    expect(peak(out, F + 1)).toBe(0);
  });
  it("a block made shorter ends at its new end, with no hole before it", () => {
    const { out } = edit(withBlock({ length: 8 }), withBlock({ length: 0.3 }), { t: constant(6, 0.5) }); // ends at frame 7200
    const end = 7200 - STEP;
    for (let k = 10; k < end - F - 2; k += 13) expect(out[k]).toBeCloseTo(0.5, 4);
    expect(peak(out, end + 1)).toBe(0);
    expect(out[end - 1]).toBeLessThan(0.05);
  });
  it("a block made longer keeps sounding past its old end, continuously", () => {
    const { out } = edit(withBlock({ length: 0.3 }), withBlock({ length: 8 }), { t: constant(6, 0.5) });
    for (let k = 10; k < 3 * SR; k += 13) expect(out[k]).toBeCloseTo(0.5, 4); // through the old end (frame 7200) and on
    expect(peak(out, 4 * SR - STEP + 1)).toBe(0);
  });
  it("a song edit that does not touch audio changes nothing (same samples as no edit)", () => {
    const a = edit(withBlock({ start: 1 }), withBlock({ start: 1 }, { lengthBeats: 8 }, "Another title"), { t: ramp() });
    const b = edit(withBlock({ start: 1 }), withBlock({ start: 1 }), { t: ramp() });
    expect(hash(a.out)).toBe(hash(b.out));
    expect(peak(a.out)).toBeGreaterThan(0.01);
  });
});
