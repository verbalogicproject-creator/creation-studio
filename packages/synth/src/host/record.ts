// Recording played notes into a pattern (task A13). Pure: the page (or the transport) feeds it note-on and note-off events with the
// PLAYBACK beat they were played at (`transport.position()`, which keeps counting through a loop), and it gives back what to write:
// notes to add and ids to remove, for ONE command envelope (one undo step).
//
// Decisions, and why.
//  - Quantise: a note's start moves toward the nearest grid line by `strength` (0 = as played, 1 = on the grid). Its length is kept as
//    played unless `fixedLength` is given (the 303-style short gate: every note a fixed length), and is never shorter than
//    `minLength`. The end is not quantised: a legato run keeps its overlaps the way it was played.
//  - Loop: playback beats are folded into the song with its loop (`songPosition`), then into the pattern from its `origin`. A note held
//    across the end of the loop (or of the pattern) is CUT there, not wrapped: the unroller cuts a note at its block's end anyway, and
//    a wrapped tail would invent a second note at the start that nobody played. A note still held when recording stops ends at the stop.
//  - Overdub: a new note replaces an existing note of the same pitch whose start is within half a grid step of it (the pattern's own
//    notes, and the notes recorded earlier in this take, so a second pass over a loop replaces the first). Everything else is kept.
//  - Latency: a constant in ms (measured, or set by the user) is taken off every time first: the tap was heard that much later than
//    the finger moved.
//  - Per loop pass or at the end? ONE envelope at stop is recommended: the live engine already sounds the notes while playing, the Worker
//    would take every partial write as a song edit (a revision, a diff, a render of the new notes), and one undo step undoes the take.
//    `result()` can be read at any time without stopping, for a page that prefers to write per pass.
import { songPosition } from "../time.ts";
import { repeatGrid, REPEAT_GATE } from "./repeat.ts";

export type RecordNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: false; accent: boolean };

export type RecordOptions = {
  /** Quantise grid in beats (0.25 = a 16th). 0 or omitted: no quantising. */
  grid?: number;
  /** 0 = as played, 1 = on the grid. Default 1 when a grid is given. */
  strength?: number;
  /** Shortest note written, beats (default 0.05). */
  minLength?: number;
  /** Every note gets this length in beats (the short gate), instead of the length played. */
  fixedLength?: number;
  /** Milliseconds the taps came late; taken off every time. Uses `bpm`. */
  latencyMs?: number;
  /** Tempo in BPM during the take (for the latency in beats; default 120). */
  bpm?: number;
  /** The song's loop, to fold playback beats into the song (the same fold as `songPosition`). */
  loop?: { enabled: boolean; start: number; end: number };
  /** Song beat where the pattern begins (the block's start); notes come out relative to it. Default 0. */
  origin?: number;
  /** The pattern's length in beats: notes are placed inside it (a take longer than the pattern wraps by whole lengths) and cut at its end. */
  lengthBeats?: number;
  /** Notes already in the pattern (pattern-relative), for overdub. */
  existing?: { id: string; pitch: number; start: number }[];
  /** Id prefix of the notes written (default "rec"); a counter makes them unique against `existing`. */
  idPrefix?: string;
};

export type RecordResult = { add: RecordNote[]; remove: string[] };

type Held = { velocity: number; accent: boolean; /** Playback beat of the press, latency taken off. */ at: number; /** The press as given. */ raw: number; /** Folded start (song beat minus origin). */ start: number; /** The note-repeat grid in ticks when the note was pressed (0 = no repeat). */ repeat: number; /** Pressure changes while held: from playback beat `at`, velocity `v`. */ pressures: { at: number; v: number }[] };
type Done = { pitch: number; velocity: number; accent: boolean; start: number; length: number };

export class Recorder {
  private held = new Map<number, Held>();
  private done: Done[] = [];
  private repeat = 0;
  constructor(readonly opts: RecordOptions = {}) {}

  private shift(beat: number): number { return beat - ((this.opts.latencyMs ?? 0) / 1000) * ((this.opts.bpm ?? 120) / 60); }
  /** Playback beat -> beat in the pattern (before the length wrap). */
  private fold(beat: number): number {
    const o = this.opts, t = this.shift(beat);
    return (o.loop?.enabled && o.loop.end > o.loop.start ? songPosition(t, o.loop) : t) - (o.origin ?? 0);
  }
  /** Where the loop ends, in pattern beats (Infinity without a loop). */
  private get loopEnd(): number { const l = this.opts.loop; return l?.enabled && l.end > l.start ? l.end - (this.opts.origin ?? 0) : Infinity; }

  /** A note-on at playback beat `beat`. A note-on of a pitch that is still held ends the first one at that moment. */
  noteOn(pitch: number, velocity: number, beat: number, accent = false): void {
    if (this.held.has(pitch)) this.noteOff(pitch, beat);
    this.held.set(pitch, { velocity: Math.max(0.01, Math.min(1, velocity)), accent, at: this.shift(beat), raw: beat, start: this.fold(beat), repeat: this.repeat, pressures: [] });
  }

