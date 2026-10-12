import { describe, expect, it } from "vitest";
import { BLOCK, EngineCore, RenderAhead, Song, createShared, views, RING, load, createTapRing, tapViews, copyTap, readTap, resetTap, TapPool, SpectrumTap, SPECTRUM, type TapRing, type TapSide } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const signal = (n: number) => Float32Array.from({ length: n }, (_, k) => Math.sin(2 * Math.PI * 1000 * k / SR));
const write = (ring: TapRing, pcm: Float32Array, start = 0) => {
  const v = tapViews(ring);
  for (let k = 0; k < pcm.length; k += BLOCK) copyTap(v, pcm, k, k, BLOCK, start + k);
};

describe("raw insert ring", () => {
  it("copies exact stereo samples across ring wrap and event splits; rejects incomplete/overwritten windows", () => {
    const v = tapViews(createTapRing(4096)), pcm = Float32Array.from({ length: 4096 }, (_, k) => (k - 2048) / 2048);
    // Split each block like parameter events do. Source sides are deliberately different.
    for (let frame = 3072; frame < 5120; frame += BLOCK) {
      const k = frame - 3072;
      copyTap(v, pcm, k, k + 2048, 37, frame);
      copyTap(v, pcm, k + 37, k + 2085, 91, frame + 37);
    }
    const l = new Float32Array(2048), r = new Float32Array(2048);
    expect(readTap(v, 5120, l, r)).toBe(true);
    expect(l).toEqual(pcm.slice(0, 2048));
    expect(r).toEqual(pcm.slice(2048));
    expect(readTap(v, 6144, l, r)).toBe(false);
    copyTap(v, pcm, 0, 2048, BLOCK, 7168);
    expect(readTap(v, 5120, l, r)).toBe(false);
    resetTap(v);
    expect(readTap(v, 5120, l, r)).toBe(false);
    // Opening mid-block must not stamp unrecorded prefix samples as a complete window.
    for (let frame = 37; frame < 2048;) {
      const count = Math.min(2048 - frame, BLOCK - frame % BLOCK);
      copyTap(v, pcm, 0, 2048, count, frame); frame += count;
    }
    expect(readTap(v, 2048, l, r)).toBe(false);
  });

  it("has four leases, releases slots and makes stale stop/read harmless", () => {
    const messages: { slot: number; key: string | null; side: TapSide; ring?: TapRing }[] = [];
    const pool = new TapPool(4096, SR, () => 2048, (slot, key, side, ring) => messages.push({ slot, key, side, ring }));
    const feeds = Array.from({ length: 4 }, () => pool.open("c/eq", "pre")!);
    expect(pool.open("c/eq", "post")).toBeUndefined();
    expect(pool.size).toBe(4);
    const pcm = signal(2048);
    write(messages[0]!.ring!, pcm);
    const expected = new Float32Array(SPECTRUM.BANDS);
    const master = new SpectrumTap(SR);
    master.push(pcm, pcm, pcm.length, expected);
    expect(feeds[0]!.read()).toEqual(expected);
    feeds[0]!.stop(); feeds[0]!.stop();
    expect(feeds[0]!.read()).toBeUndefined();
    expect(pool.size).toBe(3);
    const replacement = pool.open("c/eq", "post")!;
    feeds[0]!.stop();
    expect(pool.size).toBe(4);
    expect(replacement.read()).toBeUndefined();
    pool.close(); pool.close();
    expect(pool.size).toBe(0);
    expect(messages.filter((m) => m.key === null)).toHaveLength(5);
  });
});

