// The Chain Canvas face's pure parts (lane CC-F): layout and geometry of the inner graph, the routing commands every
// gesture becomes, and the data writes (positions, mix, solo, macros). Nothing here touches React or the song: a gesture
// reads the canvas's data, asks for commands, and the host applies them as one undo step.
//
// The routing verbs have no data verb, so everything stored in `state.data` (node positions, per-node mix, solo, macros)
// is written with `apply_preset`: the canvas's current parameters plus the new data, which replaces `data` as a whole
// (`canvasDataCommand`). The new data always starts from the current raw data, so keys the face does not know (the engine's
// `compiled` hash) are kept.
import {
  CANVAS_FEEDBACK_MAX_GAIN, CANVAS_MACROS, ChainCanvasData,
  type CanvasMacro, type CanvasMacroTarget, type Command, type ModuleSpec, type OwnerRef, type PatchEdge, type PatchNode, type PatchSlot, type PortSpec,
} from "@creation-studio/synth";

export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Viewport = Point & { scale: number };

/** Where a canvas lives in the song: the owner, its patch, and the canvas node's id. */
export type CanvasRef = { owner: OwnerRef; patch: PatchSlot; canvas: string };
/** An effect the add menu offers. */
export type CatalogEntry = { id: string; name: string; version: string; category: string };
export type SpecOf = (module: string) => ModuleSpec | undefined;

export const IN = "in";
export const OUT = "out";
export const NODE_W = 148;
export const END_W = 64;
const COLUMN_GAP = 76;
const ROW_GAP = 28;
export const LOOP_GAIN = 0.5;
export const LOOP_DELAY = 1;
export const SAMPLE_RATE = 48000;

/** Canvas data from a node's raw `state.data`; an unreadable one is an empty canvas. */
export function readCanvas(raw: Record<string, unknown> | undefined): ChainCanvasData {
  const parsed = ChainCanvasData.safeParse(raw ?? {});
  return parsed.success ? parsed.data : ChainCanvasData.parse({});
}

/** The audio ports a canvas node shows: sidechain keys are not wired inside a canvas. */
export const audioPorts = (spec: ModuleSpec | undefined, direction: "in" | "out"): PortSpec[] =>
  (spec?.ports ?? []).filter((p) => p.direction === direction && p.kind === "audio" && p.role === "main");

/** A node's size: 56 px of header and controls, then a row per port. */
export function nodeSize(spec: ModuleSpec | undefined): { w: number; h: number } {
  const rows = Math.max(1, audioPorts(spec, "in").length, audioPorts(spec, "out").length);
  return { w: NODE_W, h: Math.max(76, 52 + rows * 20) };
}

const audioEdges = (data: ChainCanvasData) => data.graph.edges.filter((e) => e.kind === "audio" && "port" in e.to);

/** True when the edge is a loop wire: it has a delay, so a cycle through it is legal. */
export const isLoop = (e: Pick<PatchEdge, "delaySamples">) => e.delaySamples > 0;

/** True when connecting `from` to `to` would close a loop: `to` already reaches `from` along undelayed wires. */
export function closesLoop(data: ChainCanvasData, from: string, to: string): boolean {
  if (from === to) return true;
  const next = new Map<string, string[]>();
  for (const e of audioEdges(data)) if (!isLoop(e)) next.set(e.from.node, [...(next.get(e.from.node) ?? []), e.to.node]);
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const n = stack.pop()!;
    if (n === from) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...(next.get(n) ?? []));
  }
  return false;
}

/** Each node's column: the longest undelayed path from `in`. A wire that would close a cycle is skipped. */
export function depths(data: ChainCanvasData): Map<string, number> {
  const depth = new Map<string, number>([[IN, 0]]);
  const edges = audioEdges(data).filter((e) => !isLoop(e));
  for (let pass = 0; pass <= data.graph.nodes.length + 1; pass++) {
    let moved = false;
    for (const e of edges) {
      const d = (depth.get(e.from.node) ?? 0) + 1;
      if (e.to.node !== IN && d > (depth.get(e.to.node) ?? 0) && d <= data.graph.nodes.length + 1) { depth.set(e.to.node, d); moved = true; }
    }
    if (!moved) break;
  }
  return depth;
}

