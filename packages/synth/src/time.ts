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

/** The meter map as the bar counter reads it. */
export type MeterMap = readonly { beat: number; numerator: number; denominator: number }[];

/**
 * Where beat `beat` sits among the bars: `bars` counts bars from beat 0 (a whole number on a bar line; each meter point starts
 * counting where the last one's whole bars ended), `index` is the whole bars before it, `inBar` the beats since the bar line
 * and `len` the beats of this bar (7/8 is 3.5). A reading a hair under a bar line snaps to it.
 */
export function barsAt(meter: MeterMap, beat: number): { bars: number; index: number; inBar: number; len: number } {
  let barsBefore = 0, len = 4, bars = 0;
  for (let k = 0; k < meter.length; k++) {
    const pt = meter[k]!, next = meter[k + 1]?.beat ?? Infinity;
    len = (pt.numerator * 4) / pt.denominator;
    if (beat < next || k === meter.length - 1) { bars = barsBefore + Math.max(0, beat - pt.beat) / len; break; }
    barsBefore += Math.floor((next - pt.beat) / len);
  }
  const index = Math.floor(bars + 1e-9);
  return { bars, index, inBar: Math.max(0, (bars - index) * len), len };
}
