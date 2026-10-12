// Pitch-keeping time-stretch (INV-008, engine/stretch.ts): a block in "stretch" mode follows the tempo and keeps its pitch;
// "tape" mode is the player as it was. Mode is read through the adapter `stretchModeOf` (the song format has no field yet).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AudioPlayer, compileSong, EngineCore, psyPattern, Song, songEvents, stretchModeOf, type AudioPlay, type SampleData } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";
import { Stretcher, STRETCH_BLOCK } from "../src/engine/stretch.ts";

const SR = 48000;
const tone = (hz: number, seconds: number, amp = 0.5): SampleData => ({ rate: SR, channels: [Float32Array.from({ length: Math.round(seconds * SR) }, (_, k) => amp * Math.sin((2 * Math.PI * hz * k) / SR))] });
const peak = (x: Float32Array, from: number, to: number) => { let m = 0; for (let k = from; k < Math.min(to, x.length); k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
function freqOf(x: Float32Array, from: number, to: number): number {
  const z: number[] = [];
  for (let k = from + 1; k < to; k++) if (x[k - 1]! < 0 && x[k]! >= 0) z.push(k - x[k]! / (x[k]! - x[k - 1]!));
  return z.length < 2 ? NaN : ((z.length - 1) * SR) / (z[z.length - 1]! - z[0]!);
}
const hash = (...xs: Float32Array[]) => { const h = createHash("sha256"); for (const x of xs) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest("hex").slice(0, 16); };

type Mode = "tape" | "stretch";
/** A song with one audio pattern conformed from `sourceBpm` (and `semitones`); the stretch mode is set on the pattern object as a later schema would carry it. */
function song(o: { bpm?: number; sourceBpm: number; semitones?: number; mode: Mode; loop?: boolean; lengthBeats?: number; blockLength?: number }) {
  const kick = psyPattern({ idPrefix: "k", bars: 1 }).kick;
  const s = Song.parse({
    schemaVersion: 1, id: "st", title: "Stretch", created: "x", updated: "x", tempo: [{ beat: 0, bpm: o.bpm ?? 120 }],
    channels: [{ id: "kick", name: "Kick", kind: "instrument" }, { id: "take", name: "Take", kind: "audio" }],
    patterns: [
      { id: "a0", kind: "audio", name: "take", lengthBeats: o.lengthBeats ?? 8, asset: { id: "t", provider: "test" }, srcIn: 0, loop: o.loop ?? false, stretch: { sourceBpm: o.sourceBpm, semitones: o.semitones ?? 0 }, channel: "take" },
      { id: "kp", kind: "midi", name: "Kick", lengthBeats: 4, notes: { kick } },
    ],
    lanes: [{ id: "L0", blocks: [{ id: "b0", pattern: "a0", start: 0, length: o.blockLength ?? 16, offset: 0 }] }],
  });
  (s.patterns[0] as { stretch: { mode?: Mode } }).stretch.mode = o.mode;
  return s;
}

function render(s: Song, samples: Record<string, SampleData>, beats: number, chunk = 512) {
  const c = compileSong(s, installedModules());
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples }, SR);
  const sec = (b: number) => Math.round((b * 60 * SR) / s.tempo[0]!.bpm);
  for (let w = 0; w < beats; w++) core.push(songEvents(s, c, w, w + 1, SR));
  const frames = sec(beats), out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return out;
}

describe("the mode of a pattern", () => {
  it("is tape unless the pattern says stretch, and a pattern without a tempo to follow is always tape", () => {
    expect(stretchModeOf({})).toBe("tape");
    expect(stretchModeOf({ stretch: { sourceBpm: 100 } })).toBe("tape");
    expect(stretchModeOf({ stretch: { sourceBpm: 100, mode: "tape" } as object })).toBe("tape");
    expect(stretchModeOf({ stretch: { sourceBpm: 100, mode: "stretch" } as object })).toBe("stretch");
    expect(stretchModeOf({ stretch: undefined })).toBe("tape");
  });
  it("the events of a stretched block carry the tempo ratio and the semitones apart; tape folds the semitones into the rate", () => {
    const events = (mode: Mode) => songEvents(song({ sourceBpm: 96, semitones: 12, mode }), compileSong(song({ sourceBpm: 96, semitones: 12, mode }), installedModules()), 0, 1, SR).filter((e) => e.audio).map((e) => e.audio!);
    const stretched = events("stretch")[0]!, tape = events("tape")[0]!;
    expect(stretched.rate).toBeCloseTo(1.25, 9);
    expect(stretched.stretch).toEqual({ semitones: 12 });
    expect(tape.rate).toBeCloseTo(2.5, 9);
    expect(tape.stretch).toBeUndefined();
  });
});