/**
 * The rectangle of every node, `in` and `out` included. A node with a stored position keeps it; the others are laid out in
 * columns by depth. `in` sits at the left and `out` right of the rightmost node, both centred on the rows.
 */
export function layoutOf(data: ChainCanvasData, specOf: SpecOf, moved: Record<string, Point> = {}): Record<string, Rect> {
  const depth = depths(data);
  const out: Record<string, Rect> = {};
  const columns = new Map<number, string[]>();
  for (const n of data.graph.nodes) {
    const d = Math.max(1, depth.get(n.id) ?? 1);
    columns.set(d, [...(columns.get(d) ?? []), n.id]);
  }
  const size = (id: string) => nodeSize(specOf(data.graph.nodes.find((n) => n.id === id)!.module.id));
  for (const [d, ids] of columns) {
    let y = 0;
    for (const id of ids) {
      const s = size(id);
      out[id] = { x: END_W + COLUMN_GAP + (d - 1) * (NODE_W + COLUMN_GAP), y, w: s.w, h: s.h };
      y += s.h + ROW_GAP;
    }
  }
  for (const n of data.graph.nodes) {
    const p = moved[n.id] ?? n.pos;
    if (p) out[n.id] = { ...out[n.id]!, x: p.x, y: p.y };
  }
  const rects = Object.values(out);
  const top = rects.length ? Math.min(...rects.map((r) => r.y)) : 0, bottom = rects.length ? Math.max(...rects.map((r) => r.y + r.h)) : 76;
  const right = rects.length ? Math.max(...rects.map((r) => r.x + r.w)) : END_W;
  const mid = (top + bottom) / 2;
  out[IN] = { x: 0, y: mid - 26, w: END_W, h: 52 };
  out[OUT] = { x: right + COLUMN_GAP, y: mid - 26, w: END_W, h: 52 };
  return out;
}

/** The point a cable meets a port at: inputs on the left edge, outputs on the right, one row per port. */
export function portPoint(rect: Rect, ports: PortSpec[], port: string, direction: "in" | "out", end?: boolean): Point {
  if (end) return { x: rect.x + (direction === "out" ? rect.w : 0), y: rect.y + rect.h / 2 };
  const index = Math.max(0, ports.filter((p) => p.direction === direction).findIndex((p) => p.name === port));
  return { x: rect.x + (direction === "out" ? rect.w : 0), y: rect.y + 58 + index * 20 };
}

/** A smooth cable from an output to an input. */
export function wirePath(a: Point, b: Point): string {
  const bend = Math.max(40, Math.abs(b.x - a.x) * 0.45);
  return `M ${a.x} ${a.y} C ${a.x + bend} ${a.y}, ${b.x - bend} ${b.y}, ${b.x} ${b.y}`;
}

/** A loop cable, drawn as a loop: it leaves the output, dips below both ends and comes back into the input. */
export function loopPath(a: Point, b: Point): string {
  const drop = 56 + Math.abs(a.y - b.y) * 0.2;
  const y = Math.max(a.y, b.y) + drop;
  return `M ${a.x} ${a.y} C ${a.x + 70} ${a.y}, ${a.x + 70} ${y}, ${(a.x + b.x) / 2} ${y} S ${b.x - 70} ${b.y}, ${b.x} ${b.y}`;
}

