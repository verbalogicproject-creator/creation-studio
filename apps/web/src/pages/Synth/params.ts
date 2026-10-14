// What the Rack can edit, and how each value is read back out of a song. The store writes these
// values as commands; the audio session reads the same values to keep the engine's parameter
// slots in step (after a commit, an undo or a redo).
import { canvasGraph, CHAIN_CANVAS, instrumentRoot, splitCanvasId, type Channel, type Song } from "@creation-studio/synth";
import type { ParamSpec } from "./controls/logic.ts";

import { bayApplied, bayOf, type BayEval } from "./bay.ts";
import { moduleFacts, paramDefault } from "./modules.ts";

/** Channel volume in dB. The fader ends at +6; the song allows +12 for other tools. */
export const VOLUME_DB: ParamSpec = { min: -96, max: 6, unit: "dB", default: 0, step: 0.5, fineStep: 0.1, pageStep: 3 };

/**
 * Instrument parameters the engine binds a slot for when the audio starts. The panels bind the rest
 * on first touch (audio.ts liveParam), from the module's descriptor.
 */
export const RACK_PARAMS: Record<string, Record<string, ParamSpec & { label: string }>> = {
  psybass: { cutoff: { label: "Cutoff", min: 40, max: 8000, unit: "Hz", default: 300 } },
};

export const INSTRUMENT_LABELS: Record<string, string> = { kick: "Kick", psybass: "Psy Bass", litesynth: "Lite Synth", fm: "FM Synth", samplesynth: "Sample Synth", drumkit: "Drum Kit", acid: "Acid", lfo: "LFO", envfollow: "Envelope Follower", random: "Random" };

/** What a person is shown for a module id: our own name for it, else the descriptor's display name once loaded, else the id with its words apart. Never the bare id where a name exists. */
export function moduleLabel(id: string): string {
  return INSTRUMENT_LABELS[id] ?? moduleFacts(id)?.name ?? (id.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase()) || id);
}

/** Fader caps, in the order channels take them. */
export const CAPS = ["red", "yellow", "blue", "white", "green"] as const;
export type Cap = (typeof CAPS)[number];
export const capOf = (index: number): Cap => CAPS[((index % CAPS.length) + CAPS.length) % CAPS.length]!;

/** The head instrument node of a channel, the one the Rack edits. */
export const headNode = (channel: Channel) => instrumentRoot(channel.instrument);
export const instrumentLabel = (channel: Channel): string => {
  const id = headNode(channel)?.module.id;
  return id === undefined ? (channel.kind === "audio" ? "Audio" : "Empty") : moduleLabel(id);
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
  /** A send from a channel or (format 2) from a bus: `channel` is the sending owner's id, a channel's or a bus's. */
  | { kind: "send"; channel: string; bus: string; param: "gainDb" }
  | { kind: "bus"; bus: string; param: "gainDb" | "pan" | "mute" }
  | { kind: "master"; param: "gainDb" | "pan" | "mute" };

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

/** An inner effect of a Chain Canvas by its flattened id (`cc1:eq`): it runs as its own engine unit (hybrid canvases). */
function canvasInner(song: Song, owner: string, id: string) {
  const inner = splitCanvasId(id);
  if (inner === undefined || inner.node.startsWith("loop:")) return undefined;
  const canvas = insertsOf(song, owner)?.nodes.find((n) => n.id === inner.canvas && n.module.id === CHAIN_CANVAS);
  return canvas === undefined ? undefined : canvasGraph(canvas)?.nodes.find((n) => n.id === inner.node);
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
      if (node !== undefined) return !node.bypass;
      // A Chain Canvas's inner effect runs as its own unit `<canvas>:<node>` (or inside a compiled loop, `<canvas>:loop:…`).
      const inner = splitCanvasId(t.node);
      if (inner === undefined) return false;
      const canvas = insertsOf(song, t.owner)?.nodes.find((n) => n.id === inner.canvas && n.module.id === CHAIN_CANVAS);
      if (canvas === undefined) return false;
      if (inner.node.startsWith("loop:")) return true;
      const innerNode = canvasGraph(canvas)?.nodes.find((n) => n.id === inner.node);
      return innerNode !== undefined;
    }
    case "send":
      return ((song.channels.find((c) => c.id === t.channel) ?? song.buses.find((b) => b.id === t.channel))?.sends.some((s) => s.bus === t.bus) ?? false) && song.buses.some((b) => b.id === t.bus);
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

/**
 * The value a target has in the song (what the engine should be playing), or undefined if the song has no such thing. The knob's own stored
 * value is the base and the cables of the song's table (bay.ts) move it; `ev` is an evaluation with a drag in it (the default is the song as it is).
 */
export function paramValue(song: Song, t: ParamTarget, ev: BayEval = bayOf(song)): number | undefined {
  const vol = (owner: string, base: number) => bayApplied(song, { kind: "strip", owner, param: "volDb" }, base, ev);
  switch (t.kind) {
    case "insert": {
      const node = insertsOf(song, t.owner)?.nodes.find((n) => n.id === t.node) ?? canvasInner(song, t.owner, t.node);
      if (node === undefined) return undefined;
      const base = node.state.params[t.param] ?? paramDefault(node.module.id, t.param);
      return base === undefined ? undefined : bayApplied(song, { kind: "insert", owner: t.owner, node: t.node, param: t.param }, base, ev);
    }
    case "send": {
      const c = song.channels.find((x) => x.id === t.channel) ?? song.buses.find((x) => x.id === t.channel);
      const s = c?.sends.find((x) => x.bus === t.bus);
      return c === undefined || s === undefined ? undefined : sendGainDb(vol(c.id, c.volDb), { ...s, levelDb: bayApplied(song, { kind: "strip", owner: c.id, param: "sendLevel", bus: t.bus }, s.levelDb, ev) });
    }
    case "bus": {
      const b = song.buses.find((x) => x.id === t.bus);
      if (b === undefined) return undefined;
      return t.param === "gainDb" ? vol(b.id, b.volDb) : t.param === "pan" ? bayApplied(song, { kind: "strip", owner: b.id, param: "pan" }, b.pan, ev) : b.mute ? 1 : 0;
    }
    case "master":
      return t.param === "gainDb" ? vol("master", song.master.volDb) : t.param === "pan" ? song.master.pan : song.master.mute ? 1 : 0;
  }
  const channel = song.channels.find((c) => c.id === t.channel);
  if (channel === undefined) return undefined;
  if (t.kind === "strip") {
    if (t.param === "gainDb") return vol(channel.id, channel.volDb);
    if (t.param === "pan") return bayApplied(song, { kind: "strip", owner: channel.id, param: "pan" }, channel.pan, ev);
    return effectiveMute(song, t.channel) ? 1 : 0;
  }
  const head = headNode(channel);
  if (head === undefined) return undefined;
  // The knob's own value (stored, else the module's default once its descriptor is loaded) is the base; cables move it (bay.ts).
  const base = head.state.params[t.param] ?? paramDefault(head.module.id, t.param) ?? RACK_PARAMS[head.module.id]?.[t.param]?.default;
  return base === undefined ? undefined : bayApplied(song, { kind: "instrument", channel: t.channel, param: t.param }, base, ev);
}

/** A target's OWN value: the knob's stored value (or the module's default) with no cable applied. This is what the page sends through a knob slot now that the engine applies the cables (audio.ts). */
export const baseValue = (song: Song, t: ParamTarget): number | undefined => paramValue(song, t, { nodes: new Map(), driven: new Map() });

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
