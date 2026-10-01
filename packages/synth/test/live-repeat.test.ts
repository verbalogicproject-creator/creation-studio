// Note repeat on the live engine (A13): a held note is re-triggered on the song's grid, to the frame, on the audio thread.
import { describe, expect, it } from "vitest";
import { buildLiveProgram, createShared, FLAG, LIVE_NOTE, LivePlayer, pushLiveNote, repeatGrid, REPEAT_TICKS, RING, Song, store, views, type SampleData } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, Q = 128;
const infos = installedModules(), modules = loadModules(infos.keys());
/** A click: 300 frames of 1.0, so a hit's first frame can be found; the kit's pad 1 plays it. */
const click: SampleData = { rate: SR, channels: [new Float32Array(300).fill(1)] };
function setup(bpm = 120, tempo?: { beat: number; bpm: number }[]) {
  const song = Song.parse({
    schemaVersion: 1, id: "r", title: "R", created: "x", updated: "x", tempo: tempo ?? [{ beat: 0, bpm }],
    channels: [{ id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "drumkit", version: "0.1.0" }, state: { params: {}, data: { pads: [{ asset: { id: "click", provider: "x" } }] } } }] } }],
  });
  const v = views(createShared(65536));
  const built = buildLiveProgram(song, "drums", infos, modules, { samples: { click } })!;
  const live = new LivePlayer(v, SR);
  live.arm(built.live);
  return { v, live };
}
/** Run `count` quanta; returns the output and the live frames where a hit began (the output rises from silence). */
function run(live: LivePlayer, count: number, each?: (i: number) => void) {
  const out: number[] = [], onsets: number[] = [];
  let quiet = true;
  for (let i = 0; i < count; i++) {
    each?.(i);
    const o = [new Float32Array(Q), new Float32Array(Q)];
    live.process(o, Q, 1);
    for (let k = 0; k < Q; k++) {
      const x = o[0]![k]!;
      out.push(x);
      const loud = Math.abs(x) > 0.02;
      if (loud && quiet) onsets.push(out.length - 1);
      quiet = !loud;
    }
  }
  return { out: Float32Array.from(out), onsets };
}

describe("repeatGrid", () => {
  it("lists the grid beats in [from, to), on multiples of the step from beat 0", () => {
    expect(repeatGrid(0.1, 1.1, REPEAT_TICKS["1/16"])).toEqual([0.25, 0.5, 0.75, 1]);
    expect(repeatGrid(0.25, 0.5, 240)).toEqual([0.25]);
    expect(repeatGrid(0, 1, REPEAT_TICKS["1/8t"]).map((b) => +b.toFixed(4))).toEqual([0, 0.3333, 0.6667]);
    expect(repeatGrid(0, 1, REPEAT_TICKS["1/32"]).length).toBe(8);
    expect(repeatGrid(1, 1, 240)).toEqual([]);
    expect(repeatGrid(0, 4, 0)).toEqual([]);
  });
  it("every rate divides a beat into a whole number of ticks", () => {
    for (const t of Object.values(REPEAT_TICKS)) expect(960 % t).toBe(0);
  });
});

