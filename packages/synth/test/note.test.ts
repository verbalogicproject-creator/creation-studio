// A live note (a pad tapped, a key pressed) goes to the render cursor: RenderAhead.note.
import { describe, expect, it } from "vitest";
import { createShared, load, RenderAhead, RING, Song, views } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const inst = (type: string, params: Record<string, number> = {}) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, state: { params } }] });
/** A silent song (no notes) with one bass channel, so any sound must come from the live note. */
const silent = (): Song => Song.parse({
  schemaVersion: 1, id: "s", title: "s", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
  channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass") }],
  patterns: [], lanes: [], loop: { enabled: false, start: 0, end: 4 },
});
const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

describe("RenderAhead.note", () => {
  it("a note-on at the render cursor sounds in the next chunks, and a note-off ends it", () => {
    const v = views(createShared(65536));
    const infos = installedModules();
    const ra = new RenderAhead(v, { song: silent(), modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 });
    const key = ra.keys.channels["bass"]!.instrument!;
    ra.step(); // pre-render the silence
    expect(peak(v.data.subarray(0, load(v, RING.WRITTEN)))).toBe(0);
    const before = load(v, RING.WRITTEN);
    ra.note(key, [0x90, 43, 100]);
    // Let the player "take" some frames so the Worker renders more.
    Atomics.store(v.counters, RING.READ, BigInt(before - 4096));
    ra.step();
    const after = load(v, RING.WRITTEN);
    expect(after).toBeGreaterThan(before);
    expect(peak(v.data.subarray(before & (v.cap - 1), (before & (v.cap - 1)) + 2048))).toBeGreaterThan(0.01);
    ra.note(key, [0x80, 43, 0]);
    Atomics.store(v.counters, RING.READ, BigInt(after));
    ra.step(); // renders the ahead target (over half a second) past the note-off: the release (30 ms) is long over
    const end = load(v, RING.WRITTEN);
    expect(end - after).toBeGreaterThan(SR / 4);
    const tailStart = (end - 512) & (v.cap - 1);
    expect(peak(v.data.subarray(tailStart, tailStart + 512))).toBeLessThan(1e-3);
  });

  it("an unknown unit key is ignored, not an error", () => {
    const v = views(createShared(65536));
    const infos = installedModules();
    const ra = new RenderAhead(v, { song: silent(), modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 512 });
    expect(() => { ra.note("nope/inst", [0x90, 60, 100]); ra.step(); }).not.toThrow();
  });
});
