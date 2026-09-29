// The Lite effects in the song, as plain functions over a Song and the commands that edit them. No
// DOM, no React.
//
// The set (task B4): a return bus "verb" (Zita, wet 1) and a return bus "delay" (the delay); on every
// instrument channel an EQ3 insert ("eq") and a send to each return (off, -12 dB); a compressor
// ("comp", bypassed) on the bass; a limiter on the master. The same function builds the template and
// upgrades an open song ("Add the Lite effects"), so the two cannot drift apart.
//
// Switching things off keeps what the user set:
//  - a send has `on: false` in the schema (its level stays);
//  - an insert has `bypass: true` in the schema (the compiler leaves the node out, so switching it
//    rebuilds the engine graph at the audible position instead of moving a value);
//  - the duck has no flag: "off" is depthDb 0, and the depth it had is remembered in this page (useFxMemory).
import { Song, type Command, type Patch } from "@creation-studio/synth";
import { create } from "zustand";
import { headNode, insertsOf } from "./params.ts";

export const REVERB_BUS = "verb";
export const DELAY_BUS = "delay";
export const EQ_NODE = "eq";
export const COMP_NODE = "comp";
export const LIMITER_NODE = "limiter";
/** The lowest level a send is given when it is first added, and the level a fresh send has. */
export const NEW_SEND_DB = -12;

/** Who owns an insert chain: a channel, a bus, or the master. */
export type Owner = { kind: "channel" | "bus" | "master"; id: string };
export const MASTER: Owner = { kind: "master", id: "master" };
export const ownerKey = (o: Owner) => (o.kind === "master" ? "master" : o.id);

const node = (id: string, module: string, params: Record<string, number> = {}, bypass = false) => ({ id, module: { id: module, version: "0.1.0" }, state: { params, data: {} }, bypass });

/** Which of the Lite effects an instrument channel gets: every one an EQ, the bass a compressor. */
const isBass = (song: Song, channelId: string) => {
  const c = song.channels.find((x) => x.id === channelId);
  return (c === undefined ? undefined : headNode(c))?.module.id.startsWith("psybass") ?? false;
};

/** The Lite effects added to a song: only what is missing, so it is safe on a song that has some. Pure. */
export function withLiteEffects(song: Song): Song {
  const next = structuredClone(song);
  const has = (id: string) => next.buses.some((b) => b.id === id);
  if (!has(REVERB_BUS)) next.buses.push({ id: REVERB_BUS, name: "Reverb", kind: "return", inserts: { nodes: [node("zita", "zita", { wet: 1 })], edges: [], macros: [] }, volDb: 0, pan: 0, mute: false });
  if (!has(DELAY_BUS)) next.buses.push({ id: DELAY_BUS, name: "Delay", kind: "return", inserts: { nodes: [node("delay", "delay")], edges: [], macros: [] }, volDb: 0, pan: 0, mute: false });
  for (const c of next.channels) {
    if (c.kind !== "instrument") continue;
    for (const bus of [REVERB_BUS, DELAY_BUS]) if (!c.sends.some((s) => s.bus === bus)) c.sends.push({ bus, levelDb: NEW_SEND_DB, pre: false, on: false });
    if (!c.inserts.nodes.some((n) => n.module.id === "eq3")) c.inserts.nodes.push(node(EQ_NODE, "eq3"));
    if (isBass(next, c.id) && !c.inserts.nodes.some((n) => n.module.id === "comp")) c.inserts.nodes.push(node(COMP_NODE, "comp", {}, true));
  }
  if (!next.master.inserts.nodes.some((n) => n.module.id === "limiter")) next.master.inserts.nodes.push(node(LIMITER_NODE, "limiter"));
  return Song.parse(next);
}

/** True when the song lacks part of the Lite effects. */
export const lacksLiteEffects = (song: Song): boolean => liteEffectsCommands(song).length > 0;

/** The commands that turn a song into `withLiteEffects(song)`: ONE envelope, so one undo step. Empty when nothing is missing. */
export function liteEffectsCommands(song: Song): Command[] {
  const next = withLiteEffects(song);
  const commands: Command[] = [];
  for (const bus of next.buses) if (!song.buses.some((b) => b.id === bus.id)) commands.push({ op: "add", coll: "buses", item: bus });
  for (const c of next.channels) {
    const before = song.channels.find((x) => x.id === c.id)!;
    const patch: Record<string, unknown> = {};
    if (JSON.stringify(c.sends) !== JSON.stringify(before.sends)) patch.sends = c.sends;
    if (JSON.stringify(c.inserts) !== JSON.stringify(before.inserts)) patch.inserts = c.inserts;
    if (Object.keys(patch).length > 0) commands.push({ op: "update", coll: "channels", id: c.id, patch });
  }
  if (JSON.stringify(next.master.inserts) !== JSON.stringify(song.master.inserts)) commands.push({ op: "set", field: "master", value: next.master });
  return commands;
}

