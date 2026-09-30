// What the Rack can edit, and how each value is read back out of a song. The store writes these
// values as commands; the audio session reads the same values to keep the engine's parameter
// slots in step (after a commit, an undo or a redo).
import type { Channel, Song } from "@creation-studio/synth";
import type { ParamSpec } from "./controls/logic.ts";
import { MUTE_LEVEL_DB, isPadMuted, splitPadParam } from "./drumkit.ts";
import { macroValueFor } from "./macros.ts";
import { paramDefault } from "./modules.ts";

/** Channel volume in dB. The fader ends at +6; the song allows +12 for other tools. */
export const VOLUME_DB: ParamSpec = { min: -96, max: 6, unit: "dB", default: 0, step: 0.5, fineStep: 0.1, pageStep: 3 };

/**
 * Instrument parameters the engine binds a slot for when the audio starts. The panels bind the rest
 * on first touch (audio.ts liveParam), from the module's descriptor.
 */
export const RACK_PARAMS: Record<string, Record<string, ParamSpec & { label: string }>> = {
  psybass: { cutoff: { label: "Cutoff", min: 40, max: 8000, unit: "Hz", default: 300 } },
};

export const INSTRUMENT_LABELS: Record<string, string> = { kick: "Kick", psybass: "Psy Bass" };

/** Fader caps, in the order channels take them. */
export const CAPS = ["red", "yellow", "blue", "white", "green"] as const;
export type Cap = (typeof CAPS)[number];
export const capOf = (index: number): Cap => CAPS[((index % CAPS.length) + CAPS.length) % CAPS.length]!;

/** The head instrument node of a channel, the one the Rack edits. */
export const headNode = (channel: Channel) => channel.instrument?.nodes[0];
export const instrumentLabel = (channel: Channel): string => {
  const id = headNode(channel)?.module.id;
  return id === undefined ? (channel.kind === "audio" ? "Audio" : "Empty") : (INSTRUMENT_LABELS[id] ?? id);
};

/**
 * Something the engine takes as a live parameter. Engine keys follow the compiler (engine/compile.ts):
 *  - a channel's strip is `<channel>/strip`, its instrument `<channel>/<node>`;
 *  - an insert effect is `<owner>/<node>` where the owner is a channel id, a bus id or "master";
 *  - a send is the strip `<channel>/send/<bus>`; a bus strip is `<bus>/strip`; the master is `master/strip`.
 */
export type ParamTarget =
  | { kind: "strip"; channel: string; param: "gainDb" | "pan" | "mute" }
  | { kind: "instrument"; channel: string; param: string }
  | { kind: "insert"; owner: string; node: string; param: string }
  | { kind: "send"; channel: string; bus: string; param: "gainDb" }
  | { kind: "bus"; bus: string; param: "gainDb" | "pan" | "mute" }
  | { kind: "master"; param: "gainDb" };

export function targetId(t: ParamTarget): string {
  switch (t.kind) {
    case "strip":
    case "instrument":
      return `${t.channel}/${t.kind}/${t.param}`;
    case "insert":
      return `${t.owner}/insert/${t.node}/${t.param}`;
    case "send":
      return `${t.channel}/send/${t.bus}/${t.param}`;
    case "bus":
      return `${t.bus}/bus/${t.param}`;
    case "master":
      return `master/master/${t.param}`;
  }
}

/** What the transport tells the page about its unit keys (`transport.keys`). */
export type EngineKeys = { channels: Record<string, { instrument?: string; strip: string }>; buses: Record<string, { strip: string }>; master: string };

/** The engine unit key a target's parameter lives on, or undefined when the compiled program has no such unit. */
export function engineKeyOf(t: ParamTarget, keys: EngineKeys): string | undefined {
  switch (t.kind) {
    case "strip":
      return keys.channels[t.channel]?.strip;
    case "instrument":
      return keys.channels[t.channel]?.instrument;
    case "insert":
      return `${t.owner}/${t.node}`;
    case "send":
      return `${t.channel}/send/${t.bus}`;
    case "bus":
      return keys.buses[t.bus]?.strip;
    case "master":
      return keys.master;
  }
}

/** The insert patch of a channel, a bus or the master. */
export function insertsOf(song: Song, owner: string) {
  if (owner === "master") return song.master.inserts;
  return song.channels.find((c) => c.id === owner)?.inserts ?? song.buses.find((b) => b.id === owner)?.inserts;
}

