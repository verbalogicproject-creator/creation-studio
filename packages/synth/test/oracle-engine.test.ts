import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineCore, type EngineEvent, type Program } from "../src/engine/core.ts";
import { type OraclePlan, type OracleOperation, type OracleState } from "../src/engine/oracle.ts";
import { Oracle } from "../src/schema/oracle.ts";
import { Song } from "../src/schema/song.ts";
import { AudioPlayer } from "../src/engine/audioplayer.ts";
import { compileSong, sampleAssets, structureKey } from "../src/engine/compile.ts";
import { moduleInfo, loadModules } from "../src/node/faust.ts";
import { RenderAhead } from "../src/host/render-ahead.ts";
import { createShared, views, FLAG, load, store, RING } from "../src/host/ring.ts";
import { Stretcher, takeStretcher, giveStretcher, STRETCH_POOL_MAX } from "../src/engine/stretch.ts";

const sr = 48000, key = "orc/inst";
const oracleModules = () => new Map(["oracle", "limiter"].map((type) => [type, moduleInfo(type)]));
const asset = (id: string) => ({ id, provider: "test" });
const samples = () => ({ a: { rate: sr, channels: [Float32Array.from({ length: sr }, (_, i) => 0.1 + i / sr * 0.2)] },
  b: { rate: sr, channels: [new Float32Array(sr).fill(0.2)] }, stem: { rate: sr, channels: [Float32Array.from({ length: sr }, (_, i) => 0.05 + i / sr * 0.1)] } });
const plan = (): OraclePlan => ({ grid: Oracle.parse({ id: "orc", rows: [{ id: "r1", name: "One" }, { id: "r2", name: "Two" }], keys: { cell: "c1" },
  cells: [{ id: "c1", row: "r1", col: 0, status: "ready", asset: asset("a"), root: 60, stems: Object.fromEntries(["drums", "bass", "other", "vocals", "nodrums"].map((s) => [s, asset("stem")])) },
    { id: "c2", row: "r2", col: 0, status: "ready", asset: asset("b") }, { id: "c3", row: "r1", col: 1, status: "ready", asset: asset("b") }] }),
  tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: false, start: 0, end: 4 } });
const program = (p = plan()): Program => ({ modules: {}, buffers: 1, output: 0, units: [{ kind: "oracle", key, type: "oracle", out: 0 }], oraclePlans: { [key]: p }, samples: samples() });
const command = (frame: number, operation: OracleOperation, requestedFrame = frame): EngineEvent => ({ frame, key, oracle: { operation, requestedFrame } });
function render(core: EngineCore, first: number, n: number, chunk = 128) {
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let at = 0; at < n; at += chunk) core.render(first + at, Math.min(chunk, n - at), out, at);
  return out[0]!;
}
const song = (p = plan()) => Song.parse({ schemaVersion: 2, id: "o", title: "Oracle", created: "x", updated: "x", tempo: p.tempo,
  channels: [{ id: "orc", name: "Oracle", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "oracle", version: "0.1.0" } }] } }], oracle: [p.grid] });
afterEach(() => vi.restoreAllMocks());