export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The viewport that shows every rectangle in a box. */
export function fitViewport(rects: Rect[], width: number, height: number): Viewport {
  if (!rects.length) return { x: 16, y: 16, scale: 1 };
  const left = Math.min(...rects.map((r) => r.x)) - 24, top = Math.min(...rects.map((r) => r.y)) - 24;
  const right = Math.max(...rects.map((r) => r.x + r.w)) + 24, bottom = Math.max(...rects.map((r) => r.y + r.h)) + 56;
  const scale = Math.max(0.2, Math.min(1.2, (width - 16) / (right - left), (height - 16) / (bottom - top)));
  return { x: (width - (right - left) * scale) / 2 - left * scale, y: (height - (bottom - top) * scale) / 2 - top * scale, scale };
}
export const worldPoint = (p: Point, v: Viewport): Point => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale });
export function zoomViewport(v: Viewport, at: Point, delta: number): Viewport {
  const w = worldPoint(at, v), scale = Math.max(0.2, Math.min(2.5, v.scale * Math.exp(-delta * 0.002)));
  return { x: at.x - w.x * scale, y: at.y - w.y * scale, scale };
}

// ---------- ids and the add menu ----------

export function uniqueId(base: string, used: readonly string[]): string {
  const clean = base.replace(/[^A-Za-z0-9._-]/g, "") || "n";
  let id = clean;
  for (let n = 2; used.includes(id); n++) id = `${clean}${n}`;
  return id;
}
const usedIds = (data: ChainCanvasData) => [IN, OUT, ...data.graph.nodes.map((n) => n.id)];

/** What the add menu offers: effects and utilities. A canvas is never offered inside a canvas. */
export function addMenu(catalog: readonly CatalogEntry[]): CatalogEntry[] {
  return catalog.filter((m) => m.id !== "chaincanvas" && (m.category === "effect" || m.category === "utility"));
}

// ---------- commands: one gesture, one undo step ----------

const where = (ref: CanvasRef) => ({ owner: ref.owner, patch: ref.patch, canvas: ref.canvas });
const address = (ref: CanvasRef, node: string) => ({ owner: ref.owner, patch: ref.patch, canvas: ref.canvas, node });

export function addEffectCommand(ref: CanvasRef, data: ChainCanvasData, module: CatalogEntry, onEdge?: string): { id: string; command: Command } {
  const id = uniqueId(module.id, usedIds(data));
  return { id, command: { op: "add_insert", ...where(ref), node: { id, module: { id: module.id, version: module.version }, params: {} }, ...(onEdge ? { onEdge } : {}) } as Command };
}

/** A parallel branch of `module` on a wire: both into a new Blend. */
export function branchCommand(ref: CanvasRef, data: ChainCanvasData, edge: string, module: CatalogEntry, blendVersion: string): Command {
  const id = uniqueId(module.id, usedIds(data));
  const blend = uniqueId("blend", [...usedIds(data), id]);
  return { op: "add_branch", ...where(ref), edge, node: { id, module: { id: module.id, version: module.version }, params: {} }, blend: { id: blend, version: blendVersion } } as Command;
}

export type End = { node: string; port: string };

/**
 * A cable from an output to an input. When the target already reaches the source along undelayed wires (or is the
 * source itself), the cable is a feedback loop: a one-sample delay at gain 0.5 (a canvas compiles to one Faust
 * program, so its loops run per sample). Throws a refusal in words when the ports don't exist.
 */
export function connectCommand(ref: CanvasRef, data: ChainCanvasData, specOf: SpecOf, from: End, to: End): { command: Command; loop: boolean } {
  const nodeOf = (id: string) => data.graph.nodes.find((n) => n.id === id);
  const outs = (id: string) => id === IN ? [{ name: "out" } as PortSpec] : id === OUT ? [] : audioPorts(specOf(nodeOf(id)?.module.id ?? ""), "out");
  const ins = (id: string) => id === OUT ? [{ name: "in" } as PortSpec] : id === IN ? [] : audioPorts(specOf(nodeOf(id)?.module.id ?? ""), "in");
  if (from.node !== IN && !nodeOf(from.node)) throw new Error(`${from.node} is not in this canvas.`);
  if (to.node !== OUT && !nodeOf(to.node)) throw new Error(`${to.node} is not in this canvas.`);
  if (!outs(from.node).some((p) => p.name === from.port)) throw new Error(`${from.node} has no output ${from.port}.`);
  if (!ins(to.node).some((p) => p.name === to.port)) throw new Error(`${to.node} has no input ${to.port}.`);
  if (to.node === IN || from.node === OUT) throw new Error("A cable runs from an output to an input.");
  const loop = to.node !== OUT && from.node !== IN && closesLoop(data, from.node, to.node);
  const id = uniqueId(`e-${from.node}-${to.node}`, data.graph.edges.map((e) => e.id));
  return { loop, command: { op: "connect_audio", ...where(ref), id, from, to, delaySamples: loop ? LOOP_DELAY : 0, ...(loop ? { gain: LOOP_GAIN } : {}) } as Command };
}

