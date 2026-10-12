// Positive evidence + anchor doctrine: kg-rag-cookbook/TS-kg-rag-of-kg-rag.py:789-810,1077-1092 (Apache-2.0).
import { compare, type Admission } from "./schema.ts";
import { queryTerms } from "./fts.ts";
export type EvidenceCandidate = { id: string; text: string; admission: Admission };
export type EvidenceInput = { query: string; candidates: readonly EvidenceCandidate[]; anchorIds?: readonly string[]; threshold?: number };
export type EvidenceResult = { ok: boolean; reason: "exact_anchor" | "lexical_coverage" | "insufficient_evidence" | "unresolved_anchor"; coverage: number; anchors: string[]; missing: string[]; candidates: string[] };
export function verifyAnchors(text: string, knownIds: ReadonlySet<string>): { ok: boolean; anchors: string[]; missing: string[] } {
  const anchors = [...new Set([...text.matchAll(/\[\[node:([^\]\n]+)\]\]/g)].map((m) => m[1]))].sort(compare);
  const missing = anchors.filter((id) => !knownIds.has(id));
  return { ok: anchors.length > 0 && missing.length === 0, anchors, missing };
}
/** SG2 resolves explicit names/ids to anchorIds. Evidence is admitted; candidate ids remain available for clarify. */
export function evidenceGate({ query, candidates, anchorIds = [], threshold = 0.7 }: EvidenceInput): EvidenceResult {
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) throw new Error("Evidence threshold must be in (0, 1].");
  const admitted = candidates.filter((c) => c.admission === "admitted"), ids = new Set(admitted.map((c) => c.id));
  const anchors = [...new Set(anchorIds)].sort(compare), missing = anchors.filter((id) => !ids.has(id));
  const terms = queryTerms(query), available = new Set(admitted.flatMap((c) => queryTerms(c.text)));
  const coverage = terms.length ? terms.filter((t) => available.has(t)).length / terms.length : 0;
  const reason = missing.length ? "unresolved_anchor" : anchors.length ? "exact_anchor" : admitted.length && coverage >= threshold ? "lexical_coverage" : "insufficient_evidence";
  return { ok: reason === "exact_anchor" || reason === "lexical_coverage", reason, coverage, anchors, missing, candidates: [...new Set(candidates.filter((c) => c.admission === "candidate" || c.admission === "admitted").map((c) => c.id))].sort(compare) };
}
