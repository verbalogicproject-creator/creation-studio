// Mixer data and command planning. No DOM; routing validation stays with the song engine.
import { applyEnvelope, Channel, NodeAddress, nodeAt, patchAt, instrumentRoot, refsTo, type Command, type Song, type PatchNode } from "@creation-studio/synth";
import { planGraph } from "../../../../../packages/synth/src/engine/graph.ts";
import { busCommand, masterVolumeCommand, NEW_SEND_DB, type Owner } from "../../pages/Synth/fx.ts";
import { hqPatch, ownerRefOf } from "../../pages/Synth/hqfx.ts";
import { channelCap } from "../../pages/Synth/tracks.ts";
import { sendGainDb, type ParamTarget } from "../../pages/Synth/params.ts";
import { MODULE_CATALOG, specOf } from "../catalog.ts";
import type { DragPayload } from "../registry.ts";
import { mixerSpec } from "./specs.ts";

export type Strip = {
  id: string; key: string; owner: Owner; name: string;
  kind: "channel" | "return" | "group" | "master";
  colour: ReturnType<typeof channelCap>; volDb: number; pan: number; mute: boolean; solo?: boolean;
  output?: string; sends: Song["channels"][number]["sends"];
  slots: { node: PatchNode; address: NodeAddress; name: string; hasKey: boolean }[];
  wires: { id: string; name: string; before?: string }[];
  source?: { channel: string; pad: number }; kit: boolean;
};

export const stripKey = (owner: Owner) => owner.kind === "master" ? "master" : `${owner.kind}:${owner.id}`;
const nameOf = (id: string) => MODULE_CATALOG.find((m) => m.id === id)?.name ?? id;

export function mixerStrips(song: Song): Strip[] {
  const owners: { owner: Owner; kind: Strip["kind"]; value: { name: string; volDb: number; pan: number; mute: boolean; solo?: boolean; output?: string; sends?: Strip["sends"]; source?: Strip["source"] }; colour: Strip["colour"]; kit: boolean }[] = [
    ...song.channels.map((c, i) => ({ owner: { kind: "channel", id: c.id } as Owner, kind: "channel" as const, value: c, colour: channelCap(c, i), kit: instrumentRoot(c.instrument)?.module.id === "drumkit" && !c.source })),
    ...(["return", "group"] as const).flatMap((kind) => song.buses.filter((b) => b.kind === kind).map((b) => ({ owner: { kind: "bus", id: b.id } as Owner, kind, value: b, colour: "green" as const, kit: false }))),
    { owner: { kind: "master", id: "master" }, kind: "master", value: { ...song.master, name: "Master" }, colour: "white", kit: false },
  ];
  return owners.map(({ owner, kind, value, colour, kit }) => {
    const patch = hqPatch(song, owner)!;
    const edges = patch.edges.filter((e) => e.kind === "audio" && "port" in e.to);
    const planned = planGraph(patch.nodes.map((n) => ({ id: n.id, ports: mixerSpec(n.module.id)?.ports ?? [], latency: 0 })), edges as Parameters<typeof planGraph>[1]);
    // Keep even disconnected or unknown modules visible and removable.
    const ids = [...new Set([...planned.order, ...patch.nodes.map((n) => n.id)])];
    const slots = ids.map((id) => {
      const node = patch.nodes.find((n) => n.id === id)!;
      return { node, address: { owner: ownerRefOf(owner), patch: "inserts" as const, node: id }, name: nameOf(node.module.id), hasKey: mixerSpec(node.module.id)?.ports.some((p) => p.direction === "in" && p.role === "key") ?? false };
    });
    const endName = (id: string) => id === "in" ? "Input" : id === "out" ? "Output" : `${nameOf(patch.nodes.find((n) => n.id === id)?.module.id ?? id)} (${id})`;
    return { ...value, id: owner.id, key: stripKey(owner), owner, kind, colour, kit, sends: value.sends ?? [], slots,
      wires: edges.map((e) => ({ id: e.id, name: `${endName(e.from.node)} to ${endName(e.to.node)}`, before: e.to.node === "out" ? undefined : e.to.node })) };
  });
}

/** The complete shipped inventory, grouped for the + menu. */
export function insertList(search = "") {
  const query = search.trim().toLocaleLowerCase();
  return (["effect", "utility", "modulator"] as const).map((category) => ({ category, label: category === "effect" ? "Effects" : category === "utility" ? "Utilities" : "Modulators", modules: MODULE_CATALOG.filter((m) => m.category === category && `${m.name} ${m.id}`.toLocaleLowerCase().includes(query)) })).filter((g) => g.modules.length > 0);
}

