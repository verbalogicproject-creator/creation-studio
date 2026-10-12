import { describe, expect, it } from "vitest";
import { RenderTelemetry } from "../src/host/telemetry.ts";
import { descriptorBudget } from "../src/host/budget.ts";
import { createShared, FLAG, RING, store, views } from "../src/host/ring.ts";
import { playerQuantum } from "../src/host/player.ts";
import { RenderAhead } from "../src/host/render-ahead.ts";
import { Song } from "../src/index.ts";
const empty = () => Song.parse({ schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x" });
describe("render telemetry", () => {
  it("times actual chunks using an injected clock", () => {
    let now = 0;
    const v = views(createShared(32768));
    const ra = new RenderAhead(v, { song: empty(), modules: {}, infos: new Map(), sampleRate: 48000, now: () => { now += 2; return now; } });
    const frames = ra.step();
    expect(frames).toBeGreaterThan(0);
    expect(ra.telemetry.load).toBeCloseTo(2 / (512 * 1000 / 48000));
    expect(ra.telemetry.loadLong).toBeCloseTo(ra.telemetry.load);
  });
  it("uses audio duration for short and long smoothing and expires a ten-second peak", () => {
    let now = 0;
    const clock = () => now;
    const t = new RenderTelemetry();
    t.record(clock(), 2, 10);
    expect(t.load).toBeCloseTo(0.2);
    now = 10;
    t.record(clock(), 9, 10);
    expect(t.load).toBeCloseTo(0.2 + 0.7 * (1 - Math.exp(-10 / 500)));
    expect(t.loadLong).toBeCloseTo(0.2 + 0.7 * (1 - Math.exp(-10 / 3000)));
    expect(t.peak(10010)).toBeCloseTo(0.9);
    expect(t.peak(10011)).toBe(0);
  });
  it("keeps peaks when smaller chunks arrive, and posts no more than every 250 ms", () => {
    const t = new RenderTelemetry();
    t.record(0, 8, 10); t.record(100, 5, 10); t.record(200, 1, 10);
    expect(t.peak(10001)).toBe(0.5);
    const posted: number[] = [];
    for (let now = 0; now < 1000; now++) if (t.shouldPost(now)) posted.push(now);
    expect(posted).toEqual([0, 250, 500, 750]);
  });
  it("captures load and depth before rebuffering changes the ring", () => {
    const v = views(createShared(1024));
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    Atomics.store(v.flags, FLAG.STATE, 2);
    Atomics.store(v.flags, FLAG.RENDER_LOAD_PPM, 420000);
    store(v, RING.WRITTEN, 64);
    playerQuantum(v, [new Float32Array(128), new Float32Array(128)], 128, { fade: 128, lastPanic: 0 });
    expect(Atomics.load(v.flags, FLAG.UNDERRUNS)).toBe(1);
    expect(Atomics.load(v.flags, FLAG.UNDERRUN_FRAMES)).toBe(64);
    expect(Atomics.load(v.flags, FLAG.UNDERRUN_LOAD_PPM)).toBe(420000);
  });
  it("sums descriptor phone costs independently of render timings, skipping bypassed nodes", () => {
    const song = empty();
    song.master.inserts.nodes.push({ id: "fx", module: { id: "eq", version: "1" }, state: { params: {} } });
    const costs = new Map([["eq", { percentOfCore: 4, per: "instance", voices: 0 }]]);
    expect(descriptorBudget(song, costs)).toBe(4);
    const telemetry = new RenderTelemetry(); telemetry.record(0, 9, 10);
    expect(telemetry.load).toBe(0.9);
    expect(descriptorBudget(song, costs)).toBe(4);
    song.master.inserts.nodes[0]!.bypass = true;
    expect(descriptorBudget(song, costs)).toBe(0);
    song.master.inserts.nodes[0]!.bypass = false;
    expect(descriptorBudget(song, new Map())).toBeUndefined();
  });
});
