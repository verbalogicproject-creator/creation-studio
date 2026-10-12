import { expect, it } from "vitest";
import { citationGate, evidenceGate, verifyAnchors, type EvidenceCandidate } from "../src/index.ts";
const candidates: EvidenceCandidate[] = [{ id: "module::comp", text: "compressor sidechain key detector", admission: "admitted" }, { id: "module::unknown", text: "imaginary dragon", admission: "candidate" }];
it("accepts exact admitted anchors, otherwise needs at least 0.7 lexical coverage", () => {
  expect(evidenceGate({ query: "put it there", candidates, anchorIds: ["module::comp"] })).toMatchObject({ ok: true, reason: "exact_anchor" });
  expect(evidenceGate({ query: "compressor sidechain key detector unknown", candidates })).toMatchObject({ ok: true, reason: "lexical_coverage", coverage: 0.8 });
  expect(evidenceGate({ query: "compressor sidechain unknown other", candidates })).toMatchObject({ ok: false, coverage: 0.5 });
});
it("fails closed on absence, punctuation, unadmitted or unresolved anchors and returns clarify candidates", () => {
  for (const query of ["", "***", "imaginary dragon"]) expect(evidenceGate({ query, candidates }).ok).toBe(false);
  expect(evidenceGate({ query: "compressor", candidates: [] }).ok).toBe(false);
  const result = evidenceGate({ query: "compressor sidechain key detector", candidates, anchorIds: ["missing"] });
  expect(result).toMatchObject({ ok: false, reason: "unresolved_anchor", missing: ["missing"], candidates: ["module::comp", "module::unknown"] });
  expect(evidenceGate({ query: "dragon", candidates, anchorIds: ["module::unknown"] }).ok).toBe(false);
});
it("requires positive resolved anchors, rather than interpreting no anchors as success", () => {
  const known = new Set(["module::comp"]);
  expect(verifyAnchors("no anchors", known).ok).toBe(false);
  expect(verifyAnchors("[[node:module::comp]]", known).ok).toBe(true);
  expect(verifyAnchors("[[node:missing]] [[node:module::comp]]", known)).toMatchObject({ ok: false, missing: ["missing"] });
});
it("cites must be both known and packed; no evidence and no citations cannot pass", () => {
  const input = { cites: ["module::comp"], knownIds: new Set(["module::comp", "param::comp#threshold"]), packedIds: new Set(["module::comp"]), evidenceAccepted: true };
  expect(citationGate(input).status).toBe("ok");
  expect(citationGate({ ...input, cites: ["invented"] })).toMatchObject({ status: "unresolved_citations", unresolved: ["invented"] });
  expect(citationGate({ ...input, cites: ["param::comp#threshold"] })).toMatchObject({ status: "unresolved_citations", unpacked: ["param::comp#threshold"] });
  expect(citationGate({ ...input, cites: [] }).status).toBe("unresolved_citations");
  expect(citationGate({ ...input, evidenceAccepted: false }).status).toBe("insufficient_evidence");
  expect(citationGate({ ...input, packedIds: new Set() }).status).toBe("insufficient_evidence");
});
