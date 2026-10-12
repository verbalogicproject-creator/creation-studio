import { afterEach, describe, expect, it, vi } from "vitest";
import { compileSong, createShared, decodeVoice, EngineCore, factoryFrames, FLAG, load, parsePsyfxSeq, playerQuantum, readVoiceRow, RenderAhead, RING, seqAt, seqFrame, Song, store, views, VOICE, VoiceCycle, voiceSubscription, wavetableData, WavetableSynth, type Program, type VoiceState } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const clock = { tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: true, start: 0.5, end: 2 } };
const data = wavetableData({ data: { osc1Table: { kind: "factory", id: "sine" }, osc2Table: { kind: "factory", id: "sine" } } });
const wtProgram = (fm = false): Program => ({ modules: {}, buffers: 1, output: 0,
  units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data }],
  params: { i: { osc1_warp: fm ? 5 : 0, osc1_warp_amt: 0.2, osc2_semi: 12, amp_sustain: 1 } } });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function wtRows(fm: boolean, watch = true) {
  const core = new EngineCore(wtProgram(fm), SR), rows: Float64Array[] = [];
  if (watch) core.tapVoices(["i"], (_, row) => rows.push(row.slice()));
  core.push([{ frame: 0, key: "i", midi: [0x90, 69, 100] }]);
  const audio = [new Float32Array(SR), new Float32Array(SR)];
  core.render(0, SR, audio);
  return { core, rows, audio };
}
const harmonics = (x: ArrayLike<number>) => {
  let total = 0;
  for (let h = 2; h <= 10; h++) {
    let re = 0, im = 0;
    for (let i = 0; i < x.length; i++) { re += x[i]! * Math.cos(2 * Math.PI * i * h / x.length); im += x[i]! * Math.sin(2 * Math.PI * i * h / x.length); }
    total += (re * re + im * im) / (x.length * x.length);
  }
  return total;
};

describe("engine voice capture", () => {
  it("resamples actual samples over a carrier period into 256 points with reused buffers", () => {
    const tap = new VoiceCycle(), buffers = new Set([tap.cycle]);
    for (let k = 0; k < 4800; k++) { tap.push(Math.sin(2 * Math.PI * k / 480), 100, SR); buffers.add(tap.cycle); }
    expect(tap.ready).toBe(true); expect(tap.cycle).toHaveLength(256); expect(buffers.size).toBe(2);
    for (let i = 0; i < 256; i++) expect(tap.cycle[i]).toBeCloseTo(Math.sin(2 * Math.PI * i / 256), 4);
    tap.reset(); expect(tap.ready).toBe(false);
  });
  it("gives a real post-FM cycle different from a raw sine, and does not change audio", () => {
    const fm = wtRows(true), plain = wtRows(false);
    const state = decodeVoice(fm.rows.at(-1)!, 0, SR, clock)!;
    expect(state.kind).toBe("wavetable");
    if (state.kind !== "wavetable") throw new Error("Wrong voice kind");
    expect(state.active).toBe(true); expect(state.note).toBe(69);
    for (const osc of state.oscillators) { expect(osc.cycle).toHaveLength(256); expect([...osc.cycle!].every(Number.isFinite)).toBe(true); expect(osc.position).toBe(0); }
    const raw = factoryFrames("sine")[0]!;
    expect(harmonics(state.oscillators[0].cycle!)).toBeGreaterThan(harmonics(raw) + 0.01);
    expect(harmonics(plain.rows.at(-1)!.subarray(VOICE.DATA, VOICE.DATA + 256))).toBeLessThan(0.001);
    expect(fm.audio).toEqual(wtRows(true, false).audio);
  });
  it("publishes at most 30 times per audio second and retains a single scratch row", () => {
    const core = new EngineCore(wtProgram(), SR), times: number[] = [], buffers = new Set<Float64Array>();
    core.tapVoices(["i"], (_, row, frame) => { times.push(frame); buffers.add(row); });
    core.render(0, SR, [new Float32Array(SR), new Float32Array(SR)]);
    expect(times.length).toBeGreaterThan(20); expect(times.length).toBeLessThanOrEqual(30); expect(buffers.size).toBe(1);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(Math.ceil(SR / 30));
  });
  it("performs no cycle capture or voice copy without subscribers, including after close", () => {
    const capture = vi.spyOn(VoiceCycle.prototype, "push"), copy = vi.spyOn(WavetableSynth.prototype, "copyVoice");
    const { core } = wtRows(true, false);
    expect(capture).not.toHaveBeenCalled(); expect(copy).not.toHaveBeenCalled();
    core.tapVoices(["i"], () => {}); core.render(SR, 3200, [new Float32Array(3200), new Float32Array(3200)]);
    expect(capture).toHaveBeenCalled(); expect(copy).toHaveBeenCalled(); capture.mockClear(); copy.mockClear();
    core.tapVoices([]); core.render(SR + 3200, 3200, [new Float32Array(3200), new Float32Array(3200)]);
    expect(capture).not.toHaveBeenCalled(); expect(copy).not.toHaveBeenCalled();
  });
  it("switches to the first remaining active voice and clears cycles at silence", () => {
    const core = new EngineCore(wtProgram(), SR), rows: Float64Array[] = [];
    core.tapVoices(["i"], (_, row) => rows.push(row.slice()));
    core.push([{ frame: 0, key: "i", midi: [0x90, 60, 100] }, { frame: 128, key: "i", midi: [0x90, 72, 100] },
      { frame: 5000, key: "i", midi: [0x80, 60, 0] }, { frame: 24000, key: "i", midi: [0xb0, 120, 0] }]);
    core.render(0, SR, [new Float32Array(SR), new Float32Array(SR)]);
    expect(rows[1]![VOICE.NOTE]).toBe(60);
    expect(rows.some((r) => r[VOICE.NOTE] === 72 && r[VOICE.READY1] === 1)).toBe(true);
    const silent = decodeVoice(rows.at(-1)!, SR, SR, clock)!;
    expect(silent.active).toBe(false); expect(silent.note).toBeUndefined();
    if (silent.kind === "wavetable") expect(silent.oscillators[0].cycle).toBeUndefined();
  });
});

