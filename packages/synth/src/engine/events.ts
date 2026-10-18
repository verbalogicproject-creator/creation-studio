// The transport's event source: what the engine must do in a window of the song, as
// sample-accurate engine events. Notes come from unroll + the scheduler; ducks are gain ramps
// computed from the source channel's note times (the deterministic psytrance sidechain).
import { canvasClockValues } from "../canvas/clock.ts";
import { duckPoints } from "../core/duck.ts";
import { beatAt, bpmAt, secondsAt } from "../time.ts";
import type { Song } from "../schema/song.ts";
import type { ScheduledEvent } from "../core/schedule.ts";
import { eventsBetween, unroll, type Unrolled } from "../unroll.ts";
import { EDGE_FADE_MS, loopSegments } from "./audioplayer.ts";
import { accentDecay, accentHit, ACCENT_BUILD } from "./bay.ts";
import type { EngineEvent } from "./core.ts";
import type { Compiled } from "./compile.ts";

/** Swing moves a note later by at most a third of a beat; hits are searched this much earlier so a swung one is never missed. */
const SWING_MARGIN_BEATS = 0.5;

/** Module types (effects and instruments) that take the song's tempo in a `bpm` parameter: the delay's note values, the Psy Bass envelope's 1/16 step. */
export const TEMPO_SYNCED = new Set(["perc", "delay", "psybass", "samplesynth", "litesynth", "acid", "phaser", "flanger", "chorus", "shifter", "wavetable", "psyfx", "space3d", "delay3d", "autopan"]);
/**
 * Module types that also take the song position in a hidden `beat` parameter (beats since the song's start), written beside `bpm` at
 * each window start and tempo point. The module integrates bpm/60/SR per sample from the last write, so an LFO or an orbit can lock
 * to the bar and land in the right place after a seek or a loop. New modules only: no shipped module receives it.
 */
