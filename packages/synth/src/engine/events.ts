// The transport's event source: what the engine must do in a window of the song, as
// sample-accurate engine events. Notes come from unroll + the scheduler; ducks are gain ramps
// computed from the source channel's note times (the deterministic psytrance sidechain).
import { duckPoints } from "../core/duck.ts";
import { beatAt, secondsAt } from "../time.ts";
import type { Song } from "../schema/song.ts";
import type { ScheduledEvent } from "../core/schedule.ts";
import { eventsBetween, unroll, type Unrolled } from "../unroll.ts";
import type { EngineEvent } from "./core.ts";
import type { Compiled } from "./compile.ts";

/** Swing moves a note later by at most a third of a beat; hits are searched this much earlier so a swung one is never missed. */
const SWING_MARGIN_BEATS = 0.5;

/**
 * Engine events for playback beats [from, to). Muted channels still send their notes (a muted
 * kick keeps ducking the bass, like a pre-fader sidechain); the strip's mute silences them.
 */
export function songEvents(song: Song, compiled: Compiled, from: number, to: number, sampleRate: number, unrolled: Unrolled = unroll(song)): EngineEvent[] {
  const frame = (beat: number) => Math.round(secondsAt(song.tempo, beat) * sampleRate);
  const out: EngineEvent[] = [];
  for (const e of eventsBetween(song, from, to, unrolled)) {
    const key = compiled.channels[e.trackId]?.instrument;
    if (!key) continue;
    const vel = Math.max(1, Math.min(127, Math.round(e.velocity * 127)));
    out.push({ frame: frame(from + e.offset), key, midi: e.kind === "on" ? [0x90, e.pitch, vel] : [0x80, e.pitch, 0] });
  }
  const scans = new Map<number, ScheduledEvent[]>();
  for (const d of compiled.ducks) {
    // Include hits shortly before the window so a curve that crosses the edge is continuous.
    // Only that lookback is scanned (from the window, not from beat 0), so a window costs the same
    // at any point of playback. Playback time runs on through the loop and the scheduler wraps the
    // notes, so the scan start is a playback beat too and works across a wrap.
    const lookback = (d.attackMs + d.releaseMs) / 1000;
    const startSec = secondsAt(song.tempo, from), endSec = secondsAt(song.tempo, to);
    const threshold = startSec - lookback;
    const scanFrom = threshold <= 0 ? 0 : Math.max(0, beatAt(song.tempo, threshold) - SWING_MARGIN_BEATS);
    let window = scans.get(scanFrom);
    if (!window) scans.set(scanFrom, (window = eventsBetween(song, scanFrom, to, unrolled)));
    const hits = window
      .filter((e) => e.kind === "on" && e.trackId === d.from)
      .map((e) => secondsAt(song.tempo, scanFrom + e.offset))
      .filter((t) => t >= threshold && t < endSec)
      .sort((a, b) => a - b);
    const pts = duckPoints(hits, d);
    // Each hit is "jump to the level the curve is at, ramp to the floor, ramp back up"; only hits
    // inside the window are sent (earlier ones were sent with the previous window).
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      if (p.kind !== "set" || p.time < startSec) continue;
      const at = Math.round(p.time * sampleRate);
      out.push({ frame: at, key: d.strip, param: "duck", value: p.gain, rampFrames: 0 });
      let prev = p;
      for (let j = i + 1; j < pts.length && pts[j]!.kind === "ramp"; j++) {
        const r = pts[j]!;
        out.push({ frame: Math.round(prev.time * sampleRate), key: d.strip, param: "duck", value: r.gain, rampFrames: Math.max(1, Math.round((r.time - prev.time) * sampleRate)) });
        prev = r;
      }
    }
  }
  return out.sort((a, b) => a.frame - b.frame);
}