export const disconnectCommand = (ref: CanvasRef, edge: string): Command => ({ op: "disconnect_audio", ...where(ref), edge } as Command);

/** A loop wire's gain (capped at 0.95) and delay (at least one sample). */
export function loopEdgeCommand(ref: CanvasRef, edge: string, change: { gain?: number; delaySamples?: number }): Command {
  return { op: "set_edge", ...where(ref), edge,
    ...(change.gain === undefined ? {} : { gain: Math.max(0, Math.min(CANVAS_FEEDBACK_MAX_GAIN, change.gain)) }),
    ...(change.delaySamples === undefined ? {} : { delaySamples: Math.max(LOOP_DELAY, Math.round(change.delaySamples)) }) } as Command;
}
/** An ordinary wire's level. */
export const edgeGainCommand = (ref: CanvasRef, edge: string, gain: number): Command => ({ op: "set_edge", ...where(ref), edge, gain: Math.max(0, Math.min(4, gain)) } as Command);

export const bypassCommand = (ref: CanvasRef, node: string, on: boolean): Command => ({ op: "set_bypass", address: address(ref, node), on } as Command);

/** Write the canvas's `data` (positions, mix, solo, macros): `apply_preset` with the current parameters and the new data. */
export function canvasDataCommand(ref: CanvasRef, module: { id: string; version: string }, params: Record<string, number>, data: Record<string, unknown>): Command {
  return { op: "apply_preset", address: { owner: ref.owner, patch: ref.patch, node: ref.canvas },
    preset: { schemaVersion: 1, id: "canvas-edit", name: "Canvas edit", module, params: { ...params }, data, tags: [], origin: "user", created: "2026-10-13" } } as Command;
}

/**
 * Take a node out: its mix, solo and macro targets go first (a dangling reference is refused), then the node, its wire healed.
 * Both steps are one envelope, so one undo.
 */
export function removeNodeCommands(ref: CanvasRef, module: { id: string; version: string }, params: Record<string, number>, raw: Record<string, unknown>, node: string): Command[] {
  const data = readCanvas(raw);
  const touches = data.solo === node || node in data.mix || data.macros.some((m) => m.targets.some((t) => t.node === node));
  return [...touches ? [canvasDataCommand(ref, module, params, forgetNode(raw, node))] : [], { op: "remove_insert", address: address(ref, node) } as Command];
}

// ---------- data writes: each returns the next raw `data` ----------

type Raw = Record<string, unknown>;
const macrosOf = (raw: Raw): CanvasMacro[] => readCanvas(raw).macros;
const withMacros = (raw: Raw, macros: CanvasMacro[]): Raw => ({ ...raw, macros: macros.filter((m) => m.name !== "" || m.targets.length > 0).sort((a, b) => a.slot - b.slot) });