// ---------- editing an insert ----------

const patchOf = (song: Song, owner: Owner): Patch | undefined => insertsOf(song, ownerKey(owner));

/** Replace an owner's insert patch: a channel or bus `update`, or the master's `set`. */
function writeInserts(song: Song, owner: Owner, inserts: Patch): Command {
  if (owner.kind === "master") return { op: "set", field: "master", value: { ...song.master, inserts } };
  return { op: "update", coll: owner.kind === "channel" ? "channels" : "buses", id: owner.id, patch: { inserts } };
}

/** The insert node with this id, or undefined. */
export const findNode = (song: Song, owner: Owner, nodeId: string) => patchOf(song, owner)?.nodes.find((n) => n.id === nodeId);

/** Set parameters of an insert node: one command, however many. */
export function insertParamsCommand(song: Song, owner: Owner, nodeId: string, values: Record<string, number>): Command | undefined {
  const patch = patchOf(song, owner);
  if (patch === undefined || !patch.nodes.some((n) => n.id === nodeId)) return undefined;
  const inserts = structuredClone(patch);
  const n = inserts.nodes.find((x) => x.id === nodeId)!;
  n.state = { ...n.state, params: { ...n.state.params, ...values } };
  return writeInserts(song, owner, inserts);
}

/** Bypass (or use) an insert node. The node and its values stay in the song. */
export function insertBypassCommand(song: Song, owner: Owner, nodeId: string, bypass: boolean): Command | undefined {
  const patch = patchOf(song, owner);
  if (patch === undefined || !patch.nodes.some((n) => n.id === nodeId)) return undefined;
  const inserts = structuredClone(patch);
  inserts.nodes.find((x) => x.id === nodeId)!.bypass = bypass;
  return writeInserts(song, owner, inserts);
}

// ---------- sends, duck, buses ----------

/** Change a send of a channel: its level, whether it is on, pre/post. Switching off keeps the level. */
export function sendCommand(song: Song, channelId: string, bus: string, change: { levelDb?: number; on?: boolean; pre?: boolean }): Command | undefined {
  const c = song.channels.find((x) => x.id === channelId);
  const at = c?.sends.findIndex((s) => s.bus === bus) ?? -1;
  if (c === undefined || at < 0) return undefined;
  const sends = c.sends.map((s, i) => (i === at ? { ...s, ...change } : s));
  return { op: "update", coll: "channels", id: channelId, patch: { sends } };
}

/** The duck of a channel: change its depth. Depth 0 is "off" (there is no flag); the page remembers the depth it had. */
export function duckCommand(song: Song, channelId: string, change: { depthDb?: number }): Command | undefined {
  const c = song.channels.find((x) => x.id === channelId);
  if (c?.duckFrom === undefined) return undefined;
  return { op: "update", coll: "channels", id: channelId, patch: { duckFrom: { ...c.duckFrom, ...change } } };
}

/** A bus setting (volume, pan, mute) as one command. */
export function busCommand(song: Song, busId: string, patch: { volDb?: number; pan?: number; mute?: boolean }): Command | undefined {
  return song.buses.some((b) => b.id === busId) ? { op: "update", coll: "buses", id: busId, patch } : undefined;
}

/** The master's volume. */
export const masterVolumeCommand = (song: Song, volDb: number): Command => ({ op: "set", field: "master", value: { ...song.master, volDb } });

// ---------- what the page remembers about things that are "off" ----------

type FxMemory = {
  /** Duck depth before it was switched off, by channel. */
  duckDepth: Record<string, number>;
};
export const useFxMemory = create<FxMemory>()(() => ({ duckDepth: {} }));
export const DEFAULT_DUCK_DB = 3;

// ---------- delay note values ----------

/** The delay's `sync` choices (0 = free time in ms). */
export const DELAY_SYNC_NAMES = ["Free (ms)", "1/4", "1/4 dotted", "1/8", "1/8 dotted", "1/16", "1/16 dotted", "1/8 triplet", "1/4 triplet", "1/2", "1/16 triplet"] as const;
export const delaySyncName = (n: number) => DELAY_SYNC_NAMES[Math.round(n)] ?? "—";
