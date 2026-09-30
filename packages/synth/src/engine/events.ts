// The transport's event source: what the engine must do in a window of the song, as
// sample-accurate engine events. Notes come from unroll + the scheduler; ducks are gain ramps
// computed from the source channel's note times (the deterministic psytrance sidechain).
import { duckPoints } from "../core/duck.ts";
import { beatAt, bpmAt, secondsAt } from "../time.ts";
import type { Song } from "../schema/song.ts";
import type { ScheduledEvent } from "../core/schedule.ts";
import { eventsBetween, unroll, type Unrolled } from "../unroll.ts";
import type { EngineEvent } from "./core.ts";
import type { Compiled } from "./compile.ts";

/** Swing moves a note later by at most a third of a beat; hits are searched this much earlier so a swung one is never missed. */
const SWING_MARGIN_BEATS = 0.5;

/** Module types (effects and instruments) that take the song's tempo in a `bpm` parameter: the delay's note values, the Psy Bass envelope's 1/16 step. */
export const TEMPO_SYNCED = new Set(["delay", "psybass", "samplesynth", "litesynth"]);

/** A slid note glides from the previous one only if that one ended no more than this long before it began (a 16th). */
export const SLIDE_MAX_GAP_BEATS = 0.25;

export type SlideInfo = {
  /** "trackId\0noteId" of notes that glide in from the previous note: their note-on carries `slide`. */
  slid: Set<string>;
  /** Notes whose note-off is not sent, because the next note slides on from them (the gate stays up until that one ends). */
  held: Set<string>;
};
const slideCache = new WeakMap<Unrolled, SlideInfo>();
const slideKey = (track: string, note: string) => `${track}\0${note}`;

/**
 * Which notes slide, decided once per unrolled song (not per window, so a note-off in one window and the
 * slid note-on in the next agree). A note with `slide` glides from the previous note of its channel (the
 * latest one that began earlier) when that note ended at most SLIDE_MAX_GAP_BEATS before it began; the
 * previous note's off is dropped so the voice stays held (hardware legato) and the module never sees a
 * new gate. With a loop on, a slide into a note past the loop end is ignored (it never plays, so the
 * held note would hang).
 */
export function slideInfo(song: Song, unrolled: Unrolled): SlideInfo {
  const hit = slideCache.get(unrolled);
  if (hit) return hit;
  const info: SlideInfo = { slid: new Set(), held: new Set() };
  slideCache.set(unrolled, info);
  const blocks = new Map(song.lanes.flatMap((l) => l.blocks).map((b) => [b.id, b]));
  const patterns = new Map(song.patterns.map((p) => [p.id, p]));
  /** The song note behind an unrolled id `${block}:${repeat}:${note}` (ids may contain colons, so try each block id that prefixes it). */
  const flagged = (track: string, id: string): boolean => {
    for (const [bid, b] of blocks) {
      const m = id.startsWith(`${bid}:`) ? /^(\d+):(.*)$/.exec(id.slice(bid.length + 1)) : null;
      const p = m && patterns.get(b.pattern);
      if (p && p.kind === "midi") {
        const n = p.notes[track]?.find((x) => x.id === m![2]);
        if (n) return n.slide;
      }
    }
    return false;
  };
  const { loop } = unrolled.timeline;
  for (const tr of unrolled.timeline.tracks) {
    const notes = tr.notes;
    for (let i = 1; i < notes.length; i++) {
      const n = notes[i]!;
      if (!flagged(tr.id, n.id)) continue;
      let j = i - 1;
      while (j >= 0 && notes[j]!.time >= n.time) j--;
      const prev = notes[j];
      if (!prev) continue;
      if (n.time - (prev.time + prev.duration) > SLIDE_MAX_GAP_BEATS + 1e-9) continue;
      if (loop.enabled && loop.end > loop.start && n.time >= loop.end && prev.time < loop.end) continue;
      info.slid.add(slideKey(tr.id, n.id));
      info.held.add(slideKey(tr.id, prev.id));
    }
  }
  return info;
}

/**
 * Engine events for playback beats [from, to). Muted channels still send their notes (a muted
 * kick keeps ducking the bass, like a pre-fader sidechain); the strip's mute silences them.
 * A note that slides in (Note.slide, see slideInfo) is sent with `slide: true` and the note before it
 * sends no note-off: the engine keeps that voice and the module glides its pitch.
 */
export function songEvents(song: Song, compiled: Compiled, from: number, to: number, sampleRate: number, unrolled: Unrolled = unroll(song)): EngineEvent[] {
  const frame = (beat: number) => Math.round(secondsAt(song.tempo, beat) * sampleRate);
  const out: EngineEvent[] = [];
  const slides = slideInfo(song, unrolled);
  for (const e of eventsBetween(song, from, to, unrolled)) {
    const key = compiled.channels[e.trackId]?.instrument;
    if (!key) continue;
    const id = slideKey(e.trackId, e.noteId);
    if (e.kind === "off" && slides.held.has(id)) continue;
    const vel = Math.max(1, Math.min(127, Math.round(e.velocity * 127)));
    out.push({ frame: frame(from + e.offset), key, midi: e.kind === "on" ? [0x90, e.pitch, vel] : [0x80, e.pitch, 0], ...(e.kind === "on" && slides.slid.has(id) ? { slide: true } : {}) });
  }
  // Tempo for the modules that sync to it: every effect or instrument unit whose type is in TEMPO_SYNCED gets its `bpm` parameter at the
  // start of the window and at each tempo point inside it (so a window is self-contained: a fresh
  // engine after a seek or a rebuild learns the tempo from its first window).
  const synced = compiled.program.units.flatMap((u) => ((u.kind === "effect" || u.kind === "instrument" || u.kind === "samplesynth") && TEMPO_SYNCED.has(u.type) ? [u] : []));
  if (synced.length > 0) {
    const points = [from, ...song.tempo.map((t) => t.beat).filter((b) => b > from && b < to)];
    for (const beat of points) for (const u of synced) out.push({ frame: frame(beat), key: u.key, param: "bpm", value: bpmAt(song.tempo, beat), rampFrames: 0 });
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
