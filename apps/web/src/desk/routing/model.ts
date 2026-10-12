// The Routing view's graph and gestures. Layout belongs to the view, never to the song.
import { addressKey, instrumentRoot, ownerKey, patchAt, portsOf, type Command, type NodeAddress, type Patch, type PatchSlot, type PortSpec, type Song } from "@creation-studio/synth";
import type { Owner } from "../../pages/Synth/fx.ts";
import { ownerRefOf } from "../../pages/Synth/hqfx.ts";
import { specOf } from "../catalog.ts";
import { actionCommands, checkedCommands, mixerStrips, planAction, type CommandPlan, type MixerAction } from "../mixer/model.ts";
import { planGraph } from "../../../../../packages/synth/src/engine/graph.ts";

export type Point = { x: number; y: number };
export type Positions = Record<string, Point>;
export type Viewport = Point & { scale: number };
export type GraphNode = Point & { id: string; name: string; owner: Owner; patch: PatchSlot; node: string; address?: NodeAddress; ports: PortSpec[]; bypass: boolean; width: number; height: number; root: boolean };
export type Endpoint = { node: string; port?: string };
export type GraphWire = { id: string; kind: "audio" | "output" | "send" | "key" | "source"; from: Endpoint; to: Endpoint; name: string; owner: Owner; patch?: PatchSlot; edge?: string; delaySamples: number; gain?: number; bus?: string; on: boolean };
export type RoutingGraph = { nodes: GraphNode[]; wires: GraphWire[]; columns: { id: string; name: string; kind: string; owner: Owner; x: number }[] };
export const nodeKey = (owner: Owner, patch: PatchSlot, node: string) => addressKey({ owner: ownerRefOf(owner), patch, node });
const endPort = (direction: "in" | "out"): PortSpec => ({ name: direction, direction, kind: "audio", channels: 2, role: "main", optional: false });
const unique = (base: string, used: readonly string[]) => { let id = base; for (let i = 2; used.includes(id); i++) id = `${base}-${i}`; return id; };