export type MixerAction =
  | { type: "mix"; owner: Owner; patch: { volDb?: number; pan?: number; mute?: boolean; solo?: boolean } }
  | { type: "output"; owner: Owner; to: string | null }
  | { type: "send"; owner: Owner; bus: string; change: { levelDb?: number; pre?: boolean; on?: boolean } }
  | { type: "remove-send"; owner: Owner; bus: string }
  | { type: "insert"; owner: Owner; module: string; edge?: string }
  | { type: "branch"; owner: Owner; module: string; edge: string }
  | { type: "remove-insert"; address: NodeAddress }
  | { type: "move"; address: NodeAddress; edge: string }
  | { type: "bypass"; address: NodeAddress; on: boolean }
  | { type: "params"; address: NodeAddress; params: Record<string, number> }
  | { type: "key"; address: NodeAddress; from: { kind: "channel" | "bus"; id: string } | null; tap: "pre" | "post" }
  | { type: "add-bus"; kind: "return" | "group"; name: string }
  | { type: "remove-bus"; id: string }
  | { type: "pad"; kit: string; pad: number }
  | { type: "remove-pad"; channel: string };

const freeId = (base: string, used: readonly string[]): string => {
  let id = base;
  for (let i = 2; used.includes(id); i++) id = `${base}${i}`;
  return id;
};
const sendingOwner = (owner: Owner) => {
  if (owner.kind === "master") throw new Error("The master has no output routing or sends.");
  return { kind: owner.kind, id: owner.id };
};

function newNode(song: Song, owner: Owner, module: string) {
  const spec = specOf(module);
  if (!spec || (spec.category !== "effect" && spec.category !== "utility" && spec.category !== "modulator")) throw new Error("Choose an effect, utility or modulator for an insert.");
  const patch = hqPatch(song, owner);
  if (!patch) throw new Error("That strip is no longer in the song.");
  return { id: freeId(module, [...patch.nodes, ...(owner.kind === "channel" ? song.channels.find((c) => c.id === owner.id)?.instrument?.nodes ?? [] : [])].map((n) => n.id)), module: { id: module, version: spec.version }, params: {} };
}

export function actionCommands(song: Song, action: MixerAction): Command[] {
  switch (action.type) {
    case "mix": {
      const { owner, patch } = action;
      if (owner.kind !== "channel" && patch.solo !== undefined) throw new Error("Only channels can be soloed.");
      if (owner.kind === "channel") return [{ op: "update", coll: "channels", id: owner.id, patch }];
      if (owner.kind === "bus") {
        const command = busCommand(song, owner.id, patch);
        if (!command) throw new Error("That bus is no longer in the song.");
        return [command];
      }
      if (Object.keys(patch).length === 1 && patch.volDb !== undefined) return [masterVolumeCommand(song, patch.volDb)];
      return [{ op: "set", field: "master", value: { ...song.master, ...patch } }];
    }
    case "output": {
      if (action.to !== null && !song.buses.some((b) => b.id === action.to && b.kind === "group")) throw new Error("An output must go to the master or a group bus.");
      return [{ op: "set_output", owner: sendingOwner(action.owner), to: action.to }];
    }
    case "send": {
      const owner = sendingOwner(action.owner);
      const value = owner.kind === "bus" ? song.buses.find((b) => b.id === owner.id) : song.channels.find((c) => c.id === owner.id);
      const exists = value?.sends.some((s) => s.bus === action.bus);
      return exists ? [{ op: "set_send", owner, bus: action.bus, ...action.change }] : [{ op: "add_send", owner, bus: action.bus, levelDb: NEW_SEND_DB, pre: false, on: true, ...action.change }];
    }
    case "remove-send": return [{ op: "remove_send", owner: sendingOwner(action.owner), bus: action.bus }];
    case "insert": return [{ op: "add_insert", owner: ownerRefOf(action.owner), patch: "inserts", node: newNode(song, action.owner, action.module), ...(action.edge ? { onEdge: action.edge } : {}) }];
    case "branch": {
      const node = newNode(song, action.owner, action.module);
      const blend = specOf("blend");
      if (!blend) throw new Error("Blend was not found in the module catalog.");
      return [{ op: "add_branch", owner: ownerRefOf(action.owner), patch: "inserts", edge: action.edge, node, blend: { id: freeId("blend", [...hqPatch(song, action.owner)!.nodes.map((n) => n.id), node.id]), version: blend.version } }];
    }
    case "remove-insert": return [{ op: "remove_insert", address: action.address }];
    case "move": return [{ op: "move_insert", address: action.address, onEdge: action.edge }];
    case "bypass": return [{ op: "set_bypass", address: action.address, on: action.on }];
    case "params": return [{ op: "set_params", address: action.address, params: action.params }];
    case "key": return [{ op: "set_key", address: action.address, from: action.from, tap: action.tap }];
    case "add-bus": {
      const name = action.name.trim();
      if (!name || name.length > 60) throw new Error("Give the bus a name between 1 and 60 characters.");
      return [{ op: "add_bus", bus: { id: freeId(action.kind, [...song.channels, ...song.buses].map((v) => v.id)), kind: action.kind, name } }];
    }
    case "remove-bus": return [{ op: "remove_bus", id: action.id }];
    case "pad": {
      const kit = song.channels.find((c) => c.id === action.kit);
      if (!kit || instrumentRoot(kit.instrument)?.module.id !== "drumkit") throw new Error("Choose a Drum Kit channel.");
      if (song.channels.some((c) => c.source?.channel === kit.id && c.source.pad === action.pad)) throw new Error("That pad already has its own strip.");
      const id = freeId(`${kit.id}-pad${action.pad}`, [...song.channels, ...song.buses].map((v) => v.id));
      return [{ op: "add", coll: "channels", item: Channel.parse({ id, name: `${kit.name} pad ${action.pad}`, kind: "audio", colour: kit.colour }) }, { op: "set_pad_output", channel: id, source: { channel: kit.id, pad: action.pad } }];
    }
    case "remove-pad": {
      if (!song.channels.find((c) => c.id === action.channel)?.source) throw new Error("That channel is not a pad strip.");
      return [{ op: "remove_track", channel: action.channel }];
    }
  }
}

