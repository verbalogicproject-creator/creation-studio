// A drum pattern from a parsed MIDI file (task A13): General MIDI drum notes mapped to the Drum Kit's pads and to the kick channel.
import type { MidiFile } from "./parse.ts";

/** Where a General MIDI drum note goes: the kick channel, or a pad (1..8) of the Drum Kit. */
export type DrumTarget = { kick: true } | { pad: number };
/** The starter kit's pads, in order: 1 snare, 2 clap, 3 closed hat, 4 open hat, 5 crash, 6 ride, 7 rim, 8 zap (perc). */
export const GM_DRUM_MAP: Record<number, DrumTarget> = {
  35: { kick: true }, 36: { kick: true },
  37: { pad: 7 }, // side stick: the rim
  38: { pad: 1 }, 40: { pad: 1 }, // snares
  39: { pad: 2 }, // hand clap
  42: { pad: 3 }, 44: { pad: 3 }, // closed and pedal hats
  46: { pad: 4 }, // open hat
  49: { pad: 5 }, 57: { pad: 5 }, 52: { pad: 5 }, 55: { pad: 5 }, // crashes (and china, splash)
  51: { pad: 6 }, 53: { pad: 6 }, 59: { pad: 6 }, // rides
};
/** Anything else (toms, cowbell, shakers...) is "perc": pad 8. */
const PERC: DrumTarget = { pad: 8 };

export type DrumPatternNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: false; accent: boolean };
export type DrumPattern = {
  /** Beats, rounded up to whole bars. */
  lengthBeats: number;
  /** Notes by channel: "kick" for the kick channel, "drums" for the Drum Kit channel (pitches 36..43 = pads 1..8). */
  notes: { kick: DrumPatternNote[]; drums: DrumPatternNote[] };
  /** The file's tempo, for the page to offer. */
  tempo?: number;
  /** Notes outside the General MIDI percussion range 35..81 (they went to perc), by MIDI note number: how many. */
  unmapped: Record<number, number>;
};
export type DrumMapOptions = {
  /** Replace or extend the note map. */
  map?: Record<number, DrumTarget>;
  /** Which track of the file (default: every track, merged). */
  track?: number;
  /** MIDI channel index of the drums (default: 9, channel 10, when any note is on it; otherwise all channels). */
  channel?: number | "any";
  /** A hit at or above this velocity (0..1) is an accent (default 0.93, about 118 of 127). */
  accentAt?: number;
  /** Pitch of the notes written to the kick channel (the kick module plays its own tune; default 48). */
  kickPitch?: number;
  /** Beats per bar for rounding the length (default: the file's first time signature, else 4). */
  beatsPerBar?: number;
  /** An id prefix (default "m"). */
  idPrefix?: string;
  /**
   * Send every note to one target, ignoring the note numbers. Needed for single-instrument loops that were written on melodic note
   * numbers (a hat pattern on C4 with other pitches as variations: every file of the ALI3N pack looked like that).
   */
  only?: DrumTarget;
};

const MAX_DRUM_LEN = 0.5, MIN_DRUM_LEN = 0.05;

export function midiToDrumPattern(file: MidiFile, o: DrumMapOptions = {}): DrumPattern {
  const map = { ...GM_DRUM_MAP, ...o.map };
  const accentAt = o.accentAt ?? 0.93, prefix = o.idPrefix ?? "m", kickPitch = o.kickPitch ?? 48;
  const sig = file.timeSignatures[0], bar = o.beatsPerBar ?? (sig ? (sig.numerator * 4) / sig.denominator : 4);
  const tracks = o.track === undefined ? file.tracks : file.tracks.slice(o.track, o.track + 1);
  const all = tracks.flatMap((t) => t.notes);
  const channel = o.channel ?? (all.some((n) => n.channel === 9) ? 9 : "any");
  const unmapped: Record<number, number> = {};
  const kick = new Map<number, DrumPatternNote>(), drums = new Map<string, DrumPatternNote>(); // one hit per pitch and start: the louder stays
  let end = 0, i = 0;
  for (const n of all) {
    if (channel !== "any" && n.channel !== channel) continue;
    let target = o.only ?? map[n.pitch];
    // The rest of the General MIDI percussion range (toms, cowbell, shakers...) is perc; a note outside it was not meant as a drum (counted).
    if (!target) { if (n.pitch < 35 || n.pitch > 81) unmapped[n.pitch] = (unmapped[n.pitch] ?? 0) + 1; target = PERC; }
    const isKick = "kick" in target, pitch = "pad" in target ? 35 + target.pad : kickPitch;
    const start = Math.round(n.start * 960) / 960;
    const note: DrumPatternNote = { id: `${prefix}${i++}`, pitch, start, duration: Math.min(MAX_DRUM_LEN, Math.max(MIN_DRUM_LEN, n.duration)), velocity: Math.max(0.05, Math.min(1, n.velocity)), slide: false, accent: n.velocity >= accentAt };
    const hits = isKick ? kick : drums, key = isKick ? start : (`${pitch}@${start}` as never);
    const old = (hits as Map<unknown, DrumPatternNote>).get(key);
    if (!old || old.velocity < note.velocity) (hits as Map<unknown, DrumPatternNote>).set(key, note);
    end = Math.max(end, start + note.duration);
  }
  const byTime = (a: DrumPatternNote, b: DrumPatternNote) => a.start - b.start || a.pitch - b.pitch;
  const fileEnd = Math.max(0, ...tracks.map((t) => t.endBeat));
  // The loop length is the file's own end when that is later than the last hit (a pattern with a rest at the end), in whole bars either way.
  const lengthBeats = Math.max(bar, Math.ceil((Math.max(end, fileEnd) - 1e-6) / bar) * bar);
  return { lengthBeats, tempo: file.tempo, unmapped, notes: { kick: [...kick.values()].sort(byTime), drums: [...drums.values()].sort(byTime) } };
}
