// The patch-graph planner (DK1b spike, `docs/reviews/how-it-works-2026-10-11.md` §7.4): turns a patch
// graph (nodes with named ports, audio edges port to port, the implicit `in` and `out` ends) into a
// plan the compiler can run. It decides, without touching audio:
//   - buffers per PORT: only edges into the same input port are summed (in edge-id order), so a key
//     is never mixed into a main input; an input with no edge is silence;
//   - the run order (a topological sort over edges without delay);
//   - feedback: an edge that closes a loop must carry `delaySamples ≥ minFeedback` (one block), and
//     is read from a ring delay written later in the block;
//   - latency: every merge lines its branches up by delaying the earlier ones (intentional delays
//     on edges are left out of that). External keys join the same arrival calculation.
// Song format v2 feeds it, and compile.ts runs its plans.
import type { PortSpec } from "../schema/spec.ts";

export const GRAPH_IN = "in";
export const GRAPH_OUT = "out";

export type GraphNode = { id: string; ports: PortSpec[]; latency: number; bypass?: boolean };
export type GraphEdge = { id: string; from: { node: string; port: string }; to: { node: string; port: string }; delaySamples?: number; gain?: number };

/** One edge feeding an input port, as planned. */
export type PlannedInput = {
  edge: string;
  from: { node: string; port: string };
  /** Samples to delay this edge so its branch lines up with the others at this node (0 for feedback edges). */
  align: number;
  /** The edge's own delay (an intentional delay, or the feedback ring's length). */
  delay: number;
  gain: number;
  feedback: boolean;
  /** Channel conversion: mono into a stereo port is copied to both sides; stereo into mono is averaged. */
  convert?: "mono-to-stereo" | "stereo-to-mono";
};

export type GraphPlan = {
  /** Real nodes in run order (the ends `in` and `out` are not in it). */
  order: string[];
  /** Inputs per node and port: `inputs[node][port]`. A port missing here is silent. */
  inputs: Record<string, Record<string, PlannedInput[]>>;
  /** Latency of each node's output, counted from the graph's input. */
  latencyOut: Record<string, number>;
  /** Latency at `out`: what the owner's path reports. */
  latency: number;
  /** Nodes no path from `in` reaches: they run and are silent unless they make sound themselves. Shown as disconnected. */
  disconnected: string[];
  problems: string[];
};

export type PlanOptions = {
  /** Absolute latency at the patch input; external keys use the same song-frame origin. */
  inputLatency?: number;
  /** External key arrival per node (not an audio edge within this patch). */
  externalInputs?: Readonly<Record<string, number>>;
  /** The shortest legal feedback delay, in samples (the engine's block). */
  minFeedback?: number;
  /** The longest delay an edge may carry (2 s at 48 kHz). */
  maxDelay?: number;
  /** Ports of the implicit ends. The default is a stereo main: `in.out` and `out.in`. */
  inChannels?: number;
  outChannels?: number;
};

const IN_PORTS = (ch: number): PortSpec[] => [{ name: "out", kind: "audio", direction: "out", channels: ch, role: "main", optional: false }];
const OUT_PORTS = (ch: number): PortSpec[] => [{ name: "in", kind: "audio", direction: "in", channels: ch, role: "main", optional: false }];

