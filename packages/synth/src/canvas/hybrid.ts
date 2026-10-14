import { CHAIN_CANVAS, ChainCanvasData, canvasNodeId } from "../schema/chaincanvas.ts";
import type { Patch, PatchNode, PatchEdge } from "../schema/patch.ts";
import { CANVAS_BLEND } from "./blend.ts";
import { canvasLoops, loopHash, type CanvasLoop } from "./loops.ts";

export const CANVAS_PASS = "@canvas-pass", CANVAS_STRIP = "@canvas-strip";
export type CanvasUnitData = { loop?: CanvasLoop; canvas?: PatchNode; stripKey?: string; wrapped?: string };
export type CanvasExpansion = { patch: Patch; meta: Map<string, CanvasUnitData>; forced: Set<string>; routing: Set<string> };
const node = (id: string, type: string, params: Record<string, number> = {}): PatchNode => ({ id, module: { id: type, version: "0.1.0" }, state: { params, data: {} }, bypass: false });
const wire = (id: string, from: string, to: string, fromPort = "out", toPort = "in"): PatchEdge => ({ id, kind: "audio", from: { node: from, port: fromPort }, to: { node: to, port: toPort }, delaySamples: 0 });

/** Expand before graph planning. Synthetic ids contain a second colon, which
 * persisted inner ids cannot contain. All wrappers/gain/solo routes exist even
 * at neutral values, so a value change leaves the running graph in place. */
export function expandCanvasPatch(patch: Patch, available: (type: string) => boolean, outputPorts: (type: string) => string[]): CanvasExpansion {
  const nodes: PatchNode[] = [], edges: PatchEdge[] = [], meta = new Map<string, CanvasUnitData>(), forced = new Set<string>(), routing = new Set<string>();
  const canvases = new Map(patch.nodes.filter((n) => n.module.id === CHAIN_CANVAS).map((n) => [n.id, n]));
  for (const n of patch.nodes) if (!canvases.has(n.id)) nodes.push(n);
  for (const e of patch.edges) edges.push({ ...e, to: canvases.has(e.to.node) && "port" in e.to ? { node: `${e.to.node}:in`, port: "in" } : e.to });
  for (const canvas of canvases.values()) {
    const start = edges.length;
    const data = ChainCanvasData.parse(canvas.state.data), cc = canvas.id, loops = canvasLoops(data);
    const compiled = loops.filter((l) => l.supported && loopHash(data, l) && available(`canvas:${loopHash(data, l)}`));
    const membership = new Map(compiled.flatMap((l) => l.nodes.map((id) => [id, l] as const)));
    const fallback = new Set(loops.filter((l) => !compiled.includes(l)).flatMap((l) => l.internal.filter((e) => e.delaySamples > 0 && e.delaySamples < 128).map((e) => e.id)));
    const input = `${cc}:in`, wetOut = `${cc}:wet`, mix = cc;
    nodes.push(node(input, CANVAS_PASS), node(wetOut, CANVAS_PASS), node(mix, CANVAS_BLEND, { mix: canvas.bypass ? 0 : canvas.state.params.mix ?? 1, out_gain: canvas.state.params.out_gain ?? 0 }));
    meta.set(cc, { canvas });
    edges.push(wire(`${cc}:dry`, input, mix), wire(`${cc}:wet-mix`, wetOut, mix, "out", "b"));
    // Main and all solo paths remain wired; strips choose their values.
    const main = `${cc}:main`;
    nodes.push(node(main, CANVAS_STRIP, { mute: data.solo ? 1 : 0 }));
    edges.push(wire(`${cc}:main-out`, main, wetOut));
    const from = (id: string, port: string) => {
      if (id === "in") return { node: input, port: "out" };
      const loop = membership.get(id);
      if (loop) return { node: canvasNodeId(cc, loop.id), port: "out" };
      return { node: `${canvasNodeId(cc, id)}:mix${port === "out" ? "" : `:${port}`}`, port: "out" };
    };
    const to = (id: string, port: string) => id === "out" ? { node: main, port: "in" } : { node: canvasNodeId(cc, membership.get(id)?.id ?? id), port: membership.has(id) ? "in" : port };
    for (const inner of data.graph.nodes) {
      if (membership.has(inner.id)) continue;
      const id = canvasNodeId(cc, inner.id);
      nodes.push({ ...inner, id, bypass: false });
      for (const port of outputPorts(inner.module.id)) {
        const wrapper = `${id}:mix${port === "out" ? "" : `:${port}`}`;
        nodes.push(node(wrapper, CANVAS_BLEND, { mix: inner.bypass ? 0 : data.mix[inner.id] ?? 1, out_gain: 0 }));
        edges.push(wire(`${wrapper}:wet`, id, wrapper, port, "b"));
        meta.set(wrapper, { wrapped: id });
      }
    }
    for (const loop of compiled) {
      const id = canvasNodeId(cc, loop.id), hash = loopHash(data, loop)!;
      nodes.push(node(id, `canvas:${hash}`)); meta.set(id, { loop, canvas });
    }
    for (const e of data.graph.edges) {
      if (e.kind !== "audio" || !("port" in e.to)) continue;
      const a = membership.get(e.from.node), b = membership.get(e.to.node);
      if (a && a === b) continue;
      const edgeId = canvasNodeId(cc, e.id);
      edges.push({ ...e, id: edgeId, from: from(e.from.node, e.from.port), to: to(e.to.node, e.to.port), delaySamples: fallback.has(e.id) ? 128 : e.delaySamples });
      forced.add(edgeId);
    }
    // A solo inside a compiled loop is the program's solo control; selecting it
    // also gates the canvas main output into that loop's output.
    const soloSources = new Map<string, { node: string; port: string; selected: boolean }>();
    for (const inner of data.graph.nodes) {
      const source = from(inner.id, "out"), key = source.node;
      const prior = soloSources.get(key);
      soloSources.set(key, { ...source, selected: !!prior?.selected || data.solo === inner.id });
    }
    for (const [key, source] of soloSources) {
      const id = `${key}:solo`;
      nodes.push(node(id, CANVAS_STRIP, { mute: source.selected ? 0 : 1 }));
      edges.push(wire(`${id}:in`, source.node, id, source.port), wire(`${id}:out`, id, wetOut));
    }
    // Empty canvases retain the foundation's pass-through behavior.
    if (data.graph.nodes.length === 0 && data.graph.edges.length === 0) edges.push(wire(`${cc}:empty`, input, main));
    for (let i = start; i < edges.length; i++) routing.add(edges[i]!.id);
  }
  return { patch: { ...patch, nodes, edges }, meta, forced, routing };
}