export type CommandPlan = { commands: Command[]; problem?: undefined } | { commands: []; problem: string };
/** Preview the SAME envelope validation the store uses, including mixed output/send/key/source cycles. */
export function checkedCommands(song: Song, commands: Command[]): CommandPlan {
  try {
    if (commands.length) applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "mixer-preview", commands });
    return { commands };
  } catch (error) { return { commands: [], problem: error instanceof Error ? error.message : "The routing edit was refused." }; }
}
export function planAction(song: Song, action: MixerAction): CommandPlan {
  try { return checkedCommands(song, actionCommands(song, action)); }
  catch (error) { return { commands: [], problem: error instanceof Error ? error.message : "The mixer edit was refused." }; }
}

export function outputChoices(song: Song, owner: Owner) {
  return [{ id: null, name: "Master" }, ...song.buses.filter((b) => b.kind === "group").map((b) => ({ id: b.id, name: b.name }))].map((choice) => ({ ...choice, reason: planAction(song, { type: "output", owner, to: choice.id }).problem }));
}
export function sendChoices(song: Song, owner: Owner) {
  return song.buses.map((b) => ({ id: b.id, name: b.name, reason: planAction(song, { type: "send", owner, bus: b.id, change: {} }).problem }));
}
export function keyChoices(song: Song, address: NodeAddress) {
  return [{ id: "own", name: "Own signal", from: null, tap: "pre" as const }, ...[...song.channels.map((c) => ({ from: { kind: "channel" as const, id: c.id }, name: c.name })), ...song.buses.map((b) => ({ from: { kind: "bus" as const, id: b.id }, name: b.name }))].flatMap(({ from, name }) => (["pre", "post"] as const).map((tap) => ({ id: `${from.kind}:${from.id}:${tap}`, from, tap, name: `${name}, ${tap === "pre" ? "before" : "after"} fader` })))].map((choice) => ({ ...choice, reason: planAction(song, { type: "key", address, from: choice.from, tap: choice.tap }).problem }));
}

