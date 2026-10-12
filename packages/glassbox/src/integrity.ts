// Brief-specified six-check design: NLKE_kg_toolkit/kg_toolkit/integrity.py (Apache-2.0).
// Upstream unavailable; this TypeScript check ordering is local and tested. See NOTICE.
import { compare, edgeId, type Graph, type KGSchema } from "./schema.ts";

export type Issue = { check: string; severity: "error" | "warning"; message: string; subject: string; detail: Record<string, unknown> };
export type IntegrityCheck = (graph: Graph, schema: KGSchema) => Issue[];
export const CHECK_ORDER = ["dangling", "undeclared_types", "endpoint_types", "cycles", "orphans", "self_loops"] as const;
export function integrity(graph: Graph, schema: KGSchema, callerChecks: readonly IntegrityCheck[] = []): Issue[] {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const edges = [...graph.edges].sort((a, b) => compare(edgeId(a), edgeId(b)));
  const buckets = new Map<string, Issue[]>(CHECK_ORDER.map((c) => [c, []]));
  const add = (check: string, severity: Issue["severity"], subject: string, message: string, detail: Issue["detail"] = {}) => buckets.get(check)!.push({ check, severity, subject, message, detail });
  for (const e of edges) {
    const src = nodes.get(e.src), tgt = nodes.get(e.tgt), type = schema.edgeType(e.type), subject = edgeId(e);
    if (!src || !tgt) add("dangling", "error", subject, "Edge endpoints must exist.", { missing: [e.src, e.tgt].filter((id) => !nodes.has(id)) });
    if (!type) add("undeclared_types", "error", subject, `Undeclared edge type: ${e.type}`);
    if (type && src && tgt) {
      const forward = type.sourceTypes.includes(src.type) && type.targetTypes.includes(tgt.type);
      const reverse = type.directed === false && type.sourceTypes.includes(tgt.type) && type.targetTypes.includes(src.type);
      if (!forward && !reverse) add("endpoint_types", "error", subject, "Edge endpoint types do not match the schema.", { src: src.type, tgt: tgt.type });
    }
    if (e.src === e.tgt) add("self_loops", "warning", subject, "Self-loop.");
  }
  for (const n of [...graph.nodes].sort((a, b) => compare(a.id, b.id))) {
    if (!schema.nodeType(n.type)) add("undeclared_types", "error", n.id, `Undeclared node type: ${n.type}`);
    if (!edges.some((e) => e.src === n.id || e.tgt === n.id)) add("orphans", "warning", n.id, "Node has no edges.");
  }
  for (const type of [...schema.definition.edgeTypes].filter((e) => e.acyclic).sort((a, b) => compare(a.name, b.name))) {
    const adjacency = new Map<string, string[]>();
    for (const e of edges.filter((e) => e.type === type.name && nodes.has(e.src) && nodes.has(e.tgt))) adjacency.set(e.src, [...(adjacency.get(e.src) ?? []), e.tgt]);
    const active = new Set<string>(), done = new Set<string>(), path: string[] = [];
    const visit = (id: string) => {
      if (active.has(id)) {
        const cycle = [...path.slice(path.indexOf(id)), id];
        add("cycles", "error", type.name, "Cycle in an acyclic edge type.", { cycle }); return;
      }
      if (done.has(id)) return;
      active.add(id); path.push(id);
      for (const next of [...new Set(adjacency.get(id) ?? [])].sort(compare)) visit(next);
      path.pop(); active.delete(id); done.add(id);
    };
    for (const id of [...adjacency.keys()].sort(compare)) visit(id);
  }
  const sortIssues = (issues: Issue[]) => issues.sort((a, b) => compare(a.subject, b.subject) || compare(a.message, b.message));
  return [...CHECK_ORDER.flatMap((c) => sortIssues(buckets.get(c)!)), ...callerChecks.flatMap((check) => sortIssues(check(graph, schema)))];
}
