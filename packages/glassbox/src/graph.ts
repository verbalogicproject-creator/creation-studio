// Brief-specified designs: NLKE-kg-rag-pipeline/kg_rag_pipeline/declare.py:124-197,
// NLKE_kg_toolkit/kg_toolkit/{store,manager}.py (Apache-2.0; upstream unavailable).
// Ported admission reads: hybrid-graph-memory/src/core/database.ts (MIT). See NOTICE.
import { canonicalDump, stableJson } from "./canonical.ts";
import { integrity, type IntegrityCheck } from "./integrity.ts";
import { compare, edgeId, nodeId, type Edge, type Graph, type KGSchema, type Node } from "./schema.ts";

const admissions = new Set(["admitted", "candidate", "rejected", "quarantined"]);
const plain = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
function nodeShape(value: unknown): value is Node {
  if (!plain(value)) return false;
  return ["id", "type", "qualname", "name", "file_path", "summary", "source_hash", "admission"].every((key) => typeof value[key] === "string")
    && strings(value.tags) && plain(value.extra) && Array.isArray(value.lines) && value.lines.length === 2 && value.lines.every(Number.isSafeInteger);
}
function edgeShape(value: unknown): value is Edge {
  if (!plain(value)) return false;
  return ["type", "src", "tgt", "origin", "admission"].every((key) => typeof value[key] === "string")
    && typeof value.confidence === "number" && Number.isFinite(value.confidence) && plain(value.extra);
}
export function declare(schema: KGSchema, nodes: readonly Node[], edges: readonly Edge[], checks: readonly IntegrityCheck[] = []): Graph {
  if (!Array.isArray(nodes) || !Array.isArray(edges) || !nodes.length || !edges.length) throw new Error("Declaration requires nodes and edges: absence is not a result.");
  const byNode = new Map<string, Node>(), byEdge = new Map<string, Edge>();
  for (const n of nodes) {
    if (!nodeShape(n)) throw new Error("Malformed node runtime shape.");
    if (!n.qualname || n.id !== nodeId(n.type, n.qualname) || !n.name.trim() || !admissions.has(n.admission) || !n.file_path || n.lines.length !== 2 || !n.lines.every(Number.isInteger) || n.lines[0] < 1 || n.lines[1] < n.lines[0] || !/^sha256:[a-f0-9]{64}$/.test(n.source_hash)) throw new Error(`Malformed node: ${n.id}`);
    const existing = byNode.get(n.id);
    if (existing && stableJson(existing) !== stableJson(n)) throw new Error(`Conflicting node declaration: ${n.id}`);
    byNode.set(n.id, structuredClone(n));
  }
  for (const input of edges) {
    if (!edgeShape(input)) throw new Error("Malformed edge runtime shape.");
    const e = structuredClone(input), type = schema.edgeType(e.type);
    if (e.src === e.tgt) throw new Error(`Self-loop refused: ${edgeId(e)}`);
    if (!Number.isFinite(e.confidence) || e.confidence < 0 || e.confidence > 1 || !admissions.has(e.admission) || !e.origin.trim()) throw new Error(`Malformed edge: ${edgeId(e)}`);
    if (type?.directed === false && compare(e.src, e.tgt) > 0) [e.src, e.tgt] = [e.tgt, e.src];
    const key = edgeId(e), previous = byEdge.get(key);
    // A tie preserves the human/earlier declaration, including provenance and admission.
    if (!previous || e.confidence > previous.confidence) byEdge.set(key, e);
  }
  const graph: Graph = { schema: schema.name, nodes: [...byNode.values()], edges: [...byEdge.values()] };
  const errors = integrity(graph, schema, checks).filter((i) => i.severity === "error");
  if (errors.length) throw new Error(errors.map((i) => `${i.check}: ${i.subject}: ${i.message}`).join("\n"));
  return JSON.parse(canonicalDump(graph)) as Graph;
}

/** Inspection reads admitted edges and nodes by default; review opts into candidates explicitly. */
export function edgesOf(graph: Graph, id: string, includeCandidates = false): Edge[] {
  const visible = new Set(graph.nodes.filter((n) => n.admission === "admitted" || (includeCandidates && n.admission === "candidate")).map((n) => n.id));
  return graph.edges.filter((e) => (e.src === id || e.tgt === id) && visible.has(e.src) && visible.has(e.tgt) && (e.admission === "admitted" || (includeCandidates && e.admission === "candidate"))).sort((a, b) => compare(edgeId(a), edgeId(b)));
}
/** Breadth-first, sorted at each hop; directed edges go outward. Contradictions cannot be traversed. */
export function traverse(graph: Graph, schema: KGSchema, start: string, maxHops = 1, includeCandidates = false): string[] {
  if (!Number.isInteger(maxHops) || maxHops < 0) throw new Error("maxHops must be a nonnegative integer.");
  const root = graph.nodes.find((n) => n.id === start);
  if (!root || (root.admission !== "admitted" && !(includeCandidates && root.admission === "candidate"))) return [];
  const seen = new Set([start]), result: string[] = []; let frontier = [start];
  for (let hop = 0; hop < maxHops && frontier.length; hop++) {
    const next = new Set<string>();
    for (const id of frontier) for (const e of edgesOf(graph, id, includeCandidates)) {
      const type = schema.edgeType(e.type);
      if (!type || type.traversable === false || (e.src !== id && type.directed !== false)) continue;
      const target = e.src === id ? e.tgt : e.src;
      if (!seen.has(target)) next.add(target);
    }
    frontier = [...next].sort(compare); frontier.forEach((id) => { seen.add(id); result.push(id); });
  }
  return result;
}
