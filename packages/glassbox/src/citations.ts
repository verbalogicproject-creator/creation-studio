// Citation gate design: kg-rag-cookbook/src/nlke_hybrid/pipeline.py (Apache-2.0). See NOTICE.
import { compare } from "./schema.ts";
export type CitationInput = { cites: readonly string[]; knownIds: ReadonlySet<string>; packedIds: ReadonlySet<string>; evidenceAccepted: boolean };
export type CitationResult = { status: "ok" | "unresolved_citations" | "insufficient_evidence"; cites: string[]; unresolved: string[]; unpacked: string[] };
/** SG3 supplies deterministic command-derived ids, never model-authored citations. */
export function citationGate({ cites, knownIds, packedIds, evidenceAccepted }: CitationInput): CitationResult {
  const ids = [...new Set(cites)].sort(compare);
  const unresolved = ids.filter((id) => !knownIds.has(id)), unpacked = ids.filter((id) => !packedIds.has(id));
  const status = !evidenceAccepted || !packedIds.size ? "insufficient_evidence" : !ids.length || unresolved.length || unpacked.length ? "unresolved_citations" : "ok";
  return { status, cites: ids, unresolved, unpacked };
}
