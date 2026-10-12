import { describe, expect, it } from "vitest";
import { EvalQueries, EvalQuery, evalFixture, evaluate, readEvalQueries, retrievalChecks, retrievalOnly,
  type Components, type EvalResult } from "../src/node/surface/eval.ts";

describe("surface evaluation query contracts", () => {
  it("accepts optional context and custom named fixtures", () => {
    expect(EvalQuery.parse({ ...readEvalQueries()[0], fixture: "my-fixture", context: { focusedWindow: "w:mixer", openWindows: ["w:copilot"] } }).fixture).toBe("my-fixture");
  });
  it("rejects malformed metadata, duplicate ids and unexpected fields", () => {
    const q = readEvalQueries()[0];
    for (const bad of [{ ...q, author: "assistant" }, { ...q, independent: "true" }, { ...q, fixture: "../user-song" },
      { ...q, id: "" }, { ...q, expect: { outcome: "success" } }, { ...q, context: { arbitrary: true } }, { ...q, extra: true }]) {
      expect(EvalQuery.safeParse(bad).success).toBe(false);
    }
    expect(EvalQueries.safeParse([q, q]).success).toBe(false);
  });
  for (const q of readEvalQueries()) it(`retrieval-only seed: ${q.id}`, () => {
    expect(q.author).toBe("coordinator"); expect(q.independent).toBe(false);
    expect(retrievalChecks(q, retrievalOnly(q, evalFixture(q.fixture)))).toEqual([]);
  });
  it("scores a query against the same saved presets propose passes, not a different hit list", () => {
    const q = EvalQuery.parse({ ...readEvalQueries()[0], request: "Apply my Zorblax Sweep preset to the Pro EQ on bass" });
    const song = evalFixture(q.fixture), saved = [{ id: "zorblax", name: "Zorblax Sweep", module: "proeq" }];
    expect(retrievalOnly(q, song, undefined, []).retrieved).not.toContain("preset::proeq/zorblax");
    expect(retrievalOnly(q, song, undefined, saved).retrieved).toContain("preset::proeq/zorblax");
  });
  it("detects missing, dropped, forbidden evidence and missing clarification", () => {
    const q = EvalQuery.parse({ ...readEvalQueries()[0], expect: { outcome: "clarify", must_retrieve: ["required"], forbidden: ["banned"] } });
    expect(retrievalChecks(q, { retrieved: ["required", "banned"], packed: [], text: "banned", clarified: false })).toEqual([
      "Missing packed fact: required", "Forbidden evidence: banned", "Expected evidence clarification.",
    ]);
  });
  it("uses a fresh fixture every time and rejects unknown fixtures", () => {
    const song = evalFixture("psy"); song.channels = [];
    expect(evalFixture("psy").channels.some((c) => c.id === "bass")).toBe(true);
    expect(() => evalFixture("missing-fixture")).toThrow();
  });
});

const clean: Components = { retrieval: { state: "ok" }, packing: { state: "ok" }, model: { state: "ok" } };
function results(n: number): EvalResult[] {
  return Array.from({ length: n }, (_, i) => ({ query: EvalQuery.parse({ ...readEvalQueries()[0], id: `user-${i}`, request: `User request ${i}`, author: "user", independent: true }), failures: [] }));
}
describe("qualification doctrine", () => {
  it("19 independent user queries are NOT_ESTABLISHED with a worded reason", () => {
    expect(evaluate(results(19), { components: clean })).toEqual({ status: "NOT_ESTABLISHED", reason: expect.stringContaining("at least 20") });
  });
  for (const state of ["degraded", "off", "failing"] as const) it(`20 queries with model ${state} are NOT_ESTABLISHED`, () => {
    expect(evaluate(results(20), { components: { ...clean, model: { state } } })).toEqual({ status: "NOT_ESTABLISHED", reason: expect.stringContaining(`model is ${state}`) });
  });
  it("20 clean independent user queries establish the result", () => {
    expect(evaluate(results(20), { components: clean }).status).toBe("ESTABLISHED");
  });
  it("coordinator queries, nonindependent queries, repeats, missing model and failed checks cannot qualify", () => {
    const baseline = results(20);
    for (const rs of [baseline.map((r) => ({ ...r, query: { ...r.query, author: "coordinator" as const } })),
      baseline.map((r) => ({ ...r, query: { ...r.query, independent: false } })),
      [...results(19), results(19)[0]], baseline.map((r) => ({ ...r, query: { ...r.query, request: "duplicate" } })),
      baseline.map((r) => ({ ...r, failures: ["Missing citation"] }))]) {
      expect(evaluate(rs, { components: clean }).status).toBe("NOT_ESTABLISHED");
    }
    expect(evaluate(baseline, { components: { retrieval: { state: "ok" } } }).status).toBe("NOT_ESTABLISHED");
    expect(evaluate(baseline, { components: { ...clean, packing: { state: "degraded", reason: "stale evidence" } } }).reason).toContain("stale evidence");
  });
});
