// A16 parity: the engine's evaluation of control and macro cables (compileSong's node rows run by BayRuntime) gives the values the page's evaluation
// (bay.ts evaluateBay, the one the page pushes through slots today) gives, on a set of fixtures, so switching the page to the engine changes
// nothing audible. Pure (no audio): the runtime is ticked once and its outputs are compared. No measured number is pinned.
// The package is imported by its path on purpose: in an agent worktree `@creation-studio/synth` can resolve to the main checkout's copy.
import { BayRuntime, compileSong, moduleParams, Song, type ModuleInfo } from "../../../../../packages/synth/src/index.ts";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import eqRaw from "../../../public/wam/eq3/descriptor.json?raw";
import limiterRaw from "../../../public/wam/limiter/descriptor.json?raw";
import { evaluateBay, targetKey } from "./bay.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { baseValue, paramValue } from "./params.ts";

const RAW = { psybass: bassRaw, eq3: eqRaw, limiter: limiterRaw };
const infos = new Map<string, ModuleInfo>();
for (const [id, raw] of Object.entries(RAW)) {
  const d = JSON.parse(raw);
  setModuleFacts(parseDescriptor(id, d));
  infos.set(id, { type: id, instrument: id === "psybass", voices: id === "psybass" ? 1 : 0, inputs: 2, outputs: 2, latencySamples: 0, params: moduleParams(d) });
}
const mod = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const MACROS = [1, 2, 3, 4].map((n) => ({ id: `m${n}`, name: `Macro ${n}`, value: n === 2 ? 0.6 : 0, targets: [] }));
const row = (id: string, source: unknown, target: unknown, over: Record<string, unknown> = {}) => ({ id, source, target, min: 0, max: 1, ...over });
const control = (id: string, value: number, extra: Record<string, unknown> = {}) => ({ id, type: "slider", x: 0, y: 0, value, ...extra });
const cutoff = { kind: "instrument", channel: "bass", param: "cutoff" };
const reso = { kind: "instrument", channel: "bass", param: "reso" };

function song(controls: unknown[], connections: unknown[]) {
  return Song.parse({
    schemaVersion: 1, id: "p", title: "P", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [mod("inst", "psybass", { cutoff: 400, reso: 0.3 })], macros: MACROS }, inserts: { nodes: [mod("eq", "eq3")] } }],
    master: { inserts: { nodes: [mod("lim", "limiter")] }, volDb: 0 },
    surface: { controls, pages: 1 }, connections,
  });
}

const FIXTURES: Record<string, ReturnType<typeof song>> = {
  "slider set on cutoff": song([control("s1", 0.7)], [row("c1", { kind: "control", ref: "s1" }, cutoff, { min: 100, max: 5000, mode: "set" })]),
  "slider add with depth, exponential": song([control("s1", 0.4)], [row("c1", { kind: "control", ref: "s1" }, cutoff, { min: 20, max: 8000, mode: "add", depth: 0.6, curve: "exponential" })]),
  "two sliders summed on one target, one inverted": song([control("a", 0.3), control("b", 0.8)], [row("c1", { kind: "control", ref: "a" }, cutoff, { min: 20, max: 4000 }), row("c2", { kind: "control", ref: "b" }, cutoff, { min: 20, max: 4000, invert: true, depth: 0.5 })]),
  "xy pad on two targets": song([control("p", 0.2, { type: "xy", value2: 0.9 })], [row("c1", { kind: "control", ref: "p" }, cutoff, { min: 100, max: 5000, mode: "set" }), row("c2", { kind: "control", ref: "p", axis: "y" }, reso, { min: 0, max: 0.9, mode: "set" })]),
  "macro to a parameter": song([], [row("c1", { kind: "macro", channel: "bass", ref: "m2" }, cutoff, { min: 100, max: 5000, mode: "set", curve: "logarithmic" })]),
  "control to macro to a parameter": song([control("s1", 0.5)], [row("c1", { kind: "control", ref: "s1" }, { kind: "macro", channel: "bass", ref: "m1" }, { mode: "add", min: 0, max: 1 }), row("c2", { kind: "macro", channel: "bass", ref: "m1" }, cutoff, { min: 100, max: 5000, mode: "set" })]),
  "control to control to a parameter": song([control("a", 1), control("b", 0.1)], [row("c1", { kind: "control", ref: "a" }, { kind: "control", ref: "b" }, { mode: "set", min: 0, max: 0.5 }), row("c2", { kind: "control", ref: "b" }, cutoff, { min: 100, max: 5000, mode: "set" })]),
  "an insert parameter": song([control("s1", 0.9)], [row("c1", { kind: "control", ref: "s1" }, { kind: "insert", owner: "bass", node: "eq", param: "mid_gain" }, { min: -15, max: 15, mode: "set" })]),
  "a cable that is off": song([control("s1", 1)], [row("c1", { kind: "control", ref: "s1" }, cutoff, { min: 100, max: 5000, mode: "set", on: false })]),
};