/** Plan a patch graph. Pure; problems are reported, never thrown. */
export function planGraph(nodes: readonly GraphNode[], edges: readonly GraphEdge[], opts: PlanOptions = {}): GraphPlan {
  const minFeedback = opts.minFeedback ?? 128, maxDelay = opts.maxDelay ?? 96_000;
  const problems: string[] = [];
  const all = new Map<string, GraphNode>();
  all.set(GRAPH_IN, { id: GRAPH_IN, ports: IN_PORTS(opts.inChannels ?? 2), latency: 0 });
  all.set(GRAPH_OUT, { id: GRAPH_OUT, ports: OUT_PORTS(opts.outChannels ?? 2), latency: 0 });
  for (const n of nodes) {
    if (all.has(n.id)) problems.push(`Node ${n.id} uses a reserved or repeated id.`);
    else all.set(n.id, n);
  }
  const port = (node: string, name: string, dir: "in" | "out") => all.get(node)?.ports.find((p) => p.name === name && p.direction === dir && p.kind === "audio");

  // Keep only well-formed edges; sort by id so sums and plans never depend on array order.
  const good: GraphEdge[] = [];
  for (const e of [...edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const d = e.delaySamples ?? 0;
    if (!all.has(e.from.node) || !all.has(e.to.node)) { problems.push(`Edge ${e.id} joins a node that isn't in the patch.`); continue; }
    if (!port(e.from.node, e.from.port, "out")) { problems.push(`Edge ${e.id}: ${e.from.node} has no audio output "${e.from.port}".`); continue; }
    if (!port(e.to.node, e.to.port, "in")) { problems.push(`Edge ${e.id}: ${e.to.node} has no audio input "${e.to.port}".`); continue; }
    if (!Number.isInteger(d) || d < 0 || d > maxDelay) { problems.push(`Edge ${e.id}: a delay of ${d} samples is outside 0..${maxDelay}.`); continue; }
    good.push(e);
  }

  // Run order over edges WITHOUT delay. A loop there has no delay to break it.
  const ids = [...all.keys()];
  const indeg = new Map(ids.map((id) => [id, 0]));
  const next = new Map<string, string[]>();
  for (const e of good) if ((e.delaySamples ?? 0) === 0) { next.set(e.from.node, [...(next.get(e.from.node) ?? []), e.to.node]); indeg.set(e.to.node, indeg.get(e.to.node)! + 1); }
  const sorted: string[] = [];
  const ready = ids.filter((id) => indeg.get(id) === 0);
  while (ready.length) {
    const id = ready.shift()!;
    sorted.push(id);
    for (const m of next.get(id) ?? []) { indeg.set(m, indeg.get(m)! - 1); if (indeg.get(m) === 0) ready.push(m); }
  }
  if (sorted.length !== ids.length) {
    problems.push(`Audio loop without a delay through ${ids.filter((id) => !sorted.includes(id)).join(", ")}. Give the feedback edge a delay of at least ${minFeedback} samples.`);
    return { order: [], inputs: {}, latencyOut: {}, latency: 0, disconnected: [], problems };
  }
  const rank = new Map(sorted.map((id, i) => [id, i]));

  // A delayed edge that runs backwards (or to itself) closes a loop: it is feedback, read from a ring.
  const isFeedback = (e: GraphEdge) => (e.delaySamples ?? 0) > 0 && rank.get(e.from.node)! >= rank.get(e.to.node)!;
  for (const e of good) if (isFeedback(e) && (e.delaySamples ?? 0) < minFeedback) problems.push(`Edge ${e.id} closes a loop with ${e.delaySamples} samples of delay; feedback needs at least ${minFeedback}.`);

  // Latency: a node's input sits at the latest of its non-feedback branches; earlier branches are delayed to meet it.
  const latencyOut: Record<string, number> = {};
  const latencyIn = new Map<string, number>();
  const inputs: Record<string, Record<string, PlannedInput[]>> = {};
  for (const id of sorted) {
    const incoming = good.filter((e) => e.to.node === id);
    const arrive = incoming.filter((e) => !isFeedback(e)).map((e) => latencyOut[e.from.node] ?? 0);
    const external = opts.externalInputs?.[id];
    const at = Math.max(id === GRAPH_IN ? opts.inputLatency ?? 0 : 0, ...arrive, external ?? 0);
    latencyIn.set(id, at);
    for (const e of incoming) {
      const fb = isFeedback(e);
      const fromCh = port(e.from.node, e.from.port, "out")!.channels, toCh = port(e.to.node, e.to.port, "in")!.channels;
      const convert = fromCh === 1 && toCh === 2 ? "mono-to-stereo" : fromCh === 2 && toCh === 1 ? "stereo-to-mono" : undefined;
      ((inputs[id] ??= {})[e.to.port] ??= []).push({
        edge: e.id, from: e.from, align: fb ? 0 : at - (latencyOut[e.from.node] ?? 0), delay: e.delaySamples ?? 0, gain: e.gain ?? 1, feedback: fb,
        ...(convert === undefined ? {} : { convert }),
      });
    }
    latencyOut[id] = at + (all.get(id)!.latency ?? 0);
  }

  // What `in` reaches (through any edge).
  const reach = new Set<string>([GRAPH_IN]);
  for (let grew = true; grew;) {
    grew = false;
    for (const e of good) if (reach.has(e.from.node) && !reach.has(e.to.node)) { reach.add(e.to.node); grew = true; }
  }
  const order = sorted.filter((id) => id !== GRAPH_IN && id !== GRAPH_OUT);
  const { [GRAPH_IN]: _i, [GRAPH_OUT]: _o, ...nodeLatency } = latencyOut;
  void _i; void _o;
  return { order, inputs, latencyOut: nodeLatency, latency: latencyIn.get(GRAPH_OUT) ?? 0, disconnected: order.filter((id) => !reach.has(id)), problems };
}

/** Deterministic id of the edge between two nodes' main ports (the v1→v2 migration's ids). */
export const chainEdgeId = (from: string, to: string) => `e-${from}-${to}`;

/**
 * The edges of a straight chain, `in → n1 → … → out` on the main ports: what a v1 patch means (the
 * old compiler ran its non-modulator nodes one after another in execution order; bypassed nodes stay
 * in the chain and pass their input through). An empty chain is `in → out`.
 */
export function chainEdges(nodeIds: readonly string[]): GraphEdge[] {
  const path = [GRAPH_IN, ...nodeIds, GRAPH_OUT];
  return path.slice(1).map((to, i) => ({ id: chainEdgeId(path[i]!, to), from: { node: path[i]!, port: "out" }, to: { node: to, port: "in" } }));
}