  /**
   * Note repeat (`ticks` of 960 per beat, 0 = off, see repeat.ts) for the notes pressed from now on. A note held with repeat on is
   * written as the press (ending where the first repeat falls) and one short note per repeat on the song's grid, the same grid the
   * live engine re-triggers on.
   */
  setRepeat(ticks: number): void { this.repeat = Math.max(0, ticks); }

  /** The pressure of a held pad changed (velocity 0..1 at playback beat `beat`): later repeats use it. */
  pressure(pitch: number, velocity: number, beat: number): void {
    this.held.get(pitch)?.pressures.push({ at: beat, v: Math.max(0.01, Math.min(1, velocity)) });
  }

  /** A note-off at playback beat `beat` (ignored when the pitch is not held). */
  noteOff(pitch: number, beat: number): void {
    const h = this.held.get(pitch);
    if (!h) return;
    this.held.delete(pitch);
    this.finish(pitch, h, beat);
  }

  /** The notes a held note made, ending at playback beat `beat`: one note, or with repeat the press and its repeats. */
  private finish(pitch: number, h: Held, beat: number): void {
    const grid = h.repeat > 0 ? repeatGrid(h.raw + 1e-6, beat, h.repeat) : [];
    if (grid.length === 0) { this.done.push({ pitch, velocity: h.velocity, accent: h.accent, start: h.start, length: Math.max(0, this.shift(beat) - h.at) }); return; }
    const step = h.repeat / 960;
    this.done.push({ pitch, velocity: h.velocity, accent: h.accent, start: h.start, length: Math.max(0, grid[0]! - h.raw) });
    for (const g of grid) {
      const p = [...h.pressures].reverse().find((x) => x.at <= g);
      this.done.push({ pitch, velocity: p?.v ?? h.velocity, accent: h.accent, start: this.fold(g), length: REPEAT_GATE * step });
    }
  }

  /** Notes held right now (not yet released). */
  get heldCount(): number { return this.held.size; }

  /**
   * What to write, without ending the take. `stopBeat` ends the notes still held at that beat (without it they are left out). It can be
   * read again later: it is computed from everything recorded so far.
   */
  result(stopBeat?: number): RecordResult {
    const o = this.opts, grid = o.grid ?? 0, strength = grid > 0 ? (o.strength ?? 1) : 0, minLen = o.minLength ?? 0.05;
    const taken = [...this.done];
    if (stopBeat !== undefined) {
      const keep = this.done;
      this.done = taken;
      for (const [pitch, h] of this.held) this.finish(pitch, h, stopBeat);
      this.done = keep;
    }
    const L = o.lengthBeats && o.lengthBeats > 0 ? o.lengthBeats : Infinity;
    const used = new Set((o.existing ?? []).map((e) => e.id)), prefix = o.idPrefix ?? "rec";
    let counter = 0;
    const nextId = () => { let id: string; do id = `${prefix}${counter++}`; while (used.has(id)); used.add(id); return id; };
    const tol = (grid > 0 ? grid / 2 : 1 / 960) + 1e-9;
    const add: RecordNote[] = [], remove = new Set<string>();
    for (const n of taken) {
      const played = Math.max(0, n.start);
      // A held note is cut where the loop ends (in the take's own coordinates), then where the pattern ends.
      const room = Math.min(this.loopEnd - played, Infinity);
      let start = Number.isFinite(L) ? ((played % L) + L) % L : played;
      if (grid > 0) start += strength * (Math.round(start / grid) * grid - start);
      if (start >= L - 1e-9) start = 0; // rounded up to the end of the pattern: the first beat of the next pass
      start = Math.round(start * 960) / 960;
      let duration = Math.max(minLen, o.fixedLength ?? n.length);
      duration = Math.min(duration, Math.max(1 / 960, room), Math.max(1 / 960, L - start));
      duration = Math.round(duration * 960) / 960;
      for (const e of o.existing ?? []) if (e.pitch === n.pitch && Math.abs(e.start - start) <= tol) remove.add(e.id);
      for (let i = add.length - 1; i >= 0; i--) if (add[i]!.pitch === n.pitch && Math.abs(add[i]!.start - start) <= tol) add.splice(i, 1);
      add.push({ id: nextId(), pitch: n.pitch, start, duration, velocity: n.velocity, slide: false, accent: n.accent });
    }
    add.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    return { add, remove: [...remove] };
  }

  /** End the take: the notes still held end at `stopBeat`. The recorder is empty afterwards. */
  stop(stopBeat: number): RecordResult {
    const r = this.result(stopBeat);
    this.held.clear(); this.done = [];
    return r;
  }
}