describe("Oracle playback", () => {
  it("the first non-silent sample is exactly the launch boundary, independent of chunking", () => {
    const a = new EngineCore(program(), sr), b = new EngineCore(program(), sr);
    a.push([command(300, { kind: "launch", cell: "c1" })]); b.push([command(300, { kind: "launch", cell: "c1" })]);
    const out = render(a, 0, 1000), other = render(b, 0, 1000, 173);
    expect(out.findIndex((v) => v !== 0)).toBe(300); expect(other).toEqual(out); expect(out.every(Number.isFinite)).toBe(true);
    a.releaseAudio(); b.releaseAudio();
  });
  it("a late press reads the original phase, with the player's existing entry fade", () => {
    const c = new EngineCore(program(), sr); c.push([command(12000, { kind: "launch", cell: "c1" }, 0)]);
    const out = render(c, 12000, 1000);
    expect(out[500]).toBeCloseTo(samples().a.channels[0]![12500]!, 6); c.releaseAudio();
  });
  it("a scene launches one cell per row; replacing a row and stopping it leave the other row", () => {
    const c = new EngineCore(program(), sr), states: OracleState[] = []; c.observeOracle((s) => states.push(s));
    c.push([command(100, { kind: "scene", col: 0 }), command(1000, { kind: "launch", cell: "c3" }), command(2000, { kind: "stop", row: "r1" })]);
    const out = render(c, 0, 3000);
    expect(states.map((s) => s.playing.map((v) => v.cell))).toEqual([["c1", "c2"], ["c3", "c2"], ["c2"]]);
    expect(out[2500]).toBeCloseTo(0.2, 6);
    c.push([command(3000, { kind: "stop" })]); expect(render(c, 3000, 1000).slice(300).every((v) => v === 0)).toBe(true); c.releaseAudio();
  });
  it("the stem switch retains source phase and the launch rate", () => {
    const c = new EngineCore(program(), sr), states: OracleState[] = []; c.observeOracle((s) => states.push(s));
    c.push([command(0, { kind: "launch", cell: "c1" }), command(12000, { kind: "view", cell: "c1", view: "drums" })]);
    const out = render(c, 0, 14000);
    expect(out[13000]).toBeCloseTo(samples().stem.channels[0]![13000]!, 6);
    expect(states[1]!.playing[0]).toMatchObject({ asset: "stem", startFrame: 0, fromFrame: 12000, view: "drums", rate: 1 }); c.releaseAudio();
  });
  it("the single player looks up assets lazily, without a rebuild", () => {
    const p = program(); p.samples = {};
    const c = new EngineCore(p, sr); Object.assign(p.samples, samples());
    c.push([command(0, { kind: "launch", cell: "c1" })]); expect(render(c, 0, 512)[300]).toBeGreaterThan(0); c.releaseAudio();
  });
  it("one-shots finish and clear the lights; missing/unready launches leave existing playback alone", () => {
    const p = plan(); p.grid.cells[0]!.oneShot = true; p.grid.cells[0]!.srcOut = 0.01;
    const c = new EngineCore(program(p), sr), states: OracleState[] = []; c.observeOracle((s) => states.push(s));
    c.push([command(0, { kind: "launch", cell: "c1" }), command(100, { kind: "launch", cell: "absent" })]);
    const out = render(c, 0, 1000); expect(out.slice(480).every((v) => v === 0)).toBe(true);
    expect(states.at(-1)).toMatchObject({ kind: "ended", playing: [] }); c.releaseAudio();
  });
  it("gain uses the final descriptor's dB units", () => {
    const c = new EngineCore(program(), sr); c.push([command(0, { kind: "launch", cell: "c2" }), { frame: 100, key, param: "gain", value: -6 }]);
    expect(render(c, 0, 1000)[500]).toBeCloseTo(0.2 * 10 ** (-6 / 20), 6); c.releaseAudio();
  });
  it("Oracle performs no live operations offline", () => {
    const c = new EngineCore(program(), sr, { offline: true }); c.push([command(0, { kind: "scene", col: 0 }), command(100, { kind: "key", note: 72 })]);
    expect(render(c, 0, 2000).every((v) => v === 0)).toBe(true); expect(c.stats.activeVoices).toBe(0); c.releaseAudio();
  });
  it("recorded ordinary audio still plays offline beside a silent Oracle", () => {
    const p = program(); p.units.push({ kind: "audio", key: "take/audio", out: 0, stretch: "rate" });
    const c = new EngineCore(p, sr, { offline: true });
    c.push([command(0, { kind: "scene", col: 0 }), { frame: 0, key: "take/audio", audio: { id: "take", asset: "b", startFrame: 0, endFrame: 1000, src0: 0, rate: 1, srcIn: 0, loop: false, fadeIn: false, fadeOut: false } }]);
    expect(render(c, 0, 1000)[500]).toBeCloseTo(0.2, 6); c.releaseAudio();
  });
  it("real Signalsmith keys transpose an octave while preserving the tempo rate", () => {
    const p = program();
    p.samples!.a = { rate: sr, channels: [Float32Array.from({ length: sr }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 220 * i / sr))] };
    const c = new EngineCore(p, sr);
    c.push([command(0, { kind: "key", note: 72 })]);
    const out = render(c, 0, sr / 2), crossings: number[] = [];
    for (let i = 8001; i < 22000; i++) if (out[i - 1]! < 0 && out[i]! >= 0) crossings.push(i - out[i]! / (out[i]! - out[i - 1]!));
    const hz = (crossings.length - 1) * sr / (crossings.at(-1)! - crossings[0]!);
    expect(hz).toBeGreaterThan(435); expect(hz).toBeLessThan(445); expect(c.stretchFallbacks).toEqual([]);
    expect(out.every(Number.isFinite)).toBe(true); c.releaseAudio();
  });
  it("tempo matching is fixed when a region launches; later plan values keep its phase", () => {
    const p = plan(); p.grid.cells[0]!.recipe = { engine: "own", task: "import", prompt: "", knobs: {}, bars: 1, bpm: 60 };
    const c = new EngineCore(program(p), sr);
    c.push([command(0, { kind: "launch", cell: "c1" })]); render(c, 0, 1000);
    c.updateOracle(key, { ...p, tempo: [{ beat: 0, bpm: 180 }] });
    expect(render(c, 1000, 1000)[500]).toBeCloseTo(samples().a.channels[0]![3000]!, 6); c.releaseAudio();
  });
  it("keys use pitch-keeping stretch, clamp to ±24, and release on note-off", () => {
    const starts: number[] = [];
    vi.spyOn(Stretcher, "create").mockImplementation((sampleRate) => ({ sampleRate, latencyFrames: 128,
      start: (_l: unknown, _r: unknown, _t: unknown, _p: unknown, rate: number, semitones: number) => { expect(rate).toBe(1); starts.push(semitones); },
      block: () => [new Float32Array(128).fill(0.1), new Float32Array(128).fill(0.1)] } as unknown as Stretcher));
    // A private test rate avoids borrowing instances warmed by other tests.
    const rate = 47999, c = new EngineCore(program(), rate);
    c.push([command(0, { kind: "key", note: 72 }), command(500, { kind: "key", note: 127 }), command(1000, { kind: "key", note: 0 }), command(1500, { kind: "key", note: 0, on: false })]);
    const out = render(c, 0, 3000);
    expect(starts).toEqual([12, 24, -24]); expect(out.every(Number.isFinite)).toBe(true); expect(out.slice(2000).every((v) => v === 0)).toBe(true); c.releaseAudio();
  });
  it("keys report the existing live pool fallback and return leases on teardown", () => {
    vi.spyOn(Stretcher, "create").mockImplementation((sampleRate) => ({ sampleRate, latencyFrames: 128, start: () => {},
      block: () => [new Float32Array(128), new Float32Array(128)] } as unknown as Stretcher));
    const leases = Array.from({ length: STRETCH_POOL_MAX }, () => takeStretcher(47998)!);
    try {
      const c = new EngineCore(program(), 47998); c.push([command(0, { kind: "key", note: 72 })]); render(c, 0, 1000);
      expect(c.stretchFallbacks).toMatchObject([{ reason: "capacity" }]); c.releaseAudio(); expect(c.stretchFallbacks).toEqual([]);
    } finally { for (const s of leases) giveStretcher(s); }
  });
  it("stop uses the existing cut and preserves other player voices", () => {
    const a = new AudioPlayer(samples(), sr);
    const p = { id: "a", asset: "b", startFrame: 0, endFrame: Infinity, src0: 0, rate: 1, srcIn: 0, loop: true, fadeIn: false, fadeOut: false };
    a.play(p, 0); a.play({ ...p, id: "b" }, 0); a.stop("a", 100); a.stop("absent", 0);
    const out = new Float32Array(2000); a.render(out, 0, 1000, 0, 1000, 0);
    expect(out[50]).toBeCloseTo(0.4, 6); expect(out[500]).toBeCloseTo(0.2, 6); expect(a.activeVoices).toBe(1); a.panic();
  });
});

