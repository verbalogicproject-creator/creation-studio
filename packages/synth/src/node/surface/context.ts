import type { Graph } from "@creation-studio/glassbox";

export type CopilotContext = { focusedWindow?: string; openWindows?: string[]; selection?: string[] };
export type SagInstance = { address: string; module: string };

/** Resolve declared identities, with exact song address/module joins supplied by an overlay. */
export function resolveSagId(graph: Graph, id: string, instances: readonly SagInstance[] = []): string[] {
  const nodes = graph.nodes.filter((n) => n.admission === "admitted");
  const existing = (ids: string[]) => ids.filter((key) => nodes.some((n) => n.id === key));
  // Literal overlay identities take precedence over static patterns.
  const direct = nodes.filter((n) => n.type !== "plate" && n.extra.sagId === id && !id.includes("{")).map((n) => n.id);
  if (direct.length) return direct;
  const windows = nodes.filter((n) => n.type === "window");
  const window = windows.find((n) => id === n.extra.sagBaseId || n.extra.multi === true && id.startsWith(`${n.extra.sagBaseId}:`) && id.length > String(n.extra.sagBaseId).length + 1);
  if (window) {
    const ref = id.slice(String(window.extra.sagBaseId).length + 1);
    const module = instances.find((n) => n.address === ref)?.module;
    return existing([window.id, ...((window.qualname === "plugin" || window.qualname === "instrument") && module ? [`module::${module}`] : [])]);
  }
  for (const n of instances) {
    const prefix = `p:${n.address}#`;
    if (id.startsWith(prefix)) return existing([`param::${n.module}#${id.slice(prefix.length)}`]);
    const actions = nodes.find((node) => node.id === "window::plugin")?.extra.sagFaceActions as string[] | undefined;
    for (const action of actions ?? []) {
      const base = `c:face.${action}:${n.address}`;
      const ref = id.slice(base.length + 1);
      const numbered = /^\d+$/.test(ref);
      const padOrBand = action === "pad" || action === "band";
      const validRef = action.startsWith("chain.") ? /^[A-Za-z0-9._:-]+$/.test(ref) : action === "operator" ? ["m1", "m2", "c"].includes(ref)
        : numbered && Number(ref) >= (padOrBand ? 1 : 0) && Number(ref) <= (padOrBand ? 8 : 127);
      if (action.startsWith("preset.") || action === "chain.add" ? id === base : id.startsWith(`${base}#`) && validRef) return existing([`module::${n.module}`]);
    }
  }
  for (const w of windows) for (const action of (w.extra.sagWindowActions as string[] | undefined) ?? []) {
    const base = `c:window.${action}:${w.qualname}`;
    if (id === base || w.extra.multi === true && id.startsWith(`${base}:`)) return [w.id];
  }
  if (/^s:(?:master|channel:[^/]+|bus:[^/]+)\/(?:volDb|pan|mute|solo|sendLevel\/[^/]+)$/.test(id)) return existing(["window::mixer"]);
  const families = nodes.find((n) => n.id === "window::samples")?.extra.sagFamilies as { browserSections: string[]; sourceKinds: string[] } | undefined;
  if (/^b:pack:[^:]+:.+$/.test(id) || families?.browserSections.filter((s) => !s.includes("{")).some((s) => id.startsWith(`b:${s}:`) && id.length > s.length + 3)) return existing(["window::samples"]);
  if (families?.sourceKinds.some((kind) => id.startsWith(`src:source:${kind}:`) && /^src:source:[^:]+:[^:]+:.+$/.test(id))) return existing(["window::cables"]);
  return [];
}

/** Pure transport-to-retrieval seam. SG2 supplies live nodes/instance_of edges on merge. */
export function contextSeeds(graph: Graph, context: CopilotContext = {}): string[] {
  const instances: SagInstance[] = graph.nodes.filter((n) => n.admission === "admitted").flatMap((n) => {
    // Overlay module nodes name the window/address and link to their static module.
    const sagId = n.extra.sagId;
    const edge = graph.edges.find((e) => e.src === n.id && e.type === "instance_of" && e.admission === "admitted" && e.tgt.startsWith("module::"));
    const match = typeof sagId === "string" && /^w:(?:plugin|instrument):(.+)$/.exec(sagId);
    return match && edge ? [{ address: match[1], module: edge.tgt.slice(8) }] : [];
  });
  const seeds = new Set<string>();
  for (const id of [context.focusedWindow, ...(context.openWindows ?? []), ...(context.selection ?? [])]) {
    if (!id) continue;
    for (const seed of resolveSagId(graph, id, instances)) {
      seeds.add(seed);
      for (const edge of graph.edges) {
        if (edge.src === seed && edge.type === "instance_of" && edge.admission === "admitted"
          && graph.nodes.some((n) => n.id === edge.tgt && n.admission === "admitted")) seeds.add(edge.tgt);
      }
    }
  }
  return [...seeds].sort();
}
