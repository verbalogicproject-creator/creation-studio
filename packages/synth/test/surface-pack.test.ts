import { describe, expect, it } from "vitest";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { COPILOT_PROMPT_BUDGET, COPILOT_SYSTEM } from "../src/node/copilot.ts";
import { extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { pack, tokenEstimate } from "../src/node/surface/pack.ts";
import { retrieve } from "../src/node/surface/retrieve.ts";
import { Connection, SurfaceControl } from "../src/schema/bay.ts";

describe("receipted packing", () => {
  const graph = extractSurfaceGraph(), song = psyTemplate(() => "fixture");
  const request = "sidechain the bass from the kick";
  const hits = retrieve(graph, request, { song }).hits;
  const budget = { tokens: COPILOT_PROMPT_BUDGET - request.length / 3, graph, song, request, rules: COPILOT_SYSTEM };
  it("packs the sidechain facts with only editable parameter contracts and accounts for every byte", () => {
    const p = pack(hits, budget);
    for (const id of ["module::comp", "port::comp/key", "finding::sidechain-backwards-passes-validator", "op::set_key"]) expect(p.packedIds).toContain(id);
    expect(p.text).toContain("[[finding::sidechain-backwards-passes-validator]]");
    expect(p.text).toContain("Status: ESTABLISHED");
    expect(p.text).toContain("Track channel:bass:"); expect(p.text).toContain("Track channel:kick:");
    expect(p.text).not.toContain("Track channel:drums:"); expect(p.text).toContain("Other tracks:");
    expect(p.text).not.toContain('"notes":'); expect(p.text).not.toContain('"data":');
    for (const id of p.packedIds.filter((id) => id.startsWith("param::") && !id.startsWith("param::p:"))) {
      expect((graph.nodes.find((n) => n.id === id)!.extra.caps as { editable: boolean }).editable).toBe(true);
    }
    expect(p.packedIds.every((id) => hits.some((h) => h.id === id))).toBe(true);
    expect(Object.values(p.parts).reduce((sum, count) => sum + count, 0)).toBeCloseTo(tokenEstimate(p.text));
    expect(tokenEstimate(p.text)).toBeLessThanOrEqual(budget.tokens);
    expect(JSON.stringify(pack(hits, budget))).toBe(JSON.stringify(p));
  });
  it("keeps rules/request, trims optional parts in priority/rank order and lists every omitted hit", () => {
    const full = pack(hits, budget), tiny = pack(hits, { ...budget, tokens: full.parts.rules + full.parts.request + 100 });
    expect(tiny.text).toContain(COPILOT_SYSTEM); expect(tiny.text).toContain(`Request: ${JSON.stringify(request)}`);
    expect(tiny.parts.modules).toBeLessThan(full.parts.modules); expect(tiny.dropped.length).toBeGreaterThan(0);
    for (const h of hits) expect(tiny.packedIds.includes(h.id) !== tiny.dropped.includes(h.id)).toBe(true);
    const findings = hits.filter((h) => h.type === "finding");
    const findingsOnly = pack(findings, { tokens: 180, graph, request: "sidechain", rules: "rules" });
    const retained = findings.filter((h) => findingsOnly.packedIds.includes(h.id));
    const omitted = findings.filter((h) => !findingsOnly.packedIds.includes(h.id));
    expect(retained.length).toBeGreaterThan(0); expect(omitted.length).toBeGreaterThan(0);
    expect(Math.min(...retained.map((h) => h.rank))).toBeGreaterThanOrEqual(Math.max(...omitted.map((h) => h.rank)));
  });
  it("fits a two-part request and refuses to pack unadmitted findings even in Glassbox mode", () => {
    const request = "Put Pro Filter on Bass and sidechain Bass from Kick";
    const p = pack(retrieve(graph, request, { song }).hits, { ...budget, request, tokens: COPILOT_PROMPT_BUDGET - request.length / 3 });
    expect(p.packedIds).toContain("module::profilter"); expect(p.packedIds).toContain("module::comp");
    expect(Math.ceil((p.text.length + request.length + 3800) / 3) + 1400).toBeLessThanOrEqual(7900);
    const candidate = graph.nodes.find((n) => n.type === "finding" && n.admission === "candidate")!;
    const r = retrieve(graph, candidate.id, { includeCandidates: true });
    const candidates = pack(r.hits, { ...budget, request: candidate.id });
    expect(candidates.packedIds).not.toContain(candidate.id); expect(candidates.dropped).toContain(candidate.id);
  });
  it("includes only touched-track cables and their referenced controls", () => {
    const wired = structuredClone(song);
    wired.surface.controls = ["motion", "unrelated"].map((id) => SurfaceControl.parse({ id, name: id, type: "knob", x: 0, y: 0 }));
    wired.connections = [
      Connection.parse({ id: "bass-cable", source: { kind: "control", ref: "motion" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 100, max: 1000 }),
      Connection.parse({ id: "drum-cable", source: { kind: "control", ref: "unrelated" }, target: { kind: "insert", owner: "drums", node: "eq", param: "low_gain" }, min: 0, max: 1 }),
    ];
    const p = pack(retrieve(graph, request, { song: wired }).hits, { ...budget, song: wired });
    expect(p.text).toContain('"bass-cable"'); expect(p.text).toContain('"motion"');
    expect(p.text).not.toContain('"drum-cable"'); expect(p.text).not.toContain('"unrelated"');
  });
});

it("withholds stale finding ranges and enclosing LABS evidence at packing time", () => {
  const graph = extractSurfaceGraph();
  const finding = graph.nodes.find((n) => n.type === "finding" && n.admission === "admitted" && n.file_path === "LABS.md")!;
  const hits = [{ id: finding.id, name: finding.name, type: finding.type, signals: { exact: 1, text: 0, graph: 0 }, rank: 1, admitted: true }];
  const budget = { graph, tokens: 1000, rules: "rules", request: finding.id };
  for (const id of [finding.id, `labs::${finding.extra.section}`]) {
    const stale = structuredClone(graph);
    stale.nodes.find((n) => n.id === id)!.source_hash = `sha256:${"0".repeat(64)}`;
    expect(() => pack(hits, { ...budget, graph: stale })).toThrow(/stale_evidence/);
  }
  expect(() => pack(hits, budget)).not.toThrow();
});
