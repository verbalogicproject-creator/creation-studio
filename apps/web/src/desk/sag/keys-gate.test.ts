import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { KEY_NOTES } from "../performance/model.ts";
import { gateReport, instrumentKeys, instrumentSummary, judgeJourney, NOTE_STAGES, type InstrumentResult } from "./keys-gate.ts";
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
});
