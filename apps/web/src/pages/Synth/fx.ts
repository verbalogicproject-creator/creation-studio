// The Lite effects in the song, as plain functions over a Song and the commands that edit them. No
// DOM, no React.
//
// The set (task B4): a return bus "verb" (Room, wet 1; Zita and Space still work where a song has them) and a return bus "delay" (the delay); on every
// instrument channel an EQ3 insert ("eq") and a send to each return (off, -12 dB); a compressor
// ("comp", bypassed) on the bass; a limiter on the master. The same function builds the template and
// upgrades an open song ("Add the Lite effects"), so the two cannot drift apart.
//
// Switching things off keeps what the user set:
//  - a send has `on: false` in the schema (its level stays);
//  - an insert has `bypass: true` in the schema (the compiler leaves the node out, so switching it
//    rebuilds the engine graph at the audible position instead of moving a value);
//  - the duck has no flag: "off" is depthDb 0, and the depth it had is remembered in this page (useFxMemory).
import { appendInsert, chainOf, Song, type Command, type Patch, type PatchNode } from "@creation-studio/synth";
import { create } from "zustand";
import { drumsChannel, psyDrumNotes } from "./drumkit.ts";
import { REVERB_DECAY, REVERB_PARAMS, isReverbModule, type ReverbModule } from "./fxlayouts.ts";
import { headNode, insertsOf } from "./params.ts";

export const REVERB_BUS = "verb";
/** The id of the reverb node a new return gets (its module is Room). */
export const REVERB_NODE = "room";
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

/** A compressor that listens to another signal: it has a key source (the patch bay) or its `key_on` switch is on. Only then is its reduction a duck. */
export const isKeyedComp = (n: Pick<PatchNode, "module" | "key" | "state">): boolean => ["comp", "procomp"].includes(n.module.id) && (n.key !== undefined || (n.state.params.key_on ?? 0) >= 0.5);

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
  if (!has(REVERB_BUS)) next.buses.push({ id: REVERB_BUS, name: "Reverb", kind: "return", inserts: chainOf([node(REVERB_NODE, "room", { wet: 1 })]), volDb: 0, pan: 0, mute: false, sends: [] });
  if (!has(DELAY_BUS)) next.buses.push({ id: DELAY_BUS, name: "Delay", kind: "return", inserts: chainOf([node("delay", "delay")]), volDb: 0, pan: 0, mute: false, sends: [] });
  for (const c of next.channels) {
    if (c.kind !== "instrument") continue;
    for (const bus of [REVERB_BUS, DELAY_BUS]) if (!c.sends.some((s) => s.bus === bus)) c.sends.push({ bus, levelDb: NEW_SEND_DB, pre: false, on: false });
    // Format 2: an added effect is wired onto the end of the chain, never left unconnected.
    if (!c.inserts.nodes.some((n) => n.module.id === "eq3")) c.inserts = appendInsert(c.inserts, node(EQ_NODE, "eq3"));
    if (isBass(next, c.id) && !c.inserts.nodes.some((n) => n.module.id === "comp")) c.inserts = appendInsert(c.inserts, node(COMP_NODE, "comp", {}, true));
  }
  if (!next.master.inserts.nodes.some((n) => n.module.id === "limiter")) next.master.inserts = appendInsert(next.master.inserts, node(LIMITER_NODE, "limiter"));
  return Song.parse(next);
}

/** True when the song lacks part of the Lite effects. */
export const lacksLiteEffects = (song: Song): boolean => liteEffectsCommands(song).length > 0;

/**
 * The commands that turn `song` into `next`, where `next` only ADDS to it (buses, channels, sends, inserts,
 * master inserts, notes of a new channel). ONE envelope, so one undo step.
 */
export function commandsBetween(song: Song, next: Song): Command[] {
  const commands: Command[] = [];
  for (const bus of next.buses) if (!song.buses.some((b) => b.id === bus.id)) commands.push({ op: "add", coll: "buses", item: bus });
  for (const c of next.channels) {
    const before = song.channels.find((x) => x.id === c.id);
    if (before === undefined) {
      commands.push({ op: "add", coll: "channels", item: c });
      continue;
    }
    const patch: Record<string, unknown> = {};
    if (JSON.stringify(c.sends) !== JSON.stringify(before.sends)) patch.sends = c.sends;
    if (JSON.stringify(c.inserts) !== JSON.stringify(before.inserts)) patch.inserts = c.inserts;
    if (Object.keys(patch).length > 0) commands.push({ op: "update", coll: "channels", id: c.id, patch });
  }
  // The notes of a new channel go in as ONE update of the pattern's `notes`: its inverse puts the old notes back,
  // so undo can remove the channel afterwards (removing the notes one by one would leave an empty list for it).
  for (const pattern of next.patterns) {
    if (pattern.kind !== "midi") continue;
    const before = song.patterns.find((x) => x.id === pattern.id);
    if (before?.kind === "midi" && JSON.stringify(before.notes) !== JSON.stringify(pattern.notes)) commands.push({ op: "update", coll: "patterns", id: pattern.id, patch: { notes: pattern.notes } });
  }
  if (JSON.stringify(next.master.inserts) !== JSON.stringify(song.master.inserts)) commands.push({ op: "set", field: "master", value: next.master });
  return commands;
}

