// Modulators on the page: an LFO, an envelope follower and a random source are NODES of a channel's instrument patch (module id `lfo`, `envfollow`, `random`;
// engine/modulators.ts), no audio, each giving the patch bay a value in unit space once per block. A cable from one has the source
// `{ kind: "modulator", channel, ref: <node id> }` and is applied by the engine. This file is the page's side: which modulators a song has, the commands that add,
// change and remove one (each ONE command or envelope), the words for their stepped parameters, and the little history the tile traces. Pure, no DOM.
import type { Command, ConnectionSource, Song } from "@creation-studio/synth";
import { DELAY_SYNC_NAMES } from "./fx.ts";
import { connectionsFrom } from "./bay.ts";
import type { Item } from "./layouts.ts";

export type ModKind = "lfo" | "envfollow" | "random";

export const MOD_KINDS: readonly { id: ModKind; label: string; short: string; blurb: string }[] = [
  { id: "lfo", label: "LFO", short: "LFO", blurb: "A repeating wave: sine, triangle, saws, square or sample and hold, free in Hz or locked to a note value." },
  { id: "envfollow", label: "Follower", short: "Follower", blurb: "Follows how loud a track is: attack, release and a floor." },
  { id: "random", label: "Random", short: "Random", blurb: "A new random value on every beat of its clock, with a glide between them." },
];
export const isModKind = (id: string): id is ModKind => MOD_KINDS.some((k) => k.id === id);
export const kindLabel = (k: ModKind) => MOD_KINDS.find((m) => m.id === k)!.label;

export const LFO_SHAPE_NAMES = ["Sine", "Triangle", "Saw up", "Saw down", "Square", "Sample and hold"];
/** The note values of `sync` (0 is free, in Hz): the delay's table, with Hz for free. */
export const MOD_SYNC_NAMES: readonly string[] = ["Free (Hz)", ...DELAY_SYNC_NAMES.slice(1)];

export type ModNode = { channel: string; node: string; type: ModKind; /** "Bass LFO", "Bass LFO 2". */ name: string; source: ConnectionSource };

export const modulatorSource = (channel: string, node: string): ConnectionSource => ({ kind: "modulator", channel, ref: node });

/** Every modulator of the song, in track order, then patch order. */
export function modulatorsOf(song: Song): ModNode[] {
  const out: ModNode[] = [];
  for (const ch of song.channels) {
    const mine = (ch.instrument?.nodes ?? []).filter((n) => isModKind(n.module.id));
    for (const n of mine) {
      const same = mine.filter((m) => m.module.id === n.module.id);
      const type = n.module.id as ModKind;
      out.push({ channel: ch.id, node: n.id, type, name: `${ch.name} ${kindLabel(type)}${same.length > 1 ? ` ${same.indexOf(n) + 1}` : ""}`, source: modulatorSource(ch.id, n.id) });
    }
  }
  return out;
}

