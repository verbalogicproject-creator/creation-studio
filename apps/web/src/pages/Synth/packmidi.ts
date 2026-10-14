// A sample pack's MIDI files as drum patterns (P3.2). The pack's bytes are read in place (a GET that only reads) and parsed here, never copied into the library or git.
// `drumPatternPlan` maps a parsed file onto the song's drum rows with the General MIDI drum map (kick channel, the Drum Kit's 8 pads); `loadDrumPatternCommands` turns it
// into ONE envelope that adds a NEW pattern (placed after the last block) with the notes; `previewPattern` plays the same notes on the kit without touching the song.
// Notes outside the General MIDI percussion range are never dropped: they go to the perc pad and are LISTED (`unmapped`). Pure; the calls take a fetcher/player.
import { midiToDrumPattern, parseMidi, type Command, type DrumPattern, type MidiFile, type Note, type Song } from "@creation-studio/synth";
import { drumRows, KICK_PITCH } from "./droll.ts";
import { packMidiUrl } from "./packs.ts";
import { beatsPerBar, newPatternCommands } from "./roll.ts";
import type { Fetcher } from "./samplesApi.ts";

/** The pack file's name as a pattern name: no folder, no extension. */
export const patternName = (path: string): string => (path.split("/").pop() ?? path).replace(/\.midi?$/i, "").trim() || "Pack pattern";

/** Read and parse one MIDI file of a pack (throws a plain message when it cannot). */
export async function readPackMidi(packId: string, path: string, f: Fetcher = (u, i) => fetch(u, i)): Promise<MidiFile> {
  let res: Response;
  try { res = await f(packMidiUrl(packId, path)); } catch { throw new Error("The studio server did not answer. Check that it is running."); }
  if (!res.ok) throw new Error(`The studio server answered ${res.status} for ${patternName(path)}.`);
  try { return parseMidi(new Uint8Array(await res.arrayBuffer())); } catch (e) { throw new Error(`${patternName(path)} is not a MIDI file the studio can read${e instanceof Error ? `: ${e.message}` : "."}`); }
}

export type DrumPatternPlan = {
  /** The mapped pattern (beats, notes by channel role). */
  pattern: DrumPattern;
  /** Hits that will be written, kick and pads. */
  hits: number;
  /** MIDI note numbers that are not drum notes (they went to the perc pad), with how many of each, worded for the screen. */
  unmappedText: string[];
};

const noteName = (n: number): string => `${["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][n % 12]}${Math.floor(n / 12) - 1}`;

/** Map a parsed file onto the drum rows. Undefined when the song has no Drum Kit row (there is nowhere to put the pads). */
export function drumPatternPlan(song: Song, file: MidiFile): DrumPatternPlan | undefined {
  if (!drumRows(song).some((r) => r.kind === "pad")) return undefined;
  const pattern = midiToDrumPattern(file, { kickPitch: KICK_PITCH, beatsPerBar: beatsPerBar(song) });
  const unmappedText = Object.entries(pattern.unmapped).map(([n, c]) => `note ${n} (${noteName(Number(n))}) × ${c}, played as perc`);
  return { pattern, hits: pattern.notes.kick.length + pattern.notes.drums.length, unmappedText };
}

/**
 * A new pattern with the mapped notes, placed after the last block of the first lane, as ONE envelope (one undo step). `kitChannel` is the selected Drum Kit track; the
 * kick notes go to the song's kick channel when it has one (else they are left out and counted in `skippedKick`).
 */
export function loadDrumPatternCommands(song: Song, kitChannel: string, plan: DrumPatternPlan, name: string): { commands: Command[]; id: string; skippedKick: number } | undefined {
  const rows = drumRows(song);
  const kick = rows.find((r) => r.kind === "kick");
  if (!song.channels.some((c) => c.id === kitChannel)) return undefined;
  const len = plan.pattern.lengthBeats;
  // A new clip of the kit's track (on its home lane, after its last block), then the notes and name in the same envelope.
  const made = newPatternCommands(song, 1, { channel: kitChannel });
  const lane = song.lanes.find((l) => l.id === made.lane);
  const start = Math.max(0, ...(lane?.blocks ?? []).map((b) => b.start + b.length));
  const asNotes = (ns: DrumPattern["notes"]["drums"]): Note[] => ns.map((n) => ({ ...n }));
  const notes: Record<string, Note[]> = { [kitChannel]: asNotes(plan.pattern.notes.drums) };
  if (kick !== undefined && kick.channel !== kitChannel) notes[kick.channel] = asNotes(plan.pattern.notes.kick);
  const commands: Command[] = [
    ...made.commands.map((c): Command => c.op === "new_clip" ? { ...c, start, lengthBeats: len } : c),
    { op: "update", coll: "patterns", id: made.id, patch: { name, notes } },
  ];
  return { commands, id: made.id, skippedKick: kick === undefined ? plan.pattern.notes.kick.length : 0 };
}

export type PreviewHit = { channel: string; pitch: number; start: number; velocity: number; accent: boolean };

/** The plan's notes as timed hits for the kit and the kick channel (nothing is written to the song). */
export function previewHits(song: Song, kitChannel: string, plan: DrumPatternPlan): PreviewHit[] {
  const kick = drumRows(song).find((r) => r.kind === "kick");
  const out: PreviewHit[] = plan.pattern.notes.drums.map((n) => ({ channel: kitChannel, pitch: n.pitch, start: n.start, velocity: n.velocity, accent: n.accent }));
  if (kick !== undefined) out.push(...plan.pattern.notes.kick.map((n) => ({ channel: kick.channel, pitch: n.pitch, start: n.start, velocity: n.velocity, accent: n.accent })));
  return out.sort((a, b) => a.start - b.start);
}

export type Player = (hit: PreviewHit) => void;
export type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (h: unknown) => void };

/**
 * Play the hits one time through `play` at the song's tempo (a timer per hit, `bpm` beats per minute); the song is not touched. Returns a stop function that cancels
 * what has not sounded yet, and `done` is called after the last hit's time.
 */
export function previewPattern(hits: readonly PreviewHit[], bpm: number, lengthBeats: number, play: Player, timers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as number) }, done?: () => void): () => void {
  const ms = (beats: number) => (beats * 60000) / Math.max(20, bpm);
  const handles = hits.map((h) => timers.set(() => play(h), ms(h.start)));
  handles.push(timers.set(() => done?.(), ms(lengthBeats)));
  return () => { for (const h of handles) timers.clear(h); };
}
