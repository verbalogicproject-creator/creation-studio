// Meters from the render Worker to the page: watched module values and strip peaks, stamped with the ring
// frame of the chunk they were measured in, so the reader gets the value for the audible frame.
import { describe, expect, it } from "vitest";
import { createShared, FLAG, METER, playerQuantum, psyPattern, readMeter, RenderAhead, RING, Song, views, load } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000, CHUNK = 512;
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const song = () => {
  const p = psyPattern({ idPrefix: "p", bars: 2 });
  return Song.parse({
    schemaVersion: 1, id: "m", title: "M", created: "x", updated: "x",
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] } },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass")] }, inserts: { nodes: [node("cmp", "comp", { threshold: -30, ratio: 8, attack: 1, release: 30 })] } },
    ],
    master: { inserts: { nodes: [node("lim", "limiter", { ceiling: -12 })] } },
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 8, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16 }] }],
  });
};
function setup(cap = 65536) {
  const v = views(createShared(cap));
  const infos = installedModules();
  const ra = new RenderAhead(v, { song: song(), modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: CHUNK });
  return { v, ra };
}
const rows = (v: ReturnType<typeof views>) => Array.from({ length: METER.ROWS }, (_, r) => Number(v.meterStamps[r]!)).filter((s) => s >= 0).sort((a, b) => a - b);

describe("meters", () => {
  it("publishes one stamped row per rendered chunk", () => {
    const { v, ra } = setup();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 16384);
    ra.step();
    const stamps = rows(v);
    expect(stamps.length).toBeGreaterThanOrEqual(32);
    expect(stamps[0]).toBe(0);
    stamps.forEach((s, i) => expect(s).toBe(i * CHUNK)); // consecutive chunks, stamped with the ring frame they start at
  });

  it("strip peaks: the master strip's peak is exactly the peak of the audio in the ring", () => {
    const { v, ra } = setup();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 32768);
    ra.step();
    const col = ra.keys.meters.strips[ra.keys.master]!;
    expect(col).toBeGreaterThanOrEqual(METER.WATCH);
    let checked = 0, loud = 0;
    for (let at = 0; at + CHUNK <= load(v, RING.WRITTEN); at += CHUNK) {
      let l = 0, r = 0;
      for (let k = at; k < at + CHUNK; k++) { l = Math.max(l, Math.abs(v.data[k % v.cap]!)); r = Math.max(r, Math.abs(v.data[v.cap + (k % v.cap)]!)); }
      expect(readMeter(v, col, at)).toBe(l);
      expect(readMeter(v, col + 1, at)).toBe(r);
      checked++; if (l > 0.05) loud++;
    }
    expect(checked).toBeGreaterThan(50);
    expect(loud).toBeGreaterThan(10);
    // A channel strip sees only its own channel: the kick strip is silent between kicks.
    const kick = ra.keys.meters.strips[ra.keys.channels.kick!.strip]!;
    const peaks = Array.from({ length: 40 }, (_, i) => readMeter(v, kick, i * CHUNK));
    expect(Math.max(...peaks)).toBeGreaterThan(0.1);
    expect(Math.min(...peaks)).toBeLessThan(0.05);
  });

  it("a watched value is the one measured for the audible chunk, not the newest one", () => {
    const { v, ra } = setup();
    ra.watch(0, "bass/cmp", "reduction");
    ra.watch(1, "master/lim", "reduction");
    ra.watch(2, "nowhere/x", "reduction");
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 32768);
    ra.step();
    const newest = rows(v).at(-1)!;
    const early = Array.from({ length: 60 }, (_, i) => readMeter(v, 0, i * CHUNK));
    expect(early.every((x) => x >= 0 && x <= 1)).toBe(true);
    expect(Math.max(...early)).toBeGreaterThan(0.05); // the compressor works on the kick-ducked bass
    expect(new Set(early).size).toBeGreaterThan(5); // and the value moves over time: reading the newest one for every frame would be wrong
    // Constant inside a chunk, and it changes at the chunk boundary.
    expect(readMeter(v, 0, 3 * CHUNK + 100)).toBe(readMeter(v, 0, 3 * CHUNK));
    expect(readMeter(v, 0, newest)).not.toBe(readMeter(v, 0, 10 * CHUNK)); // the newest chunk is far from chunk 10
    expect(readMeter(v, 1, 20 * CHUNK)).toBeGreaterThan(0); // the limiter at -12 dB is working
    expect(readMeter(v, 2, 20 * CHUNK)).toBeNaN(); // unknown unit
    expect(readMeter(v, 5, 20 * CHUNK)).toBeNaN(); // unused slot
  });

  it("follows the player: while playing, the reader's frame is the read counter", () => {
    const { v, ra } = setup();
    ra.watch(0, "bass/cmp", "reduction");
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    const st = { fade: 0, lastPanic: 0 }, q = [new Float32Array(128), new Float32Array(128)];
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) {
      if (i % 4 === 0) ra.step();
      playerQuantum(v, q, 128, st);
      const x = readMeter(v, 0, load(v, RING.READ));
      if (!Number.isNaN(x)) seen.add(x);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it("keeps meters through a seek (new stamps continue counting) and a song change", () => {
    const { v, ra } = setup();
    ra.watch(0, "bass/cmp", "reduction");
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 8192);
    ra.step();
    const before = rows(v).at(-1)!;
    ra.seek(4);
    ra.step();
    expect(rows(v).at(-1)!).toBeGreaterThan(before);
    ra.setSong(song());
    expect(Object.keys(ra.keys.meters.strips)).toContain("master/strip");
  });
});
