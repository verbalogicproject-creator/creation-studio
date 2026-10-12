import { describe, expect, it } from "vitest";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { retrieve } from "../src/node/surface/retrieve.ts";
import { gate } from "../src/node/surface/gate.ts";

describe("surface retrieval and pre-model evidence", () => {
  const graph = extractSurfaceGraph();
  const song = psyTemplate(() => "fixture");
  it("retrieves the sidechain module, key and sourced semantic warning", () => {
    const r = retrieve(graph, "sidechain the bass from the kick", { song });
    expect(r.evidence.ok).toBe(true); expect(r.evidence.reason).toBe("exact_anchor");
    for (const id of ["module::comp", "port::comp/key", "finding::sidechain-backwards-passes-validator"]) expect(r.hits.some((h) => h.id === id)).toBe(true);
    expect(r.hits.find((h) => h.id === "module::comp")!.signals.exact).toBeGreaterThan(0);
    expect(r.evidence.anchors).toContain("track::channel:bass");
  });
  it("clarifies an unnamed wobble with deterministic candidates and no inferred evidence", () => {
    const r = gate(graph, song, "make the wobble faster");
    expect(r).toMatchObject({ kind: "clarify", candidates: expect.any(Array) });
    if ("kind" in r) { expect(r.candidates.length).toBeGreaterThan(0); expect(r.candidates.length).toBeLessThanOrEqual(3); }
    expect(JSON.stringify(gate(graph, song, "make the wobble faster"))).toBe(JSON.stringify(r));
  });
  it("never retrieves rejected findings, exposes candidates only with the flag, and never gates on them", () => {
    for (const finding of graph.nodes.filter((n) => n.type === "finding" && n.admission !== "admitted")) {
      expect(retrieve(graph, finding.id).hits.map((h) => h.id)).not.toContain(finding.id);
      const r = retrieve(graph, finding.id, { includeCandidates: true });
      if (finding.admission === "candidate") {
        expect(r.hits.find((h) => h.id === finding.id)).toMatchObject({ admitted: false });
        expect(r.evidence.ok).toBe(false);
      } else expect(r.hits.map((h) => h.id)).not.toContain(finding.id);
    }
    expect(gate(graph, song, graph.nodes.find((n) => n.type === "finding" && n.admission === "candidate")!.id)).toHaveProperty("kind", "clarify");
  });
  it("matches whole names, accepts renamed tracks and does not guess from substrings", () => {
    const renamed = structuredClone(song); renamed.channels.find((c) => c.id === "bass")!.name = "Rolling Thunder";
    expect(retrieve(graph, "Rolling Thunder cutoff", { song: renamed }).evidence.anchors).toContain("track::channel:bass");
    expect(retrieve(graph, "embassy", { song }).evidence.anchors).not.toContain("track::channel:bass");
    expect(retrieve(graph, "the and from", { song }).evidence.ok).toBe(false);
  });
  it("uses only admitted traversable one-hop edges", () => {
    const a = graph.nodes.find((n) => n.id === "module::comp")!, b = graph.nodes.find((n) => n.type === "finding")!;
    const small = { schema: graph.schema, nodes: [a, b], edges: [{ type: "about", src: b.id, tgt: a.id, admission: "candidate" as const, confidence: 0.6, origin: "test", extra: {} }] };
    expect(retrieve(small, a.id).hits.map((h) => h.id)).not.toContain(b.id);
    expect(retrieve(small, a.id, { includeCandidates: true }).hits.map((h) => h.id)).toContain(b.id);
    small.edges[0].type = "contradicts";
    expect(retrieve(small, a.id, { includeCandidates: true }).hits.map((h) => h.id)).not.toContain(b.id);
  });
});