/** Every real module and implicit patch end, plus owner outputs, sends, pad sources and keys. */
export function routingGraph(song: Song): RoutingGraph {
  const graph: RoutingGraph = { nodes: [], wires: [], columns: [] };
  const strips = mixerStrips(song);
  strips.forEach((strip, column) => {
    const owner = strip.owner, x = 48 + column * 264;
    graph.columns.push({ id: strip.key, name: strip.name, kind: strip.kind, owner, x });
    let y = 100;
    const addPatch = (patch: Patch, slot: PatchSlot) => {
      const root = slot === "instrument" ? instrumentRoot(patch) : undefined;
      const audio = patch.edges.filter((e) => e.kind === "audio" && "port" in e.to);
      const instrumentOrder = slot === "instrument" ? planGraph(patch.nodes.map((n) => ({ id: n.id, ports: specOf(n.module.id)?.ports ?? [], latency: 0 })), audio as Parameters<typeof planGraph>[1]).order : [];
      const ordered = slot === "inserts" ? strip.slots.map((s) => s.node) : [...new Set([...(root ? [root.id] : []), ...instrumentOrder, ...patch.nodes.map((n) => n.id)])].map((id) => patch.nodes.find((n) => n.id === id)!);
      const hasInput = slot === "inserts" || patch.edges.some((e) => e.from.node === "in");
      const ids = [...(hasInput ? ["in"] : []), ...ordered.map((n) => n.id), "out"];
      for (const id of ids) {
        const node = patch.nodes.find((n) => n.id === id), spec = node && specOf(node.module.id);
        const ports = node ? (spec ? [...portsOf(spec, "in"), ...portsOf(spec, "out")] : []) : [endPort(id === "in" ? "out" : "in")];
        const height = Math.max(72, 38 + Math.max(ports.filter((p) => p.direction === "in").length, ports.filter((p) => p.direction === "out").length) * 22);
        graph.nodes.push({ id: nodeKey(owner, slot, id), owner, patch: slot, node: id, name: spec?.name ?? node?.module.id ?? (id === "in" ? slot === "instrument" ? "Instrument signal" : "Insert input" : slot === "instrument" ? "Instrument output" : "Strip output"), ports, bypass: node?.bypass ?? false, root: id === root?.id, ...(node ? { address: { owner: ownerRefOf(owner), patch: slot, node: id } } : {}), x, y, width: 172, height });
        y += height + 40;
      }
      for (const e of audio) graph.wires.push({ id: `${ownerKey(ownerRefOf(owner))}/${slot}/edge/${e.id}`, kind: "audio", owner, patch: slot, edge: e.id, from: { node: nodeKey(owner, slot, e.from.node), port: e.from.port }, to: { node: nodeKey(owner, slot, e.to.node), port: "port" in e.to ? e.to.port : undefined }, name: `${strip.name}: ${e.from.node}.${e.from.port} to ${e.to.node}.${"port" in e.to ? e.to.port : ""}`, delaySamples: e.delaySamples, gain: e.gain, on: true });
      // Empty insert patches pass through. A root-only instrument makes its own signal.
      const effects = patch.nodes.filter((n) => n.id !== root?.id && specOf(n.module.id)?.category !== "modulator");
      if (!audio.length && !effects.length && (slot === "inserts" || root)) {
        graph.wires.push({ id: `${strip.key}/${slot}/implicit`, kind: "audio", owner, patch: slot, from: { node: nodeKey(owner, slot, root?.id ?? "in"), port: "out" }, to: { node: nodeKey(owner, slot, "out"), port: "in" }, name: `${strip.name}: implicit ${slot} signal`, delaySamples: 0, on: true });
      }
    };
    const instrument = patchAt(song, ownerRefOf(owner), "instrument");
    if (instrument) {
      addPatch(instrument, "instrument");
      graph.wires.push({ id: `${strip.key}/instrument-to-inserts`, kind: "source", owner, from: { node: nodeKey(owner, "instrument", "out") }, to: { node: nodeKey(owner, "inserts", "in") }, name: `${strip.name}: instrument to inserts`, delaySamples: 0, on: true });
    }
    addPatch(patchAt(song, ownerRefOf(owner), "inserts")!, "inserts");
    if (owner.kind !== "master") {
      const target: Owner = strip.output ? { kind: "bus", id: strip.output } : { kind: "master", id: "master" };
      const from = { node: nodeKey(owner, "inserts", "out") };
      graph.wires.push({ id: `${strip.key}/output`, kind: "output", owner, from, to: { node: nodeKey(target, "inserts", "in") }, name: `${strip.name} output to ${strips.find((s) => s.key === ownerKey(ownerRefOf(target)))?.name ?? "Master"}`, delaySamples: 0, on: true });
      for (const send of strip.sends) graph.wires.push({ id: `${strip.key}/send/${send.bus}`, kind: "send", owner, from, to: { node: nodeKey({ kind: "bus", id: send.bus }, "inserts", "in") }, name: `${strip.name} send to ${song.buses.find((b) => b.id === send.bus)?.name ?? send.bus}, ${send.pre ? "before" : "after"} fader, ${send.levelDb} dB${send.on ? "" : ", off"}`, delaySamples: 0, bus: send.bus, on: send.on });
    }
    if (strip.source) graph.wires.push({ id: `${strip.key}/pad`, kind: "source", owner, from: { node: nodeKey({ kind: "channel", id: strip.source.channel }, "instrument", instrumentRoot(song.channels.find((c) => c.id === strip.source!.channel)?.instrument)?.id ?? "inst") }, to: { node: nodeKey(owner, "inserts", "in") }, name: `Pad ${strip.source.pad} to ${strip.name}`, delaySamples: 0, on: true });
    for (const slot of ["instrument", "inserts"] as const) for (const node of patchAt(song, ownerRefOf(owner), slot)?.nodes ?? []) {
      if (!node.key) continue;
      const source = { ...node.key.from } as Owner;
      for (const port of specOf(node.module.id)?.ports.filter((p) => p.role === "key") ?? []) graph.wires.push({ id: `${strip.key}/${slot}/${node.id}/key/${port.name}`, kind: "key", owner, from: { node: nodeKey(source, "inserts", "out") }, to: { node: nodeKey(owner, slot, node.id), port: port.name }, name: `${node.key.from.id}, ${node.key.tap === "pre" ? "before" : "after"} fader to ${node.module.id} key`, delaySamples: 0, on: true });
    }
  });
  return graph;
}

