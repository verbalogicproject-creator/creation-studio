// The Drum Kit in the page: which note plays which pad, the built-in kit's pads, the drum pattern of
// the template, and what the page remembers about pads (a mute is page-side, see below). No DOM.
import type { Command, Song } from "@creation-studio/synth";
import { create } from "zustand";

export const PAD_COUNT = 8;
/** Pad n plays MIDI note 35 + n (pads 1 to 8 are notes 36 to 43), as the sampler does. */
export const PAD_BASE_NOTE = 36;
export const padNote = (pad: number): number => PAD_BASE_NOTE + pad - 1;
/** The pad (1..8) a note plays, or undefined. */
export const padOfNote = (note: number): number | undefined => (note >= PAD_BASE_NOTE && note < PAD_BASE_NOTE + PAD_COUNT ? note - PAD_BASE_NOTE + 1 : undefined);
/** The parameter of pad n by name: "pad3/tune". */
export const padParam = (pad: number, name: string): string => `pad${pad}/${name}`;
/** The pad a parameter name belongs to, and its own name: "pad3/tune" is [3, "tune"]. */
export function splitPadParam(param: string): [number, string] | undefined {
  const m = /^pad(\d)\/(.+)$/.exec(param);
  return m === null ? undefined : [Number(m[1]), m[2]!];
}

/** The built-in kit's sounds, in pad order: the same as apps/web/public/kits/psy-starter/kit.json (a test compares them). */
export const KIT_ID = "psy-starter";
export const PSY_STARTER: readonly { file: string; name: string }[] = [
  { file: "snare", name: "Snare" },
  { file: "clap", name: "Clap" },
  { file: "hat-closed", name: "Closed hat" },
  { file: "hat-open", name: "Open hat" },
  { file: "crash", name: "Crash" },
  { file: "ride", name: "Ride" },
  { file: "rim", name: "Rim" },
  { file: "zap", name: "Zap" },
];
export const KIT_LICENCE = "LicenseRef-Creation-Studio-Original";

/** A pad's sample, as the song stores it in `state.data.pads[i]`. */
export type PadSample = {
  asset: { id: string; provider?: string; licence?: string; model?: string; parentAsset?: string; credit?: string };
  name?: string;
  recipe?: { step: string; [k: string]: unknown }[];
};

export const kitAssetId = (file: string) => `kit:${KIT_ID}/${file}`;
export const kitPad = (i: number): PadSample => ({ asset: { id: kitAssetId(PSY_STARTER[i]!.file), provider: "kit", licence: KIT_LICENCE }, name: PSY_STARTER[i]!.name });
/** The eight pads of the starter kit. */
export const starterPads = (): PadSample[] => PSY_STARTER.map((_, i) => kitPad(i));

/** Closed and open hats are one choke group (the closed hat cuts the open one). */
export const STARTER_PARAMS: Record<string, number> = { "pad3/choke": 1, "pad4/choke": 1 };

/** The drums channel of the template: the Drum Kit with the starter kit on its eight pads, the hats in one choke group. */
export const drumsChannel = () => ({
  id: "drums",
  name: "Drums",
  kind: "instrument" as const,
  instrument: { nodes: [{ id: "inst", module: { id: "drumkit", version: "0.1.0" }, state: { params: { ...STARTER_PARAMS }, data: { pads: starterPads() } } }] },
  volDb: -3,
});

export type DrumNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean };

/**
 * The template's drum pattern for `beats` beats (whole beats): closed hat (pad 3, note 38) on every 16th
 * except where the open hat (pad 4, note 39) plays, on the "and" of each beat; snare (pad 1, note 36) on
 * beats 2 and 4; clap (pad 2, note 37) with the snare on beat 4. Velocity 0.8, the snare 1.0. The sampler
 * ignores note-offs, so a note is short (a quarter of a beat).
 */
export function psyDrumNotes(beats: number): DrumNote[] {
  const out: DrumNote[] = [];
  const add = (pad: number, start: number, velocity: number) => out.push({ id: `d${out.length + 1}`, pitch: padNote(pad), start, duration: 0.25, velocity, slide: false, accent: velocity >= 1 });
  for (let b = 0; b < Math.floor(beats); b++) {
    add(3, b, 0.8);
    add(3, b + 0.25, 0.8);
    add(4, b + 0.5, 0.8);
    add(3, b + 0.75, 0.8);
    if (b % 4 === 1 || b % 4 === 3) add(1, b, 1);
    if (b % 4 === 3) add(2, b, 0.8);
  }
  return out;
}

// ---------- what the page remembers ----------

