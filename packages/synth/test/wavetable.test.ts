import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compileSong, EngineCore, sampleAssets, Song, songEvents, type EngineEvent, type Program } from "../src/index.ts";
import { installedModules } from "../src/node/faust.ts";
import { bendPhase, WtVoice } from "../src/engine/wt.ts";
import { factoryFrames, loadWavetable, NativeWavetableFilter, WAVETABLE_PARAMS, wavetableData, WavetableSynth, WT_FACTORY_IDS, WT_MOD_SOURCES, WT_MOD_TARGETS } from "../src/engine/wavetable.ts";
import { advanceAhdsr, type Ahdsr } from "../src/engine/wtmod.ts";
import { compileLfoShape, readLfoShape } from "../src/engine/lfoshape.ts";
import { curveAt } from "../src/shape.ts";

const SR = 48000;
const data = wavetableData({ data: { osc1Table: { kind: "factory", id: "sine" }, osc2Table: { kind: "factory", id: "analog" } } });
const nodeOn = (frame = 0, note = 69, slide = false): EngineEvent => ({ frame, key: "i", midi: [0x90, note, 100], slide });
const program = (params: Record<string, number> = {}): Program => ({ modules: {}, buffers: 1, output: 0, units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data }], params: { i: { amp_sustain: 1, level: -6, ...params } } });
function render(p: Program, events: EngineEvent[], frames = SR, chunk = 128) {
  const core = new EngineCore(p, SR), out = [new Float32Array(frames), new Float32Array(frames)]; core.push(events);
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { core, out };
}
const hash = (out: Float32Array[]) => { const h = createHash("sha256"); for (const x of out) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest("hex"); };
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
function frequency(x: Float32Array, start: number, end: number) {
  // Autocorrelation, with a parabola around the largest peak in the pitch window.
  let best = 0, score = -Infinity; const scores: number[] = [];
  for (let lag = 45; lag < 140; lag++) {
    let sum = 0; for (let k = start; k < end - 140; k++) sum += x[k] * x[k + lag];
    scores[lag] = sum; if (sum > score) { score = sum; best = lag; }
  }
  const a = scores[best - 1], b = scores[best], c = scores[best + 1];
  return SR / (best + (a - c) / (2 * (a - 2 * b + c)));
}

