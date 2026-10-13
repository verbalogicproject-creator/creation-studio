import { planGraph, type GraphEdge, type GraphNode } from "../engine/graph.ts";

/** The shared planner cuts every delayed wire while finding its order. Add
 * zero-gain scheduling shadows for delayed wires which do not close a cycle,
 * so a forward intentional delay cannot mistakenly become feedback (notably
 * a last-node → out delay). Shadows never enter the generated DSP. */
export function planCanvas(nodes: GraphNode[], edges: GraphEdge[]) {
  const accepted = edges.filter((e) => (e.delaySamples ?? 0) === 0);
  const shadows: GraphEdge[] = [], ids = new Set(edges.map((e) => e.id));
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set<string>(), pending = [from];
    while (pending.length) {
      const id = pending.pop()!;
      if (id === to) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const edge of accepted) if (edge.from.node === id) pending.push(edge.to.node);
    }
    return false;
  };
  for (const edge of [...edges].filter((e) => (e.delaySamples ?? 0) > 0).sort((a, b) => a.id.localeCompare(b.id))) {
    if (reaches(edge.to.node, edge.from.node)) continue;
    let id = `__canvas_schedule_${shadows.length}`;
    while (ids.has(id)) id += "_";
    ids.add(id);
    const shadow = { ...edge, id, delaySamples: 0, gain: 0 };
    accepted.push(shadow); shadows.push(shadow);
  }
  const plan = planGraph(nodes, [...edges, ...shadows], { minFeedback: 1 });
  const hidden = new Set(shadows.map((s) => s.id));
  for (const inputs of Object.values(plan.inputs)) for (const [port, list] of Object.entries(inputs)) inputs[port] = list.filter((e) => !hidden.has(e.edge));
  return plan;
}