type SharedAction = Extract<MixerAction, { type: "remove-insert" | "move" | "bypass" | "key" | "output" | "send" | "remove-send" }>;
export type RoutingAction = SharedAction
  | { type: "insert" | "branch"; owner: Owner; patch: PatchSlot; module: string; edge?: string }
  | { type: "connect"; from: Endpoint; to: Endpoint; delaySamples?: number; gain?: number }
  | { type: "disconnect"; owner: Owner; patch: PatchSlot; edge?: string }
  | { type: "edge"; owner: Owner; patch: PatchSlot; edge: string; delaySamples?: number; gain?: number };

/** The store's own envelope validation supplies cycle/refusal words; the catalog checks actual ports. */
export function routingCommands(song: Song, action: RoutingAction): Command[] {
  if (action.type === "move" && action.address.patch === "instrument" && instrumentRoot(patchAt(song, action.address.owner, "instrument"))?.id === action.address.node) {
    throw new Error("The instrument itself can't be moved this way; move its effects instead.");
  }
  if (action.type === "connect") {
    const graph = routingGraph(song), from = graph.nodes.find((n) => n.id === action.from.node), to = graph.nodes.find((n) => n.id === action.to.node);
    if (!from || !to) throw new Error("That node is no longer in the song.");
    if (from.patch !== to.patch || ownerKey(ownerRefOf(from.owner)) !== ownerKey(ownerRefOf(to.owner))) throw new Error("Audio cables stay within one patch. Use the output, send or key picker between strips.");
    const output = from.ports.find((p) => p.name === action.from.port && p.direction === "out"), input = to.ports.find((p) => p.name === action.to.port && p.direction === "in");
    if (!output) throw new Error(`${from.node} has no output "${action.from.port ?? ""}".`);
    if (!input) throw new Error(`${to.node} has no input "${action.to.port ?? ""}".`);
    if (output.kind !== "audio") throw new Error(`Cable is audio but ${from.node}.${output.name} is ${output.kind}.`);
    if (input.kind !== "audio") throw new Error(`Cable is audio but ${to.node}.${input.name} is ${input.kind}.`);
    const patch = patchAt(song, ownerRefOf(from.owner), from.patch)!;
    return [{ op: "connect_audio", owner: ownerRefOf(from.owner), patch: from.patch, id: unique(`e-${from.node}-${to.node}`, patch.edges.map((e) => e.id)), from: { node: from.node, port: output.name }, to: { node: to.node, port: input.name }, delaySamples: action.delaySamples ?? 0, ...(action.gain === undefined ? {} : { gain: action.gain }) }];
  }
  if (action.type === "disconnect") {
    if (!action.edge) throw new Error("This implicit signal has no wire to delete. Insert an effect to create editable wires.");
    return [{ op: "disconnect_audio", owner: ownerRefOf(action.owner), patch: action.patch, edge: action.edge }];
  }
  if (action.type === "edge") return [{ op: "set_edge", owner: ownerRefOf(action.owner), patch: action.patch, edge: action.edge, delaySamples: action.delaySamples, gain: action.gain }];
  if (action.type === "insert" || action.type === "branch") {
    const patch = patchAt(song, ownerRefOf(action.owner), action.patch);
    if (!patch) throw new Error("That patch is no longer in the song.");
    // Reuse the Mixer's inventory checks and node/Blend construction, then scope ids to this patch.
    const command = actionCommands(song, action.type === "insert" ? { ...action, type: "insert" } : { ...action, type: "branch", edge: action.edge ?? "implicit" })[0]!;
    if (command.op !== "add_insert" && command.op !== "add_branch") throw new Error("Choose an effect or utility for an insert.");
    const node = { ...command.node, id: unique(action.module, patch.nodes.map((n) => n.id)) };
    if (command.op === "add_insert") return [{ ...command, patch: action.patch, node }];
    const blend = { ...command.blend, id: unique("blend", [...patch.nodes.map((n) => n.id), node.id]) };
    if (action.edge) return [{ ...command, patch: action.patch, node, blend }];
    const wire = routingGraph(song).wires.find((w) => w.kind === "audio" && !w.edge && w.patch === action.patch && ownerKey(ownerRefOf(w.owner)) === ownerKey(ownerRefOf(action.owner)));
    if (!wire) throw new Error("Choose a wire for the parallel branch.");
    const connect = routingCommands(song, { type: "connect", from: wire.from, to: wire.to })[0]!;
    if (connect.op !== "connect_audio") throw new Error("Choose a wire for the parallel branch.");
    return [connect, { ...command, patch: action.patch, edge: connect.id, node, blend }];
  }
  return actionCommands(song, action as SharedAction);
}

