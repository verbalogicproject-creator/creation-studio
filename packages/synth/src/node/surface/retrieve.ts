// FTS + weighted RRF reuse glassbox's credited implementations; no model or inferred facts.
import { compare, evidenceGate, queryTerms, rrf, type EvidenceResult, type Graph, type Node } from "@creation-studio/glassbox";
import { SqliteIndex } from "@creation-studio/glassbox/sqlite";
import type { Song } from "../../schema/song.ts";
import { contextSeeds, type CopilotContext } from "./context.ts";
import { overlay } from "./overlay.ts";
import { surfaceSchema } from "./schema.ts";

export type Hit = { id: string; name: string; type: string; signals: { exact: number; text: number; graph: number; context?: number }; rank: number; admitted: boolean };
export type Retrieval = { hits: Hit[]; evidence: EvidenceResult };
const stop = new Set(["a", "an", "the", "and", "or", "to", "of", "on", "in", "from", "with", "by", "under", "it", "its", "my", "please", "make", "put", "add", "set", "turn", "change", "connect"]);
export const requestTerms = (request: string) => queryTerms(request).filter((t) => !stop.has(t));
export const evidenceText = (n: Node) => `${n.name} ${n.summary} ${n.tags.join(" ")}`;
const contains = (request: string, value: string) => {
  if (!value.trim()) return false;
  const escaped = value.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "iu").test(request.normalize("NFC"));
};
export function eligible(n: Node, includeCandidates = false): boolean {
  return (n.admission === "admitted" || includeCandidates && n.admission === "candidate") &&
    n.extra.songNode !== true &&
    !["labs", "file", "category"].includes(n.type) && (n.type !== "op" || n.extra.copilot === true || n.extra.copilot_cable === true);
}

/** `context` (SAG ids of what the user is looking at) only ranks: it never counts as evidence, so it cannot make a
 * request that names nothing pass the gate. */
export function retrieve(graph: Graph, request: string, { song, includeCandidates = false, context }: { song?: Song; includeCandidates?: boolean; context?: CopilotContext } = {}): Retrieval {
  const live = song ? overlay(graph, song) : graph;
  const nodes = live.nodes.filter((n) => eligible(n, includeCandidates)), byId = new Map(nodes.map((n) => [n.id, n]));
  const namedTracks = new Set(nodes.filter((n) => n.type === "track" && [n.id, n.qualname, n.name, String((n.extra.owner as { id?: string }).id ?? "master")].some((v) => contains(request, v))).map((n) => n.id));
  const namedModules = new Set(nodes.filter((n) => n.type === "module" && n.extra.instance !== true && [n.id, n.qualname, n.name].some((v) => contains(request, v))).map((n) => n.qualname));
  const anchors = nodes.filter((n) => {
    if (contains(request, n.id) || contains(request, n.qualname) || namedTracks.has(n.id)) return true;
    // Bare labels such as "Filter" cannot anchor an unrelated installed module's parameter.
    if (song && ["param", "port"].includes(n.type) && !namedModules.has(String(n.extra.module)) && !namedTracks.has(String(n.extra.track))) return false;
    return contains(request, n.name);
  }).map((n) => n.id).sort(compare);
  const exact = new Set(anchors);
  // A named track names its installed modules too. This is identity resolution, not a guessed intent.
  for (const e of live.edges) if (e.type === "has_node" && anchors.includes(e.src) && e.admission === "admitted") {
    exact.add(e.tgt);
    for (const relation of live.edges) if (relation.type === "instance_of" && relation.src === e.tgt && relation.admission === "admitted" && byId.has(relation.tgt)) exact.add(relation.tgt);
  }
  const terms = requestTerms(request);
  const documents = nodes.filter((n) => !["preset", "sound"].includes(n.type) || anchors.includes(n.id) || terms.includes(n.type) || terms.every((t) => queryTerms(evidenceText(n)).includes(t)));
  const index = new SqliteIndex(documents.map((n) => ({ id: n.id, name: n.name, summary: n.summary, tags: n.tags,
    content: n.type === "finding" ? n.summary : "", admission: "admitted" })));
  let text: string[];
  try { text = index.search(terms.join(" "), 40).map((h) => h.id); }
  finally { index.close(); }
  const seeds = new Set([...exact, ...text]), neighbours = new Set<string>();
  // An incident one-hop neighbourhood: reverse about/has_port joins find the claim/module
  // describing a seed. Only declared traversable relations and eligible endpoints participate.
  for (const e of live.edges) {
    if (!surfaceSchema.edgeType(e.type)?.traversable || e.admission !== "admitted" && !(includeCandidates && e.admission === "candidate")) continue;
    if (!byId.has(e.src) || !byId.has(e.tgt)) continue;
    if (seeds.has(e.src)) neighbours.add(e.tgt);
    if (seeds.has(e.tgt)) neighbours.add(e.src);
  }
  // Category nodes are not prompt evidence, but their admitted accepts edges supply
  // operation contracts for named/retrieved modules (e.g. Pro Filter -> effect -> add_insert).
  const categories = new Set([...seeds].map((id) => byId.get(id)).filter((n) => n?.type === "module")
    .map((n) => `category::${n!.extra.category}`).filter((id) => live.nodes.some((n) => n.id === id)));
  for (const e of live.edges) if (e.type === "accepts" && e.admission === "admitted" && categories.has(e.tgt) && byId.has(e.src)) neighbours.add(e.src);
  const looking = context ? contextSeeds(live, context).filter((id) => byId.has(id) && (seeds.has(id) || neighbours.has(id))).sort(compare) : [];
  // Context breaks ties toward what is on screen; alone it adds nothing the request did not reach.
  const sources = [{ label: "exact", weight: 1, ids: [...exact].sort(compare) }, { label: "text", weight: 1, ids: text }, { label: "graph", weight: 1, ids: [...neighbours].sort(compare) }, { label: "context", weight: 0.5, ids: looking }];
  let hits: Hit[] = rrf(sources).map((h) => {
    const n = byId.get(h.id)!;
    const signal = (label: string) => h.signals.find((s) => s.label === label)?.rank ?? 0;
    return { id: n.id, name: n.name, type: n.type, signals: { exact: signal("exact"), text: signal("text"), graph: signal("graph"), ...(signal("context") ? { context: signal("context") } : {}) }, rank: h.score, admitted: n.admission === "admitted" };
  });
  // No lexical seeds is absence of evidence, but clarification can still offer song controls.
  if (!hits.length) hits = nodes.filter((n) => n.extra.instance === true && n.type === "param" && (n.extra.caps as { editable?: boolean })?.editable)
    .sort((a, b) => compare(a.id, b.id)).slice(0, 3).map((n) => ({ id: n.id, name: n.name, type: n.type, signals: { exact: 0, text: 0, graph: 0 }, rank: 0, admitted: n.admission === "admitted" }));
  const evidence = evidenceGate({ query: requestTerms(request).join(" "), anchorIds: anchors,
    candidates: hits.filter((h) => h.rank > 0).map((h) => ({ id: h.id, text: evidenceText(byId.get(h.id)!), admission: byId.get(h.id)!.admission })) });
  return { hits, evidence };
}
