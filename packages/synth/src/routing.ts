// Routing and preset commands (DK1c, `docs/reviews/how-it-works-2026-10-11.md` §7.5, §7.11): the domain
// verbs every routing gesture sends, so no view rewrites a whole patch by hand. Each expands into the
// four primitives against the song as it is, so undo inverts it exactly and validation checks the result.
// Deleting a track or a bus cleans every reference through the walker (refs.ts).
import { z } from "zod";
import { Id } from "./schema/common.ts";
import { canvasGraph, instrumentRoot, NodeAddress, OwnerRef, patchAt, PatchSlot } from "./schema/address.ts";
import { canvasNodeId } from "./schema/chaincanvas.ts";
import { PATCH_IN, PATCH_OUT, type Patch, type PatchEdge, type PatchNode } from "./schema/patch.ts";
import { ModulePreset } from "./schema/preset.ts";
import { chainPatch } from "./schema/upgrade.ts";
import { moduleMajor } from "./schema/module.ts";
import type { Song } from "./schema/song.ts";
import { refsTo, refsToOwner, type Ref } from "./refs.ts";
import type { Primitive } from "./commands.ts";

/** A routing command that cannot apply; commands.ts turns it into InvalidCommandError. */
export class RoutingError extends Error {}

const NewNode = z.object({ id: Id, module: z.object({ id: Id, version: z.string() }), params: z.record(z.number()).default({}), data: z.record(z.unknown()).optional() });
const PortRef = z.object({ node: Id, port: z.string().min(1) });
const SendOwner = z.discriminatedUnion("kind", [z.object({ kind: z.literal("channel"), id: Id }), z.object({ kind: z.literal("bus"), id: Id })]);
const KeyFrom = SendOwner;

export const RoutingCommand = z.discriminatedUnion("op", [
  /** Put an effect on a wire (`onEdge`), or at the end of the chain (just before `out`). */
  z.object({ op: z.literal("add_insert"), owner: OwnerRef, patch: PatchSlot.default("inserts"), canvas: Id.optional(), node: NewNode, onEdge: Id.optional() }),
  /** Take an effect out; its wire is healed (what fed it feeds what it fed), and its cables go with it. */
  z.object({ op: z.literal("remove_insert"), address: NodeAddress }),
  /** Move an effect onto another wire of the same patch. */
  z.object({ op: z.literal("move_insert"), address: NodeAddress, onEdge: Id }),
  /** A parallel branch on a wire: the module beside the dry path, both into a new Blend at 50 %. Runs once the graph engine is here. */
  z.object({ op: z.literal("add_branch"), owner: OwnerRef, patch: PatchSlot.default("inserts"), canvas: Id.optional(), edge: Id, node: NewNode, blend: z.object({ id: Id, version: z.string() }) }),
  z.object({ op: z.literal("connect_audio"), owner: OwnerRef, patch: PatchSlot.default("inserts"), canvas: Id.optional(), id: Id, from: PortRef, to: PortRef, delaySamples: z.number().int().min(0).default(0), gain: z.number().min(0).max(4).optional() }),
  z.object({ op: z.literal("disconnect_audio"), owner: OwnerRef, patch: PatchSlot.default("inserts"), canvas: Id.optional(), edge: Id }),
  z.object({ op: z.literal("set_edge"), owner: OwnerRef, patch: PatchSlot.default("inserts"), canvas: Id.optional(), edge: Id, delaySamples: z.number().int().min(0).optional(), gain: z.number().min(0).max(4).optional() }),
  /** Several parameters of one node in one step (an EQ handle moves frequency and gain together). */
  z.object({ op: z.literal("set_params"), address: NodeAddress, params: z.record(z.number()) }),
  z.object({ op: z.literal("set_bypass"), address: NodeAddress, on: z.boolean() }),
  z.object({ op: z.literal("set_key"), address: NodeAddress, from: KeyFrom.nullable(), tap: z.enum(["pre", "post"]).default("pre") }),
  z.object({ op: z.literal("add_bus"), bus: z.object({ id: Id, name: z.string().min(1).max(60), kind: z.enum(["return", "group"]) }) }),
  /** Remove a bus: what used it outputs to the master, sends and keys to it go, and its cables go. */
  z.object({ op: z.literal("remove_bus"), id: Id }),
  z.object({ op: z.literal("set_output"), owner: SendOwner, to: Id.nullable() }),
  z.object({ op: z.literal("add_send"), owner: SendOwner, bus: Id, levelDb: z.number().min(-96).max(12).default(-12), pre: z.boolean().default(false), on: z.boolean().default(true) }),
  z.object({ op: z.literal("remove_send"), owner: SendOwner, bus: Id }),
  z.object({ op: z.literal("set_send"), owner: SendOwner, bus: Id, levelDb: z.number().min(-96).max(12).optional(), pre: z.boolean().optional(), on: z.boolean().optional() }),
  /** Delete a track and everything that only made sense with it (notes, its audio patterns and their blocks, cables, note-clock shapes, keys, ducks). */
  z.object({ op: z.literal("remove_track"), channel: Id }),
  /** Route pad `pad` of a Drum Kit track to track `channel` (it then plays only that pad), or back to the kit (`source: null`). */
  z.object({ op: z.literal("set_pad_output"), channel: Id, source: z.object({ channel: Id, pad: z.number().int().min(1).max(8) }).nullable() }),
  /**
   * Chain Canvas: record the compiled Faust program of an outer canvas node (`data.compiled = {hash, structure}`), keeping its
   * graph, parameters and other data. Sent quietly by the page when a compile it asked for is ready (no undo step of its own).
   */
  z.object({ op: z.literal("set_canvas_compiled"), address: NodeAddress, hash: z.string().regex(/^[a-f0-9]{64}$/), structure: z.string().max(200_000) }),
  /** Apply a module preset to a node: its parameters replace the node's (the rest return to defaults); its data, when it has some, replaces the node's. */
  z.object({ op: z.literal("apply_preset"), address: NodeAddress, preset: ModulePreset }),
]);
export type RoutingCommand = z.infer<typeof RoutingCommand>;
export const ROUTING_OPS = new Set(RoutingCommand.options.map((o) => o.shape.op.value));