describe("Oracle value plans and render-ahead", () => {
  it("cells, stems and quantize do not change structureKey", () => {
    const s = song(), infos = oracleModules(), before = compileSong(s, infos);
    s.oracle[0]!.cells = []; s.oracle[0]!.quantize = "4bars";
    expect(structureKey(compileSong(s, infos))).toBe(structureKey(before));
    expect(before.program.units.find((u) => u.kind === "oracle")).toEqual({ kind: "oracle", key, type: "oracle", out: expect.any(Number) });
    expect(sampleAssets(song()).sort()).toEqual(["a", "b", "stem"]);
  });
  it("cell and decoded asset arrival request neither rebuild nor seek, and monitoring uses 20 ms", () => {
    const s = song(), infos = oracleModules(), compiled = compileSong(s, infos), v = views(createShared(8192));
    const ra = new RenderAhead(v, { song: s, infos, modules: loadModules(compiled.types), sampleRate: sr });
    ra.monitor("orc"); expect(Atomics.load(v.flags, FLAG.FLOOR_FRAMES)).toBe(960);
    const epoch = Atomics.load(v.flags, FLAG.EPOCH); ra.step(); const written = load(v, RING.WRITTEN);
    s.oracle[0]!.cells.push({ ...s.oracle[0]!.cells[0]!, id: "new", col: 3 });
    expect(ra.setSong(s)).toEqual({ rebuild: false, restarted: false }); expect(ra.keys.missingSamples).toEqual(["a", "b", "stem"]);
    expect(ra.addSamples(samples(), 0)).toBe(false); ra.step();
    expect(Atomics.load(v.flags, FLAG.EPOCH)).toBe(epoch); expect(load(v, RING.WRITTEN)).toBe(written); expect(ra.keys.missingSamples).toEqual([]);
  });
  it("host messages use the audible boundary and post actual late entry and phase for the recorder", () => {
    const p = plan(); p.grid.quantize = "immediate";
    const s = song(p), infos = oracleModules(), c = compileSong(s, infos), v = views(createShared(8192)), states: OracleState[] = [];
    const ra = new RenderAhead(v, { song: s, infos, modules: loadModules(c.types), sampleRate: sr, samples: samples(), onOracleState: (s) => states.push(s) });
    ra.monitor("orc"); ra.step();
    ra.oracle({ oracle: "orc", kind: "launch", cell: "c1" });
    store(v, RING.READ, 512); ra.step();
    expect(states).toHaveLength(1); expect(states[0]).toMatchObject({ oracle: "orc", kind: "launch", requestedFrame: 0 });
    expect(states[0]!.frame).toBeGreaterThan(0); expect(states[0]!.playing[0]).toMatchObject({ startFrame: 0, fromFrame: states[0]!.frame, cell: "c1" });
    ra.seek(0);
    expect(states.at(-1)).toMatchObject({ kind: "reset", frame: 0, playing: [] });
  });
});
