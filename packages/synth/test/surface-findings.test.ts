import { describe, expect, it } from "vitest";
import { declare, integrity } from "@creation-studio/glassbox";
import { extractSurfaceGraph, surfaceChecks, surfaceRoot } from "../src/node/surface/extract.ts";
import { findingFacts, type Finding } from "../src/node/surface/findings.ts";
import { surfaceSchema } from "../src/node/surface/schema.ts";

describe("finding graph records", () => {
  const graph = extractSurfaceGraph();
  it("keeps all admissions and resolves LABS and Copilot file provenance", () => {
    for (const admission of ["admitted", "candidate", "rejected"]) expect(graph.nodes.some((n) => n.type === "finding" && n.admission === admission)).toBe(true);
    for (const n of graph.nodes.filter((n) => n.type === "finding")) {
      expect(n.extra.admission).toBe(n.admission);
      expect(graph.edges.some((e) => e.src === n.id && e.type === "about")).toBe(true);
      expect(graph.edges.some((e) => e.src === n.id && e.type === "sourced_from" && e.tgt === (n.file_path === "LABS.md" ? `labs::${n.extra.section}` : `file::${n.file_path}`))).toBe(true);
    }
  });
  it("reports a removed quote and a changed line hash as stale evidence", () => {
    for (const field of ["quote", "hash"]) {
      const stale = structuredClone(graph), n = stale.nodes.find((n) => n.type === "finding")!;
      if (field === "quote") (n.extra.evidence as Finding["evidence"]).quote = "absent quote";
      else n.source_hash = `sha256:${"0".repeat(64)}`;
      expect(integrity(stale, surfaceSchema, surfaceChecks).some((i) => i.check === "stale_evidence" && i.subject === n.id)).toBe(true);
    }
  });
  it("refuses an about id that does not resolve", () => {
    const facts = findingFacts(surfaceRoot);
    facts.edges.find((e) => e.type === "about")!.tgt = "module::missing";
    const base = graph.nodes.filter((n) => n.type !== "finding" && n.type !== "file");
    expect(() => declare(surfaceSchema, [...base, ...facts.nodes], facts.edges)).toThrow(/dangling/i);
  });
});
