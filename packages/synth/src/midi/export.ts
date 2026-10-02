// The arranged song as a standard MIDI file (task A18): format 1, one track per instrument channel, the notes of the UNROLLED arrangement (blocks, repeats, offsets;
// muted blocks and audio channels left out), velocities, the tempo map and the time signatures. Pure; the file system is the caller's.
//
// Choices, written next to the file by `midiReadme`:
//   accent   an accented note is written at velocity 127 (no controller): the note's own velocity otherwise. A DAW shows it as a loud note and a hardware 303 clone reads it as an accent.
//   slide    a slid note (a 303 slide) is written as OVERLAPPING notes: the note before it is held 0.05 beat past the slid note's start, which is what legato mode of a synth
//            (and a TB-3 or a TD-3's "slide" via its own sequencer) reads as a glide. Without that overlap the notes would be separate.
//   drums    the Drum Kit channel and the Kick channel go to MIDI channel 10 with General MIDI drum numbers: pad 1 snare 38, 2 clap 39, 3 closed hat 42, 4 open hat 46,
//            5 crash 49, 6 ride 51, 7 rim 37, 8 perc 54 (a tambourine); every note of the Kick channel is note 36. Other channels take MIDI channels 1 to 9 and 11 to 16 in turn.
//   swing    the song's swing is not baked into the note times (the file is on the grid); the tempo map and the time signatures are.
import { bpmAt, type TempoMap } from "../time.ts";
import type { Song } from "../schema/song.ts";
import { unroll } from "../unroll.ts";
import { writeMidi, type MidiMeterPoint, type MidiNote, type MidiTempoPoint, type MidiTrack } from "../midi.ts";

/** The General MIDI drum note of each Drum Kit pad (pad 1 is pitch 36 in the Drum Kit channel), the reverse of `GM_DRUM_MAP` (midi/drums.ts). */
export const PAD_TO_GM: readonly number[] = [38, 39, 42, 46, 49, 51, 37, 54];
export const KICK_GM = 36;
export const SLIDE_OVERLAP_BEATS = 0.05;

export type MidiExportOptions = {
  /** Beats; notes that start in [from, to) are written, shifted so `from` is beat 0. Default the whole arrangement. */
  from?: number;
  to?: number;
};

export type MidiExport = {
  bytes: Uint8Array;
  sidecar: Record<string, string[]>;
  /** What was written: the track names with their MIDI channel (1 to 16) and note counts. */
  tracks: { name: string; channel: number; notes: number; kind: "melodic" | "drums" | "kick" }[];
  readme: string;
};

const drumKind = (song: Song, channelId: string): "drums" | "kick" | undefined => {
  const head = song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0]?.module.id;
  return head === "drumkit" ? "drums" : head === "kick" ? "kick" : undefined;
};

export function songToMidi(song: Song, o: MidiExportOptions = {}): MidiExport {
  const linear: Song = { ...song, loop: { ...song.loop, enabled: false } };
  const u = unroll(linear);
  const from = o.from ?? 0, to = o.to ?? u.endBeat;
  const tracks: MidiTrack[] = [], info: MidiExport["tracks"] = [];
  let melodic = 0;
  for (const t of u.timeline.tracks) {
    const channel = song.channels.find((c) => c.id === t.id);
    if (!channel || channel.kind !== "instrument") continue;
    const kind = drumKind(song, t.id);
    const mine = t.notes.filter((n) => n.time >= from - 1e-9 && n.time < to - 1e-9).sort((a, b) => a.time - b.time || a.pitch - b.pitch);
    // A slide holds the note before it past the slid note's start (legato): find that note on the same track and lengthen it.
    const lengths = mine.map((n) => n.duration);
    mine.forEach((n, i) => {
      if (!n.slide || kind) return;
      for (let j = i - 1; j >= 0; j--) {
        const prev = mine[j]!;
        if (prev.time + lengths[j]! >= n.time - 1e-3) { lengths[j] = Math.max(lengths[j]!, n.time - prev.time + SLIDE_OVERLAP_BEATS); break; }
      }
    });
    let midiChannel: number;
    if (kind) midiChannel = 9;
    else { if (melodic === 9) melodic++; midiChannel = melodic++ % 16; }
    const notes: MidiNote[] = mine.map((n, i) => ({
      id: `${t.id}:${i}`,
      pitch: kind === "kick" ? KICK_GM : kind === "drums" ? PAD_TO_GM[Math.min(7, Math.max(0, n.pitch - 36))]! : n.pitch,
      start: n.time - from,
      duration: lengths[i]!,
      velocity: n.accent ? 1 : n.velocity,
    }));
    tracks.push({ name: channel.name, channel: midiChannel, notes });
    info.push({ name: channel.name, channel: midiChannel + 1, notes: notes.length, kind: kind ?? "melodic" });
  }
  const tempos: MidiTempoPoint[] = shiftedTempos(song.tempo, from);
  const meters: MidiMeterPoint[] = shiftedMeters(song.meter, from);
  const { bytes, sidecar } = writeMidi({ tracks, tempos, meters, title: song.title });
  return { bytes, sidecar, tracks: info, readme: midiReadme(song, info) };
}

function shiftedTempos(tempo: TempoMap, from: number): MidiTempoPoint[] {
  if (from <= 0) return tempo.map((p) => ({ beat: p.beat, bpm: p.bpm }));
  return [{ beat: 0, bpm: bpmAt(tempo, from) }, ...tempo.filter((p) => p.beat > from).map((p) => ({ beat: p.beat - from, bpm: p.bpm }))];
}

function shiftedMeters(meter: Song["meter"], from: number): MidiMeterPoint[] {
  if (from <= 0) return meter.map((m) => ({ beat: m.beat, numerator: m.numerator, denominator: m.denominator }));
  const at = [...meter].reverse().find((m) => m.beat <= from) ?? meter[0]!;
  return [{ beat: 0, numerator: at.numerator, denominator: at.denominator }, ...meter.filter((m) => m.beat > from).map((m) => ({ beat: m.beat - from, numerator: m.numerator, denominator: m.denominator }))];
}

export function midiReadme(song: Song, tracks: MidiExport["tracks"]): string {
  return [
    `MIDI export of "${song.title}" (song ${song.id}, revision ${song.revision})`,
    "",
    "Standard MIDI file, format 1: one conductor track (tempo map and time signatures) and one track per instrument channel, named after the channel. 960 ticks per beat.",
    "The notes are the arranged song: blocks placed on the lanes, with repeats and offsets; muted blocks and audio channels are not included. Swing is not baked in.",
    "",
    "Accents are written as velocity 127 (no controller). Slides are written as overlapping notes: the note before a slide is held 0.05 beat past the slid note's start, which a synth in legato mode plays as a glide.",
    "The Drum Kit channel and the Kick channel are on MIDI channel 10 with General MIDI drum notes: pad 1 snare 38, 2 clap 39, 3 closed hat 42, 4 open hat 46, 5 crash 49, 6 ride 51, 7 rim 37, 8 perc 54; every Kick note is 36.",
    "",
    "Tracks:",
    ...tracks.map((t) => `  ${t.name}: MIDI channel ${t.channel}, ${t.notes} notes (${t.kind})`),
    "",
  ].join("\n");
}