export function planRoutingAction(song: Song, action: RoutingAction): CommandPlan {
  // The shared gestures keep the Mixer's checks and refusal words intact.
  if (!["insert", "branch", "connect", "disconnect", "edge", "move"].includes(action.type)) return planAction(song, action as SharedAction);
  try { return checkedCommands(song, routingCommands(song, action)); }
  catch (error) { return { commands: [], problem: error instanceof Error ? error.message : "The routing edit was refused." }; }
}

export const placedNode = (node: GraphNode, positions: Positions): GraphNode => ({ ...node, ...(positions[node.id] ?? {}) });
export function portPoint(node: GraphNode, port?: string, direction: "in" | "out" = "out"): Point {
  const p = node.ports.find((p) => p.name === port), dir = p?.direction ?? direction;
  const index = p ? node.ports.filter((v) => v.direction === dir).findIndex((v) => v.name === port) : -1;
  return { x: node.x + (dir === "out" ? node.width : 0), y: node.y + (index < 0 ? node.height / 2 : 40 + index * 22) };
}
export function wirePath(from: Point, to: Point): string {
  const bend = Math.max(48, Math.abs(to.x - from.x) * 0.45);
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
}
export function fitViewport(graph: RoutingGraph, positions: Positions, width: number, height: number): Viewport {
  const nodes = graph.nodes.map((n) => placedNode(n, positions));
  if (!nodes.length) return { x: 24, y: 24, scale: 1 };
  const left = Math.min(...nodes.map((n) => n.x)) - 48, top = Math.min(40, ...nodes.map((n) => n.y)) - 24;
  const right = Math.max(...nodes.map((n) => n.x + n.width)) + 80, bottom = Math.max(...nodes.map((n) => n.y + n.height)) + 40;
  const scale = Math.max(0.001, Math.min(1, (width - 32) / (right - left), (height - 32) / (bottom - top)));
  return { x: (width - (right - left) * scale) / 2 - left * scale, y: (height - (bottom - top) * scale) / 2 - top * scale, scale };
}
export const worldPoint = (point: Point, view: Viewport): Point => ({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale });
export function zoomViewport(view: Viewport, point: Point, delta: number): Viewport {
  const world = worldPoint(point, view), scale = Math.max(0.001, Math.min(2.5, view.scale * Math.exp(-delta * 0.002)));
  return { x: point.x - world.x * scale, y: point.y - world.y * scale, scale };
}