describe("voice history and audible sequencer readback", () => {
  const infos = installedModules(), modules = loadModules(["psyfx", "limiter"]);
  const pattern = parsePsyfxSeq({ swing: 0.5, lanes: { pitch: Array.from({ length: 16 }, (_, i) => i), gate: Array(16).fill(1), filter: [0.2, 0.4], fx: [0.3, 0.7], prob: [0, 1] } });
  const song = Song.parse({ schemaVersion: 1, id: "voice", title: "Voice", created: "x", updated: "x", ...clock,
    channels: [{ id: "fx", name: "FX", kind: "instrument", instrument: { nodes: [{ id: "i", module: { id: "psyfx", version: "0.1.0" }, state: { params: { seq_on: 1, seq_swing: 0.5, mode: 4 }, data: { seq: pattern } } }] } }],
  });
  const setup = () => {
    const v = views(createShared(65536)), ra = new RenderAhead(v, { song, modules, infos, sampleRate: SR, chunk: 512, now: () => 0 });
    return { v, ra, row: new Float64Array(VOICE.COLS) };
  };
  it("matches seqFrame / seqAt at the audible frame, including swing, probability and loop wrap", () => {
    const { v, ra, row } = setup(); ra.voice(0, "fx/i"); ra.note("fx/i", [0x90, 60, 100]);
    Atomics.store(v.flags, FLAG.PLAYING, 1);
    const st = { fade: 0, lastPanic: 0 }, out = [new Float32Array(128), new Float32Array(128)];
    // More than two beats, crossing the loop seam while the worker stays ahead.
    for (let i = 0; i < 400; i++) {
      ra.step(); playerQuantum(v, out, 128, st);
      const at = load(v, RING.READ);
      if (!readVoiceRow(v, 0, at, row)) continue;
      const published = seqFrame(pattern, row[VOICE.FRAME]!, SR, clock, row[VOICE.SEED]!).value;
      expect(row[VOICE.STEP]).toBe(published.step); expect(row[VOICE.GATE]).toBe(published.gate);
      const expected = seqFrame(pattern, at, SR, clock, row[VOICE.SEED]!).value;
      const state = decodeVoice(row, at, SR, clock)!;
      expect(state.kind).toBe("psyfx");
      if (state.kind !== "psyfx") throw new Error("Wrong voice kind");
      expect(state.songFrame).toBe(at); expect(state.step).toBe(expected.step);
      expect(state.lanes).toEqual({ pitch: expected.pitch, filter: expected.filter, gate: expected.gate, fx: expected.fx, prob: expected.prob });
      expect(state.passed).toBe(expected.passed);
      expect(load(v, RING.WRITTEN)).toBeGreaterThan(at);
    }
    for (const frame of [8999, 9000, 47999, 48000, 48001]) {
      expect(readVoiceRow(v, 0, frame, row)).toBe(true);
      const state = decodeVoice(row, frame, SR, clock)!;
      const beat = frame === 9000 ? 0.375 : frame === 48000 ? 0.5 : undefined;
      expect(state.kind === "psyfx" && state.step).toBe(seqFrame(pattern, frame, SR, clock, row[VOICE.SEED]!).value.step);
      if (beat !== undefined) expect(state.kind === "psyfx" && state.step).toBe(seqAt(pattern, beat, 120, row[VOICE.SEED]!).step);
    }
  });
  it("keeps Psy FX audio identical and reports fractional live timing with the engine's rounding", () => {
    const program = { ...compileSong(song, infos).program, modules };
    const observed = new EngineCore(program, SR), control = new EngineCore(program, SR), rows: Float64Array[] = [];
    observed.tapVoices(["fx/i"], (_, row) => rows.push(row.slice()));
    for (const core of [observed, control]) core.push([
      { frame: 0, key: "fx/i", midi: [0x90, 60, 100] },
      { frame: 6000, key: "fx/i", param: "seq_rate", value: 1.49 },
      { frame: 6000, key: "fx/i", param: "seq_steps", value: 31.6 },
      { frame: 8000, key: "fx/i", param: "seq_on", value: 0 },
    ]);
    const a = [new Float32Array(12000), new Float32Array(12000)], b = [new Float32Array(12000), new Float32Array(12000)];
    observed.render(0, 12000, a); control.render(0, 12000, b); expect(a).toEqual(b);
    expect(rows.at(-1)![VOICE.ON]).toBe(0); expect(rows.at(-1)![VOICE.RATE]).toBe(1); expect(rows.at(-1)![VOICE.STEPS]).toBe(32);
    const state = decodeVoice(rows.at(-1)!, 11999, SR, clock)!;
    expect(state.kind === "psyfx" && state.enabled).toBe(false);
    expect(state.kind === "psyfx" && state.step).toBe(seqFrame({ ...pattern, steps: 32, rate: "1/8" }, 11999, SR, clock, rows.at(-1)![VOICE.SEED]!).value.step);
  });
  it("rejects future/old epoch rows, releases slots, reattaches after seek, and copies nothing when closed", () => {
    const { v, ra, row } = setup(); ra.step(); expect(v.voiceStamps.every((s) => s === -1n)).toBe(true);
    for (let slot = 0; slot < VOICE.SLOTS; slot++) ra.voice(slot, "fx/i");
    expect(() => ra.voice(VOICE.SLOTS, "fx/i")).toThrow(/out of range/);
    store(v, RING.READ, load(v, RING.WRITTEN)); ra.step();
    const stamp = Number(v.voiceStamps[0]); expect(stamp).toBeGreaterThanOrEqual(0);
    expect(readVoiceRow(v, 0, stamp - 1, row)).toBe(false); expect(readVoiceRow(v, 0, stamp, row)).toBe(true);
    ra.voice(0, null); expect(readVoiceRow(v, 0, load(v, RING.WRITTEN), row)).toBe(false);
    ra.voice(0, "fx/i"); ra.seek(1);
    expect(readVoiceRow(v, 1, load(v, RING.WRITTEN), row)).toBe(false);
    store(v, RING.READ, load(v, RING.WRITTEN)); ra.step();
    expect(readVoiceRow(v, 0, load(v, RING.WRITTEN), row)).toBe(true);
    expect(row[VOICE.FRAME]).toBeGreaterThanOrEqual(24000);
    for (let slot = 0; slot < VOICE.SLOTS; slot++) ra.voice(slot, null);
    const before = v.voiceRows.slice(); store(v, RING.READ, load(v, RING.WRITTEN)); ra.step();
    expect(v.voiceRows).toEqual(before); expect(v.voiceStamps.every((s) => s === -1n)).toBe(true);
  });
});