export const stripTarget = (owner: Owner, param: "gainDb" | "pan" | "mute"): ParamTarget => owner.kind === "master" ? { kind: "master", param } : owner.kind === "bus" ? { kind: "bus", bus: owner.id, param } : { kind: "strip", channel: owner.id, param };
export const sendTarget = (owner: Owner, bus: string): ParamTarget => ({ kind: "send", channel: owner.id, bus, param: "gainDb" });
/** Post-fader sends follow a fader gesture immediately, before its single release commit. */
export function mixLiveWrites(song: Song, owner: Owner, param: "gainDb" | "pan", value: number): { target: ParamTarget; value: number }[] {
  const writes = [{ target: stripTarget(owner, param), value }];
  if (param === "gainDb" && owner.kind !== "master") {
    const strip = owner.kind === "channel" ? song.channels.find((c) => c.id === owner.id) : song.buses.find((b) => b.id === owner.id);
    for (const send of strip?.sends ?? []) if (!send.pre) writes.push({ target: sendTarget(owner, send.bus), value: sendGainDb(value, send) });
  }
  return writes;
}
export const liveSendValue = (strip: Strip, bus: string, levelDb: number) => {
  const send = strip.sends.find((s) => s.bus === bus);
  return send === undefined ? undefined : sendGainDb(strip.volDb, { ...send, levelDb });
};

/** Deletion confirmation explains the routing command's actual destination and cleanup. */
export function removeBusNotice(song: Song, id: string): string {
  const name = song.buses.find((b) => b.id === id)?.name ?? id;
  const users = [...song.channels, ...song.buses].filter((v) => v.output === id).map((v) => v.name);
  return `Delete ${name}? ${users.length ? `${users.join(", ")} will output to Master.` : "No outputs need rerouting."} Sends and keys to this bus and its cables will be removed. One undo restores them.`;
}

/** A module drop inserts on the named wire. Ctrl/Alt copies a node; otherwise it moves. */
export function planDrop(song: Song, owner: Owner, edge: string | undefined, payload: DragPayload | undefined, copy = false): CommandPlan {
  if (!payload) return { commands: [], problem: "Drop an effect, utility, modulator or insert slot here." };
  if (payload.kind === "preset") return { commands: [], problem: "Preset drops are not available yet. The preset loader is coming in lane P." };
  if (payload.kind === "module") return planAction(song, { type: "insert", owner, module: payload.module, edge });
  if (payload.kind !== "node") return { commands: [], problem: "Drop effects, utilities or modulators into inserts." };
  const parsed = NodeAddress.safeParse(payload.address);
  if (!parsed.success) return { commands: [], problem: "That dragged slot has no valid node address." };
  const address = parsed.data;
  const old = nodeAt(song, address);
  if (!old || address.patch !== "inserts") return { commands: [], problem: "That insert is no longer in the song." };
  const sameOwner = JSON.stringify(address.owner) === JSON.stringify(ownerRefOf(owner));
  if (!copy && sameOwner) {
    const wire = edge ?? patchAt(song, address.owner, "inserts")?.edges.find((e) => e.kind === "audio" && e.to.node === "out")?.id;
    if (!wire) return { commands: [], problem: "Choose a wire to move the slot onto." };
    const target = patchAt(song, address.owner, "inserts")!.edges.find((e) => e.id === wire);
    if (target?.from.node === old.id || target?.to.node === old.id) return { commands: [] };
    return planAction(song, { type: "move", address, edge: wire });
  }
  try {
    const node = { ...newNode(song, owner, old.module.id), module: old.module, params: { ...old.state.params }, data: structuredClone(old.state.data) };
    const nextAddress: NodeAddress = { owner: ownerRefOf(owner), patch: "inserts", node: node.id };
    const commands: Command[] = [{ op: "add_insert", owner: nextAddress.owner, patch: "inserts", node, ...(edge ? { onEdge: edge } : {}) }];
    if (old.bypass) commands.push({ op: "set_bypass", address: nextAddress, on: true });
    if (old.key) commands.push({ op: "set_key", address: nextAddress, from: old.key.from, tap: old.key.tap });
    // Move incoming modulation with the node before remove_insert walks its references. A copy
    // gets independent cable rows with the same sources. Do not duplicate the reference walker.
    const cableIds = new Set(refsTo(song, { kind: "node", address }).filter((r) => r.kind === "connection.target").map((r) => String(r.path[1])));
    const used = song.connections.map((c) => c.id);
    for (const cable of song.connections) {
      if (!cableIds.has(cable.id) || cable.target.kind !== "insert") continue;
      const target = { ...cable.target, owner: owner.id, node: node.id };
      if (copy) {
        const id = freeId(`${cable.id}-copy`, used);
        used.push(id);
        commands.push({ op: "add", coll: "connections", item: { ...cable, id, target } });
      } else commands.push({ op: "update", coll: "connections", id: cable.id, patch: { target } });
    }
    if (!copy) commands.push({ op: "remove_insert", address });
    return checkedCommands(song, commands);
  } catch (error) { return { commands: [], problem: error instanceof Error ? error.message : "The slot could not be moved." }; }
}