describe("repeat on the live engine", () => {
  it("while the player is stopped it runs on its own clock at the tempo: hits land every 1/16 (6000 frames at 120 BPM), to the frame", () => {
    const { v, live } = setup(120);
    pushLiveNote(v, LIVE_NOTE.REPEAT, 0, 0, REPEAT_TICKS["1/16"]);
    pushLiveNote(v, LIVE_NOTE.ON, 36, 110);
    const { onsets } = run(live, 380); // 1.0 s
    expect(onsets[0]).toBeLessThan(Q + 8); // the press itself sounds at once
    const repeats = onsets.filter((f) => f > 1000);
    expect(repeats.length).toBeGreaterThanOrEqual(7);
    for (const f of repeats) expect((f - 0) % 6000).toBeLessThanOrEqual(10); // the sampler's 8-frame fade-in delays the first loud frame by a few frames at most
  });
  it("the rates: 1/8 half as fast, 1/32 twice as fast, a triplet three in the time of two", () => {
    const count = (ticks: number) => { const { v, live } = setup(120); pushLiveNote(v, LIVE_NOTE.REPEAT, 0, 0, ticks); pushLiveNote(v, LIVE_NOTE.ON, 36, 110); return run(live, 380).onsets.filter((f) => f > 1000).length; };
    const sixteenths = count(240);
    expect(count(480)).toBeLessThan(sixteenths);
    expect(count(120)).toBeGreaterThan(sixteenths);
    expect(count(REPEAT_TICKS["1/16t"])).toBeGreaterThan(sixteenths);
    expect(count(0)).toBe(0); // off: only the press
  });
  it("while the player plays the grid is the song's: repeats fall on the 1/16 lines of the song time the ring is at, whatever the press time", () => {
    const { v, live } = setup(120);
    const offset = 2500; // the song frame of the first frame of the first quantum: not on the grid
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    Atomics.store(v.flags, FLAG.STATE, 2);
    store(v, RING.EPOCH_START, 0); store(v, RING.SONG_FRAME, offset); store(v, RING.READ, 0);
    pushLiveNote(v, LIVE_NOTE.REPEAT, 0, 0, REPEAT_TICKS["1/16"]);
    const { onsets } = run(live, 380, (i) => { if (i === 90) pushLiveNote(v, LIVE_NOTE.ON, 36, 100); store(v, RING.READ, (i + 1) * Q); });
    const repeats = onsets.filter((f) => f > 90 * Q + 3 * Q);
    expect(repeats.length).toBeGreaterThanOrEqual(3);
    for (const f of repeats) {
      const songFrame = f + offset;
      expect(((songFrame % 6000) + 6000) % 6000).toBeLessThanOrEqual(10);
    }
  });
  it("a note-off stops the repeats; the pressure changes the velocity of the next ones", () => {
    const { v, live } = setup(120);
    pushLiveNote(v, LIVE_NOTE.REPEAT, 0, 0, REPEAT_TICKS["1/16"]);
    pushLiveNote(v, LIVE_NOTE.ON, 36, 30);
    const peakOf = (x: Float32Array, from: number, to: number) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
    const { out } = run(live, 380, (i) => { if (i === 150) pushLiveNote(v, LIVE_NOTE.PRESSURE, 36, 127); if (i === 300) pushLiveNote(v, LIVE_NOTE.OFF, 36); });
    const soft = peakOf(out, 6000, 6300), loud = peakOf(out, 30000, 30300); // a repeat before and one after the pressure change
    expect(loud).toBeGreaterThan(2 * soft);
    // after the off (quantum 300 = frame 38400) no new hit begins
    const { onsets } = { onsets: [] as number[] };
    void onsets;
    expect(peakOf(out, 38400 + 2000, out.length)).toBeLessThan(0.02);
  });
  it("is the same at any quantum size (the clock is frames, not quanta)", () => {
    const hits = (q: number) => {
      const { v, live } = setup(120);
      pushLiveNote(v, LIVE_NOTE.REPEAT, 0, 0, 240); pushLiveNote(v, LIVE_NOTE.ON, 36, 110);
      const out: number[] = [];
      for (let i = 0; i < Math.round((48000 * 0.8) / q); i++) { const o = [new Float32Array(q), new Float32Array(q)]; live.process(o, q, 1); out.push(...o[0]!); }
      return out.map((x, k) => (Math.abs(x) > 0.02 && !(Math.abs(out[k - 1] ?? 0) > 0.02) ? k : -1)).filter((k) => k >= 0);
    };
    expect(hits(64).filter((k) => k > 1000)).toEqual(hits(256).filter((k) => k > 1000));
  });
});
