// Oracle boundaries use the transport's absolute playback clock. The loop wraps the musical
// position, not that clock; conversion to frames uses the same tempo map as songEvents.
import type { Oracle } from "../schema/oracle.ts";
import { beatAt, secondsAt, songPosition, type MeterMap, type TempoMap } from "../time.ts";

type Loop = { enabled: boolean; start: number; end: number };

/** Next grid line strictly after the press (immediate includes the press frame). Meter points start new bars. */
function boundaryBeat(quantize: Oracle["quantize"], beat: number, meter: MeterMap): number {
  if (quantize === "beat") return Math.floor(beat + 1e-9) + 1;
  const count = quantize === "2bars" ? 2 : quantize === "4bars" ? 4 : 1;
  const points = meter.length ? [...meter].sort((a, b) => a.beat - b.beat) : [{ beat: 0, numerator: 4, denominator: 4 }];
  let barsBefore = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!, end = points[i + 1]?.beat ?? Infinity, len = p.numerator * 4 / p.denominator;
    if (beat < end) {
      const bar = barsBefore + Math.max(0, beat - p.beat) / len;
      const target = (Math.floor((bar + 1e-9) / count) + 1) * count;
      const candidate = p.beat + (target - barsBefore) * len;
      if (candidate <= end) return candidate;
      // A meter change is a bar line even when the old meter's last bar was partial.
      beat = end - 1e-10;
      barsBefore += Math.ceil((end - p.beat) / len - 1e-9);
      if (barsBefore % count === 0) return end;
    } else barsBefore += Math.ceil((end - p.beat) / len - 1e-9);
  }
  throw new Error("No Oracle boundary in meter map.");
}

export function nextBoundary(quantize: Oracle["quantize"], audibleFrame: number, tempo: TempoMap, meter: MeterMap, loop: Loop, sampleRate: number): number {
  const frame = Math.max(0, Math.round(audibleFrame));
  if (quantize === "immediate") return frame;
  const playback = beatAt(tempo, frame / sampleRate), song = songPosition(playback, loop);
  let delta = boundaryBeat(quantize, song, meter) - song;
  // The wrap itself is a launch line, including a loop whose endpoints cut a bar short.
  if (loop.enabled && loop.end > loop.start && song < loop.end) delta = Math.min(delta, loop.end - song);
  return Math.max(frame + 1, Math.round(secondsAt(tempo, playback + delta) * sampleRate));
}