const ID: Record<string, [string, string]> = { "instrument:bass/cutoff": ["bass/inst", "cutoff"], "instrument:bass/reso": ["bass/inst", "reso"], "insert:bass/eq/mid_gain": ["bass/eq", "mid_gain"] };

describe("the engine's control and macro cables agree with the page's evaluation", () => {
  it("parameter slots retain the base while the engine applies an additive cable once", () => {
    const s = FIXTURES["slider add with depth, exponential"]!;
    const target = { kind: "instrument", channel: "bass", param: "cutoff" } as const;
    const base = baseValue(s, target)!;
    expect(base).toBe(400);
    expect(paramValue(s, target)).not.toBe(base);
    const rt = new BayRuntime(compileSong(s, infos).program.bay!, 48000);
    const outputs = rt.tick({ stripPeak: () => 0, readParam: () => base }, 0);
    expect(outputs.find((o) => o.key === "bass/inst" && o.param === "cutoff")?.value).toBeCloseTo(paramValue(s, target)!, 9);
  });

  it("a live macro move changes the applied value and restoring its base restores the result", () => {
    const s = FIXTURES["macro to a parameter"]!;
    const rt = new BayRuntime(compileSong(s, infos).program.bay!, 48000);
    const read = () => rt.tick({ stripPeak: () => 0, readParam: () => 400 }, 0).find((o) => o.key === "bass/inst" && o.param === "cutoff")!.value;
    const before = read();
    rt.setNode("macro:bass/m2", 1);
    expect(read()).not.toBe(before);
    rt.setNode("macro:bass/m2", 0.6);
    expect(read()).toBeCloseTo(before, 9);
  });
  for (const [name, s] of Object.entries(FIXTURES)) {
    it(name, () => {
      const page = evaluateBay(s);
      const plan = compileSong(s, infos).program.bay;
      expect(plan).toBeDefined(); // a row that is off is still in the plan (its `on` is a value)
      if (plan === undefined) return;
      const rt = new BayRuntime(plan, 48000);
      const outs = rt.tick({ stripPeak: () => 0, readParam: () => 0 }, 0);
      for (const [key, driven] of page.driven) {
        const [unit, param] = ID[key]!;
        const got = outs.find((o) => o.key === unit && o.param === param);
        expect(got, key).toBeDefined();
        expect(got!.value).toBeCloseTo(driven.value, 9);
      }
      for (const [key, v] of page.nodes) if (plan.nodes?.some((n) => n.key === key)) expect(rt.nodeValue(key), key).toBeCloseTo(v, 9);
    });
  }

  it("a cable on the master is capped the same way (20 % of the range / 6 dB on a level)", () => {
    const s = song([control("s1", 1)], [row("c1", { kind: "control", ref: "s1" }, { kind: "strip", owner: "master", param: "volDb" }, { min: -60, max: 0, mode: "set" }), row("c2", { kind: "control", ref: "s1" }, { kind: "insert", owner: "master", node: "lim", param: "ceiling" }, { mode: "set", min: -12, max: 0 })]);
    const page = evaluateBay(s);
    const rt = new BayRuntime(compileSong(s, infos).program.bay!, 48000);
    const outs = rt.tick({ stripPeak: () => 0, readParam: () => 0 }, 0);
    expect(outs.find((o) => o.key === "master/strip")!.value).toBeCloseTo(page.driven.get(targetKey({ kind: "strip", owner: "master", param: "volDb" }))!.value, 6);
    expect(outs.find((o) => o.key === "master/lim")!.value).toBeCloseTo(page.driven.get("insert:master/lim/ceiling")!.value, 9);
  });
});
