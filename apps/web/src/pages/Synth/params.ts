// What the Rack can edit, and how each value is read back out of a song. The store writes these
// values as commands; the audio session reads the same values to keep the engine's parameter
// slots in step (after a commit, an undo or a redo).
import type { Channel, Song } from "@creation-studio/synth";
import type { ParamSpec } from "./controls/logic.ts";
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

/** Something the engine takes as a live parameter: a mixer strip's setting or an instrument's. */
export type ParamTarget =
  | { kind: "strip"; channel: string; param: "gainDb" | "pan" | "mute" }
  | { kind: "instrument"; channel: string; param: string };

export const targetId = (t: ParamTarget) => `${t.channel}/${t.kind}/${t.param}`;

/** What the engine plays: muted, or silenced because another channel is soloed. */
export function effectiveMute(song: Song, channelId: string): boolean {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel === undefined) return false;
  return channel.mute || (song.channels.some((c) => c.solo) && !channel.solo);
}

/** The value a target has in the song (what the engine should be playing), or undefined if the song has no such channel. */
export function paramValue(song: Song, t: ParamTarget): number | undefined {
  const channel = song.channels.find((c) => c.id === t.channel);
  if (channel === undefined) return undefined;
  if (t.kind === "strip") {
    if (t.param === "gainDb") return channel.volDb;
    if (t.param === "pan") return channel.pan;
    return effectiveMute(song, t.channel) ? 1 : 0;
  }
  const head = headNode(channel);
  if (head === undefined) return undefined;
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