/** The raw data with node `id` given the position `pos` (stored on the node, as the Routing window's layout is). */
export function withPos(raw: Raw, id: string, pos: Point): Raw {
  const graph = readCanvas(raw).graph;
  return { ...raw, graph: { ...graph, nodes: graph.nodes.map((n) => n.id === id ? { ...n, pos: { x: Math.round(pos.x), y: Math.round(pos.y) } } : n) } };
}
/** Mix 1 (fully wet) is the default, so it is not stored. */
export function withMix(raw: Raw, id: string, mix: number): Raw {
  const current = { ...readCanvas(raw).mix };
  const v = Math.max(0, Math.min(1, mix));
  if (v >= 1) delete current[id]; else current[id] = v;
  return { ...raw, mix: current };
}
export function withSolo(raw: Raw, id: string | undefined): Raw {
  const { solo: _s, ...rest } = raw;
  void _s;
  return id === undefined ? rest : { ...rest, solo: id };
}
export function withMacroName(raw: Raw, slot: number, name: string): Raw {
  const macros = macrosOf(raw);
  const found = macros.find((m) => m.slot === slot);
  return withMacros(raw, found ? macros.map((m) => m.slot === slot ? { ...m, name } : m) : [...macros, { slot, name, targets: [] }]);
}

/** Add a target for macro `slot`, or take it out again when that node and parameter are already mapped. */
export function withMacroTarget(raw: Raw, slot: number, target: CanvasMacroTarget): Raw {
  const macros = macrosOf(raw);
  const found = macros.find((m) => m.slot === slot);
  const same = (t: CanvasMacroTarget) => t.node === target.node && t.param === target.param;
  if (!found) return withMacros(raw, [...macros, { slot, name: "", targets: [target] }]);
  const targets = found.targets.some(same) ? found.targets.filter((t) => !same(t)) : [...found.targets, target];
  return withMacros(raw, macros.map((m) => m.slot === slot ? { ...m, targets } : m));
}
export function withTargetEdit(raw: Raw, slot: number, index: number, change: Partial<Pick<CanvasMacroTarget, "min" | "max" | "invert">>): Raw {
  return withMacros(raw, macrosOf(raw).map((m) => m.slot !== slot ? m : { ...m, targets: m.targets.map((t, i) => i === index ? { ...t, ...change } : t) }));
}
export function withoutTarget(raw: Raw, slot: number, index: number): Raw {
  return withMacros(raw, macrosOf(raw).map((m) => m.slot !== slot ? m : { ...m, targets: m.targets.filter((_, i) => i !== index) }));
}
/** Drop every reference to a node (before it is removed). */
export function forgetNode(raw: Raw, id: string): Raw {
  const data = readCanvas(raw);
  const { solo: _s, ...rest } = raw;
  void _s;
  const mix = { ...data.mix };
  delete mix[id];
  const next: Raw = { ...rest, mix, macros: data.macros.map((m) => ({ ...m, targets: m.targets.filter((t) => t.node !== id) })).filter((m) => m.name !== "" || m.targets.length > 0) };
  return data.solo !== undefined && data.solo !== id ? { ...next, solo: data.solo } : next;
}

/** A starting target for a parameter: from its current value towards the far end of its range (back to the near end when it already sits there). */
export function defaultTarget(node: string, param: ModuleSpec["params"][number], current: number | undefined): CanvasMacroTarget {
  const value = current ?? param.default;
  const far = value - param.min >= param.max - value ? param.min : param.max;
  return { node, param: param.name, min: value, max: far, curve: param.curve === "log" ? "logarithmic" : "linear", invert: false };
}

/** The parameters a macro may move: the ones a user edits and a cable may target. */
export const mappableParams = (spec: ModuleSpec | undefined) => (spec?.params ?? []).filter((p) => p.caps.editable && p.caps.cablable && p.control === "continuous");

// ---------- loop timing ----------

export const samplesToMs = (samples: number, rate = SAMPLE_RATE) => samples / rate * 1000;
export const msToSamples = (ms: number, rate = SAMPLE_RATE) => Math.max(LOOP_DELAY, Math.round(ms * rate / 1000));

/** The wire the spectrum tap reads: its 1-based index over the canvas's edges (0 is off). */
export function tapIndex(data: ChainCanvasData, edge: string | undefined): number {
  const i = edge === undefined ? -1 : data.graph.edges.findIndex((e) => e.id === edge);
  return i < 0 ? 0 : i + 1;
}

export type { PatchNode };
export { CANVAS_MACROS };