const free = (prefix: string, taken: readonly string[]) => {
  let n = 1;
  while (taken.includes(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/** Add a modulator to a track's instrument patch: ONE command (the patch copied with the node added). undefined for a track with no instrument. */
export function addModulatorCommands(song: Song, channelId: string, type: ModKind): Command[] | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel?.instrument === undefined || !isModKind(type)) return undefined;
  const instrument = structuredClone(channel.instrument);
  instrument.nodes.push({ id: free(type, instrument.nodes.map((n) => n.id)), module: { id: type, version: "0.1.0" }, state: { params: {}, data: {} }, bypass: false });
  return [{ op: "update", coll: "channels", id: channelId, patch: { instrument } }];
}

const nodeIndex = (song: Song, channelId: string, nodeId: string) => song.channels.find((c) => c.id === channelId)?.instrument?.nodes.findIndex((n) => n.id === nodeId) ?? -1;

/** Set parameters of a modulator: ONE command. They are engine values: heard from the next block, no rebuild. */
export function modParamsCommand(song: Song, channelId: string, nodeId: string, values: Record<string, number>): Command | undefined {
  const i = nodeIndex(song, channelId, nodeId);
  const channel = song.channels.find((c) => c.id === channelId);
  if (i < 0 || channel?.instrument === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  const node = instrument.nodes[i]!;
  node.state = { ...node.state, params: { ...node.state.params, ...values } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

/** Which track a follower listens to (`data.source_channel`; its own track when none). ONE command. */
export function modSourceCommand(song: Song, channelId: string, nodeId: string, sourceChannel: string): Command | undefined {
  const i = nodeIndex(song, channelId, nodeId);
  const channel = song.channels.find((c) => c.id === channelId);
  if (i < 0 || channel?.instrument === undefined || !song.channels.some((c) => c.id === sourceChannel)) return undefined;
  const instrument = structuredClone(channel.instrument);
  const node = instrument.nodes[i]!;
  node.state = { ...node.state, data: { ...node.state.data, source_channel: sourceChannel } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

export const followedChannel = (song: Song, channelId: string, nodeId: string): string => {
  const v = song.channels.find((c) => c.id === channelId)?.instrument?.nodes.find((n) => n.id === nodeId)?.state.data.source_channel;
  return typeof v === "string" && song.channels.some((c) => c.id === v) ? v : channelId;
};

/** Remove a modulator: its cables go first, then the node, as ONE envelope (the validator refuses a cable from nothing). */
export function removeModulatorCommands(song: Song, channelId: string, nodeId: string): Command[] | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel?.instrument === undefined || nodeIndex(song, channelId, nodeId) < 0) return undefined;
  const instrument = structuredClone(channel.instrument);
  instrument.nodes = instrument.nodes.filter((n) => n.id !== nodeId);
  return [...connectionsFrom(song, modulatorSource(channelId, nodeId)).map((c): Command => ({ op: "remove", coll: "connections", id: c.id })), { op: "update", coll: "channels", id: channelId, patch: { instrument } }];
}

/** The panel of each kind: the parameters in order, as the descriptor tags them. `choices` makes a stepped parameter keys or a stepper. */
export const MOD_ITEMS: Record<ModKind, Item[]> = {
  lfo: [
    { param: "shape", label: "Shape", control: "steps", choices: LFO_SHAPE_NAMES },
    { param: "sync", label: "Sync", control: "stepper", choices: [...MOD_SYNC_NAMES] },
    { param: "rate_hz", label: "Rate" },
    { param: "phase", label: "Phase", percent: true },
    { param: "retrig", label: "Retrigger", control: "switch" },
    { param: "smooth_ms", label: "Smooth" },
  ],
  envfollow: [
    { param: "attack_ms", label: "Attack", taper: "log" },
    { param: "release_ms", label: "Release", taper: "log" },
    { param: "floor_db", label: "Floor" },
  ],
  random: [
    { param: "sync", label: "Sync", control: "stepper", choices: [...MOD_SYNC_NAMES] },
    { param: "rate_hz", label: "Rate" },
    { param: "retrig", label: "Retrigger", control: "switch" },
    { param: "smooth_ms", label: "Glide" },
  ],
};

/** A modulator's stored value of a parameter, else the descriptor's default, else the given fallback. */
export function modValue(song: Song, channelId: string, nodeId: string, param: string, fallback: number): number {
  return song.channels.find((c) => c.id === channelId)?.instrument?.nodes.find((n) => n.id === nodeId)?.state.params[param] ?? fallback;
}

// ---------- the tile's trace ----------

/** One second at 20 readings a second. */
export const TRACE_LENGTH = 20;
/** Add a reading to a trace, keeping the last `max` (values held to 0..1). */
export const pushTrace = (trace: readonly number[], value: number, max = TRACE_LENGTH): number[] => [...trace, Math.min(1, Math.max(0, value))].slice(-max);
/** A trace as an SVG polyline's points in a box. */
export const tracePoints = (trace: readonly number[], width: number, height: number): string => trace.map((v, i) => `${(trace.length <= 1 ? 0 : (i / (trace.length - 1)) * width).toFixed(1)},${((1 - v) * height).toFixed(1)}`).join(" ");
