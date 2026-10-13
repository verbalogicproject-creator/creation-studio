// Groove capture (Oracle C1): the notes the server found in an audio block (drums as General MIDI pitches, bass as pitches) become a new MIDI pattern on a Drum Kit or
// Psy Bass track, at the block's start and of its length, in ONE envelope. Pure helpers; the fetch is `grooveNotes`. No DOM.
import { bpmAt, type Command, type Song } from "@creation-studio/synth";
import { addTrackCommands, type TrackModule } from "./addtrack.ts";
import { PAD_COUNT, padNote, padsOf } from "./drumkit.ts";
import { gpuCall, type GpuFetch } from "./gpuApi.ts";
import { patternOf } from "./playlist.ts";
import { freshIds } from "./roll.ts";

export const GROOVE_LABEL = "Capture groove";
export type GroovePart = "drums" | "bass";
/** One note from the server: `beats` from the start of the captured span; drums have no duration. */
export type GrooveNote = { pitch: number; beats: number; velocity: number; duration?: number };

type RawNote = { pitch?: unknown; beats?: unknown; velocity?: unknown; duration?: unknown };
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Ask the server for the notes of an audio block (`POST /api/groove`). Unusable notes are left out; a non-list answer is a plain error. */
export async function grooveNotes(asset: string, part: GroovePart, bpm: number, startSeconds: number, f?: GpuFetch): Promise<GrooveNote[]> {
  const a = await gpuCall<{ notes?: RawNote[] }>("/api/groove", "POST", { asset, part, bpm, ...(startSeconds > 0 ? { startSeconds } : {}) }, f);
  if (!Array.isArray(a.notes)) throw new Error("The studio server did not return any notes.");
  return a.notes.flatMap((n): GrooveNote[] => (num(n.pitch) && num(n.beats) && n.beats >= 0 ? [{ pitch: Math.round(n.pitch), beats: n.beats, velocity: num(n.velocity) ? Math.min(1, Math.max(0.05, n.velocity)) : 0.8, ...(num(n.duration) && n.duration > 0 ? { duration: n.duration } : {}) }] : []));
}

/** The drum roles by General MIDI pitch: 36 kick; 37 to 40 snare, rim and clap; 42, 44 and 46 hats. Others have none. */
export type DrumRole = "kick" | "snare" | "hat";
export function drumRole(pitch: number): DrumRole | undefined {
  if (pitch === 35 || pitch === 36) return "kick";
  if (pitch >= 37 && pitch <= 40) return "snare";
  if (pitch === 42 || pitch === 44 || pitch === 46) return "hat";
  return undefined;
}

const PAD_NAMES: Record<DrumRole, RegExp> = { kick: /kick|bass drum|\bbd\b/i, snare: /snare|clap|rim/i, hat: /hat|\bhh\b/i };
/** When no pad is named for a role, the GM pad order: kick pad 1, snare pad 2, hat pad 3. */
const GM_PAD: Record<DrumRole, number> = { kick: 1, snare: 2, hat: 3 };

/** The pad (1..8) of the kit that plays a role: by the pad's name (a snare pad is preferred to a clap or rim for the snare), else the GM pad order. */
export function padFor(song: Song, kit: string, role: DrumRole): number {
  const pads = padsOf(song, kit);
  const named = (re: RegExp) => pads.findIndex((p) => p !== null && re.test(p.name ?? ""));
  let i = role === "snare" ? named(/snare/i) : -1;
  if (i < 0) i = named(PAD_NAMES[role]);
  return i >= 0 ? i + 1 : Math.min(PAD_COUNT, GM_PAD[role]);
}

type PatNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean };

/** Drum notes onto the kit's pads. A note outside the span or without a role is dropped; two hits on one pad at one time keep the louder. */
export function drumPatternNotes(song: Song, kit: string, notes: readonly GrooveNote[], lengthBeats: number): PatNote[] {
  const best = new Map<string, GrooveNote & { pad: number }>();
  for (const n of notes) {
    const role = drumRole(n.pitch);
    if (role === undefined || n.beats >= lengthBeats) continue;
    const pad = padFor(song, kit, role), key = `${pad}@${n.beats.toFixed(4)}`, old = best.get(key);
    if (old === undefined || n.velocity > old.velocity) best.set(key, { ...n, pad });
  }
  return [...best.values()].sort((a, b) => a.beats - b.beats || a.pad - b.pad).map((n, i) => ({ id: `n${i + 1}`, pitch: padNote(n.pad), start: n.beats, duration: 0.25, velocity: n.velocity, slide: false, accent: n.velocity >= 0.95 }));
}