describe("WT1 native instrument", () => {
  it("renders a held A4 at its expected pitch", () => {
    const { out, core } = render(program(), [nodeOn()]);
    expect(Math.abs(frequency(out[0], 10000, 20000) - 440)).toBeLessThan(1);
    expect(rms(out[0])).toBeGreaterThan(0.01); expect(core.stats.activeVoices).toBe(1);
  });
  it("position and bend amount / mode edits have bounded sample deltas", () => {
    const p = program({ osc1_pos: 0.7 });
    (p.units[0] as Extract<Program["units"][number], { kind: "wavetable" }>).data = wavetableData();
    const { out } = render(p, [nodeOn(0, 45), ...[["osc1_pos", 1], ["osc1_warp", 1], ["osc1_warp_amt", 0.8]].map(([param, value], i) => ({ frame: 10000 + i * 6000, key: "i", param: param as string, value: value as number }))]);
    let delta = 0; for (let i = 9000; i < out[0].length; i++) delta = Math.max(delta, Math.abs(out[0][i] - out[0][i - 1]));
    expect(delta).toBeLessThan(0.15);
  });
  it("LFO 1 moves the measured oscillator frame through matrix slot 1", () => {
    const synth = new WavetableSynth(SR, wavetableData(), { mod1_source: WT_MOD_SOURCES.indexOf("lfo1"), mod1_target: WT_MOD_TARGETS.indexOf("osc1_pos"), mod1_depth: 0.4, osc1_pos: 0.5, lfo1_rate: 2 });
    synth.noteOn(60, 100); const buf = new Float32Array(256), positions: number[] = [];
    for (let k = 0; k < 375; k++) { buf.fill(0); synth.render(buf, 0, 128, 0, 128); positions.push(synth.voiceState[0].position); }
    expect(Math.max(...positions) - Math.min(...positions)).toBeGreaterThan(0.5);
  });
  it("sample-and-hold phase shifts the cycle boundary", () => {
    const positions = [0, 0.5].map((phase) => {
      const synth = new WavetableSynth(SR, wavetableData(), { osc1_pos: 0.5, lfo1_shape: 4, lfo1_rate: 1, lfo1_phase: phase, mod1_source: 2, mod1_target: 1, mod1_depth: 0.3 });
      const buf = new Float32Array(256); synth.noteOn(60, 100);
      for (let k = 0; k < 225; k++) { buf.fill(0); synth.render(buf, 0, 128, 0, 128); }
      return synth.voiceState[0].position;
    });
    expect(Math.abs(positions[0] - positions[1])).toBeGreaterThan(0.1);
  });
  it("a held env 3 on the sub-block path ramps from the value last heard, not from the dry value", () => {
    const synth = new WavetableSynth(SR, wavetableData(), { amp_sustain: 1, osc1_pos: 0.3, env3_attack: 0.001, env3_hold: 0, env3_decay: 0.01, env3_sustain: 1, env3_sync: 0, mod1_source: WT_MOD_SOURCES.indexOf("env3"), mod1_target: WT_MOD_TARGETS.indexOf("osc1_pos"), mod1_depth: 0.4 });
    const buf = new Float32Array(2);
    synth.noteOn(60, 100);
    for (let k = 0; k < 20000; k++) synth.render(buf, 0, 1, 0, 1);
    const seen: number[] = [];
    for (let k = 0; k < 64; k++) { synth.render(buf, 0, 1, 0, 1); seen.push(synth.voiceState[0].position); }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(1e-6);
    expect(seen[0]).toBeGreaterThan(0.3 + 0.4 * 0.9 * 0 + 0.1);
  });
  it("maps old retrigger values to the new free and trigger modes bit-identically", () => {
    for (const retrigger of [0, 1]) {
      const base = { osc1_pos: .5, lfo1_shape: 2, lfo1_rate: 3, lfo1_retrigger: retrigger, mod1_source: 2, mod1_target: 1, mod1_depth: .3 };
      const old = render(program(base), [nodeOn()], 12000).out;
      const current = render(program({ ...base, lfo1_mode: retrigger ? 1 : 0, lfo1_rise: 0, lfo1_delay: 0, lfo1_smooth: 0, lfo1_loop: 0 }), [nodeOn()], 12000).out;
      expect(hash(current)).toBe(hash(old));
    }
  });
  it("compiles the painted shape into a 1024-entry table which tracks curveAt", () => {
    const points = [{ beat: 0, value: .2, curve: "linear" as const, tension: 0 }, { beat: .32, value: .9, curve: "equal-power" as const, tension: .4 }, { beat: .78, value: .1, curve: "hold" as const, tension: 0 }];
    const table = compileLfoShape({ points });
    expect(table).toHaveLength(1024);
    for (let i = 0; i < 64; i++) expect(readLfoShape(table, i / 64)).toBeCloseTo(curveAt(points, i / 64, 1, true) * 2 - 1, 2);
  });
  it("routes LFO 3 after delay, reaches its rise, and holds a one-shot", () => {
    const params = { osc1_pos: .5, lfo3_shape: 2, lfo3_rate: 100, lfo3_mode: 2, lfo3_delay: 2 / SR, lfo3_rise: 3 / SR, mod1_source: WT_MOD_SOURCES.indexOf("lfo3"), mod1_target: WT_MOD_TARGETS.indexOf("osc1_pos"), mod1_depth: .3 };
    const synth = new WavetableSynth(SR, wavetableData(), params), frame = new Float32Array(2); synth.noteOn(60, 100);
    synth.render(frame, 0, 1, 0, 1); expect(synth.voiceState[0]!.position).toBeCloseTo(.5, 8);
    synth.render(frame, 0, 1, 0, 1); expect(synth.voiceState[0]!.position).toBeCloseTo(.5, 8);
    for (let i = 0; i < 64; i++) synth.render(frame, 0, 1, 0, 1);
    expect(synth.voiceState[0]!.position).not.toBeCloseTo(.5, 4);
    for (let i = 0; i < 8000; i++) synth.render(frame, 0, 1, 0, 1); // the cycle ends, then the oscillator position slew settles
    const held = synth.voiceState[0]!.position;
    for (let i = 0; i < 600; i++) synth.render(frame, 0, 1, 0, 1);
    expect(synth.voiceState[0]!.position).toBeCloseTo(held, 5);
  });
  it("routes LFO 4 to the matrix source rather than velocity or key", () => {
    const synth = new WavetableSynth(SR, wavetableData(), { osc1_pos: .5, lfo4_shape: 2, lfo4_rate: 30, lfo4_mode: 1, mod1_source: WT_MOD_SOURCES.indexOf("lfo4"), mod1_target: WT_MOD_TARGETS.indexOf("osc1_pos"), mod1_depth: .3 });
    const frame = new Float32Array(2); synth.noteOn(60, 100);
    for (let i = 0; i < 512; i++) synth.render(frame, 0, 1, 0, 1);
    expect(synth.voiceState[0]!.position).not.toBeCloseTo(.5, 4);
  });
  it("leaves legacy mode when the new mode control changes live", () => {
    const synth = new WavetableSynth(SR, wavetableData(), { osc1_pos: .5, lfo1_shape: 2, lfo1_rate: 40, lfo1_retrigger: 0, mod1_source: WT_MOD_SOURCES.indexOf("lfo1"), mod1_target: WT_MOD_TARGETS.indexOf("osc1_pos"), mod1_depth: .3 });
    const frame = new Float32Array(2); synth.noteOn(60, 100);
    for (let i = 0; i < 64; i++) synth.render(frame, 0, 1, 0, 1);
    synth.setParam("lfo1_mode", 2);
    for (let i = 0; i < 8000; i++) synth.render(frame, 0, 1, 0, 1); // the cycle ends, then the oscillator position slew settles
    const held = synth.voiceState[0]!.position;
    for (let i = 0; i < 600; i++) synth.render(frame, 0, 1, 0, 1);
    expect(synth.voiceState[0]!.position).toBeCloseTo(held, 5);
  });
  it("mono legato keeps the envelope and glides, then returns to the held note", () => {
    const synth = new WavetableSynth(SR, data, { mono: 1, legato: 1, glide: 0.2, amp_attack: 0.1, amp_sustain: 1 });
    const buf = new Float32Array(2048);
    const advance = (n: number) => { for (let i = 0; i < n; i += 1024) synth.render(buf, 0, 1024, 0, Math.min(1024, n - i)); };
    synth.noteOn(60, 100); advance(20000); const amp = synth.voiceState[0].amp;
    synth.noteOn(72, 100); advance(512);
    expect(synth.activeVoices).toBe(1); expect(synth.voiceState[0].amp).toBeGreaterThanOrEqual(amp);
    expect(synth.voiceState[0].pitch).toBeGreaterThan(60); expect(synth.voiceState[0].pitch).toBeLessThan(72);
    expect(synth.voiceState[0].frequency).toBeCloseTo(440 * 2 ** ((synth.voiceState[0].pitch - 69) / 12), 3);
    advance(40000); expect(synth.voiceState[0].pitch).toBeCloseTo(72, 2);
    synth.noteOff(72); expect(synth.voiceState[0].note).toBe(60);
    synth.noteOff(60); advance(20000); expect(synth.activeVoices).toBe(0);
  });
  it("unison is stereo and reproducible", () => {
    const p = program({ osc1_unison: 4, osc1_spread: 1 });
    const a = render(p, [nodeOn()]).out, b = render(p, [nodeOn()]).out;
    expect(hash(a)).toBe(hash(b)); expect(hash([a[0]])).not.toBe(hash([a[1]]));
    expect(rms(a[0])).toBeGreaterThan(0.01); expect(rms(a[1])).toBeGreaterThan(0.01);
  });
  it("retires unison copies after their gain glide without a jump", () => {
    const table = loadWavetable({ kind: "factory", id: "sine" }, SR);
    const voice = new WtVoice(table, { frequency: 220, unison: 8, smoothing: 0.005 });
    const l = new Float32Array(8192), r = new Float32Array(8192);
    voice.render(1024, l, r);
    voice.setUnison(1, 12, 0.7);
    expect(voice.unisonVoices).toBe(8); // The old copies finish their fade first.
    voice.render(l.length - 1024, l, r, 1024);
    expect(voice.unisonVoices).toBe(1);
    expect(Math.abs(l[1024] - l[1023])).toBeLessThan(0.1);
    expect(l.every(Number.isFinite)).toBe(true);
    expect(Array.from(l.subarray(-128))).toEqual(Array.from(r.subarray(-128)));
  });
  it("synced LFOs consume host BPM parameter events", () => {
    const p = program({ osc1_pos: 0.5, lfo1_sync: 1, lfo1_beats: 1, bpm: 60, mod1_source: 2, mod1_target: 1, mod1_depth: 0.4 });
    (p.units[0] as Extract<Program["units"][number], { kind: "wavetable" }>).data = wavetableData();
    const slow = render(p, [nodeOn()], SR / 4).out;
    const fast = render(p, [nodeOn(), { frame: 0, key: "i", param: "bpm", value: 120 }], SR / 4);
    expect(fast.core.readParam("i", "bpm")).toBe(120);
    expect(hash(slow)).not.toBe(hash(fast.out));
    expect(hash(fast.out)).toBe(hash(render(p, [nodeOn(), { frame: 0, key: "i", param: "bpm", value: 120 }], SR / 4, 511).out));
  });
  it("glides every continuous control and exposes macros to engine parameter events / MIDI CC1", () => {
    const synth = new WavetableSynth(SR, data);
    synth.setParam("macro1", 1); expect(synth.param("macro1")).toBe(1);
    synth.noteOn(60, 100); const buf = new Float32Array(256);
    for (const [name, s] of Object.entries(WAVETABLE_PARAMS)) if (!s.step && !s.hidden) {
      const before = synth.currentParam(name)!;
      const target = before === s.max ? s.min : s.max;
      synth.setParam(name, target);
      expect(synth.currentParam(name), name).toBe(before);
      synth.render(buf, 0, 128, 0, 1);
      const now = synth.currentParam(name)!;
      expect(Math.abs(now - before), name).toBeGreaterThan(0);
      expect(Math.abs(now - before), name).toBeLessThan(Math.abs(target - before));
    }
    for (let i = 0; i < 200; i++) { buf.fill(0); synth.render(buf, 0, 128, 0, 128); expect(buf.every(Number.isFinite)).toBe(true); }
    const { core } = render(program(), [nodeOn(), { frame: 100, key: "i", midi: [0xb0, 1, 127] }, { frame: 200, key: "i", param: "macro1", value: 0.8 }], 1000);
    expect(core.readParam("i", "mod_wheel")).toBe(1); expect(core.readParam("i", "macro1")).toBe(0.8);
  });
  it("voice steals fade; sustain releases and panic cuts", () => {
    const synth = new WavetableSynth(SR, data, { voices: 2, amp_release: 0.02 });
    synth.noteOn(60, 100); synth.noteOn(64, 100); synth.noteOn(67, 100);
    const buf = new Float32Array(4096); synth.render(buf, 0, 2048, 0, 1000);
    expect(synth.activeVoices).toBe(2);
    synth.setParam("mono", 1); synth.render(buf, 0, 2048, 0, 1000); expect(synth.activeVoices).toBe(1);
    synth.panic(false); synth.render(buf, 0, 2048, 0, 2048); expect(synth.activeVoices).toBe(0);
    synth.noteOn(60, 100); synth.panic(true); expect(synth.activeVoices).toBe(0);
  });
  it.each([0, 1, 2, 3, 4])("filter mode %i stays finite and bounded at extreme resonance / drive", (mode) => {
    const filter = new NativeWavetableFilter(SR); filter.configure(18000, 1, 1, mode);
    for (let i = 0; i < 10000; i++) {
      const x = i === 0 ? 1 : Math.sin(i * 0.3);
      for (const c of [0, 1] as const) { const y = filter.process(x, c); expect(Number.isFinite(y)).toBe(true); expect(Math.abs(y)).toBeLessThan(20); }
    }
  });
  it.each([-1, 1])("eight matrix slots saturate a log destination at depth %i without NaN", (depth) => {
    const params: Record<string, number> = { macro4: 1 };
    for (let slot = 1; slot <= 8; slot++) Object.assign(params, { [`mod${slot}_source`]: 10, [`mod${slot}_target`]: WT_MOD_TARGETS.indexOf("amp_attack"), [`mod${slot}_depth`]: depth });
    const synth = new WavetableSynth(SR, data, params), buf = new Float32Array(256);
    synth.noteOn(69, 100);
    for (let k = 0; k < 100; k++) { buf.fill(0); synth.render(buf, 0, 128, 0, 128); expect(buf.every(Number.isFinite)).toBe(true); }
    expect(Number.isFinite(synth.voiceState[0].amp)).toBe(true);
  });
  it("keeps default W1 controls sample-identical and makes neutral Filter 2 serial equal single", () => {
    const old = render(program(), [nodeOn()], 4096).out;
    const defaults = render(program({ env3_attack: 0.005, env3_hold: 0, env3_decay: .3, env3_sustain: .5, env3_release: .15, env3_curve_a: 0, env3_curve_d: 0, env3_curve_r: 0, env3_sync: 0, env4_attack: 0.005, env4_hold: 0, env4_decay: .3, env4_sustain: .5, env4_release: .15, env4_curve_a: 0, env4_curve_d: 0, env4_curve_r: 0, env4_sync: 0, filter2_mode: 0, filter2_cutoff: 18000, filter2_resonance: .1, filter2_drive: 0, filter2_keytrack: 0, filter_routing: 0, osc1_filter: 1, osc2_filter: 1, sub_filter: 1, noise_filter: 1 }), [nodeOn()], 4096).out;
    const serial = render(program({ filter_routing: 1, filter2_mode: 0 }), [nodeOn()], 4096).out;
    expect(hash(defaults)).toBe(hash(old)); expect(hash(serial)).toBe(hash(old));
  });
  it("times curve-zero AHDSR segments to the requested sample and releases continuously", () => {
    const e: Ahdsr = { value: 0, stage: 0, elapsed: 0, releaseStart: 0 };
    for (let i = 0; i < 47; i++) advanceAhdsr(e, true, .001, .001, .001, .4, .001, 0, 0, 0, SR);
    expect(e.value).toBeLessThan(1);
    advanceAhdsr(e, true, .001, .001, .001, .4, .001, 0, 0, 0, SR); expect(e.value).toBe(1);
    const before = e.value; advanceAhdsr(e, false, .001, .001, .001, .4, .001, 0, 0, 0, SR);
    expect(e.value).toBeLessThan(before); expect(e.value).toBeGreaterThan(0);
    for (let i = 0; i < 47; i++) advanceAhdsr(e, false, .001, .001, .001, .4, .001, 0, 0, 0, SR);
    expect(e.value).toBe(0);
  });
  it("factory mips are shared, all generators are finite", () => {
    const a = loadWavetable({ kind: "factory", id: "analog" }, SR);
    expect(loadWavetable({ kind: "factory", id: "analog" }, SR)).toBe(a);
    for (const id of WT_FACTORY_IDS) for (const frame of factoryFrames(id)) { expect(frame).toHaveLength(2048); expect(frame.every(Number.isFinite)).toBe(true); }
  });
  it("the bend LUT preserves the power shape across both signs", () => {
    let error = 0;
    for (let a = -1; a <= 1; a += 0.019) for (let i = 0; i < 1000; i++) {
      const phase = (i / 1000) ** 4; error = Math.max(error, Math.abs(bendPhase(phase, a) - phase ** (2 ** (2 * a))));
    }
    expect(error).toBeLessThan(0.00002);
  });
});

