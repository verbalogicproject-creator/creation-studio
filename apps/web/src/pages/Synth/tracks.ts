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
 * The colour of a track: the one the user chose (`Channel.colour`), else the one its position gives. A song saved before the field
 * existed kept the choice in the instrument node's `state.data.colour`; it is read until the page has moved it (bay.ts migrationCommands).
 */
export function channelCap(channel: Song["channels"][number], index: number): Cap {
  const chosen = channel.colour ?? channel.instrument?.nodes[0]?.state.data.colour;
  return isCap(chosen) ? chosen : capOf(index);
}

/** Why a track cannot be given a colour, or undefined (every track can: the colour is the track's own). */
export const colourProblem = (song: Song, id: string): string | undefined => (song.channels.some((c) => c.id === id) ? undefined : "That track is not in the song.");

export function setColourCommand(song: Song, id: string, colour: Cap): Command | undefined {
  return song.channels.some((c) => c.id === id) ? { op: "update", coll: "channels", id, patch: { colour } } : undefined;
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
  // remove_track could clear these, but the page asks first: a duck or key is something the user set up on purpose.
  const user = song.channels.find((c) => c.id !== id && (c.duckFrom?.channel === id || c.inserts.nodes.some((n) => n.key?.from.kind === "channel" && n.key.from.id === id)));
  if (user !== undefined) return `${user.name} ducks from ${channel.name}. Switch that off first.`;
  const audio = song.patterns.find((p) => p.kind === "audio" && p.channel === id);
  if (audio !== undefined) return `${audio.name} plays on ${channel.name}. Remove it from the playlist first.`;
  return undefined;
}

/**
 * Delete a track with `remove_track` (routing.ts): its notes, cables, note-clock shapes, and the ducks, keys and followers that
 * listened to it go in the same step, so nothing is left pointing at it and one undo brings all of it back.
 */
export function deleteTrackCommands(song: Song, id: string): Command[] | undefined {
  if (deleteTrackProblem(song, id) !== undefined) return undefined;
  return [{ op: "remove_track", channel: id }];
}