/** The commands that turn a song into `withLiteEffects(song)`: ONE envelope, so one undo step. Empty when nothing is missing. */
export const liteEffectsCommands = (song: Song): Command[] => commandsBetween(song, withLiteEffects(song));

// ---------- drums ----------

export const DRUMS_ID = "drums";
/** The first channel whose instrument is the Drum Kit. */
export const drumsChannelOf = (song: Song) => song.channels.find((c) => headNode(c)?.module.id === "drumkit");
export const lacksDrums = (song: Song): boolean => drumsChannelOf(song) === undefined;

/**
 * A song with the Drum Kit added: a channel with the starter kit on its pads (hats in one choke group) and the
 * template's groove in the pattern the playlist uses first. If the song already has the Lite effects the new
 * channel gets its EQ and sends too. Pure; a song that has drums is returned as it is.
 */
export function withDrums(song: Song): Song {
  if (!lacksDrums(song)) return song;
  const next = structuredClone(song);
  let id: string = DRUMS_ID;
  for (let n = 2; next.channels.some((c) => c.id === id); n++) id = `${DRUMS_ID}${n}`;
  const channel = drumsChannel();
  next.channels.push({ ...channel, id, sends: [], inserts: { nodes: [], edges: [], macros: [] }, pan: 0, mute: false, solo: false } as unknown as Song["channels"][number]);
  const used = new Set(next.lanes.flatMap((l) => l.blocks.filter((b) => !b.muted).map((b) => b.pattern)));
  const pattern = next.patterns.find((p) => p.kind === "midi" && used.has(p.id)) ?? next.patterns.find((p) => p.kind === "midi");
  if (pattern?.kind === "midi") pattern.notes[id] = psyDrumNotes(pattern.lengthBeats);
  const parsed = Song.parse(next);
  return next.buses.some((b) => b.id === REVERB_BUS) ? withLiteEffects(parsed) : parsed;
}

/** "Add drums": the commands, as ONE envelope. Empty when the song has a Drum Kit. */
export const addDrumsCommands = (song: Song): Command[] => commandsBetween(song, withDrums(song));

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

// ---------- the reverb of a return ----------

/** The reverb node of a bus: the first insert whose module is one of the reverbs (Room, Zita, Space), or undefined. */
export const reverbNodeOf = (song: Song, busId: string = REVERB_BUS) => song.buses.find((b) => b.id === busId)?.inserts.nodes.find((n) => isReverbModule(n.module.id));

/**
 * Change a return's reverb to another module in ONE envelope: the node keeps its id and its place; its values carry over where the new reverb has the
 * same thing (decay: Zita's mid decay is Room's and Space's decay, clamped to the new range; level, pre-delay, low cut and, where both have them, damping and
 * size), `wet` is 1 as on every return, the rest start at the new module's defaults. Cables that aimed at a value the new reverb lacks are removed; the decay's
 * cables follow it. undefined when the bus has no reverb or already holds that module.
 */
export function swapReverbCommands(song: Song, busId: string, to: ReverbModule): Command[] | undefined {
  const bus = song.buses.find((b) => b.id === busId);
  const old = bus === undefined ? undefined : reverbNodeOf(song, busId);
  if (bus === undefined || old === undefined || old.module.id === to || !isReverbModule(old.module.id)) return undefined;
  const from = old.module.id;
  const has = REVERB_PARAMS[to];
  const values: Record<string, number> = {};
  for (const [name, v] of Object.entries(old.state.params)) if (name !== "wet" && has.includes(name)) values[name] = v;
  const decay = old.state.params[REVERB_DECAY[from].param];
  if (decay !== undefined) values[REVERB_DECAY[to].param] = Math.min(REVERB_DECAY[to].max, Math.max(REVERB_DECAY[to].min, decay));
  values.wet = 1;
  const inserts = structuredClone(bus.inserts);
  const at = inserts.nodes.findIndex((n) => n.id === old.id);
  inserts.nodes[at] = { id: old.id, module: { id: to, version: old.module.version }, state: { params: values, data: {} }, bypass: old.bypass };
  const commands: Command[] = [{ op: "update", coll: "buses", id: busId, patch: { inserts } }];
  for (const c of song.connections) {
    if (c.target.kind !== "insert" || c.target.owner !== busId || c.target.node !== old.id) continue;
    const param = c.target.param === REVERB_DECAY[from].param ? REVERB_DECAY[to].param : c.target.param;
    if (!has.includes(param)) {
      commands.push({ op: "remove", coll: "connections", id: c.id });
      continue;
    }
    if (param === c.target.param && param !== REVERB_DECAY[to].param) continue;
    const range = REVERB_DECAY[to];
    const decayCable = param === range.param;
    commands.push({ op: "update", coll: "connections", id: c.id, patch: { target: { ...c.target, param }, ...(decayCable ? { min: Math.min(range.max, Math.max(range.min, c.min)), max: Math.min(range.max, Math.max(range.min, c.max)) } : {}) } });
  }
  return commands;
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

export { DELAY_SYNC_NAMES, delaySyncName } from "@creation-studio/plugin-ui/layouts/effects";
