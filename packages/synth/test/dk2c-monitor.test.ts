// DK2 C, shared monitoring (LABS §66, option A): an armed track's live notes play in the song's own engine, through its whole graph and
// the master, at a short render-ahead. Driven the way the Worker and the player run: RenderAhead.step and playerQuantum on shared views.
import { describe, expect, it } from "vitest";
import { compileSong, createShared, FLAG, LIVE_NOTE, MONITOR_AHEAD, playerQuantum, RenderAhead, RING, Song, views, load } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";
import { OutputLimiter, OUTPUT_LIMITER_KEY } from "../src/engine/output.ts";
import { loadModuleCode } from "../src/node/faust.ts";

const SR = 48000, Q = 128;
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const song = (ceiling = -6) => Song.parse({
  schemaVersion: 1, id: "mon", title: "Monitor", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
  channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 4000, sustain: 1, env_amount: 0, level: 6 })] }, volDb: 12 }],
  master: { inserts: { nodes: [node("lim", "limiter", { ceiling })] } },
});
const infos = installedModules();
const modules = loadModules(infos.keys());

/** A render-ahead and a player, run together for `quanta` player quanta; `at(i)` runs before quantum i. Returns the player's output. */
/** `guard`: the browser's output limiter after the player, as in Chrome (playback's one output guard). */
function run(ra: RenderAhead, v: ReturnType<typeof views>, quanta: number, at: (i: number) => void = () => {}, guard?: OutputLimiter) {
  const st = { fade: 0, lastPanic: 0 }, out = new Float32Array(quanta * Q);
  for (let i = 0; i < quanta; i++) {
    at(i);
    ra.step();
    const o = [new Float32Array(Q), new Float32Array(Q)];
    playerQuantum(v, o, Q, st);
    if (guard) { const g = [new Float32Array(Q), new Float32Array(Q)]; guard.process(o, g, Q); out.set(g[0]!, i * Q); } else out.set(o[0]!, i * Q);
  }
  return out;
}
function setup() {
  const v = views(createShared(65536));
  const ra = new RenderAhead(v, { song: song(), modules, infos, sampleRate: SR, chunk: 512, now: () => 0 });
  Atomics.store(v.flags, FLAG.AHEAD_FRAMES, Math.round(0.4 * SR)); // what the page asks while listening
  Atomics.store(v.flags, FLAG.PLAYING, 1);
  return { v, ra };
}
const first = (x: Float32Array, from = 0) => { for (let k = from; k < x.length; k++) if (Math.abs(x[k]!) > 1e-4) return k; return -1; };
const peak = (x: Float32Array, from = 0) => { let m = 0; for (let k = from; k < x.length; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };

describe("shared monitoring", () => {
  it("shortens the render-ahead to its own floor while a track is armed, and gives the long one back after", () => {
    const { v, ra } = setup();
    run(ra, v, 8);
    expect(Atomics.load(v.flags, FLAG.EFFECTIVE_FRAMES)).toBe(Math.round(0.4 * SR));
    ra.monitor("bass");
    expect(ra.monitoring).toBe("bass");
    expect(Atomics.load(v.flags, FLAG.MONITOR)).toBe(1);
    expect(Atomics.load(v.flags, FLAG.EFFECTIVE_FRAMES)).toBe(Math.round((MONITOR_AHEAD.minMs / 1000) * SR));
    expect(Atomics.load(v.flags, FLAG.PRIME_FRAMES)).toBeLessThanOrEqual(Atomics.load(v.flags, FLAG.EFFECTIVE_FRAMES));
    ra.monitor(null);
    expect(Atomics.load(v.flags, FLAG.MONITOR)).toBe(0);
    expect(Atomics.load(v.flags, FLAG.EFFECTIVE_FRAMES)).toBe(Math.round(0.4 * SR));
    expect(() => ra.monitor("nope")).toThrow(/no instrument/);
  });

  it("plays a live note within the short floor plus a chunk, once the long buffer has drained", () => {
    const { v, ra } = setup();
    ra.monitor("bass");
    run(ra, v, 200); // the 400 ms already buffered plays out; from here the ring holds about 10 ms
    const written = load(v, RING.WRITTEN), read = load(v, RING.READ);
    expect(written - read).toBeLessThanOrEqual(Math.round((MONITOR_AHEAD.minMs / 1000) * SR) + Q);
    const out = run(ra, v, 40, (i) => { if (i === 0) ra.liveEvent(LIVE_NOTE.ON, 45, 110); });
    const heard = first(out);
    expect(heard).toBeGreaterThanOrEqual(0);
    // Latency from the call to the first audible frame: at most the floor (480 frames) plus one 128-frame chunk.
    expect(heard).toBeLessThanOrEqual(Math.round((MONITOR_AHEAD.minMs / 1000) * SR) + 2 * Q);
  });

  it("puts the live part through the master: the limiter holds its ceiling on it", () => {
    const { v, ra } = setup();
    ra.monitor("bass");
    run(ra, v, 200);
    const out = run(ra, v, 400, (i) => { if (i === 0) ra.liveEvent(LIVE_NOTE.ON, 45, 127); });
    expect(peak(out)).toBeGreaterThan(0.1);
    expect(20 * Math.log10(peak(out))).toBeLessThanOrEqual(-6 + 0.1);
  });

  it.each([0, 12])("holds the final ceiling with a hot song, a held shared note, post-limiter EQ and master gain %s dB", (masterDb) => {
    const hot = song(-1);
    hot.master.volDb = masterDb;
    hot.master.inserts.nodes.push(node("boost", "eq3", { low_gain: 12, mid_gain: 12, high_gain: 12 }) as typeof hot.master.inserts.nodes[number]);
    hot.master.inserts.edges = [
      { id: "a", kind: "audio", from: { node: "in", port: "out" }, to: { node: "lim", port: "in" }, delaySamples: 0 },
      { id: "b", kind: "audio", from: { node: "lim", port: "out" }, to: { node: "boost", port: "in" }, delaySamples: 0 },
      { id: "c", kind: "audio", from: { node: "boost", port: "out" }, to: { node: "out", port: "in" }, delaySamples: 0 },
    ];
    hot.patterns.push({ id: "p", name: "Song notes", kind: "midi", lengthBeats: 4, notes: { bass: [{ id: "n", pitch: 33, start: 0, duration: 3, velocity: 1, slide: false, accent: false }] } });
    hot.lanes.push({ id: "l", name: "Song", muted: false, blocks: [{ id: "b", pattern: "p", start: 0, length: 16, offset: 0, muted: false }] });
    const v = views(createShared(65536));
    const ra = new RenderAhead(v, { song: hot, modules, infos, sampleRate: SR, chunk: Q, now: () => 0 });
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    ra.monitor("bass");
    // Playback's one output guard is the browser's OutputLimiter after the engine (Grok, pre-G06 review: a master limiter no
    // longer adds a second guard in the graph). The final ceiling holds through it.
    const out = run(ra, v, 1500, (i) => { if (i === 0) ra.liveEvent(LIVE_NOTE.ON, 45, 127); }, new OutputLimiter(loadModuleCode("limiter"), SR));
    expect(peak(out)).toBeGreaterThan(0.1);
    expect(peak(out)).toBeLessThanOrEqual(10 ** (-1 / 20) * (1 + 1e-6));
    const c = compileSong(hot, infos);
    expect(c.program.units.some((u) => u.kind === "effect" && u.key === OUTPUT_LIMITER_KEY)).toBe(false);
  });

  it("repeats a held note on the song's grid, and disarming stops every note", () => {
    const { v, ra } = setup();
    ra.monitor("bass");
    run(ra, v, 200);
    ra.liveEvent(LIVE_NOTE.REPEAT, 0, 0, 240); // 1/16
    ra.liveEvent(LIVE_NOTE.ON, 45, 110);
    // One second of song frames at 120 BPM holds eight 1/16 grid lines: a re-trigger (and its gate's note-off) on each.
    const ons = ra["repeatEvents"](0, SR).filter((e) => e.midi?.[0] === 0x90);
    expect(ons.map((e) => e.frame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((k) => k * 6000));
    ra.liveEvent(LIVE_NOTE.OFF, 45);
    expect(ra["repeatEvents"](0, SR)).toEqual([]);
    ra.liveEvent(LIVE_NOTE.ON, 45, 110);
    run(ra, v, 40);
    ra.monitor(null);
    const after = run(ra, v, 400);
    expect(peak(after, after.length - 4 * Q)).toBeLessThan(1e-3);
  });
});