export const BEAT_SYNCED = new Set(["delay3d", "autopan", "wavetable"]);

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
export function slideInfo(_song: Song, unrolled: Unrolled): SlideInfo {
  const hit = slideCache.get(unrolled);
  if (hit) return hit;
  const info: SlideInfo = { slid: new Set(), held: new Set() };
  slideCache.set(unrolled, info);
  const { loop } = unrolled.timeline;
  for (const tr of unrolled.timeline.tracks) {
    const notes = tr.notes;
    for (let i = 1; i < notes.length; i++) {
      const n = notes[i]!;
      if (!n.slide) continue;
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

const accentCache = new WeakMap<Unrolled, Set<string>>();
/** The notes of an unrolled song that are accented, as "trackId\0noteId" (the unrolled id), read from `TimelineNote.accent`; decided once per unrolled song. */
export function accentedNotes(_song: Song, unrolled: Unrolled): Set<string> {
  const hit = accentCache.get(unrolled);
  if (hit) return hit;
  const set = new Set<string>();
  for (const tr of unrolled.timeline.tracks) for (const n of tr.notes) if (n.accent) set.add(`${tr.id}\0${n.id}`);
  accentCache.set(unrolled, set);
  return set;
}

const abutCache = new WeakMap<Unrolled, { prev: Set<string>; next: Set<string> }>();
const regionKey = (r: { block: string; start: number }) => `${r.block}@${r.start}`;
/** Regions of a looping pattern that start exactly where another of the same pattern and channel ends: the seam between repeats, left unfaded. */
function abutting(song: Song, unrolled: Unrolled) {
  let hit = abutCache.get(unrolled);
  if (hit) return hit;
  hit = { prev: new Set(), next: new Set() };
  abutCache.set(unrolled, hit);
  const looping = new Set(song.patterns.filter((p) => p.kind === "audio" && p.loop).map((p) => p.id));
  const byEnd = new Map<string, string>();
  for (const r of unrolled.audio) if (looping.has(r.pattern)) byEnd.set(`${r.channel}|${r.pattern}|${Math.round((r.start + r.length) * 960)}`, regionKey(r));
  for (const r of unrolled.audio) {
    const before = looping.has(r.pattern) ? byEnd.get(`${r.channel}|${r.pattern}|${Math.round(r.start * 960)}`) : undefined;
    if (before) { hit.prev.add(regionKey(r)); hit.next.add(before); }
  }
  return hit;
}

/** The event moved by `by` frames (export starts the file at a beat: every frame shifts, the audio placements' start and end with it). */
export function shiftEvent(e: EngineEvent, by: number): EngineEvent {
  return { ...e, frame: e.frame + by, ...(e.audio ? { audio: { ...e.audio, startFrame: e.audio.startFrame + by, endFrame: e.audio.endFrame + by,
    ...(e.audio.blockStartFrame === undefined ? {} : { blockStartFrame: e.audio.blockStartFrame + by }),
    ...(e.audio.blockEndFrame === undefined ? {} : { blockEndFrame: e.audio.blockEndFrame + by }),
  } } : {}) };
}

/** How an audio pattern plays against the tempo: "tape" (speed and pitch together) or "stretch" (follows the tempo, keeps the pitch). */
export type StretchMode = "tape" | "stretch";

const clipFadeFrames = (frame: (beat: number) => number, start: number, beats: number, sampleRate: number) =>
  Math.max(Math.round((EDGE_FADE_MS / 1000) * sampleRate), frame(start + beats) - frame(start));

/**
 * The mode of an audio pattern: `stretch.mode`. The song format has no such field yet (a coordinator request, INV-008): until it
 * does, the schema drops it on parse and every pattern is tape; an object built by hand (a test, a later schema) can carry it.
 * "stretch" needs the `stretch` object (the tempo the take was made at); a pattern without one is always tape.
 */
export function stretchModeOf(pat: { stretch?: object }): StretchMode {
  return pat.stretch && (pat.stretch as { mode?: unknown }).mode === "stretch" ? "stretch" : "tape";
}

/** How many audio patterns of the song play in stretch mode (a live engine warms that many stretchers ahead). */
export function stretchedPatterns(song: Song): number {
  return song.patterns.filter((p) => p.kind === "audio" && stretchModeOf(p) === "stretch").length;
}

/**
 * `audio` events for the regions of the song's audio channels that cover playback beats [from, to): one per placement
 * (a region, and each loop cycle it is played in), at the later of its start and the window's start, so a region that is
 * already under way when the window begins (a seek, a loop wrap, a rebuilt engine) starts in the middle. A later window
 * repeats the event and the player ignores it while the placement plays. See audioplayer.ts.
 */
export function audioEvents(song: Song, compiled: Compiled, from: number, to: number, sampleRate: number, unrolled: Unrolled): EngineEvent[] {
  const regions = unrolled.audio.filter((r) => compiled.channels[r.channel]?.audio && !compiled.frozen?.[r.channel]);
  if (regions.length === 0) return [];
  const frame = (beat: number) => Math.round(secondsAt(song.tempo, beat) * sampleRate);
  const patterns = new Map(song.patterns.map((p) => [p.id, p]));
  const { loop } = song, looping = loop.enabled && loop.end > loop.start, seams = abutting(song, unrolled);
  const out: EngineEvent[] = [];
  for (const seg of loopSegments(loop, from, to)) {
    for (const r of regions) {
      const rs = r.start, re0 = r.start + r.length;
      if (looping && rs >= loop.end) continue;
      const re = looping ? Math.min(re0, loop.end) : re0;
      if (re <= seg.from || rs >= seg.to) continue;
      const pat = patterns.get(r.pattern) as Extract<Song["patterns"][number], { kind: "audio" }> | undefined;
      if (!pat) continue;
      const pStart = seg.play + (rs - seg.from), pEnd = pStart + (re - rs);
      // A region is one repeat of an audio pattern. Its clip fade belongs to the block's outer
      // song-time edges instead, so a repeated pattern walks one envelope rather than restarting it.
      const blockStart = seg.play + (r.blockStart - seg.from), blockEnd = seg.play + (r.blockEnd - seg.from);
      const bpm = bpmAt(song.tempo, pStart);
      // "rate" stretch (the tape mode): the asset's own tempo against the song's, and the semitones as a further rate. In "stretch"
      // mode (INV-008) the rate is the tempo ratio alone and the semitones go to the pitch shifter of the pitch-keeping stretch.
      const mode = stretchModeOf(pat);
      const rate = pat.stretch ? (bpm / pat.stretch.sourceBpm) * (mode === "stretch" ? 1 : 2 ** (pat.stretch.semitones / 12)) : 1;
      const at = Math.max(frame(pStart), frame(seg.play)), endFrame = frame(pEnd);
      if (endFrame <= at) continue;
      const k = regionKey(r);
      const fade = r.fadeIn || r.fadeOut ? {
        inFrames: r.fadeIn ? clipFadeFrames(frame, blockStart, r.fadeIn.beats, sampleRate) : 0,
        outFrames: r.fadeOut ? clipFadeFrames(frame, blockEnd - r.fadeOut.beats, r.fadeOut.beats, sampleRate) : 0,
        inCurve: r.fadeIn?.curve ?? "lin",
        outCurve: r.fadeOut?.curve ?? "lin",
      } : undefined;
      out.push({
        frame: at, key: compiled.channels[r.channel]!.audio!,
        audio: {
          id: `${k}:${frame(pStart)}`, asset: r.asset.id, startFrame: frame(pStart), endFrame, src0: r.srcIn + (r.patternOffset * 60 * rate) / bpm,
          rate, ...(mode === "stretch" ? { stretch: { semitones: pat.stretch!.semitones } } : {}), srcIn: r.srcIn, ...(r.srcOut === undefined ? {} : { srcOut: r.srcOut }), loop: pat.loop,
          ...(r.gainDb === undefined || r.gainDb === 0 ? {} : { gain: 10 ** (r.gainDb / 20) }),
          ...(fade === undefined ? {} : { fade }),
          ...(fade === undefined ? {} : { blockStartFrame: frame(blockStart), blockEndFrame: frame(blockEnd) }),
          // A stretched voice restarts its stretcher at every region, whose phase need not continue the last one's: it keeps the fades at seams.
          fadeIn: mode === "stretch" || !seams.prev.has(k) || (looping && rs <= loop.start), fadeOut: mode === "stretch" || !seams.next.has(k) || re < re0 || (looping && re0 >= loop.end),
        },
      });
    }
  }
  return out;
}

/** A freeze is an absolute song-time recording, divided at tempo changes and loop wraps.
 * Stable placement ids let successive scheduling windows share one sounding voice. */
export function frozenEvents(song: Song, compiled: Compiled, from: number, to: number, sampleRate: number): EngineEvent[] {
  const out: EngineEvent[] = [], frame = (beat: number) => Math.round(secondsAt(song.tempo, beat) * sampleRate);
  for (const [id, f] of Object.entries(compiled.frozen ?? {})) {
    const end = beatAt(song.tempo, f.seconds), key = compiled.channels[id]!.audio!;
    for (const seg of loopSegments(song.loop, from, to)) {
      const repeated = song.loop.enabled && seg.play >= song.loop.end;
      const sourceStart = repeated ? song.loop.start : 0;
      const cycleStart = repeated ? seg.play - (seg.from - sourceStart) : 0;
      const sourceEnd = song.loop.enabled ? Math.min(end, song.loop.end) : end;
      const boundaries = [...new Set([sourceStart, sourceEnd,
        ...song.tempo.map((p) => p.beat).filter((b) => b > sourceStart && b < sourceEnd),
        ...song.tempo.map((p) => p.beat - cycleStart + sourceStart).filter((b) => b > sourceStart && b < sourceEnd),
      ])].sort((a, b) => a - b);
      for (let i = 0; i + 1 < boundaries.length; i++) {
        const a = boundaries[i]!, b = boundaries[i + 1]!;
        if (b <= seg.from || a >= seg.to) continue;
        const play = cycleStart + a - sourceStart, finish = cycleStart + b - sourceStart;
        out.push({ frame: frame(Math.max(play, seg.play)), key, audio: {
          id: `freeze:${id}:${f.asset.id}:${frame(cycleStart)}:${frame(a)}`, asset: f.asset.id,
          startFrame: frame(play), endFrame: frame(finish), src0: secondsAt(song.tempo, a),
          rate: bpmAt(song.tempo, play) / bpmAt(song.tempo, a), srcIn: 0, srcOut: f.seconds,
          loop: false, fadeIn: false, fadeOut: false,
        } });
      }
    }
  }
  return out;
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
  const accents = accentedNotes(song, unrolled);
  out.push(...audioEvents(song, compiled, from, to, sampleRate, unrolled));
  out.push(...frozenEvents(song, compiled, from, to, sampleRate));
  for (const e of eventsBetween(song, from, to, unrolled)) {
    const key = compiled.channels[e.trackId]?.instrument;
    if (!key) continue;
    const id = slideKey(e.trackId, e.noteId);
    if (e.kind === "off" && slides.held.has(id)) continue;
    const accent = e.kind === "on" && accents.has(`${e.trackId}\0${e.noteId}`);
    // An accented note plays at full velocity whatever its velocity field says.
    const unit = compiled.program.units.find((u) => "key" in u && u.key === key);
    // The drums keep the velocity they were given (the accent is a flag they read: a louder hit, `accent_gain`); other instruments get 127.
    const flagOnly = unit?.kind === "sampler" || (unit?.kind === "instrument" && unit.type === "kick");
    const vel = accent && !flagOnly ? 127 : Math.max(1, Math.min(127, Math.round(e.velocity * 127)));
    out.push({ frame: frame(from + e.offset), key, midi: e.kind === "on" ? [0x90, e.pitch, vel] : [0x80, e.pitch, 0], ...(e.kind === "on" && slides.slid.has(id) ? { slide: true } : {}), ...(accent ? { accent: true } : {}) });
  }
  // The accent circuit of an instrument that a cable reads (`accent_build`): its value at the start of this window, from the accented
  // notes just before it, so a fresh engine after a seek, a loop wrap or a rebuild starts at the right level (the notes inside the
  // window then move it as they play).
  const anchors: EngineEvent[] = [];
  if (accents.size > 0) {
    for (const key of new Set(compiled.program.bay?.rows.flatMap((r) => (r.source.kind === "note" && r.source.ref === "accent_build" ? [r.source.unit] : [])) ?? [])) {
      const channel = Object.entries(compiled.channels).find(([, c]) => c.instrument === key)?.[0];
      if (channel === undefined) continue;
      const startSec = secondsAt(song.tempo, from), threshold = startSec - ACCENT_BUILD.lookbackSeconds;
      const scanFrom = threshold <= 0 ? 0 : Math.max(0, beatAt(song.tempo, threshold) - SWING_MARGIN_BEATS);
      const hits = eventsBetween(song, scanFrom, from, unrolled)
        .filter((e) => e.kind === "on" && e.trackId === channel && accents.has(`${e.trackId}\0${e.noteId}`))
        .map((e) => frame(scanFrom + e.offset))
        .filter((f) => f >= Math.round(threshold * sampleRate) && f < frame(from))
        .sort((a, b) => a - b);
      let x = 0, at = 0;
      for (const f of hits) { x = accentHit(accentDecay(x, at ? (f - at) / sampleRate : 0)); at = f; }
      anchors.push({ frame: frame(from), key, accentAnchor: at ? accentDecay(x, (frame(from) - at) / sampleRate) : 0 });
    }
  }
  out.unshift(...anchors); // before the window's own notes: a note at the window's first frame then moves the anchored value
  // Tempo for the modules that sync to it: every effect or instrument unit whose type is in TEMPO_SYNCED gets its `bpm` parameter at the
  // start of the window and at each tempo point inside it (so a window is self-contained: a fresh
  // engine after a seek or a rebuild learns the tempo from its first window).
  const synced = compiled.program.units.flatMap((u) => ((u.kind === "effect" || u.kind === "instrument" || u.kind === "samplesynth" || u.kind === "wavetable") && TEMPO_SYNCED.has(u.type) ? [u] : []));
  if (synced.length > 0) {
    // Meter points count too: the Wavetable's bar-anchored LFOs need the bar length and origin (W4).
    const points = [...new Set([from, ...song.tempo.map((t) => t.beat), ...song.meter.map((m) => m.beat)].filter((b) => b === from || (b > from && b < to)))].sort((x, y) => x - y);
    for (const beat of points) for (const u of synced) {
      out.push({ frame: frame(beat), key: u.key, param: "bpm", value: bpmAt(song.tempo, beat), rampFrames: 0 });
      if (BEAT_SYNCED.has(u.type)) out.push({ frame: frame(beat), key: u.key, param: "beat", value: beat, rampFrames: 0 });
      if (u.type === "wavetable") {
        const m = [...song.meter].filter((p) => p.beat <= beat).sort((x, y) => x.beat - y.beat).at(-1) ?? { beat: 0, numerator: 4, denominator: 4 };
        out.push({ frame: frame(beat), key: u.key, param: "beats_per_bar", value: (m.numerator * 4) / m.denominator, rampFrames: 0 });
        out.push({ frame: frame(beat), key: u.key, param: "bar_origin", value: m.beat, rampFrames: 0 });
      }
    }
  }
  // A compiled loop carries the native module controls under their node ids.
  // Write every retained clock at seeks/window starts and tempo changes too.
  for (const beat of [from, ...song.tempo.map((t) => t.beat).filter((b) => b > from && b < to)])
    for (const value of canvasClockValues(compiled.program, beat, bpmAt(song.tempo, beat))) out.push({ frame: frame(beat), ...value, rampFrames: 0 });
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
