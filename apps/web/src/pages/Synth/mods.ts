// Modulators on the page: an LFO, an envelope follower and a random source are NODES in any song patch (module id `lfo`, `envfollow`, `random`;
// engine/modulators.ts), no audio, each giving the patch bay a value in unit space once per block. A cable from one has the source
// `{ kind: "modulator", channel, ref: <node id> }` and is applied by the engine. This file is the page's side: which modulators a song has, the commands that add,
// change and remove one (each ONE command or envelope), the words for their stepped parameters, and the little history the tile traces. Pure, no DOM.
import { allNodes, modulationNode, modulationOwner, modulatorNodes, patchAt, type NodeAddress, type Command, type ConnectionSource, type Song } from "@creation-studio/synth";

export type { ModKind } from "@creation-studio/plugin-ui/layouts/modulators";
import type { ModKind } from "@creation-studio/plugin-ui/layouts/modulators";

export const MOD_KINDS: readonly { id: ModKind; label: string; short: string; blurb: string }[] = [
  { id: "lfo", label: "LFO", short: "LFO", blurb: "A repeating wave: sine, triangle, saws, square or sample and hold, free in Hz or locked to a note value." },
  { id: "envfollow", label: "Follower", short: "Follower", blurb: "Follows how loud a track is: attack, release and a floor." },
  { id: "random", label: "Random", short: "Random", blurb: "A new random value on every beat of its clock, with a glide between them." },
];
export const isModKind = (id: string): id is ModKind => MOD_KINDS.some((k) => k.id === id);
export const kindLabel = (k: ModKind) => MOD_KINDS.find((m) => m.id === k)!.label;

export { LFO_SHAPE_NAMES, MOD_SYNC_NAMES } from "@creation-studio/plugin-ui/layouts/modulators";

export type ModNode = { address: NodeAddress; location: string; channel: string; node: string; type: ModKind; /** "Bass LFO", "Bass LFO 2". */ name: string; source: ConnectionSource };

export const modulatorSource = (channel: string, node: string): ConnectionSource => ({ kind: "modulator", channel, ref: node });

/** Every modulator of the song, in track order, then patch order. */
export function modulatorsOf(song: Song): ModNode[] {
  const out: ModNode[] = [];
  const nodes = modulatorNodes(song);
  for (const { address, node: n } of nodes) {
    const owner = modulationOwner(address);
    const ownerName = owner === "master" ? "Master" : [...song.channels, ...song.buses].find((o) => o.id === owner)?.name ?? owner;
    const mine = nodes.filter((m) => modulationOwner(m.address) === owner);
    const same = mine.filter((m) => m.node.module.id === n.module.id);
    const type = n.module.id as ModKind;
    const slot = address.patch === "instrument" ? "instrument" : address.owner.kind === "channel" ? "inserts" : address.owner.kind === "bus" ? "bus inserts" : "master inserts";
    out.push({ address, location: `${ownerName} · ${slot}`, channel: owner, node: n.id, type,
      name: `${ownerName} ${kindLabel(type)}${same.length > 1 ? ` ${same.findIndex((m) => m.node === n) + 1}` : ""}`, source: modulatorSource(owner, n.id) });
  }
  return out;
}

const free = (prefix: string, taken: readonly string[]) => {
  let n = 1;
  while (taken.includes(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/** Add to an instrument by default, or to the named owner's inserts, in one command. */
export function addModulatorCommands(song: Song, channelId: string, type: ModKind, slot: "instrument" | "inserts" = "instrument"): Command[] | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  const owner: NodeAddress["owner"] = channelId === "master" ? { kind: "master" } : channel ? { kind: "channel", id: channelId } : { kind: "bus", id: channelId };
  const patch = patchAt(song, owner, slot);
  if (!patch || !isModKind(type)) return undefined;
  const used = [...allNodes(song)].filter(({ address }) => modulationOwner(address) === channelId).map(({ node }) => node.id);
  const next = structuredClone(patch);
  next.nodes.push({ id: free(type, used), module: { id: type, version: "0.1.0" }, state: { params: {}, data: {} }, bypass: false });
  return [writePatch(song, owner, slot, next)];
}

function writePatch(song: Song, owner: NodeAddress["owner"], slot: NodeAddress["patch"], patch: NonNullable<ReturnType<typeof patchAt>>): Command {
  return owner.kind === "master" ? { op: "set", field: "master", value: { ...song.master, inserts: patch } }
    : { op: "update", coll: owner.kind === "channel" ? "channels" : "buses", id: owner.id, patch: { [slot]: patch } };
}

export function modParamsCommand(song: Song, channelId: string, nodeId: string, values: Record<string, number>): Command | undefined {
  const mod = modulationNode(song, channelId, nodeId);
  return mod ? { op: "set_params", address: mod.address, params: values } : undefined;
}

/** A follower can listen to any strip, including a bus or master. */
export function modSourceCommand(song: Song, channelId: string, nodeId: string, sourceChannel: string): Command | undefined {
  const mod = modulationNode(song, channelId, nodeId);
  if (!mod || ![...song.channels, ...song.buses].some((c) => c.id === sourceChannel) && sourceChannel !== "master") return undefined;
  const patch = structuredClone(patchAt(song, mod.address.owner, mod.address.patch)!);
  patch.nodes.find((n) => n.id === nodeId)!.state.data.source_channel = sourceChannel;
  return writePatch(song, mod.address.owner, mod.address.patch, patch);
}

export const followedChannel = (song: Song, channelId: string, nodeId: string): string => {
  const v = modulationNode(song, channelId, nodeId)?.node.state.data.source_channel;
  return typeof v === "string" && (v === "master" || [...song.channels, ...song.buses].some((c) => c.id === v)) ? v : channelId;
};

/** Delete incoming and outgoing cables, then remove the addressed node in one envelope. */
export function removeModulatorCommands(song: Song, channelId: string, nodeId: string): Command[] | undefined {
  const mod = modulationNode(song, channelId, nodeId);
  if (!mod) return undefined;
  const cables = song.connections.filter((c) => (c.source.kind === "modulator" && c.source.channel === channelId && c.source.ref === nodeId)
    || (c.target.kind === "insert" && c.target.owner === channelId && c.target.node === nodeId));
  return [...cables.map((c): Command => ({ op: "remove", coll: "connections", id: c.id })), { op: "remove_insert", address: mod.address }];
}

export { MOD_ITEMS } from "@creation-studio/plugin-ui/layouts/modulators";

/** A modulator's stored value of a parameter, else the descriptor's default, else the given fallback. */
export function modValue(song: Song, channelId: string, nodeId: string, param: string, fallback: number): number {
  return modulationNode(song, channelId, nodeId)?.node.state.params[param] ?? fallback;
}

// ---------- the tile's trace ----------

/** One second at 20 readings a second. */
export const TRACE_LENGTH = 20;
/** Add a reading to a trace, keeping the last `max` (values held to 0..1). */
export const pushTrace = (trace: readonly number[], value: number, max = TRACE_LENGTH): number[] => [...trace, Math.min(1, Math.max(0, value))].slice(-max);
/** A trace as an SVG polyline's points in a box. */
export const tracePoints = (trace: readonly number[], width: number, height: number): string => trace.map((v, i) => `${(trace.length <= 1 ? 0 : (i / (trace.length - 1)) * width).toFixed(1)},${((1 - v) * height).toFixed(1)}`).join(" ");
