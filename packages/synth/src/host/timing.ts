// What a running render depends on besides the notes: the tempo map (playback beats to frames) and the
// loop (playback beats to song positions). A change of either while playing cannot be sent as a value
// or a note edit: the audio in the ring was rendered with the old mapping, and the render cursor
// (`songFrame`, `sentTo`) counts through it. The render restarts at the audible position instead.
import type { Song } from "../schema/song.ts";
import { songPosition } from "../time.ts";

type Timing = Pick<Song, "tempo" | "loop">;
type Loop = Song["loop"];

/** A loop that does anything: the scheduler ignores a disabled loop or one with no length. */
const loopOn = (l: Loop) => l.enabled && l.end > l.start;
const loopKey = (l: Loop) => (loopOn(l) ? `${l.start}:${l.end}` : "off");
const tempoKey = (s: Timing) => [...s.tempo].sort((a, b) => a.beat - b.beat).map((p) => `${p.beat}:${p.bpm}`).join(",");

/**
 * True when the tempo map or the loop differs in a way that moves audio in time. The meter is not
 * part of it: beats are quarter notes whatever the meter says, and nothing that renders reads it.
 */
export function timingChanged(before: Timing, after: Timing): boolean {
  return tempoKey(before) !== tempoKey(after) || loopKey(before.loop) !== loopKey(after.loop);
}

/**
 * The playback beat to restart the render at, so the listener stays where they are.
 *
 * `heard` is the playback beat the listener hears now, counted with the OLD song's tempo (the audio
 * they hear was rendered with it). A beat is a beat: after a tempo change the listener stays at the
 * same beat, not the same second, and the new tempo only sets how long the beats after it take.
 * With a changed loop the listener stays at the same SONG position: the old loop maps `heard` back
 * to it (playback beats run on through the loop), and it is the new playback beat as long as it is
 * before the new loop's end (playback time is the song's own time until the loop end is reached).
 * If it is past the new loop's end it is no longer inside the loop, and the render restarts at the
 * loop's start.
 */
export function restartBeat(before: Timing, after: Timing, heard: number): number {
  if (loopKey(before.loop) === loopKey(after.loop)) return heard;
  const at = songPosition(heard, before.loop);
  return loopOn(after.loop) && at >= after.loop.end ? after.loop.start : at;
}