// ---------- helpers ----------

const ownerName = (o: OwnerRef) => (o.kind === "master" ? "the master" : `${o.kind} ${o.id}`);

/**
 * The patch a verb edits: the owner's patch, or (with `canvas`) the inner graph of that Chain Canvas node, as a patch
 * with no macros. One level only.
 */
function patchOf(song: Song, owner: OwnerRef, slot: PatchSlot, canvas?: string): Patch {
  const p = patchAt(song, owner, slot);
  if (!p) throw new RoutingError(`${ownerName(owner)} has no ${slot} patch.`);
  if (canvas === undefined) return p;
  const graph = canvasGraph(nodeOf(p, canvas, ownerName(owner)));
  if (graph === undefined) throw new RoutingError(`${canvas} isn't a Chain Canvas.`);
  return { nodes: graph.nodes, edges: graph.edges, macros: [] };
}

/** The primitive that writes a whole patch back to its owner; with `canvas`, the patch is that canvas's inner graph. */
function writePatch(song: Song, owner: OwnerRef, slot: PatchSlot, patch: Patch, canvas?: string): Primitive {
  if (canvas !== undefined) {
    const outer = patchOf(song, owner, slot);
    const nodes = outer.nodes.map((n) => (n.id !== canvas ? n : { ...n, state: { ...n.state, data: { ...n.state.data, graph: { nodes: patch.nodes, edges: patch.edges } } } }));
    return writePatch(song, owner, slot, { ...outer, nodes });
  }
  if (owner.kind === "master") return { op: "set", field: "master", value: { ...song.master, inserts: patch } };
  if (owner.kind === "bus") return { op: "update", coll: "buses", id: owner.id, patch: { inserts: patch } };
  return { op: "update", coll: "channels", id: owner.id, patch: { [slot]: patch } };
}

const nodeOf = (patch: Patch, id: string, where: string): PatchNode => {
  const n = patch.nodes.find((x) => x.id === id);
  if (!n) throw new RoutingError(`${where} has no node ${id}.`);
  return n;
};