function song(params: Record<string, number> = {}) {
  return Song.parse({ schemaVersion: 1, id: "wt1", title: "WT1 four bars", created: "x", updated: "x", seed: 7,
    tempo: [{ beat: 0, bpm: 145 }], channels: [{ id: "wt", name: "Wavetable", kind: "instrument", volDb: -6,
      instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.1.0" }, state: { params: { osc1_unison: 4, osc1_warp: 1, osc1_warp_amt: 0.5, mod1_source: 2, mod1_target: 1, mod1_depth: 0.3, ...params }, data: wavetableData() } }] } }],
    patterns: [{ id: "line", name: "Line", kind: "midi", lengthBeats: 4, notes: { wt: [60, 64, 67, 72].map((pitch, i) => ({ id: `n${i}`, pitch, start: i, duration: 0.8, velocity: 0.8, slide: false })) } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "line", start: 0, length: 16 }] }] });
}
describe("WT1 compiler / registry", () => {
  it("registers as native and renders a four-bar song identically across arbitrary chunks", () => {
    const s = song(), c = compileSong(s, installedModules());
    expect(installedModules().get("wavetable")?.native).toBe("wavetable");
    expect(c.program.units.find((u) => u.kind === "wavetable")).toMatchObject({ key: "wt/inst", data: wavetableData() });
    const events = songEvents(s, c, 0, 16, SR), frames = Math.ceil(16 * 60 / 145 * SR) + SR / 2;
    const outputs = [64, 128, 511].map((chunk) => render({ ...c.program, modules: {} }, events, frames, chunk).out);
    expect(new Set(outputs.map(hash)).size).toBe(1); expect(rms(outputs[0][0])).toBeGreaterThan(0.001);
  });
  it("collects asset table ids without silently treating them as factory tables", () => {
    const s = song(); s.channels[0].instrument!.nodes[0].state.data.osc1Table = { kind: "asset", id: "table-a" };
    expect(sampleAssets(s)).toEqual(["table-a"]);
    const c = compileSong(s, installedModules()); expect(() => new EngineCore({ ...c.program, modules: {} }, SR)).not.toThrow(); // a missing table plays silence (WT2)
  });
  it("ships exactly the instrument parameters in its descriptor", () => {
    const d = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/wavetable/descriptor.json"), "utf8"));
    expect(d.parameters.map((p: { address: string }) => p.address)).toEqual(Object.keys(WAVETABLE_PARAMS));
    expect(d).toMatchObject({ native: "wavetable", version: "0.3.0", isInstrument: true });
  });
});
