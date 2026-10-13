import fs from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { compileSong, EngineCore, Song, songEvents, type EngineEvent, type Program } from "../src/index.ts";
import { installedModules } from "../src/node/faust.ts";
import { WAVETABLE_PARAMS, WavetableSynth, wavetableData, WT_MOD_SOURCES, WT_MOD_TARGETS } from "../src/engine/wavetable.ts";
import { matrixValue } from "../src/engine/wtmod.ts";

const SR = 48000;
const target = (name: string) => WT_MOD_TARGETS.indexOf(name);
const source = (name: typeof WT_MOD_SOURCES[number]) => WT_MOD_SOURCES.indexOf(name);
const legacy = JSON.parse(fs.readFileSync(new URL("./fixtures/wavetable-w3-legacy.json", import.meta.url), "utf8")) as { source: string; params: Record<string, number>; sha256: string }[];
const hash = (out: Float32Array) => createHash("sha256").update(Buffer.from(out.buffer)).digest("hex");
const advance = (synth: WavetableSynth, frames = 24000) => { const out = new Float32Array(frames * 2); synth.render(out, 0, frames, 0, frames); return out; };
const program = (params: Record<string, number>): Program => ({ modules: {}, buffers: 1, output: 0, units: [{ kind: "wavetable", key: "i", type: "wavetable", out: 0, data: wavetableData() }], params: { i: params } });

