// The Vowel effect on the page (task B15): adding it to a track, and the syllable that moves it. Pure; no DOM.
//
// A track's syllable is ONE note-clock shape (clock `note`, channel = this track, one layer with y and z, length = the step) and two
// cables: shape y -> the effect's `f1`, shape z -> `f2` (mode "set", the port's whole range: the shape is the formant). Everything has a
// STABLE id derived from the channel and the effect node, so Write finds what it made before and updates it: no duplicates, ever.
//   Write   : ONE envelope: creates the shape and the cables, or updates them (the word, the step, the table, the glide).
//   Remove  : ONE envelope: the cables, then the shape.
// The shape is a normal shape: Bend opens the shape editor on it, and what is painted there stays until Write is pressed again.
import type { Command, Connection, Shape, Song } from "@creation-studio/synth";
import { commandsProblem } from "./bay.ts";
import { insertsOf } from "./params.ts";
import { STEP_BEATS, STEP_NAMES, syllablePath, wordText, type EndingLetter, type Glide, type StartLetter, type StepName } from "./syllable.ts";
import { VOWEL_LETTERS, VOWEL_MODULE, vowelFacts, vowelPort, type VowelLetter, type VowelTable } from "./vowelseam.ts";

/** The id the effect node gets on a track. */
export const VOWEL_NODE = "vowel";

/** The Vowel insert of a track, or undefined. */
export const vowelNodeOf = (song: Song, channelId: string) => song.channels.find((c) => c.id === channelId)?.inserts.nodes.find((n) => n.module.id === VOWEL_MODULE);

/** Add the Vowel effect at the end of a track's inserts (bypass off, its own defaults). One command; undefined when the track has one or is not there. */
export function addVowelCommand(song: Song, channelId: string): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel === undefined || vowelNodeOf(song, channelId) !== undefined) return undefined;
  const inserts = structuredClone(channel.inserts);
  let id: string = VOWEL_NODE;
  for (let n = 2; inserts.nodes.some((x) => x.id === id); n++) id = `${VOWEL_NODE}${n}`;
  inserts.nodes.push({ id, module: { id: VOWEL_MODULE, version: "0.1.0" }, state: { params: {}, data: {} }, bypass: false });
  return { op: "update", coll: "channels", id: channelId, patch: { inserts } };
}

/** The ids of a syllable's parts for one effect node. */
export const syllableIds = (channelId: string, node: string) => {
  const shape = `vowel-${channelId}-${node}`;
  return { shape, layer: "l1", f1: `${shape}-f1`, f2: `${shape}-f2` };
};

export type Word = { start: StartLetter; vowel: VowelLetter; ending: EndingLetter; step: StepName };
export const wordOf = (w: Word) => wordText(w.start, w.vowel, w.ending);

/** The syllable shape of a track's effect node, or undefined. */
export const syllableShapeOf = (song: Song, channelId: string, node: string): Shape | undefined => song.shapes.find((s) => s.id === syllableIds(channelId, node).shape);

/** The letters a written syllable was made from (its name and length), so the picker can show them again. undefined when the name is not one of ours. */
export function parseWord(shape: Pick<Shape, "name" | "lengthBeats">): Word | undefined {
  const m = /^([wy])([aeiou])([wy]?)$/.exec(shape.name);
  if (m === null) return undefined;
  const step = STEP_NAMES.find((n) => Math.abs(STEP_BEATS[n] - shape.lengthBeats) < 1e-6);
  if (step === undefined) return undefined;
  return { start: m[1] as StartLetter, vowel: m[2] as VowelLetter, ending: (m[3] === "" ? "none" : m[3]) as EndingLetter, step };
}

/** True when the track has at least one note in any pattern (the syllable restarts with each note, so a track with none has nothing to say). */
export const trackHasNotes = (song: Song, channelId: string): boolean => song.patterns.some((p) => p.kind === "midi" && (p.notes[channelId]?.length ?? 0) > 0);

export type WriteResult = { commands: Command[]; problem?: undefined } | { commands?: undefined; problem: string };

/**
 * Write a word: ONE envelope's commands. The first Write adds the shape and its two cables; later ones update the same ones (and add a cable
 * that was deleted by hand). The cables reach the whole of `f1` and `f2` and replace the knob (mode "set"), as a shape is the formant.
 */
export function writeWordCommands(song: Song, channelId: string, node: string, word: Word, opts: { table: VowelTable; glide: Glide }): WriteResult {
  const channel = song.channels.find((c) => c.id === channelId);
  const effect = insertsOf(song, channelId)?.nodes.find((n) => n.id === node);
  if (channel === undefined || effect === undefined) return { problem: "The Vowel effect is not on this track." };
  const facts = vowelFacts();
  const ports = { f1: vowelPort("f1", facts), f2: vowelPort("f2", facts) };
  const bpm = song.tempo[0]?.bpm ?? 145;
  const path = syllablePath(word.start, word.vowel, word.ending, { table: opts.table, glide: opts.glide, step: STEP_BEATS[word.step], bpm, ports });
  const text = wordOf(word);
  const ids = syllableIds(channelId, node);
  const layer = { id: ids.layer, name: text, colour: "amber", points: path.y, z: path.z, muted: false };
  const clock = { kind: "note" as const, channel: channelId };
  const commands: Command[] = [];
  const existing = song.shapes.find((s) => s.id === ids.shape);
  if (existing === undefined) commands.push({ op: "add", coll: "shapes", item: { id: ids.shape, name: text, lengthBeats: path.lengthBeats, layers: [layer], clock, grid: 0.25 } });
  else commands.push({ op: "update", coll: "shapes", id: ids.shape, patch: { name: text, lengthBeats: path.lengthBeats, layers: [layer], clock } });
  for (const [axis, port, id] of [["y", "f1", ids.f1], ["z", "f2", ids.f2]] as const) {
    const range = ports[port];
    const row: Connection = {
      id,
      source: { kind: "shape", ref: ids.shape, layer: ids.layer, axis },
      target: { kind: "insert", owner: channelId, node, param: port },
      min: range.min, max: range.max, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 0, on: true, name: `${text} ${port.toUpperCase()}`,
    };
    if (song.connections.some((c) => c.id === id)) commands.push({ op: "update", coll: "connections", id, patch: { min: row.min, max: row.max, curve: "linear", mode: "set", depth: 1, invert: false, on: true, name: row.name } });
    else commands.push({ op: "add", coll: "connections", item: row });
  }
  const problem = commandsProblem(song, commands);
  return problem === undefined ? { commands } : { problem };
}

/** Remove a track's syllable: the cables first, then the shape, in ONE envelope. Empty when there is none. */
export function removeWordCommands(song: Song, channelId: string, node: string): Command[] {
  const ids = syllableIds(channelId, node);
  const cables = [ids.f1, ids.f2].filter((id) => song.connections.some((c) => c.id === id));
  const shape = song.shapes.some((s) => s.id === ids.shape);
  return [...cables.map((id): Command => ({ op: "remove", coll: "connections", id })), ...(shape ? [{ op: "remove", coll: "shapes", id: ids.shape } as Command] : [])];
}

export { VOWEL_LETTERS };
