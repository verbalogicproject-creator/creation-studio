// Note.accent (A3d part 2): an accented note plays at full velocity; the patch bay reads `accent` (1/0 per voice) and `accent_build`
// (the 303's accent circuit: it rises over consecutive accents and falls back; deterministic at any chunk size and after a seek).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { accentDecay, accentHit, ACCENT_BUILD, compileSong, EngineCore, Song, songEvents } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, BPM = 145, BEAT = 60 / BPM;
type N = { start: number; duration?: number; velocity?: number; accent?: boolean; pitch?: number };
const cable = (id: string, ref: string, param: string, min: number, max: number, over: Record<string, unknown> = {}) => ({
  id, source: { kind: "note", channel: "bass", ref: "velocity" }, target: { kind: "instrument", channel: "bass", param }, min, max, ...over, __ref: ref,
});
/** A bass channel with `notes`, and cables whose note source is set to `accent` or `accent_build` after parsing (the schema's enum does not list them yet). */
function bassSong(notes: N[], cables: ReturnType<typeof cable>[], params: Record<string, number> = {}, bpm = BPM) {
  const song = Song.parse({
    schemaVersion: 1, id: "ac", title: "Accent", created: "x", updated: "x", tempo: [{ beat: 0, bpm }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.1.0" }, state: { params: { cutoff: 100, sustain: 1, env_amount: 0, ...params } } }] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 16, notes: { bass: notes.map((n, i) => ({ id: `n${i}`, pitch: n.pitch ?? 45, start: n.start, duration: n.duration ?? 1, velocity: n.velocity ?? 0.8, accent: n.accent ?? false })) } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 16 }] }],
    connections: cables.map(({ __ref, ...c }) => c),
  });
  cables.forEach((c, i) => { (song.connections[i]!.source as { ref: string }).ref = c.__ref; });
  return song;
}

/** Render with one-beat windows from beat `from` (a fresh engine, as after a seek); `read` is called after every 128-frame block with the engine frame. */
function run(song: Song, seconds: number, read: (core: EngineCore, frame: number) => void = () => {}, chunk = 128, from = 0) {
  const c = compileSong(song, installedModules());
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  const frameOf = (beat: number) => Math.round(beat * BEAT * SR);
  for (let w = from; w < from + (seconds / BEAT) + 1; w++) core.push(songEvents(song, c, w, w + 1, SR));
  const start = frameOf(from), frames = Math.round(seconds * SR);
  const out = [new Float32Array(chunk), new Float32Array(chunk)], all: number[] = [];
  for (let at = 0, n = 0; at < frames; at += n) {
    n = Math.min(chunk - ((start + at) % chunk), frames - at); // chunk edges on absolute multiples
    core.render(start + at, n, out);
    for (let k = 0; k < n; k++) all.push(out[0]![k]!);
    read(core, start + at + n);
  }
  return { core, out: Float32Array.from(all), compiled: c };
}
const uOf = (hz: number) => Math.log(hz / 40) / Math.log(8000 / 40);
const U100 = uOf(100), REACH = uOf(800) - uOf(100); // cutoff unit space: base 100 Hz, a cable of 100..800 Hz

describe("accent at full velocity", () => {
  it("an accented note is sent with velocity 127 and the accent flag, whatever its velocity field", () => {
    const song = bassSong([{ start: 0, velocity: 0.3, accent: true }, { start: 1, velocity: 0.3 }], []);
    const c = compileSong(song, installedModules());
    const ons = songEvents(song, c, 0, 2, SR).filter((e) => e.midi?.[0] === 0x90);
    expect(ons.map((e) => e.midi![2])).toEqual([127, 38]);
    expect(ons.map((e) => !!e.accent)).toEqual([true, false]);
  });
});

describe("the accent source: 1 on an accented note, 0 otherwise, per voice", () => {
  it("two overlapping notes: the accented voice has the cable's full reach, the other keeps the base cutoff", () => {
    const song = bassSong([{ start: 0, duration: 3, accent: true }, { start: 0.5, duration: 3 }], [cable("a", "accent", "cutoff", 100, 800)]);
    const seen: number[][] = [];
    run(song, 0.9, (core, frame) => { if (frame > 0.4 * SR) seen.push([core.readParam("bass/inst", "cutoff", 0)!, core.readParam("bass/inst", "cutoff", 1)!]); });
    for (const [accented, plain] of seen) {
      expect(Math.abs(uOf(accented) - (U100 + REACH))).toBeLessThan(0.01);
      expect(Math.abs(plain - 100)).toBeLessThan(1.5);
    }
  });
  it("an accented note with a cable to env_amount is brighter than an unaccented one at the same velocity", () => {
    const bright = (accent: boolean) => {
      const song = bassSong([{ start: 0, duration: 0.5, velocity: 1, accent }], [cable("e", "accent", "env_amount", 0, 6000)], { cutoff: 150, env_amount: 200, decay: 0.3, filter_decay: 0.25, reso: 0.4, sustain: 0, wave: 0 });
      const { out } = run(song, 0.3);
      let d = 0, e = 0;
      for (let k = 2401; k < 12000; k++) { d += (out[k]! - out[k - 1]!) ** 2; e += out[k]! ** 2; }
      return Math.sqrt(d / e);
    };
    expect(bright(true)).toBeGreaterThan(1.3 * bright(false));
  });
});

describe("accent_build: the 303 accent circuit", () => {
  const sixteenth = 0.25;
  // Three accented 16ths in a row, then a gap, then one more accent.
  const notes: N[] = [{ start: 0, duration: 0.2, accent: true }, { start: sixteenth, duration: 0.2, accent: true }, { start: 2 * sixteenth, duration: 0.2, accent: true }, { start: 6, duration: 0.2, accent: true }];
  const song = () => bassSong(notes, [cable("b", "accent_build", "cutoff", 100, 800)]);
  /** The circuit's value read back from the cutoff the cable sets (unit space: base + x * reach), after every block. */
  const series = (s: Song, chunk = 128, from = 0, seconds = 4.5) => {
    const xs = new Map<number, number>();
    run(s, seconds, (core, frame) => { xs.set(frame, (uOf(core.readParam("bass/inst", "cutoff", 0)!) - U100) / REACH); }, chunk, from);
    return xs;
  };
  const at = (xs: Map<number, number>, sec: number) => xs.get(Math.round((sec * SR) / 128) * 128)!;

  it("rises over three consecutive accented 16ths by the model's staircase and falls back with its time constant", () => {
    const xs = series(song());
    const gap = sixteenth * BEAT;
    let x = accentHit(0);
    const expected = [x];
    for (let i = 1; i < 3; i++) { x = accentHit(accentDecay(x, gap)); expected.push(x); }
    // read just after each accent (one block later), the circuit has decayed a little: compare with a tolerance
    for (let i = 0; i < 3; i++) expect(Math.abs(at(xs, i * gap + 0.004) - expected[i]!)).toBeLessThan(0.04);
    expect(expected[2]).toBeGreaterThan(expected[1]!);
    expect(expected[1]).toBeGreaterThan(expected[0]!);
    // after a gap it has fallen to a fraction of its peak: 1 s is 5 time constants
    expect(at(xs, 1.5)).toBeLessThan(0.02);
    expect(at(xs, 3 * gap)).toBeGreaterThan(at(xs, 3 * gap + 0.4));
    // and the next accent after a long silence starts from zero again
    expect(Math.abs(at(xs, 6 * BEAT + 0.004) - accentHit(0))).toBeLessThan(0.04);
    expect(ACCENT_BUILD.tauSeconds).toBeGreaterThan(0.1);
  });
  it("a note that is not accented does not move it", () => {
    const s = bassSong([{ start: 0, duration: 0.2, accent: true }, { start: 0.5, duration: 0.2 }], [cable("b", "accent_build", "cutoff", 100, 800)]);
    const xs = series(s, 128, 0, 1);
    const t = 0.5 * BEAT;
    expect(at(xs, t + 0.004)).toBeLessThan(at(xs, t - 0.004));
  });
  it("is the same at any chunk size", () => {
    const a = series(song(), 128), b = series(song(), 512);
    for (const [frame, x] of b) expect(a.get(frame)).toBe(x);
    const audio = (chunk: number) => createHash("sha256").update(Buffer.from(run(bassSong(notes, [cable("b", "accent_build", "cutoff", 100, 800)]), 1.5, undefined, chunk).out.buffer)).digest("hex");
    expect(audio(100)).toBe(audio(4096));
    expect(audio(333)).toBe(audio(128));
  });
  it("is exact after a seek: a fresh engine started at beat 1.5 follows the same curve as the engine that played through", () => {
    // an accent train that runs across the seek point
    const train: N[] = Array.from({ length: 12 }, (_, i) => ({ start: i * sixteenth, duration: 0.2, accent: true }));
    const s = bassSong(train, [cable("b", "accent_build", "cutoff", 100, 800)]);
    const through = series(s, 128, 0, 3 * BEAT), late = series(s, 128, 1.5, 1.4 * BEAT);
    let compared = 0;
    for (const [frame, x] of late) {
      if (!through.has(frame) || frame < Math.round(1.5 * BEAT * SR) + 512) continue; // the first blocks take the anchor at a block edge
      expect(Math.abs(x - through.get(frame)!)).toBeLessThan(0.01);
      compared++;
    }
    expect(compared).toBeGreaterThan(100);
    expect(Math.max(...late.values())).toBeGreaterThan(0.5);
  });
});