/** A fresh edge id from its ends, with a suffix if that id is taken. */
function edgeId(patch: Patch, from: string, to: string): string {
  const base = `e-${from}-${to}`;
  const used = new Set(patch.edges.map((e) => e.id));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

const audioEdge = (patch: Patch, from: { node: string; port: string }, to: { node: string; port: string }, more: Partial<PatchEdge> = {}): PatchEdge =>
  ({ id: edgeId(patch, from.node, to.node), kind: "audio", from, to, delaySamples: 0, ...more });

const isAudio = (e: PatchEdge) => e.kind === "audio" && "port" in e.to;
const main = (node: string, port: "in" | "out") => ({ node, port: node === PATCH_IN ? "out" : node === PATCH_OUT ? "in" : port });

/** The wire a new effect goes on when none is named: the one edge into `out` (or a fresh path when the patch has none). */
function defaultWire(patch: Patch, slot: PatchSlot, where: string): PatchEdge | "fresh" {
  const intoOut = patch.edges.filter((e) => isAudio(e) && e.to.node === PATCH_OUT);
  if (intoOut.length === 1) return intoOut[0]!;
  if (intoOut.length === 0 && patch.edges.filter(isAudio).length === 0) return "fresh";
  throw new RoutingError(`${where} has ${intoOut.length} wires into its output; say which wire the effect goes on.`);
}

/** The patch with `node` placed on a wire. */
function placeOn(patch: Patch, slot: PatchSlot, node: PatchNode, wire: PatchEdge | "fresh"): Patch {
  const p: Patch = { ...patch, nodes: [...patch.nodes, node], edges: [...patch.edges] };
  if (wire === "fresh") {
    const start = slot === "instrument" ? instrumentRoot(patch)?.id : PATCH_IN;
    if (start === undefined) throw new RoutingError("An instrument patch needs its instrument before an effect.");
    p.edges.push(audioEdge(p, main(start, "out"), main(node.id, "in")));
    p.edges.push(audioEdge(p, main(node.id, "out"), main(PATCH_OUT, "in")));
    return p;
  }
  p.edges = p.edges.filter((e) => e.id !== wire.id);
  p.edges.push(audioEdge(p, wire.from, main(node.id, "in")));
  p.edges.push(audioEdge(p, main(node.id, "out"), "port" in wire.to ? wire.to : main(PATCH_OUT, "in")));
  return p;
}

/** The patch without `id`: its edges go; a wire through it is healed (each source feeds each destination). */
function takeOut(patch: Patch, id: string): Patch {
  const ins = patch.edges.filter((e) => isAudio(e) && e.to.node === id && (e.to as { port: string }).port === "in");
  const outs = patch.edges.filter((e) => isAudio(e) && e.from.node === id && e.from.port === "out");
  const kept = patch.edges.filter((e) => e.from.node !== id && e.to.node !== id);
  const p: Patch = { ...patch, nodes: patch.nodes.filter((n) => n.id !== id), edges: kept, macros: patch.macros.map((m) => ({ ...m, targets: m.targets.filter((t) => t.target.node !== id) })) };
  for (const a of ins) for (const b of outs) {
    if (p.edges.some((e) => isAudio(e) && e.from.node === a.from.node && e.from.port === a.from.port && e.to.node === b.to.node && (e.to as { port: string }).port === (b.to as { port: string }).port)) continue;
    p.edges.push(audioEdge(p, a.from, b.to as { node: string; port: string }));
  }
  return p;
}

/** Remove the cables (connections) among these references. */
const removeCables = (refs: Ref[]): Primitive[] =>
  [...new Set(refs.filter((r) => r.path[0] === "connections").map((r) => String(r.path[1])))].map((id) => ({ op: "remove" as const, coll: "connections", id }));

/** Every patch of the song with its owner and slot. */
function* patches(song: Song): Generator<{ owner: OwnerRef; slot: PatchSlot; patch: Patch }> {
  for (const c of song.channels) {
    if (c.instrument) yield { owner: { kind: "channel", id: c.id }, slot: "instrument", patch: c.instrument };
    yield { owner: { kind: "channel", id: c.id }, slot: "inserts", patch: c.inserts };
  }
  for (const b of song.buses) yield { owner: { kind: "bus", id: b.id }, slot: "inserts", patch: b.inserts };
  yield { owner: { kind: "master" }, slot: "inserts", patch: song.master.inserts };
}

const sendsOf = (song: Song, o: z.infer<typeof SendOwner>) => {
  const x = o.kind === "channel" ? song.channels.find((c) => c.id === o.id) : song.buses.find((b) => b.id === o.id);
  if (!x) throw new RoutingError(`No ${o.kind} ${o.id}.`);
  return x.sends;
};
const sendsWrite = (o: z.infer<typeof SendOwner>, sends: Song["channels"][number]["sends"]): Primitive => ({ op: "update", coll: o.kind === "channel" ? "channels" : "buses", id: o.id, patch: { sends } });

// ---------- expansion ----------

export function expandRouting(song: Song, c: RoutingCommand): Primitive[] {
  switch (c.op) {
    case "add_insert": {
      const patch = patchOf(song, c.owner, c.patch, c.canvas), where = `${ownerName(c.owner)}'s ${c.canvas ?? c.patch}`;
      const slot = c.canvas === undefined ? c.patch : "inserts";
      if (patch.nodes.some((n) => n.id === c.node.id) || c.node.id === PATCH_IN || c.node.id === PATCH_OUT) throw new RoutingError(`${where} already has a node called ${c.node.id}.`);
      const wire = c.onEdge === undefined ? defaultWire(patch, slot, where) : patch.edges.find((e) => e.id === c.onEdge && isAudio(e));
      if (wire === undefined) throw new RoutingError(`${where} has no wire ${c.onEdge}.`);
      const node: PatchNode = { id: c.node.id, module: c.node.module, state: { params: c.node.params, data: c.node.data ?? {} }, bypass: false };
      return [writePatch(song, c.owner, c.patch, placeOn(patch, slot, node, wire), c.canvas)];
    }
    case "remove_insert": {
      const { owner, patch: slot, node, canvas } = c.address;
      const patch = patchOf(song, owner, slot, canvas);
      nodeOf(patch, node, ownerName(owner));
      if (canvas === undefined && slot === "instrument" && instrumentRoot(patch)?.id === node) throw new RoutingError("The instrument itself can't be removed this way; change the track's instrument instead.");
      // Cables name an inner node by its flattened id (`cc1:eq`).
      const address = canvas === undefined ? c.address : { owner, patch: slot, node: canvasNodeId(canvas, node) };
      return [writePatch(song, owner, slot, takeOut(patch, node), canvas), ...removeCables(refsTo(song, { kind: "node", address }))];
    }
    case "move_insert": {
      const { owner, patch: slot, node, canvas } = c.address;
      const patch = patchOf(song, owner, slot, canvas);
      const n = nodeOf(patch, node, ownerName(owner));
      const wire = patch.edges.find((e) => e.id === c.onEdge && isAudio(e));
      if (!wire) throw new RoutingError(`${ownerName(owner)} has no wire ${c.onEdge}.`);
      if (wire.from.node === node || wire.to.node === node) throw new RoutingError(`${node} is already on that wire.`);
      const without = takeOut(patch, node);
      // Healing may have replaced the target wire's id only if it touched the node, which was refused above.
      return [writePatch(song, owner, slot, placeOn({ ...without, macros: patch.macros }, canvas === undefined ? slot : "inserts", n, without.edges.find((e) => e.id === wire.id)!), canvas)];
    }
    case "add_branch": {
      const patch = patchOf(song, c.owner, c.patch, c.canvas), where = `${ownerName(c.owner)}'s ${c.canvas ?? c.patch}`;
      const e = patch.edges.find((x) => x.id === c.edge && isAudio(x));
      if (!e) throw new RoutingError(`${where} has no wire ${c.edge}.`);
      for (const id of [c.node.id, c.blend.id]) if (patch.nodes.some((n) => n.id === id)) throw new RoutingError(`${where} already has a node called ${id}.`);
      const fx: PatchNode = { id: c.node.id, module: c.node.module, state: { params: c.node.params, data: c.node.data ?? {} }, bypass: false };
      const blend: PatchNode = { id: c.blend.id, module: { id: "blend", version: c.blend.version }, state: { params: { mix: 0.5 }, data: {} }, bypass: false };
      const p: Patch = { ...patch, nodes: [...patch.nodes, fx, blend], edges: patch.edges.filter((x) => x.id !== e.id) };
      p.edges.push(audioEdge(p, e.from, main(blend.id, "in")));
      p.edges.push(audioEdge(p, e.from, main(fx.id, "in")));
      p.edges.push(audioEdge(p, main(fx.id, "out"), { node: blend.id, port: "b" }));
      p.edges.push(audioEdge(p, main(blend.id, "out"), e.to as { node: string; port: string }));
      return [writePatch(song, c.owner, c.patch, p, c.canvas)];
    }
    case "connect_audio": {
      const patch = patchOf(song, c.owner, c.patch, c.canvas);
      if (patch.edges.some((e) => e.id === c.id)) throw new RoutingError(`There is already a wire called ${c.id}.`);
      if (patch.edges.some((e) => isAudio(e) && e.from.node === c.from.node && e.from.port === c.from.port && e.to.node === c.to.node && (e.to as { port: string }).port === c.to.port)) throw new RoutingError("Those two ports are already wired.");
      const edge: PatchEdge = { id: c.id, kind: "audio", from: c.from, to: c.to, delaySamples: c.delaySamples, ...(c.gain === undefined ? {} : { gain: c.gain }) };
      return [writePatch(song, c.owner, c.patch, { ...patch, edges: [...patch.edges, edge] }, c.canvas)];
    }
    case "disconnect_audio": {
      const patch = patchOf(song, c.owner, c.patch, c.canvas);
      if (!patch.edges.some((e) => e.id === c.edge)) throw new RoutingError(`No wire ${c.edge}.`);
      return [writePatch(song, c.owner, c.patch, { ...patch, edges: patch.edges.filter((e) => e.id !== c.edge) }, c.canvas)];
    }
    case "set_edge": {
      const patch = patchOf(song, c.owner, c.patch, c.canvas);
      if (!patch.edges.some((e) => e.id === c.edge)) throw new RoutingError(`No wire ${c.edge}.`);
      const edges = patch.edges.map((e) => (e.id !== c.edge ? e : { ...e, ...(c.delaySamples === undefined ? {} : { delaySamples: c.delaySamples }), ...(c.gain === undefined ? {} : { gain: c.gain }) }));
      return [writePatch(song, c.owner, c.patch, { ...patch, edges }, c.canvas)];
    }
    case "set_params":
    case "set_bypass":
    case "set_key":
    case "apply_preset": {
      const { owner, patch: slot, node, canvas } = c.address;
      const patch = patchOf(song, owner, slot, canvas);
      const n = nodeOf(patch, node, ownerName(owner));
      let next: PatchNode;
      if (c.op === "set_params") next = { ...n, state: { ...n.state, params: { ...n.state.params, ...c.params } } };
      else if (c.op === "set_bypass") next = { ...n, bypass: c.on };
      else if (c.op === "set_key") {
        const { key: _k, ...rest } = n;
        void _k;
        next = c.from === null ? rest : { ...rest, key: { from: c.from, tap: c.tap } };
      } else {
        if (c.preset.module.id !== n.module.id) throw new RoutingError(`That preset is for ${c.preset.module.id}, not ${n.module.id}.`);
        if (moduleMajor(c.preset.module.version) > moduleMajor(n.module.version)) throw new RoutingError(`This preset is from a newer ${c.preset.module.id}. Update the plugin to open it.`);
        next = { ...n, state: { ...n.state, params: { ...c.preset.params }, ...(c.preset.data === undefined ? {} : { data: structuredClone(c.preset.data) }) } };
      }
      return [writePatch(song, owner, slot, { ...patch, nodes: patch.nodes.map((x) => (x.id === node ? next : x)) }, canvas)];
    }
    case "set_canvas_compiled": {
      const { owner, patch: slot, node, canvas } = c.address;
      if (canvas !== undefined) throw new RoutingError("Only an outer Chain Canvas has a compiled program.");
      const patch = patchOf(song, owner, slot);
      const n = nodeOf(patch, node, ownerName(owner));
      if (n.module.id !== "chaincanvas") throw new RoutingError(`${node} isn't a Chain Canvas.`);
      const next: PatchNode = { ...n, state: { ...n.state, data: { ...n.state.data, compiled: { hash: c.hash, structure: c.structure } } } };
      return [writePatch(song, owner, slot, { ...patch, nodes: patch.nodes.map((x) => (x.id === node ? next : x)) })];
    }
    case "add_bus": {
      if (song.buses.some((b) => b.id === c.bus.id) || song.channels.some((x) => x.id === c.bus.id)) throw new RoutingError(`Something is already called ${c.bus.id}.`);
      return [{ op: "add", coll: "buses", item: { ...c.bus, inserts: { nodes: [], edges: [], macros: [] }, volDb: 0, pan: 0, mute: false, sends: [] } }];
    }
    case "remove_bus": {
      if (!song.buses.some((b) => b.id === c.id)) throw new RoutingError(`No bus ${c.id}.`);
      const prims: Primitive[] = [];
      for (const ch of song.channels) {
        const patch: Record<string, unknown> = {};
        if (ch.output === c.id) patch.output = undefined;
        if (ch.sends.some((s) => s.bus === c.id)) patch.sends = ch.sends.filter((s) => s.bus !== c.id);
        if (Object.keys(patch).length) prims.push({ op: "update", coll: "channels", id: ch.id, patch });
      }
      for (const b of song.buses) {
        if (b.id === c.id) continue;
        const patch: Record<string, unknown> = {};
        if (b.output === c.id) patch.output = undefined;
        if (b.sends.some((s) => s.bus === c.id)) patch.sends = b.sends.filter((s) => s.bus !== c.id);
        if (Object.keys(patch).length) prims.push({ op: "update", coll: "buses", id: b.id, patch });
      }
      prims.push(...clearKeys(song, { kind: "bus", id: c.id }));
      prims.push(...removeCables(refsToOwner(song, { kind: "bus", id: c.id })));
      prims.push({ op: "remove", coll: "buses", id: c.id });
      return prims;
    }
    case "set_output": {
      if (c.to !== null && !song.buses.some((b) => b.id === c.to)) throw new RoutingError(`No bus ${c.to}.`);
      return [{ op: "update", coll: c.owner.kind === "channel" ? "channels" : "buses", id: c.owner.id, patch: { output: c.to ?? undefined } }];
    }
    case "add_send": {
      const sends = sendsOf(song, c.owner);
      if (!song.buses.some((b) => b.id === c.bus)) throw new RoutingError(`No bus ${c.bus}.`);
      if (sends.some((s) => s.bus === c.bus)) throw new RoutingError(`There is already a send to ${c.bus}.`);
      return [sendsWrite(c.owner, [...sends, { bus: c.bus, levelDb: c.levelDb, pre: c.pre, on: c.on }])];
    }
    case "remove_send": {
      const sends = sendsOf(song, c.owner);
      if (!sends.some((s) => s.bus === c.bus)) throw new RoutingError(`No send to ${c.bus}.`);
      const prims: Primitive[] = [sendsWrite(c.owner, sends.filter((s) => s.bus !== c.bus))];
      // A cable on that send's level has nothing left to move.
      const gone = song.connections.filter((k) => k.target.kind === "strip" && k.target.owner === c.owner.id && k.target.param === "sendLevel" && k.target.bus === c.bus);
      return [...prims, ...gone.map((k) => ({ op: "remove" as const, coll: "connections", id: k.id }))];
    }
    case "set_send": {
      const sends = sendsOf(song, c.owner);
      if (!sends.some((s) => s.bus === c.bus)) throw new RoutingError(`No send to ${c.bus}.`);
      return [sendsWrite(c.owner, sends.map((s) => (s.bus !== c.bus ? s : { ...s, ...(c.levelDb === undefined ? {} : { levelDb: c.levelDb }), ...(c.pre === undefined ? {} : { pre: c.pre }), ...(c.on === undefined ? {} : { on: c.on }) })))];
    }
    case "remove_track":
      return removeTrack(song, c.channel);
    case "set_pad_output": {
      const ch = song.channels.find((x) => x.id === c.channel);
      if (!ch) throw new RoutingError(`No track ${c.channel}.`);
      if (c.source === null) return [{ op: "update", coll: "channels", id: ch.id, patch: { source: undefined } }];
      const kit = song.channels.find((x) => x.id === c.source!.channel);
      if (!kit) throw new RoutingError(`No track ${c.source.channel}.`);
      if (kit.id === ch.id) throw new RoutingError("A track can't play a pad of its own kit through itself.");
      const taken = song.channels.find((x) => x.id !== ch.id && x.source?.channel === kit.id && x.source.pad === c.source!.pad);
      if (taken) throw new RoutingError(`Pad ${c.source.pad} of ${kit.name} already plays on ${taken.name}.`);
      return [{ op: "update", coll: "channels", id: ch.id, patch: { source: c.source } }];
    }
  }
}

/** Primitives that clear every node key reading from this owner. */
function clearKeys(song: Song, from: { kind: "channel" | "bus"; id: string }): Primitive[] {
  const out: Primitive[] = [];
  for (const { owner, slot, patch } of patches(song)) {
    if (!patch.nodes.some((n) => n.key && n.key.from.kind === from.kind && n.key.from.id === from.id)) continue;
    const nodes = patch.nodes.map((n) => { if (!(n.key && n.key.from.kind === from.kind && n.key.from.id === from.id)) return n; const { key: _k, ...rest } = n; void _k; return rest; });
    out.push(writePatch(song, owner, slot, { ...patch, nodes }));
  }
  return out;
}

function removeTrack(song: Song, id: string): Primitive[] {
  const ch = song.channels.find((c) => c.id === id);
  if (!ch) throw new RoutingError(`No track ${id}.`);
  const prims: Primitive[] = [];
  const owner: OwnerRef = { kind: "channel", id };

  // Its notes in every pattern; its audio patterns and the blocks that place them.
  const goneAudio = new Set(song.patterns.filter((p) => p.kind === "audio" && p.channel === id).map((p) => p.id));
  for (const p of song.patterns) if (p.kind === "midi" && id in p.notes) { const { [id]: _n, ...notes } = p.notes; void _n; prims.push({ op: "update", coll: "patterns", id: p.id, patch: { notes } }); }
  for (const l of song.lanes) for (const b of l.blocks) if (goneAudio.has(b.pattern)) prims.push({ op: "remove", coll: `lanes/${l.id}/blocks`, id: b.id });
  for (const p of goneAudio) prims.push({ op: "remove", coll: "patterns", id: p });
  // Lanes that call it home become plain lanes (their other clips stay).
  for (const l of song.lanes) if (l.channel === id) prims.push({ op: "update", coll: "lanes", id: l.id, patch: { channel: null } });
  // An Oracle track takes its grid with it (one item: the undo brings the cells back too).
  if (song.oracle.some((o) => o.id === id)) prims.push({ op: "remove", coll: "oracle", id });

  // Shapes restarted by its notes go, with their tiles; their cables go below.
  const goneShapes = new Set(song.shapes.filter((s) => s.clock.kind === "note" && s.clock.channel === id).map((s) => s.id));
  for (const t of song.surface.controls) if (t.shape !== undefined && goneShapes.has(t.shape)) prims.push({ op: "remove", coll: "surface/controls", id: t.id });
  for (const s of goneShapes) prims.push({ op: "remove", coll: "shapes", id: s });

  // Other tracks' ducks, and keys and followers that listened to it: one write per patch, so no write undoes another.
  for (const c of song.channels) if (c.id !== id && c.duckFrom?.channel === id) prims.push({ op: "update", coll: "channels", id: c.id, patch: { duckFrom: undefined } });
  // Tracks that played one of its pads fall silent rather than point at nothing.
  for (const c of song.channels) if (c.id !== id && c.source?.channel === id) prims.push({ op: "update", coll: "channels", id: c.id, patch: { source: undefined } });
  for (const { owner: o, slot, patch } of patches(song)) {
    if (o.kind === "channel" && o.id === id) continue;
    const listens = (n: PatchNode) => (n.key?.from.kind === "channel" && n.key.from.id === id) || n.state.data?.source_channel === id;
    if (!patch.nodes.some(listens)) continue;
    const nodes = patch.nodes.map((n) => {
      if (!listens(n)) return n;
      let next: PatchNode = n;
      if (n.key?.from.kind === "channel" && n.key.from.id === id) { const { key: _k, ...rest } = next; void _k; next = rest; }
      if (n.state.data?.source_channel === id) { const { source_channel: _s, ...data } = n.state.data; void _s; next = { ...next, state: { ...next.state, data } }; }
      return next;
    });
    prims.push(writePatch(song, o, slot, { ...patch, nodes }));
  }

  // Every cable touching the track, its nodes or its macros, or a shape that goes with it.
  const refs = [...refsToOwner(song, owner), ...song.channels.find((c) => c.id === id)!.instrument?.macros.flatMap((m) => refsTo(song, { kind: "macro", channel: id, id: m.id })) ?? []];
  for (const s of goneShapes) refs.push(...refsTo(song, { kind: "shape", id: s }));
  prims.push(...removeCables(refs));
  prims.push({ op: "remove", coll: "channels", id });
  return prims;
}


// ---------- pure helpers for code that builds songs (templates, "Add the Lite effects", new tracks) ----------

/** A patch whose nodes run one after another (`in → … → out`; an instrument patch: `root → … → out`), wired for format 2. */
export const chainOf = (nodes: PatchNode[], instrument = false): Patch => chainPatch({ nodes, edges: [], macros: [] }, instrument);

/** The patch with `node` added at the end of its chain (just before `out`), wired. Throws when the patch's output has several wires. */
export function appendInsert(patch: Patch, node: PatchNode, slot: PatchSlot = "inserts"): Patch {
  return placeOn(patch, slot, node, defaultWire(patch, slot, "That patch"));
}
