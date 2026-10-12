// Known material for the AL1 tests: songs built from notes we write, rendered by the real engine, so the ground truth is exact.
import { Song, psyPattern } from "@creation-studio/synth";
import { storeNewSong } from "@creation-studio/synth/node";

export type FxNote = { start: number; duration: number; pitch: number; velocity?: number };
export type FxChannel = { id: string; module: string; notes: FxNote[]; params?: Record<string, number> };

const inst = (type: string, params?: Record<string, number>) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, ...(params ? { params } : {}) }] });

/** A song of `bars` 4/4 bars with one pattern holding every channel's notes, stored in the (throwaway) library so listen({song}) can render it. */
export function storedSong(id: string, bpm: number, bars: number, channels: FxChannel[]): Song {
  const song = Song.parse({
    schemaVersion: 1, id, title: id, created: "x", updated: "x", tempo: [{ beat: 0, bpm }],
    channels: channels.map((c) => ({ id: c.id, name: c.id, kind: "instrument", instrument: inst(c.module, c.params) })),
    patterns: [{ id: "p", kind: "midi", name: "p", lengthBeats: bars * 4, notes: Object.fromEntries(channels.map((c) => [c.id, c.notes.map((n, i) => ({ id: `${c.id}-${i}`, start: n.start, duration: n.duration, pitch: n.pitch, velocity: n.velocity ?? 0.8 }))])) }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: bars * 4 }] }],
    loop: { enabled: false, start: 0, end: bars * 4 },
  });
  return storeNewSong(song);
}

/** One chord per bar, whole-bar notes. Roots are MIDI numbers; `shape` is semitones above the root. */
export function chordNotes(chords: { root: number; shape: number[] }[], octaveShift = 0): FxNote[] {
  return chords.flatMap((c, bar) => c.shape.map((s) => ({ start: bar * 4, duration: 3.8, pitch: c.root + s + octaveShift, velocity: 0.7 })));
}

export const MAJOR = [0, 4, 7], MINOR = [0, 3, 7];
export { psyPattern };

/** The psy template as the web app wires it: a kick and the rolling bass, one bar looped over `bars` bars (the library's createSong template has no instruments until a page loads it). */
export function storedPsySong(id: string, bars: number, opts: { bassStyle?: "roll" | "gallop"; kickModule?: string } = {}): Song {
  const p = psyPattern({ idPrefix: "p", bars: 1, style: opts.bassStyle ?? "roll" });
  const song = Song.parse({
    schemaVersion: 1, id, title: id, created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst(opts.kickModule ?? "kick") }, { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass") }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: bars * 4 }] }],
    loop: { enabled: false, start: 0, end: 4 },
  });
  return storeNewSong(song);
}