/** Whether the compiled program has a unit for this target in this song (a bypassed insert is compiled away). */
export function targetExists(song: Song, t: ParamTarget): boolean {
  switch (t.kind) {
    case "strip":
      return song.channels.some((c) => c.id === t.channel);
    case "instrument": {
      const c = song.channels.find((x) => x.id === t.channel);
      return c !== undefined && headNode(c) !== undefined;
    }
    case "insert": {
      const node = insertsOf(song, t.owner)?.nodes.find((n) => n.id === t.node);
      return node !== undefined && !node.bypass;
    }
    case "send":
      return (song.channels.find((c) => c.id === t.channel)?.sends.some((s) => s.bus === t.bus) ?? false) && song.buses.some((b) => b.id === t.bus);
    case "bus":
      return song.buses.some((b) => b.id === t.bus);
    case "master":
      return true;
  }
}

/** What the engine plays: muted, or silenced because another channel is soloed. */
export function effectiveMute(song: Song, channelId: string): boolean {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel === undefined) return false;
  return channel.mute || (song.channels.some((c) => c.solo) && !channel.solo);
}

/** The gain a send strip has: its level plus the fader (post-fader), or silence when the send is off (the compiler's rule). */
export const sendGainDb = (volDb: number, s: { levelDb: number; pre: boolean; on: boolean }): number => (s.on === false ? -96 : s.levelDb + (s.pre ? 0 : volDb));

/** The value a target has in the song (what the engine should be playing), or undefined if the song has no such thing. */
export function paramValue(song: Song, t: ParamTarget): number | undefined {
  switch (t.kind) {
    case "insert": {
      const node = insertsOf(song, t.owner)?.nodes.find((n) => n.id === t.node);
      if (node === undefined) return undefined;
      return node.state.params[t.param] ?? paramDefault(node.module.id, t.param);
    }
    case "send": {
      const c = song.channels.find((x) => x.id === t.channel);
      const s = c?.sends.find((x) => x.bus === t.bus);
      return c === undefined || s === undefined ? undefined : sendGainDb(c.volDb, s);
    }
    case "bus": {
      const b = song.buses.find((x) => x.id === t.bus);
      if (b === undefined) return undefined;
      return t.param === "gainDb" ? b.volDb : t.param === "pan" ? b.pan : b.mute ? 1 : 0;
    }
    case "master":
      return song.master.volDb;
  }
  const channel = song.channels.find((c) => c.id === t.channel);
  if (channel === undefined) return undefined;
  if (t.kind === "strip") {
    if (t.param === "gainDb") return channel.volDb;
    if (t.param === "pan") return channel.pan;
    return effectiveMute(song, t.channel) ? 1 : 0;
  }
  const head = headNode(channel);
  if (head === undefined) return undefined;
  // A pad muted for listening (drumkit.ts) plays at the sampler's floor; the song's own level is untouched.
  const pad = head.module.id === "drumkit" ? splitPadParam(t.param) : undefined;
  if (pad !== undefined && pad[1] === "level" && isPadMuted(pad[0])) return MUTE_LEVEL_DB;
  // A macro that targets this parameter sets it (macros.ts): macro beats the stored value, live touch beats the macro.
  const macro = macroValueFor(song, t.channel, head.id, t.param);
  if (macro !== undefined) return macro;
  const set = head.state.params[t.param];
  if (set !== undefined) return set;
  // Not set in the song: the module's own default (from its descriptor, once loaded).
  return paramDefault(head.module.id, t.param) ?? RACK_PARAMS[head.module.id]?.[t.param]?.default;
}

/** Every target the Rack shows for a song: the engine binds a slot for each when audio starts. */
export function rackTargets(song: Song): ParamTarget[] {
  const targets: ParamTarget[] = [];
  for (const c of song.channels) {
    targets.push({ kind: "strip", channel: c.id, param: "gainDb" }, { kind: "strip", channel: c.id, param: "mute" });
    const id = headNode(c)?.module.id;
    for (const param of Object.keys(id === undefined ? {} : (RACK_PARAMS[id] ?? {}))) targets.push({ kind: "instrument", channel: c.id, param });
  }
  return targets;
}
