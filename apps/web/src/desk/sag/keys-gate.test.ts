import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { KEY_NOTES } from "../performance/model.ts";
import { countUnderruns, gateReport, instrumentBudgetMs, instrumentKeys, planKeys, instrumentSummary, judgeJourney, NOTE_STAGES, type InstrumentResult } from "./keys-gate.ts";
import type { Journey } from "../../debug/director.ts";

const surface = JSON.parse(readFileSync(new URL("../../../public/sag-surface.json", import.meta.url), "utf8"));
const complete = (): Journey => ({ id: "j1", kind: "note", title: "note 48", started: 0, done: true, stages: [
  ...NOTE_STAGES.map((name) => ({ name, ok: true, at: 0 })), { name: "output", ok: null, at: 150, detail: "Master peak -∞ dBFS (150 ms)" },
] });
describe("keys gate's pure contracts", () => {
  it("joins every declared instrument to its drawn strip and all computer keys", () => {
    for (const module of surface.modules.filter((m: { category: string }) => m.category === "instrument")) {
      const address = `ch:${module.id}/instrument/inst`;
      const id = `c:face.note:${address}#48`;
      const keys = instrumentKeys(surface, module.id, address, [{ id, drawn: true }, { id, drawn: true }, { id: `${id}0`, drawn: true }, { id: `c:face.note:${address}#49`, drawn: false }, { id: "c:face.note:other#50", drawn: true }]);
      expect(keys.filter((k) => k.source === "face")).toEqual([{ source: "face", id, note: 48 }]);
      expect(keys.filter((k) => k.source === "computer").map((k) => [k.key, k.note])).toEqual(Object.entries(KEY_NOTES).map(([key, offset]) => [key, 48 + offset]));
    }
    expect(instrumentKeys(surface, "proeq", "a", [])).toEqual([]);
    expect(instrumentKeys(surface, "unknown", "a", [])).toEqual([]);
  });
  it("accepts complete journeys and records silence without failing output", () => {
    expect(judgeJourney(complete())).toMatchObject({ complete: true, brokenStage: null, outputDbFS: "-Infinity" });
    const j = complete(); j.stages.at(-1)!.ok = false; j.stages.at(-1)!.detail = "Master peak -20.3 dBFS (150 ms)"; j.broken = "output";
    expect(judgeJourney(j)).toMatchObject({ complete: true, outputDbFS: -20.3 });
  });
  it("reports a break at worklet with the sensor's detail", () => {
    const j = complete(); j.stages.find((s) => s.name === "worklet")!.ok = false; j.stages.find((s) => s.name === "worklet")!.detail = "Shared monitoring off";
    expect(judgeJourney(j)).toMatchObject({ complete: false, brokenStage: "worklet", detail: "Shared monitoring off", journey: "j1" });
  });
  it("fails missing journeys, absent stages and unobserved worklets", () => {
    expect(judgeJourney()).toMatchObject({ complete: false, brokenStage: "input", journey: null });
    const j = complete(); j.stages = j.stages.filter((s) => s.name !== "engine");
    expect(judgeJourney(j)).toMatchObject({ complete: false, brokenStage: "engine" });
    const unobserved = complete(); unobserved.stages.find((s) => s.name === "worklet")!.ok = null;
    expect(judgeJourney(unobserved).complete).toBe(false);
  });
  it("serializes the full report and rejects partial sweeps and setup failures", () => {
    const i: InstrumentResult = { module: "fm", name: "FM", address: "a", expected: 2, failures: [], keys: ["light", "shared"].map((mode) => ({ source: "face", id: "key", note: 48, mode: mode as "light" | "shared", ...judgeJourney(complete()) })) };
    const report = gateReport("http://localhost", "checks", [i], []);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
    expect(report).toMatchObject({ version: 1, song: "checks", passed: true, failures: [], instruments: [{ summary: { "journeys complete": 2 } }] });
    expect(gateReport("url", "checks", [], []).passed).toBe(false);
    expect(instrumentSummary(i)).toMatchObject({ "keys pressed": "2/2", "journeys complete": 2, "output dBFS range": "-∞ … -∞" });
    expect(gateReport("url", "checks", [{ ...i, keys: [] }], []).passed).toBe(false);
    expect(gateReport("url", "checks", [i], ["cleanup failed"]).passed).toBe(false);
    expect(gateReport("url", "checks", [{ ...i, failures: ["no strip"] }], []).passed).toBe(false);
  });
  it("plans every key in light mode and one octave plus the extremes in shared mode", () => {
    const address = "ch:fm/instrument/inst";
    const drawn = Array.from({ length: 25 }, (_, i) => ({ id: `c:face.note:${address}#${36 + i}`, drawn: true }));
    const keys = instrumentKeys(surface, "fm", address, drawn);
    const plan = planKeys(keys);
    expect(plan.light).toHaveLength(keys.length);
    expect(plan.shared.filter((k) => k.source === "face").map((k) => k.note)).toEqual([...Array.from({ length: 12 }, (_, i) => 36 + i), 60]);
    expect(plan.shared.filter((k) => k.source === "computer").length).toBeLessThan(plan.light.filter((k) => k.source === "computer").length);
    expect(plan.shared.length).toBeLessThan(plan.light.length);
    expect(planKeys([])).toEqual({ light: [], shared: [] });
  });
  it("scales the instrument timeout from the key count and stays under ten minutes for the whole gate", () => {
    expect(instrumentBudgetMs(100)).toBeGreaterThan(instrumentBudgetMs(10));
    const presses = Object.values(planKeys(instrumentKeys(surface, "fm", "a", Array.from({ length: 49 }, (_, i) => ({ id: `c:face.note:a#${36 + i}`, drawn: true })))));
    expect(presses.reduce((n, k) => n + k.length, 0) * 2_000 + 20_000).toBe(instrumentBudgetMs(presses[0]!.length + presses[1]!.length));
  });
  it("counts underruns as the environment's and never as a key failure", () => {
    expect(countUnderruns([{ title: "Underrun" }, { title: "Play" }, { title: "Underrun" }])).toBe(2);
    const i: InstrumentResult = { module: "fm", name: "FM", address: "a", expected: 1, failures: [], underruns: 3, keys: [{ source: "face", id: "k", note: 48, mode: "shared", ...judgeJourney(complete()) }] };
    expect(gateReport("u", "s", [i], []).passed).toBe(true);
    expect(instrumentSummary(i)).toMatchObject({ "underruns (environment)": 3 });
  });
  it("marks a face without a drawn strip as informational, playing computer keys only", () => {
    const keys = instrumentKeys(surface, "samplesynth", "a", []);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.source === "computer")).toBe(true);
    const i: InstrumentResult = { module: "samplesynth", name: "Sample Synth", address: "a", expected: 1, failures: [], noKeyStrip: true, keys: [{ ...keys[0]!, mode: "light", ...judgeJourney(complete()) }] };
    expect(gateReport("u", "s", [i], []).passed).toBe(true);
    expect(instrumentSummary(i)).toMatchObject({ "key strip": "no key strip (computer keys only)" });
  });
});