describe("W3 matrix contracts", () => {
  it.each(legacy)("curve 0 / bipolar 1 is bit-identical to the saved W2 build for $source", (fixture) => {
    const synth = new WavetableSynth(SR, wavetableData(), { ...fixture.params, mod1_curve: 0, mod1_bipolar: 1 });
    synth.noteOn(64, 87);
    expect(hash(advance(synth, 12000))).toBe(fixture.sha256);
  });
  it("appends sources, targets and parameters without moving W2 IDs", () => {
    expect(WT_MOD_SOURCES.slice(0, 15)).toEqual(["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4", "env3", "env4", "lfo3", "lfo4"]);
    expect(WT_MOD_TARGETS[25]).toBe("filter_cutoff"); expect(WT_MOD_TARGETS[52]).toBe("filter2_cutoff");
    const keys = Object.keys(WAVETABLE_PARAMS);
    expect(keys[66]).toBe("bpm"); expect(keys[90]).toBe("mod8_depth");
    expect(keys.indexOf("macro5")).toBeGreaterThan(keys.indexOf("lfo4_loop"));
    for (let i = 1; i <= 16; i++) for (const field of ["source", "target", "depth", "curve", "bipolar", "aux_source", "aux_depth", "bypass"]) expect(WAVETABLE_PARAMS[`mod${i}_${field}`]).toBeDefined();
  });
  it("zero curve preserves the operand exactly; polarity maps only signed sources; curves preserve sign and endpoints", () => {
    for (const x of [-1, -.72, -.1, 0, .2, .9, 1]) {
      expect(matrixValue(x, 0, true, true)).toBe(x);
      expect(matrixValue(x, 0, false, true)).toBe((x + 1) / 2);
      for (const curve of [-1, -.6, .6, 1]) expect(matrixValue(-Math.abs(x), curve, true, true)).toBeCloseTo(-matrixValue(Math.abs(x), curve, true, true), 15);
    }
    expect(matrixValue(.3, 0, true, false)).toBe(.3);
    expect(matrixValue(.3, .6, true, false)).toBeLessThan(.3);
    expect(matrixValue(.3, -.6, true, false)).toBeGreaterThan(.3);
  });
  it("aux value times aux amount scales the route; aux Off preserves it regardless of aux amount", () => {
    const results = [0, .25, 1].map((aux) => {
      const s = new WavetableSynth(SR, wavetableData(), { osc1_pan: 0, macro8: .8, macro5: aux, mod16_source: source("macro8"), mod16_target: target("osc1_pan"), mod16_depth: .3, mod16_aux_source: source("macro5"), mod16_aux_depth: .5 });
      s.noteOn(60, 100); advance(s); return s.appliedParam("osc1_pan")!;
    });
    expect(results[0]).toBe(0); expect(results[1]).toBeCloseTo(.8 * .3 * .25 * .5 * 2, 5); expect(results[2]).toBeCloseTo(.8 * .3 * .5 * 2, 5);
    const s = new WavetableSynth(SR, wavetableData(), { macro8: 1, mod16_source: source("macro8"), mod16_target: target("osc1_pan"), mod16_depth: .2, mod16_aux_depth: 0 });
    s.noteOn(60, 100); advance(s); expect(s.appliedParam("osc1_pan")).toBeCloseTo(.4, 5);
  });
  it("reads voice-0 sources, new performance ports and seeded random, and a bypass removes the route", () => {
    const s = new WavetableSynth(SR, wavetableData(), { aftertouch: .7, pitch_bend: -.4, macro8: .6, mod9_source: source("aftertouch"), mod9_target: target("osc1_pan"), mod9_depth: .2 });
    s.noteOn(60, 63); advance(s);
    expect(s.appliedParam("mod_value_velocity")).toBe(63 / 127);
    expect(s.appliedParam("mod_value_aftertouch")).toBe(.7); expect(s.appliedParam("mod_value_pitch_bend")).toBe(-.4);
    expect(s.appliedParam("mod_value_macro8")).toBe(.6); expect(s.appliedParam("mod_value_random")).toBeGreaterThan(0);
    const random = s.appliedParam("mod_value_random"); advance(s); expect(s.appliedParam("mod_value_random")).toBe(random);
    expect(s.appliedParam("osc1_pan")).toBeCloseTo(.28, 5);
    s.setParam("mod9_bypass", 1); advance(s); expect(s.appliedParam("osc1_pan")).toBeCloseTo(0, 5);
    s.panic(true); expect(s.appliedParam("mod_value_velocity")).toBe(0);
  });
  it("an aux-only LFO / envelope is advanced even if it is not a primary source", () => {
    for (const aux of ["lfo4", "env4"] as const) {
      const s = new WavetableSynth(SR, wavetableData(), { macro1: 1, env4_sustain: 1, mod1_source: 7, mod1_target: target("osc1_pan"), mod1_depth: .2, mod1_aux_source: source(aux), mod1_aux_depth: 1 });
      s.noteOn(60, 100); advance(s, 12000);
      expect(Math.abs(s.appliedParam(`mod_value_${aux}`)!)).toBeGreaterThan(.01);
      expect(Math.abs(s.appliedParam("osc1_pan")!)).toBeGreaterThan(.01);
    }
  });
  it("source read-back cannot change audio or the state of a route enabled later", () => {
    const params = { osc1_pos: .5, amp_sustain: 1, lfo3_mode: 1, env3_sustain: 1 };
    const observed = new WavetableSynth(SR, wavetableData(), params), dry = new WavetableSynth(SR, wavetableData(), params);
    observed.watchVoice(true); observed.noteOn(60, 100); dry.noteOn(60, 100);
    expect(advance(observed, 8000)).toEqual(advance(dry, 8000));
    expect(observed.appliedParam("mod_value_env3")).toBeGreaterThan(.5);
    expect(Math.abs(observed.appliedParam("mod_value_lfo3")!)).toBeGreaterThan(.1);
    for (const synth of [observed, dry]) {
      synth.setParam("mod1_source", source("env3"), true); synth.setParam("mod1_target", target("osc1_pan"), true); synth.setParam("mod1_depth", .2, true);
      synth.setParam("mod2_source", source("lfo3"), true); synth.setParam("mod2_target", target("osc1_pos"), true); synth.setParam("mod2_depth", .2, true);
    }
    expect(advance(observed, 8000)).toEqual(advance(dry, 8000));
    observed.watchVoice(false); expect(advance(observed, 8000)).toEqual(advance(dry, 8000));
  });
  it("an external patch-bay cable still drives mod16_depth", () => {
    const make = (cabled: boolean) => Song.parse({ schemaVersion: 1, id: "matrix-cable", title: "Matrix cable", seed: 7, created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
      channels: [{ id: "wt", name: "WT", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.4.0" }, state: { params: { macro1: 1, mod16_source: 7, mod16_target: target("osc1_pan"), mod16_depth: cabled ? 0 : .3 } } }] } }],
      surface: { controls: [{ id: "amount", type: "slider", x: 0, y: 0, value: 1 }] },
      connections: cabled ? [{ id: "c", source: { kind: "control", ref: "amount" }, target: { kind: "instrument", channel: "wt", param: "mod16_depth" }, mode: "set", min: .3, max: .3 }] : [],
      patterns: [{ id: "p", name: "P", kind: "midi", lengthBeats: 1, notes: { wt: [{ id: "n", pitch: 60, start: 0, duration: .8, velocity: .8, slide: false }] } }], lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: 1 }] }] });
    const render = (song: ReturnType<typeof make>) => { const c = compileSong(song, installedModules()), core = new EngineCore(c.program, SR), out = [new Float32Array(12000), new Float32Array(12000)]; core.push(songEvents(song, c, 0, 1, SR)); core.render(0, 12000, out, 0); return { core, out }; };
    const cable = render(make(true)), direct = render(make(false));
    expect(cable.core.appliedValue("wt/inst", "mod16_depth")).toBeCloseTo(.3, 5);
    // Both paths use the same target; cable writes glide from zero whereas a saved value starts there.
    expect(cable.core.appliedValue("wt/inst", "osc1_pan")).toBeCloseTo(direct.core.appliedValue("wt/inst", "osc1_pan")!, 4);
  });
  it("a route can modulate another route's amount through its knob port on either control path", () => {
    for (const driver of ["macro1", "macro8"] as const) {
      const synth = new WavetableSynth(SR, wavetableData(), { macro1: 1, macro8: 1, mod1_source: source(driver), mod1_target: target("mod2_depth"), mod1_depth: .2, mod2_source: source(driver), mod2_target: target("osc1_pan"), mod2_depth: 0 });
      synth.noteOn(60, 100); advance(synth);
      expect(synth.appliedParam("mod2_depth")).toBeCloseTo(.4, 4);
      expect(synth.appliedParam("osc1_pan")).toBeCloseTo(.8, 4);
    }
  });
  it("offline queued events equal live block streaming, with curves, aux, new sources and slot 16", () => {
    const p = program({ macro8: .8, aftertouch: .7, mod16_source: source("velocity"), mod16_target: target("filter_cutoff"), mod16_depth: -.4, mod16_curve: .6, mod16_aux_source: source("aftertouch"), mod16_aux_depth: .8 });
    const events: EngineEvent[] = [{ frame: 0, key: "i", midi: [0x90, 60, 87] }, { frame: 723, key: "i", param: "aftertouch", value: .3 }, { frame: 5333, key: "i", param: "mod16_curve", value: -.6 }, { frame: 8021, key: "i", midi: [0x80, 60, 0] }];
    const off = new EngineCore(p, SR), live = new EngineCore(p, SR), a = [new Float32Array(12000), new Float32Array(12000)], b = a.map((x) => new Float32Array(x.length));
    off.push(events); off.render(0, 12000, a, 0);
    for (let frame = 0; frame < 12000; frame += 128) { const n = Math.min(128, 12000 - frame); live.push(events.filter((e) => e.frame >= frame && e.frame < frame + n)); live.render(frame, n, b, frame); }
    expect(a).toEqual(b);
  });
  it("60 seconds with 16 routes and extreme curves / aux / filters stays finite", () => {
    const params: Record<string, number> = { osc1_unison: 8, osc2_unison: 8, osc2_level: 1, osc1_warp: 1, osc2_warp: 1, osc1_warp_amt: 1, osc2_warp_amt: -1, filter_mode: 4, filter2_mode: 5, filter_routing: 2, filter_resonance: 1, filter2_resonance: 1, filter_drive: 1, filter2_drive: 1, aftertouch: 1, pitch_bend: -1, macro8: 1, amp_sustain: 1 };
    for (let i = 1; i <= 16; i++) Object.assign(params, { [`mod${i}_source`]: source(i % 2 ? "lfo4" : "macro8"), [`mod${i}_target`]: target(i % 3 ? "filter_cutoff" : "osc1_pos"), [`mod${i}_depth`]: i % 2 ? -1 : 1, [`mod${i}_curve`]: i % 2 ? -1 : 1, [`mod${i}_aux_source`]: source("pitch_bend"), [`mod${i}_aux_depth`]: -1 });
    const s = new WavetableSynth(SR, wavetableData(), params), out = new Float32Array(256); s.noteOn(127, 127);
    for (let frame = 0; frame < 60 * SR; frame += 128) { out.fill(0); s.render(out, 0, 128, 0, 128); if (!out.every(Number.isFinite)) throw new Error(`Nonfinite at frame ${frame}`); }
    expect(s.activeVoices).toBe(1);
  });
});