/** Bass notes as they are, cut at the span's end. */
export function bassPatternNotes(notes: readonly GrooveNote[], lengthBeats: number): PatNote[] {
  return notes.filter((n) => n.beats < lengthBeats).sort((a, b) => a.beats - b.beats).map((n, i) => ({ id: `n${i + 1}`, pitch: Math.min(127, Math.max(0, n.pitch)), start: n.beats, duration: Math.max(0.0625, Math.min(n.duration ?? 0.25, lengthBeats - n.beats)), velocity: n.velocity, slide: false, accent: false }));
}

const MODULE: Record<GroovePart, TrackModule["id"]> = { drums: "drumkit", bass: "psybass" };
/** The first track whose instrument is the part's module (a Drum Kit, a Psy Bass). */
export const targetChannel = (song: Song, part: GroovePart): string | undefined => song.channels.find((c) => c.instrument?.nodes[0]?.module.id === MODULE[part])?.id;

export type GroovePlan = { commands: Command[]; notes: number; channel: string; addedTrack: boolean };

/**
 * ONE envelope: (a track if the song has none of the part's module), a new MIDI pattern of the block's length with the notes, a lane and a block at the block's start.
 * undefined when the block is not an audio block, the part's track cannot be added, or no note is usable (the caller says so in words).
 */
export function captureGrooveCommands(song: Song, laneId: string, blockId: string, part: GroovePart, found: readonly GrooveNote[]): GroovePlan | undefined {
  const block = song.lanes.find((l) => l.id === laneId)?.blocks.find((b) => b.id === blockId);
  if (block === undefined || patternOf(song, block.pattern)?.kind !== "audio") return undefined;
  let channel = targetChannel(song, part);
  const commands: Command[] = [];
  let working = song;
  const addedTrack = channel === undefined;
  if (channel === undefined) {
    const add = addTrackCommands(song, MODULE[part], { name: part === "drums" ? "Captured drums" : "Captured bass" });
    const item = add?.[0];
    if (add === undefined || item === undefined || item.op !== "add") return undefined;
    channel = (item.item as { id: string }).id;
    commands.push(item);
    working = { ...song, channels: [...song.channels, item.item as Song["channels"][number]] };
  }
  const length = block.length;
  const notes = part === "drums" ? drumPatternNotes(working, channel, found, length) : bassPatternNotes(found, length);
  if (notes.length === 0) return undefined;
  const patternId = freshIds(song.patterns.map((p) => p.id), 1, "groove")[0]!;
  const laneIds = freshIds(song.lanes.map((l) => l.id), 1, "L"), laneId2 = laneIds[0]!;
  const blockId2 = freshIds(song.lanes.flatMap((l) => l.blocks.map((b) => b.id)), 1, "b")[0]!;
  const name = part === "drums" ? "Captured drums" : "Captured bass";
  commands.push(
    { op: "add", coll: "patterns", item: { id: patternId, kind: "midi", name, lengthBeats: length, notes: { [channel]: notes } } },
    { op: "add", coll: "lanes", item: { id: laneId2, name, blocks: [] } },
    { op: "add", coll: `lanes/${laneId2}/blocks`, item: { id: blockId2, pattern: patternId, start: block.start, length } },
  );
  return { commands, notes: notes.length, channel, addedTrack };
}

/** The song's tempo at a block's start, for the server (the audio is read at this tempo). */
export const grooveBpm = (song: Song, start: number): number => bpmAt(song.tempo, start);
/** Where in the audio the block begins playing, in seconds (the block's offset into its take, in beats at the song tempo). */
export const grooveStartSeconds = (song: Song, offsetBeats: number, start: number): number => (offsetBeats * 60) / bpmAt(song.tempo, start);