describe("the bridge subscription clock", () => {
  it("opens only with listeners, shares a slot, retries unavailable audio, and stops at last unsubscribe", () => {
    vi.useFakeTimers(); const read = vi.fn(() => undefined), stop = vi.fn(); let ready = false;
    const open = vi.fn(() => ready ? { read, stop } : undefined), source = voiceSubscription(open);
    expect(open).not.toHaveBeenCalled();
    const a = vi.fn(), b = vi.fn(), offA = source.subscribe(a), offB = source.subscribe(b);
    vi.advanceTimersByTime(34); expect(open).toHaveBeenCalledTimes(1);
    ready = true; vi.advanceTimersByTime(1000);
    expect(open).toHaveBeenCalledTimes(2); expect(read.mock.calls.length).toBeLessThanOrEqual(30);
    expect(a.mock.calls.length).toBeLessThanOrEqual(31); expect(b.mock.calls.length).toBe(a.mock.calls.length);
    offA(); expect(stop).not.toHaveBeenCalled(); offB(); offB(); expect(stop).toHaveBeenCalledTimes(1);
    const calls = read.mock.calls.length; vi.advanceTimersByTime(1000); expect(read.mock.calls.length).toBe(calls);
    source.dispose(); expect(vi.getTimerCount()).toBe(0);
  });
  it("delivers detached state at no more than 30 Hz and releases a feed on dispose", () => {
    vi.useFakeTimers();
    const state: VoiceState = { kind: "wavetable", active: false, songFrame: 0, note: undefined, oscillators: [{ position: 0, cycle: undefined }, { position: 0, cycle: undefined }] };
    const stop = vi.fn(), source = voiceSubscription(() => ({ read: () => state, stop })), listener = vi.fn();
    source.subscribe(listener); vi.advanceTimersByTime(1000);
    expect(listener.mock.calls.length).toBeGreaterThan(20); expect(listener.mock.calls.length).toBeLessThanOrEqual(30);
    expect(listener).toHaveBeenCalledWith(state); source.dispose(); expect(stop).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
});