type DrumsMemory = {
  /** Pads silenced for listening, by pad number. A page-side mute: it is not in the song, so it is not undoable or saved. */
  muted: number[];
  /** The pad shown below the pads. */
  selected: number;
};
export const useDrums = create<DrumsMemory>()(() => ({ muted: [], selected: 1 }));
export const isPadMuted = (pad: number): boolean => useDrums.getState().muted.includes(pad);
export const togglePadMute = (pad: number) => useDrums.setState((s) => ({ muted: s.muted.includes(pad) ? s.muted.filter((p) => p !== pad) : [...s.muted, pad] }));
export const selectPad = (pad: number) => useDrums.setState({ selected: pad });
/** A muted pad plays at the sampler's floor, where its level is silence. */
export const MUTE_LEVEL_DB = -40;

/**
 * The value that goes to the engine live for a parameter being edited: the edit itself, except a muted pad's LEVEL, which stays at the sampler's floor until the
 * pad is un-muted (editing the level of a pad muted for listening must not un-mute it). The edit is still committed to the song; only what is heard is held.
 * Mute is page-only for now (the sampler has no `padN/mute` parameter), so it is not saved with the song.
 */
export function liveValueFor(param: string, value: number): number {
  const pad = splitPadParam(param);
  return pad !== undefined && pad[1] === "level" && isPadMuted(pad[0]) ? MUTE_LEVEL_DB : value;
}

/** Peaks of decoded audio for the pad's waveform: `n` buckets of the largest absolute value across channels, 0..1. */
export function peaksOf(channels: Float32Array[], n = 160): number[] {
  const len = channels[0]?.length ?? 0;
  if (len === 0) return Array.from({ length: n }, () => 0);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * len) / n), to = Math.max(from + 1, Math.floor(((i + 1) * len) / n));
    let m = 0;
    for (const ch of channels) for (let k = from; k < to && k < len; k++) m = Math.max(m, Math.abs(ch[k]!));
    out.push(Math.min(1, m));
  }
  return out;
}

// ---------- the pads of a channel, in the song ----------

const headOf = (song: Song, channelId: string) => song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0];

/** The eight pads of a channel's Drum Kit as the song has them (null = empty). */
export function padsOf(song: Song, channelId: string): (PadSample | null)[] {
  const raw = headOf(song, channelId)?.state.data.pads;
  const list = Array.isArray(raw) ? (raw as unknown[]) : [];
  return Array.from({ length: PAD_COUNT }, (_, i) => {
    const p = list[i] as PadSample | null | undefined;
    return p !== null && p !== undefined && typeof p.asset?.id === "string" ? p : null;
  });
}

/**
 * Put a sample (or nothing) on pad `pad` (1..8): the instrument patch copied with `state.data.pads[pad - 1]`
 * replaced, as ONE command (the command set has no path into a node). undefined when the channel has no instrument.
 */
export function setPadCommand(song: Song, channelId: string, pad: number, sample: PadSample | null): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  const head = channel?.instrument?.nodes[0];
  if (channel?.instrument === undefined || head === undefined || pad < 1 || pad > PAD_COUNT) return undefined;
  const instrument = structuredClone(channel.instrument);
  const node = instrument.nodes[0]!;
  const pads = padsOf(song, channelId).map((p) => (p === null ? null : structuredClone(p)));
  pads[pad - 1] = sample === null ? null : structuredClone(sample);
  node.state = { ...node.state, data: { ...node.state.data, pads } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

export type PadStatus = "empty" | "missing" | "muted" | "ready";

/** What a pad shows: no sample, a sample that could not be fetched, muted for listening, or ready. */
export function padStatus(sample: PadSample | null, missing: readonly string[], muted: boolean): PadStatus {
  if (sample === null) return "empty";
  if (missing.includes(sample.asset.id)) return "missing";
  return muted ? "muted" : "ready";
}

/** The parameters every pad has (`pad1/tune` ... `pad1/choke`). */
export const PAD_PARAM_NAMES = ["tune", "decay", "cutoff", "level", "pan", "start", "end", "reverse", "choke"] as const;

/**
 * Copy pad `from` to pad `to`: its sample (with recipe and parent) and its nine settings, as ONE command. A setting the
 * source has not changed (no stored value) removes the target's stored value, so the copy sounds the same. undefined for the same pad or a pad out of range.
 */
export function copyPadCommand(song: Song, channelId: string, from: number, to: number): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  const node = channel?.instrument?.nodes[0];
  if (channel?.instrument === undefined || node === undefined || from === to || from < 1 || to < 1 || from > PAD_COUNT || to > PAD_COUNT) return undefined;
  const instrument = structuredClone(channel.instrument);
  const target = instrument.nodes[0]!;
  const pads = padsOf(song, channelId).map((p) => (p === null ? null : structuredClone(p)));
  pads[to - 1] = pads[from - 1] === null || pads[from - 1] === undefined ? null : structuredClone(pads[from - 1]!);
  const params = { ...target.state.params };
  for (const name of PAD_PARAM_NAMES) {
    const v = node.state.params[padParam(from, name)];
    if (v === undefined) delete params[padParam(to, name)];
    else params[padParam(to, name)] = v;
  }
  target.state = { ...target.state, params, data: { ...target.state.data, pads } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}