describe("engine insert capture", () => {
  it("captures the actual input before compute and output before downstream scratch reuse; closing stops copies without changing audio", () => {
    const infos = installedModules(), modules = loadModules(["eq3"]), pcm = signal(8192), n = 4096;
    const make = () => {
      const core = new EngineCore({ modules, buffers: 2, output: 1, samples: { tone: { rate: SR, channels: [pcm] } },
        units: [{ kind: "audio", key: "source", out: 0, stretch: "rate" }, { kind: "effect", key: "eq", type: "eq3", in: [0], out: 1 }, { kind: "clear", buf: 0 }],
        params: { eq: { high_gain: -18, high_freq: 1000 } } }, SR);
      core.push([{ frame: 0, key: "source", audio: { id: "tone", asset: "tone", startFrame: 0, endFrame: 8192, src0: 0, rate: 1, srcIn: 0, loop: false, fadeIn: false, fadeOut: false } },
        { frame: 37, key: "eq", param: "high_gain", value: -24 }]);
      return core;
    };
    const core = make(), pre = tapViews(createTapRing(8192)), post = tapViews(createTapRing(8192));
    let copies = 0;
    core.tapAudio("eq", "pre", (...args) => { copies++; copyTap(pre, ...args); });
    core.tapAudio("eq", "post", (...args) => copyTap(post, ...args));
    expect(core.tapAudio("source", "pre", () => {})).toBe(false);
    const out = [new Float32Array(n), new Float32Array(n)], plain = [new Float32Array(n), new Float32Array(n)];
    core.render(0, n, out); make().render(0, n, plain);
    expect(out).toEqual(plain);
    const l = new Float32Array(2048), r = new Float32Array(2048);
    expect(readTap(pre, n, l, r)).toBe(true);
    expect(l).toEqual(pcm.slice(n - 2048, n));
    expect(r).toEqual(l);
    expect(readTap(post, n, l, r)).toBe(true);
    expect(l).toEqual(out[0]!.slice(n - 2048));
    expect(r).toEqual(out[1]!.slice(n - 2048));
    const before = copies;
    core.tapAudio("eq", "pre"); core.tapAudio("eq", "post");
    core.render(n, n, out);
    expect(copies).toBe(before);
    expect(readTap(pre, 8192, l, r)).toBe(false);
    expect(infos.has("eq3")).toBe(true);
  });
});


describe("render Worker tap lifecycle", () => {
  it("rewires on seek, fans out duplicate watches and leaves closed rings untouched", () => {
    const node = (id: string, type: string) => ({ id, module: { id: type, version: "0.1.0" }, state: { params: {} } });
    const song = Song.parse({ schemaVersion: 1, id: "tap", title: "Tap", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
      channels: [{ id: "c", name: "C", kind: "instrument", instrument: { nodes: [node("i", "psybass")] }, inserts: { nodes: [node("eq", "eq3")] } }],
      patterns: [{ id: "p", name: "P", kind: "midi", lengthBeats: 4, notes: { c: [{ id: "n", pitch: 45, start: 0, duration: 4, velocity: 1 }] } }],
      lanes: [{ id: "l", name: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }] });
    const v = views(createShared(65536)), infos = installedModules(), modules = loadModules(["psybass", "eq3"]);
    const ra = new RenderAhead(v, { song, modules, infos, sampleRate: SR });
    const first = createTapRing(131072), second = createTapRing(131072), a = tapViews(first), b = tapViews(second);
    ra.tap(0, "c/eq", "pre", first); ra.tap(1, "c/eq", "pre", second);
    expect(() => ra.tap(4, "c/eq", "post", first)).toThrow("out of range");
    ra.step();
    const l = new Float32Array(2048), r = new Float32Array(2048);
    expect(readTap(a, 2048, l, r)).toBe(true);
    expect(a.data).toEqual(b.data);
    ra.tap(0, null, "pre");
    const saved = a.data.slice(), savedStamps = a.stamps.slice();
    const oldEpoch = Atomics.load(b.epoch, 0);
    ra.seek(0.017); // Engine and ring block phases differ.
    expect(Atomics.load(b.epoch, 0)).toBeGreaterThan(oldEpoch);
    expect(readTap(b, 2048, l, r)).toBe(false);
    ra.step();
    const end = Math.floor(load(v, RING.WRITTEN) / 1024) * 1024;
    expect(readTap(b, end, l, r)).toBe(true);
    expect(a.data).toEqual(saved);
    expect(a.stamps).toEqual(savedStamps);
    ra.tap(1, null, "pre");
    const closed = b.data.slice();
    Atomics.store(v.counters, RING.READ, BigInt(load(v, RING.WRITTEN)));
    ra.step();
    expect(b.data).toEqual(closed);
  });
});