describe("stretch keeps the pitch and follows the tempo", () => {
  // The take was made at sourceBpm; the song plays at 120. rate = 120 / sourceBpm. A 1 kHz sine, 4 s long.
  for (const [rate, sourceBpm] of [[0.8, 150], [1.25, 96]] as const) {
    it(`a 1 kHz sine at ${rate}x keeps its pitch within 5 cents and its length is 4 s / ${rate}`, () => {
      const out = render(song({ sourceBpm, mode: "stretch", lengthBeats: 16 }), { t: tone(1000, 4) }, 16);
      const hz = freqOf(out[0]!, Math.round(0.5 * SR), Math.round(2.5 * SR));
      expect(Math.abs(cents(hz, 1000))).toBeLessThan(5);
      const end = 4 / rate;
      expect(peak(out[0]!, Math.round((end - 0.4) * SR), Math.round((end - 0.1) * SR))).toBeGreaterThan(0.3); // still sounding just before the end
      expect(peak(out[0]!, Math.round((end + 0.15) * SR), 7 * SR)).toBeLessThan(0.01); // and over after it
      expect(out[1]![SR]).toBeCloseTo(out[0]![SR]!, 3); // mono plays on both sides
    });
  }
  it("the same song in tape mode moves the pitch with the speed (the contrast)", () => {
    const out = render(song({ sourceBpm: 96, mode: "tape" }), { t: tone(1000, 4) }, 16);
    expect(freqOf(out[0]!, Math.round(0.5 * SR), Math.round(2.5 * SR))).toBeGreaterThan(1240);
  });
  it("semitones shift the pitch of a stretched block and leave its length alone", () => {
    const out = render(song({ sourceBpm: 120, semitones: 12, mode: "stretch" }), { t: tone(500, 4) }, 16);
    expect(Math.abs(cents(freqOf(out[0]!, Math.round(0.5 * SR), Math.round(2.5 * SR)), 1000))).toBeLessThan(10);
    expect(peak(out[0]!, Math.round(3.6 * SR), Math.round(3.9 * SR))).toBeGreaterThan(0.3);
    expect(peak(out[0]!, Math.round(4.2 * SR), 7 * SR)).toBeLessThan(0.01);
  });
  it("a looping stretched block has no gap or step at its seam", () => {
    // a 1.25 s take of whole cycles (1 kHz) at 1.25x fills a 2-beat (1 s) pattern, repeated over 4 s: a seam every second
    const out = render(song({ sourceBpm: 96, mode: "stretch", loop: true, lengthBeats: 2, blockLength: 8 }), { t: tone(1000, 1.25) }, 8);
    const x = out[0]!;
    expect(Math.abs(cents(freqOf(x, Math.round(0.5 * SR), Math.round(3.5 * SR)), 1000))).toBeLessThan(5);
    expect(peak(x, Math.round(0.9 * SR), Math.round(0.99 * SR))).toBeGreaterThan(0.4); // sounding up to the seam
    let step = 0; for (let k = Math.round(0.5 * SR); k < Math.round(3.5 * SR); k++) step = Math.max(step, Math.abs(x[k]! - x[k - 1]!));
    expect(step).toBeLessThan(2 * Math.PI * 1000 / SR * 0.5 * 1.3); // no larger than the sine's own slope: the seam fades, it does not click
  });
});

describe("the source wrapping inside one region", () => {
  it("a short looping take stretched over a long region wraps without a step (the library's loop, with the seam padded)", () => {
    // 0.4 s of whole 1 kHz cycles looped through a 4 s region at 0.8x: the wrap falls every 0.5 s of output
    const out = render(song({ sourceBpm: 150, mode: "stretch", loop: true, lengthBeats: 8, blockLength: 8 }), { t: tone(1000, 0.4) }, 8);
    const x = out[0]!;
    expect(Math.abs(cents(freqOf(x, Math.round(0.3 * SR), Math.round(3.7 * SR)), 1000))).toBeLessThan(5);
    let step = 0; for (let k = Math.round(0.3 * SR); k < Math.round(3.7 * SR); k++) step = Math.max(step, Math.abs(x[k]! - x[k - 1]!));
    expect(step).toBeLessThan(2 * Math.PI * 1000 / SR * 0.5 * 1.3);
    expect(peak(x, Math.round(3 * SR), Math.round(3.7 * SR))).toBeGreaterThan(0.4);
  });
});

