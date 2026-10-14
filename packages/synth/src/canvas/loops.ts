import { ChainCanvasData } from "../schema/chaincanvas.ts";
import type { PatchEdge } from "../schema/patch.ts";

export const TIGHT_LOOP_WARNING = "a loop shorter than 128 samples needs one way in and one way out";
export type CanvasLoop = { id: string; key: string; nodes: string[]; internal: PatchEdge[]; entry?: PatchEdge; exit?: PatchEdge; supported: boolean; data: ChainCanvasData };
const audio = (e: PatchEdge) => e.kind === "audio" && "port" in e.to;
const structure = (data: ChainCanvasData) => ({ nodes: data.graph.nodes.map((n) => ({ id: n.id, module: n.module, key: n.key })), edges: data.graph.edges.map((e) => ({ id: e.id, kind: e.kind, from: e.from, to: e.to, delaySamples: e.delaySamples })) });

/** Tarjan components over audio wires, including delayed wires. Only a cyclic
 * component with an explicit sub-block delay needs a sample-rate program. */
export function canvasLoops(raw: unknown): CanvasLoop[] {
  const data = ChainCanvasData.parse(raw), edges = data.graph.edges.filter(audio), ids = new Set(data.graph.nodes.map((n) => n.id));
  const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], active = new Set<string>(), groups: string[][] = [];
  const visit = (id: string) => {
    index.set(id, index.size); low.set(id, index.get(id)!); stack.push(id); active.add(id);
    for (const e of edges) if (e.from.node === id && ids.has(e.to.node)) {
      if (!index.has(e.to.node)) { visit(e.to.node); low.set(id, Math.min(low.get(id)!, low.get(e.to.node)!)); }
      else if (active.has(e.to.node)) low.set(id, Math.min(low.get(id)!, index.get(e.to.node)!));
    }
    if (low.get(id) !== index.get(id)) return;
    const group: string[] = [];
    for (;;) { const n = stack.pop()!; active.delete(n); group.push(n); if (n === id) break; }
    groups.push(group);
  };
  for (const id of ids) if (!index.has(id)) visit(id);
  return groups.flatMap((group) => {
    const members = new Set(group), internal = edges.filter((e) => members.has(e.from.node) && members.has(e.to.node));
    if (!(group.length > 1 || internal.some((e) => e.from.node === e.to.node)) || !internal.some((e) => e.delaySamples > 0 && e.delaySamples < 128)) return [];
    const entries = edges.filter((e) => !members.has(e.from.node) && members.has(e.to.node));
    const exits = edges.filter((e) => members.has(e.from.node) && !members.has(e.to.node));
    const used = new Set(internal.map((e) => e.id));
    const reserved = (base: string) => { let id = base; while (used.has(id)) id += "_"; used.add(id); return id; };
    const entry = entries[0], exit = exits[0];
    const graphEdges = [...internal];
    if (entry) graphEdges.push({ ...entry, id: reserved("__loop_in"), from: { node: "in", port: "out" }, delaySamples: 0, gain: 1 });
    if (exit) graphEdges.push({ ...exit, id: reserved("__loop_out"), to: { node: "out", port: "in" }, delaySamples: 0, gain: 1 });
    const nodes = data.graph.nodes.filter((n) => members.has(n.id));
    const loopData = ChainCanvasData.parse({ graph: { nodes, edges: graphEdges }, mix: Object.fromEntries(Object.entries(data.mix).filter(([id]) => members.has(id))) });
    // Include boundary ports, but not external nodes/edge identities/values.
    // Thus an edit elsewhere (even reconnecting this loop's input) needs no compile.
    const key = JSON.stringify({ ...structure(loopData), entry: entry?.to, exit: exit?.from });
    const id = `loop:${[...group].sort().map((n) => `${n.length}:${n}`).join(":")}`;
    return [{ id, key, nodes: nodes.map((n) => n.id), internal, entry, exit, supported: entries.length === 1 && exits.length === 1 && nodes.every((n) => !n.key), data: loopData }];
  }).sort((a, b) => a.id.localeCompare(b.id));
}

export const loopStructureKey = (raw: unknown) => JSON.stringify(canvasLoops(raw).map((l) => l.key));
export type CanvasLoopManifest = { fingerprint: string; loops: Record<string, string> };
/** The existing quiet command stores hash + structure. structure holds this
 * manifest; hash is the first loop's hash for backward command compatibility.
 * Also accept the direct loops map proposed for the coordinator. */
export function loopManifest(raw: unknown): CanvasLoopManifest | undefined {
  const data = ChainCanvasData.parse(raw), compiled = data.compiled;
  if (!compiled || typeof compiled !== "object") return undefined;
  const c = compiled as { structure?: unknown; loops?: unknown };
  let value: unknown = c.loops === undefined ? undefined : { fingerprint: loopStructureKey(data), loops: c.loops };
  if (typeof c.structure === "string" && c.structure.startsWith("{")) {
    try { value = JSON.parse(c.structure); } catch (error) { if (!(error instanceof SyntaxError)) throw error; return undefined; }
  }
  if (!value || typeof value !== "object") return undefined;
  const v = value as { fingerprint?: unknown; loops?: unknown };
  if (typeof v.fingerprint !== "string" || !v.loops || typeof v.loops !== "object" || Array.isArray(v.loops)) return undefined;
  const loops: Record<string, string> = {};
  for (const [key, hash] of Object.entries(v.loops)) {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return undefined;
    loops[key] = hash;
  }
  return { fingerprint: v.fingerprint, loops };
}
export const loopHash = (raw: unknown, loop: CanvasLoop) => loopManifest(raw)?.loops[loop.key];
