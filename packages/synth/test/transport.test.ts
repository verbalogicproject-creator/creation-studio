import { describe, expect, it } from "vitest";
import { compileSong, createShared, EngineCore, FLAG, playerQuantum, psyPattern, RenderAhead, RING, Song, songEvents, views, writeParam, audibleFrame, load } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const inst = (type: string) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" } }] });
const song = () => {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return Song.parse({
    schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x",
    channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") }, { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass") }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16 }] }],
  });
};

function setup(cap = 8192) {
  const shared = createShared(cap);
  const v = views(shared);
  const infos = installedModules();
  const modules = loadModules(infos.keys());
  const ra = new RenderAhead(v, { song: song(), modules, infos, sampleRate: SR, chunk: 512 });
  return { v, ra, st: { fade: 0, lastPanic: 0 } };
}
const QUANTUM = 128;
function play(v: ReturnType<typeof views>, st: { fade: number; lastPanic: number }, ra: RenderAhead, quanta: number) {
  const L = new Float32Array(quanta * QUANTUM), R = new Float32Array(quanta * QUANTUM);
  const q = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
  for (let i = 0; i < quanta; i++) {
    if (i % 4 === 0) ra.step();
    playerQuantum(v, q, QUANTUM, st);
    L.set(q[0]!, i * QUANTUM); R.set(q[1]!, i * QUANTUM);
  }
  return [L, R];
}

describe("render-ahead transport", () => {
  it("plays exactly what a direct engine render produces (after the start fade)", () => {
    const { v, ra, st } = setup();
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    const [L] = play(v, st, ra, 200);
    const c = compileSong(song(), installedModules());
    const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
    core.push(songEvents(song(), c, 0, 16, SR));
    const ref = [new Float32Array(L!.length), new Float32Array(L!.length)];
    core.render(0, L!.length, ref);
    // Priming delays the start; find it, then compare sample by sample after the 128-sample fade.
    const lead = L!.findIndex((x) => x !== 0);
    expect(lead).toBeGreaterThanOrEqual(0);
    const refLead = ref[0]!.findIndex((x) => x !== 0);
    for (let k = 128; k < 10000; k++) expect(L![lead + k]).toBe(ref[0]![refLead + k]);
  });

  it("pre-renders while stopped without consuming, then starts at once", () => {
    const { v, ra, st } = setup();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 4096);
    ra.step();
    expect(load(v, RING.WRITTEN)).toBeGreaterThanOrEqual(4096);
    const q = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
    playerQuantum(v, q, QUANTUM, st);
    expect(load(v, RING.READ)).toBe(0);
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    playerQuantum(v, q, QUANTUM, st);
    expect(load(v, RING.READ)).toBe(QUANTUM);
  });

  it("drops stale audio on seek and reports the audible song position", () => {
    const { v, ra, st } = setup();
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    play(v, st, ra, 40);
    const before = load(v, RING.WRITTEN);
    ra.seek(8);
    play(v, st, ra, 10);
    expect(load(v, RING.READ)).toBeGreaterThanOrEqual(before);
    const beat8 = Math.round(8 * 60 / 145 * SR);
    expect(audibleFrame(v)).toBeGreaterThanOrEqual(beat8);
    expect(audibleFrame(v)).toBeLessThan(beat8 + SR);
  });

  it("applies knob moves from the parameter block at the render cursor", () => {
    const { v, ra, st } = setup();
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    ra.bind(0, ra.keys.master, "gainDb");
    play(v, st, ra, 20);
    writeParam(v, 0, -96);
    ra.seek(0); // start fresh so the change applies from the first rendered frame
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    const [L] = play(v, st, ra, 60);
    // The master fades out over its 5 ms smoothing, then stays silent.
    expect(Math.max(...L!.subarray(L!.length - 2000).map(Math.abs))).toBeLessThan(1e-4);
  });

  it("rebuffers after a dropout instead of playing the last scraps, and counts it", () => {
    const { v, ra, st } = setup();
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    play(v, st, ra, 20);
    const q = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
    for (let i = 0; i < 200; i++) playerQuantum(v, q, QUANTUM, st); // the Worker "stalls"
    expect(Atomics.load(v.flags, FLAG.UNDERRUNS)).toBeGreaterThan(0);
    expect(Atomics.load(v.flags, FLAG.STATE)).toBe(3);
    ra.step();
    playerQuantum(v, q, QUANTUM, st);
    expect(Atomics.load(v.flags, FLAG.STATE)).toBe(2);
  });
});
