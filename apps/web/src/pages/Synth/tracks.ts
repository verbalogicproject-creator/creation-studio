// Track commands (the Rack row's menu): rename, colour, duplicate, delete. Pure: each returns ONE command (or the
// list that one delete needs, applied as one envelope), so every one is a single undo step. No DOM.
import type { Command, Song } from "@creation-studio/synth";
import { CAPS, capOf, type Cap } from "./params.ts";

/** The design's fader-cap palette, in order, with names for the menu. */
export const PALETTE: readonly { id: Cap; label: string }[] = [
  { id: "red", label: "Red" },
  { id: "yellow", label: "Yellow" },
  { id: "blue", label: "Blue" },
  { id: "white", label: "White" },
  { id: "green", label: "Green" },
];

const isCap = (v: unknown): v is Cap => typeof v === "string" && (CAPS as readonly string[]).includes(v);

/**
 * The colour of a track: the one the user chose, else the one its position gives. The choice is kept in the instrument node's
 * `state.data.colour` because the channel has no colour field of its own (see the report); a track without an instrument keeps its positional colour.
 */
export function channelCap(channel: Song["channels"][number], index: number): Cap {
  const chosen = channel.instrument?.nodes[0]?.state.data.colour;
  return isCap(chosen) ? chosen : capOf(index);
}

/** Why a track cannot be given a colour, or undefined. */
export const colourProblem = (song: Song, id: string): string | undefined => (song.channels.find((c) => c.id === id)?.instrument?.nodes[0] === undefined ? "This track has no instrument to keep a colour on yet." : undefined);

export function setColourCommand(song: Song, id: string, colour: Cap): Command | undefined {
  const channel = song.channels.find((c) => c.id === id);
  if (channel?.instrument?.nodes[0] === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  instrument.nodes[0]!.state = { ...instrument.nodes[0]!.state, data: { ...instrument.nodes[0]!.state.data, colour } };
  return { op: "update", coll: "channels", id, patch: { instrument } };
}

export function renameTrackCommand(song: Song, id: string, name: string): Command | undefined {
  const next = name.trim().slice(0, 40);
  const channel = song.channels.find((c) => c.id === id);
  return channel === undefined || next === "" || next === channel.name ? undefined : { op: "update", coll: "channels", id, patch: { name: next } };
}

/** A free id for a copy of `id`: "kick-copy", "kick-copy2"... */
export function copyId(song: Song, id: string): string {
  let n = 1, next = `${id}-copy`;
  while (song.channels.some((c) => c.id === next)) next = `${id}-copy${++n}`;
  return next;
}

/** Duplicate a track: a copy right after it with its instrument (macros and pads included), inserts, sends, fader, pan and duck. The notes are NOT copied. */
export function duplicateTrackCommand(song: Song, id: string): Command | undefined {
  const at = song.channels.findIndex((c) => c.id === id);
  if (at < 0) return undefined;
  const copy = structuredClone(song.channels[at]!);
  copy.id = copyId(song, id);
  copy.name = `${copy.name} copy`.slice(0, 40);
  copy.mute = false;
  copy.solo = false;
  return { op: "add", coll: "channels", item: copy, index: at + 1 };
}

/** Why a track cannot be deleted (something else uses it), in words, or undefined. */
export function deleteTrackProblem(song: Song, id: string): string | undefined {
  const channel = song.channels.find((c) => c.id === id);
  if (channel === undefined) return "That track is not in the song.";
  const user = song.channels.find((c) => c.id !== id && (c.duckFrom?.channel === id || c.sidechainFrom === id));
  if (user !== undefined) return `${user.name} ducks from ${channel.name}. Switch that off first.`;
  const audio = song.patterns.find((p) => p.kind === "audio" && p.channel === id);
  if (audio !== undefined) return `${audio.name} plays on ${channel.name}. Remove it from the playlist first.`;
  return undefined;
}

/** Delete a track: its notes leave every pattern, then the track goes. Applied as ONE envelope, so one undo brings all of it back. */
export function deleteTrackCommands(song: Song, id: string): Command[] | undefined {
  if (deleteTrackProblem(song, id) !== undefined) return undefined;
  const commands: Command[] = [];
  for (const p of song.patterns) {
    if (p.kind !== "midi" || p.notes[id] === undefined) continue;
    const { [id]: _gone, ...notes } = p.notes;
    commands.push({ op: "update", coll: "patterns", id: p.id, patch: { notes } });
  }
  commands.push({ op: "remove", coll: "channels", id });
  return commands;
}