describe("determinism and latency", () => {
  it("the same song renders the same samples every time and for any chunk size", () => {
    const s = song({ sourceBpm: 100, semitones: 3, mode: "stretch" }), a = render(s, { t: tone(700, 4) }, 12, 512);
    expect(hash(...render(s, { t: tone(700, 4) }, 12, 512))).toBe(hash(...a));
    expect(hash(...render(s, { t: tone(700, 4) }, 12, 100))).toBe(hash(...a));
    expect(hash(...render(s, { t: tone(700, 4) }, 12, 4096))).toBe(hash(...a));
  });
  it("a click lands where the tape player would put it, the library's latency compensated (to within its window)", () => {
    const click = new Float32Array(4 * SR); for (let k = 0; k < 480; k++) click[SR + k] = Math.sin(k * 0.9) * 0.8;
    const stretched = render(song({ sourceBpm: 96, mode: "stretch" }), { t: { rate: SR, channels: [click] } }, 16)[0]!;
    const tape = render(song({ sourceBpm: 96, mode: "tape" }), { t: { rate: SR, channels: [click] } }, 16)[0]!;
    const onset = (x: Float32Array) => { for (let k = 0; k < x.length; k++) if (Math.abs(x[k]!) > 0.1) return k; return -1; };
    expect(Math.abs(onset(stretched) - onset(tape))).toBeLessThan(0.012 * SR);
  });
  it("the library reports a latency, and its blocks are the Web Audio quantum", () => {
    const s = Stretcher.create(SR)!;
    expect(STRETCH_BLOCK).toBe(128);
    expect(s.latencyFrames).toBeGreaterThan(0);
  });
  it("a region entered in the middle (a seek) plays in tune at once", () => {
    const s = song({ sourceBpm: 96, mode: "stretch" }), c = compileSong(s, installedModules());
    const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples: { t: tone(1000, 8) } }, SR);
    core.push(songEvents(s, c, 3, 4, SR)); // starts at beat 3, inside the block
    const a = 3 * SR / 2, frames = 2 * SR, out = [new Float32Array(frames), new Float32Array(frames)];
    for (let at = 0; at < frames; at += 512) core.render(a + at, Math.min(512, frames - at), out, at);
    expect(Math.abs(cents(freqOf(out[0]!, Math.round(0.3 * SR), Math.round(1.8 * SR)), 1000))).toBeLessThan(5);
    expect(peak(out[0]!, 0, 300)).toBeGreaterThan(0.1); // sounding within the first frames, not after a latency
  });
  it("finished voices hand their stretchers back: many short blocks in a row do not exhaust the pool", () => {
    const s = song({ sourceBpm: 96, mode: "stretch", lengthBeats: 1, loop: true, blockLength: 1 });
    // 40 separate one-beat blocks
    const lane = { id: "L0", blocks: Array.from({ length: 40 }, (_, i) => ({ id: `b${i}`, pattern: "a0", start: i * 2, length: 1, offset: 0, muted: false })) };
    s.lanes = [lane];
    const out = render(s, { t: tone(1000, 1) }, 80);
    expect(peak(out[0]!, 70 * SR / 2, 71 * SR / 2)).toBeGreaterThan(0.3);
  });
});

describe("tape mode is the player as it was", () => {
  it("the audio player's tape output is bit-identical to the version before stretch existed", () => {
    const pl = new AudioPlayer({ t: tone(440, 2) }, SR);
    const mk = (id: string, rate: number, start: number, loop: boolean): AudioPlay => ({ id, asset: "t", startFrame: start, endFrame: start + SR, src0: 0.1, rate, srcIn: 0, loop, fadeIn: true, fadeOut: true });
    pl.play(mk("a", 1.25 * 2 ** (3 / 12), 0, false), 0); pl.play(mk("b", 0.8, 2000, true), 2000);
    const f = new Float32Array(SR * 2 * 2);
    for (let at = 0; at < SR; at += 300) pl.render(f, 0, SR * 2, at, Math.min(at + 300, SR), at);
    expect(hash(f)).toBe("2a6b7b4a0846a67d"); // captured from the player at the commit before INV-008
  });
});
