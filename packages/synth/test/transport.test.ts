import { describe, expect, it } from "vitest";
import { AheadFloor, compileSong, createShared, effectiveAhead, EngineCore, FLAG, playerQuantum, primeFramesFor, psyPattern, RenderAhead, RING, Song, songEvents, views, writeParam, audibleFrame, load, type RenderAheadInit } from "../src/index.ts";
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

function setup(cap = 8192, extra: Partial<RenderAheadInit> = {}) {
  const shared = createShared(cap);
  const v = views(shared);
  const infos = installedModules();
  const modules = loadModules(infos.keys());
  const ra = new RenderAhead(v, { song: song(), modules, infos, sampleRate: SR, chunk: 512, ...extra });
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

const ms = (frames: number) => (frames / SR) * 1000;
const frames = (millis: number) => Math.round((millis / 1000) * SR);

describe("the adaptive ahead floor (policy)", () => {
  const opts = { minMs: 200, maxMs: 1000 };

  it("starts at the minimum, and a counter that is already above zero is not a burst", () => {
    const f = new AheadFloor(opts);
    expect(f.ms).toBe(200);
    expect(f.update(0, 7)).toBe(200);
    expect(f.update(50, 7)).toBe(200);
  });

  it("rises 100 ms per burst: underruns inside the settle window are the same burst, a later one is a new burst", () => {
    const f = new AheadFloor(opts);
    f.update(0, 0);
    expect(f.update(1000, 1)).toBe(300);
    expect(f.update(1100, 3)).toBe(300); // still refilling to 300: same burst
    expect(f.update(1250, 4)).toBe(300);
    expect(f.update(1400, 5)).toBe(400); // still running dry 300 ms after the last rise: raise again
    expect(f.update(1500, 5)).toBe(400); // nothing new: no change
  });

  it("never rises above the ring limit", () => {
    const f = new AheadFloor({ minMs: 200, maxMs: 450 });
    f.update(0, 0);
    let n = 0;
    for (let t = 1000; t < 6000; t += 400) f.update(t, ++n);
    expect(f.ms).toBe(450);
  });

  it("falls 100 ms per clean period of 10 s, never below the minimum, and an underrun restarts the wait", () => {
    const f = new AheadFloor(opts);
    f.update(0, 0);
    f.update(1000, 1); f.update(1400, 2); f.update(1800, 3); // 500 ms
    expect(f.ms).toBe(500);
    expect(f.update(1800 + 9_999, 3)).toBe(500); // not yet
    expect(f.update(1800 + 10_000, 3)).toBe(400);
    expect(f.update(1800 + 19_999, 3)).toBe(400);
    f.update(1800 + 15_000, 4); // an underrun in the middle of a clean period (a burst: it raises)
    expect(f.ms).toBe(500);
    expect(f.update(1800 + 15_000 + 10_000, 4)).toBe(400);
    for (let k = 1; k <= 6; k++) f.update(1800 + 25_000 + k * 10_000, 4);
    expect(f.ms).toBe(200); // the minimum
    expect(f.update(1800 + 200_000, 4)).toBe(200);
  });

  it("with learn (the shared monitor's floor), never falls back into the floor where it ran dry", () => {
    const f = new AheadFloor({ minMs: 20, maxMs: 500, raiseMs: 10, lowerMs: 5, settleMs: 200, cleanMs: 10_000, learn: true });
    f.update(0, 0);
    expect(f.update(1000, 1)).toBe(30); // ran dry at 20: 25 is now the lowest it may return to
    expect(f.update(11_000, 1)).toBe(25);
    expect(f.update(21_000, 1)).toBe(25); // not back to 20
    expect(f.update(22_000, 2)).toBe(35); // ran dry at 25: 30 from now on
    for (let t = 32_000; t < 200_000; t += 10_000) f.update(t, 2);
    expect(f.ms).toBe(30);
  });
  it("with learn, a second underrun inside the settle window (the same burst) does not lock the floor up", () => {
    const f = new AheadFloor({ minMs: 20, maxMs: 500, raiseMs: 10, lowerMs: 5, settleMs: 200, cleanMs: 10_000, learn: true });
    f.update(0, 0);
    expect(f.update(1000, 1)).toBe(30);
    expect(f.update(1100, 2)).toBe(30); // same burst
    expect(f.update(11_100, 2)).toBe(25); // still falls to what it learned (20 ran dry, so 25)
  });

  it("is deterministic: the same numbers give the same floor", () => {
    const run = () => {
      const f = new AheadFloor(opts);
      const out: number[] = [];
      for (let t = 0, n = 0; t < 60_000; t += 250) out.push(f.update(t, (n += t % 7000 === 0 ? 1 : 0)));
      return out;
    };
    expect(run()).toEqual(run());
  });

  it("the effective target is max(requested, floor) within the limit, and the priming follows the floor", () => {
    expect(effectiveAhead(100, 200)).toBe(200);
    expect(effectiveAhead(400, 200)).toBe(400);
    expect(effectiveAhead(400, 500)).toBe(500);
    expect(effectiveAhead(400, 500, 450)).toBe(450);
    expect(primeFramesFor(frames(200))).toBe(frames(100));
    expect(primeFramesFor(frames(600))).toBe(frames(300));
    expect(primeFramesFor(100)).toBe(512); // never less than four quanta
  });
});

describe("the adaptive ahead floor in the transport", () => {
  const clock = { t: 0 };
  const CAP = 65536; // 1.37 s
  const fresh = () => {
    clock.t = 0;
    return setup(CAP, { now: () => clock.t });
  };
  const flag = (v: ReturnType<typeof views>, f: number) => Atomics.load(v.flags, f);
  const drain = (v: ReturnType<typeof views>, st: { fade: number; lastPanic: number }, quanta: number) => {
    const q = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
    for (let i = 0; i < quanta; i++) playerQuantum(v, q, QUANTUM, st);
  };

  it("starts at 200 ms even when the UI asks for less (touch used to shrink the buffer to 100 ms)", () => {
    const { v, ra } = fresh();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames(100)); // "touch" with an old-style 100 ms request
    ra.step();
    expect(flag(v, FLAG.FLOOR_FRAMES)).toBe(frames(200));
    expect(flag(v, FLAG.EFFECTIVE_FRAMES)).toBe(frames(200));
    expect(flag(v, FLAG.PRIME_FRAMES)).toBe(frames(100));
    const buffered = load(v, RING.WRITTEN) - load(v, RING.READ);
    expect(buffered).toBeGreaterThanOrEqual(frames(200));
    expect(buffered).toBeLessThan(frames(200) + 512);
  });

  it("a longer request wins over the floor: the target is max(requested, floor)", () => {
    const { v, ra } = fresh();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames(400));
    ra.step();
    expect(flag(v, FLAG.EFFECTIVE_FRAMES)).toBe(frames(400));
    expect(flag(v, FLAG.FLOOR_FRAMES)).toBe(frames(200));
  });

  it("raises the floor after the player runs dry, fills the ring to the new target, and primes on half of it", () => {
    const { v, ra, st } = fresh();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames(100));
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    ra.step();
    drain(v, st, 200); // the Worker "stalls": the ring (200 ms) runs dry
    expect(flag(v, FLAG.UNDERRUNS)).toBeGreaterThan(0);
    clock.t = 5000;
    ra.step();
    expect(flag(v, FLAG.FLOOR_FRAMES)).toBe(frames(300));
    expect(flag(v, FLAG.EFFECTIVE_FRAMES)).toBe(frames(300));
    expect(flag(v, FLAG.PRIME_FRAMES)).toBe(frames(150));
    expect(load(v, RING.WRITTEN) - load(v, RING.READ)).toBeGreaterThanOrEqual(frames(300));
    // The player restarts on the cushion, not on the last scraps.
    drain(v, st, 1);
    expect(flag(v, FLAG.STATE)).toBe(2);
  });

  it("does not restart on a nearly empty buffer after a dropout", () => {
    const { v, ra, st } = fresh();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames(100));
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    ra.step();
    drain(v, st, 200);
    expect(flag(v, FLAG.STATE)).toBe(3);
    // A trickle arrives, below the priming amount: the player keeps waiting.
    Atomics.store(v.flags, FLAG.PRIME_FRAMES, frames(100));
    Atomics.store(v.counters, RING.WRITTEN, BigInt(load(v, RING.READ) + frames(30)));
    drain(v, st, 1);
    expect(flag(v, FLAG.STATE)).toBe(3);
  });

  it("raises once per burst, keeps rising while the burst goes on, and lowers slowly after a clean stretch", () => {
    const { v, ra } = fresh();
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, frames(100));
    const floor = () => ms(flag(v, FLAG.FLOOR_FRAMES));
    ra.step();
    expect(floor()).toBe(200);
    Atomics.add(v.flags, FLAG.UNDERRUNS, 1); clock.t = 1000; ra.step();
    expect(floor()).toBe(300);
    Atomics.add(v.flags, FLAG.UNDERRUNS, 2); clock.t = 1150; ra.step(); // same burst
    expect(floor()).toBe(300);
    Atomics.add(v.flags, FLAG.UNDERRUNS, 1); clock.t = 1400; ra.step(); // the burst outlasts the settle window
    expect(floor()).toBe(400);
    clock.t = 1400 + 10_000; ra.step();
    expect(floor()).toBe(300);
    expect(ms(flag(v, FLAG.EFFECTIVE_FRAMES))).toBe(300);
    clock.t = 1400 + 20_000; ra.step();
    expect(floor()).toBe(200);
    clock.t = 1400 + 90_000; ra.step();
    expect(floor()).toBe(200); // never below the default
  });

  it("stays inside the ring: a small ring caps the floor and the target", () => {
    const { v, ra } = setup(8192, { now: () => clock.t }); // 170 ms of ring
    clock.t = 0;
    ra.step();
    const limit = 8192 - 512;
    expect(flag(v, FLAG.FLOOR_FRAMES)).toBeLessThanOrEqual(limit);
    Atomics.add(v.flags, FLAG.UNDERRUNS, 1); clock.t = 1000; ra.step();
    expect(flag(v, FLAG.EFFECTIVE_FRAMES)).toBeLessThanOrEqual(limit);
    expect(load(v, RING.WRITTEN) - load(v, RING.READ)).toBeLessThanOrEqual(8192);
  });
});
