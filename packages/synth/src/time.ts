// Beats ↔ seconds through the song's tempo map (constant tempo between points).

export type TempoMap = readonly { beat: number; bpm: number }[];

const sorted = (tempo: TempoMap) => [...tempo].sort((a, b) => a.beat - b.beat);

/** Seconds from beat 0 to `beat`. Before the first point, the first tempo applies. */
export function secondsAt(tempo: TempoMap, beat: number): number {
  const pts = sorted(tempo);
  let seconds = 0;
  for (let i = 0; i < pts.length; i++) {
    const from = i === 0 ? 0 : pts[i]!.beat;
    const to = i + 1 < pts.length ? pts[i + 1]!.beat : Infinity;
    if (beat <= from) break;
    seconds += ((Math.min(beat, to) - from) * 60) / pts[i]!.bpm;
  }
  return seconds;
}

/** The beat reached after `seconds`. */
export function beatAt(tempo: TempoMap, seconds: number): number {
  const pts = sorted(tempo);
  let elapsed = 0;
  for (let i = 0; i < pts.length; i++) {
    const from = i === 0 ? 0 : pts[i]!.beat;
    const to = i + 1 < pts.length ? pts[i + 1]!.beat : Infinity;
    const span = ((to - from) * 60) / pts[i]!.bpm;
    if (seconds <= elapsed + span) return from + ((seconds - elapsed) * pts[i]!.bpm) / 60;
    elapsed += span;
  }
  return 0;
}

export function bpmAt(tempo: TempoMap, beat: number): number {
  const pts = sorted(tempo);
  return (pts.filter((p) => p.beat <= beat).at(-1) ?? pts[0]!).bpm;
}

/**
 * Where in the song the playhead is. The engine counts playback time, which keeps running
 * through the loop (the scheduler wraps the notes); this maps it back into the loop, the same
 * way the scheduler does: after loop.end, each cycle covers [loop.start, loop.end).
 */
export function songPosition(playbackBeat: number, loop: { enabled: boolean; start: number; end: number }): number {
  if (!loop.enabled || !(loop.end > loop.start) || playbackBeat < loop.end) return playbackBeat;
  return loop.start + ((playbackBeat - loop.end) % (loop.end - loop.start));
}
