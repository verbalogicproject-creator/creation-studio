// Render-ahead, without the browser: the loop the render Worker runs, and the quantum the
// audio-thread player runs. Both work on the shared views (ring.ts), so Node tests drive them
// exactly as the Worker and the AudioWorklet do.
import { compileSong, type Compiled, type ModuleInfo } from "../engine/compile.ts";
import { EngineCore, type ModuleCode } from "../engine/core.ts";
import { songEvents } from "../engine/events.ts";
import type { Song } from "../schema/song.ts";
import { secondsAt } from "../time.ts";
import { unroll, type Unrolled } from "../unroll.ts";
import { FLAG, RING, load, store, type Views } from "./ring.ts";

const WINDOW_BEATS = 1;

export type RenderAheadInit = { song: Song; modules: Record<string, ModuleCode>; infos: Map<string, ModuleInfo>; sampleRate: number; chunk?: number };

/** The Worker's side: keeps the ring filled ahead of the player, from the current song. */
export class RenderAhead {
  private song!: Song;
  private compiled!: Compiled;
  private unrolled!: Unrolled;
  private core!: EngineCore;
  private graphKey = "";
  private songFrame = 0; // song frame at the render cursor
  private sentTo = 0; // playback beat up to which events are queued
  private bound = new Map<number, { key: string; param: string }>();
  private seenSeq: Int32Array;
  readonly chunk: number;
  private buf: Float32Array[];

  constructor(private v: Views, private init: RenderAheadInit) {
    this.chunk = init.chunk ?? 512;
    this.buf = [new Float32Array(this.chunk), new Float32Array(this.chunk)];
    this.seenSeq = new Int32Array(v.paramSeq.length);
    this.setSong(init.song, true);
    this.seek(0);
  }

  private frame(beat: number) {
    return Math.round(secondsAt(this.song.tempo, beat) * this.init.sampleRate);
  }

  /** Compiled channel keys, so the UI knows where to send notes and strip parameters. */
  get keys() {
    return { channels: this.compiled.channels, buses: this.compiled.buses, master: this.compiled.master };
  }

  /**
   * A new song revision. Note and parameter edits are heard once the buffered audio has played
   * (at most the ahead time); a changed graph (modules, routing) needs a rebuild at the audible
   * position, which the caller triggers with seek().
   */
  setSong(song: Song, first = false): { rebuild: boolean } {
    const compiled = compileSong(song, this.init.infos);
    const key = JSON.stringify(compiled.program);
    this.song = song;
    this.unrolled = unroll(song);
    const rebuild = first || key !== this.graphKey;
    this.compiled = compiled;
    this.graphKey = key;
    if (rebuild) this.core = new EngineCore({ ...compiled.program, modules: this.init.modules }, this.init.sampleRate);
    return { rebuild: rebuild && !first };
  }

  /** Link a parameter-block slot to an engine parameter (a strip's gainDb, a module's cutoff…). */
  bind(slot: number, key: string, param: string) {
    this.bound.set(slot, { key, param });
    this.seenSeq[slot] = Atomics.load(this.v.paramSeq, slot);
  }

  /** Start a new epoch at `beat`: fresh engine state, the player drops what it had buffered. */
  seek(beat: number) {
    this.core = new EngineCore({ ...this.compiled.program, modules: this.init.modules }, this.init.sampleRate);
    this.sentTo = beat;
    this.songFrame = this.frame(beat);
    const written = load(this.v, RING.WRITTEN);
    store(this.v, RING.EPOCH_START, written);
    store(this.v, RING.SONG_FRAME, this.songFrame);
    Atomics.add(this.v.flags, FLAG.EPOCH, 1);
  }

  /** Render until the ring holds AHEAD_FRAMES past the player (or is full). Returns frames rendered. */
  step(): number {
    const v = this.v, cap = v.cap;
    let rendered = 0;
    for (;;) {
      const written = load(v, RING.WRITTEN), read = Math.max(load(v, RING.READ), load(v, RING.EPOCH_START));
      const ahead = Math.min(Atomics.load(v.flags, FLAG.AHEAD_FRAMES) || cap / 2, cap - this.chunk);
      if (written - read >= ahead) break;
      this.applyParams();
      const n = this.chunk, until = this.songFrame + n;
      while (this.frame(this.sentTo) <= until) {
        const next = this.sentTo + WINDOW_BEATS;
        this.core.push(songEvents(this.song, this.compiled, this.sentTo, next, this.init.sampleRate, this.unrolled));
        this.sentTo = next;
      }
      this.core.render(this.songFrame, n, this.buf);
      const at = written & (cap - 1);
      v.data.set(this.buf[0]!.subarray(0, Math.min(n, cap - at)), at);
      v.data.set(this.buf[1]!.subarray(0, Math.min(n, cap - at)), cap + at);
      if (at + n > cap) {
        v.data.set(this.buf[0]!.subarray(cap - at), 0);
        v.data.set(this.buf[1]!.subarray(cap - at), cap);
      }
      this.songFrame += n;
      store(v, RING.WRITTEN, written + n);
      Atomics.add(v.flags, FLAG.HEARTBEAT, 1);
      rendered += n;
    }
    return rendered;
  }

  /** Parameter-block changes become events at the render cursor. */
  private applyParams() {
    for (const [slot, target] of this.bound) {
      const seq = Atomics.load(this.v.paramSeq, slot);
      if (seq === this.seenSeq[slot]) continue;
      this.seenSeq[slot] = seq;
      this.core.push([{ frame: this.songFrame, key: target.key, param: target.param, value: this.v.params[slot]! }]);
    }
  }
}

export type PlayerState = { fade: number; lastPanic: number };
const FADE = 128;

/**
 * One audio quantum on the player side. Pure copying and bookkeeping: take `n` frames from the
 * ring when enough is buffered, otherwise leave silence and wait (rebuffer). Fades in after a
 * start, seek or dropout; applies the master gain after the buffer, so volume moves are instant.
 */
export function playerQuantum(v: Views, out: Float32Array[], n: number, st: PlayerState) {
  const cap = v.cap, flags = v.flags;
  out[0]!.fill(0, 0, n);
  out[1]?.fill(0, 0, n);
  const panic = Atomics.load(flags, FLAG.PANIC);
  if (panic !== st.lastPanic) {
    st.lastPanic = panic;
    store(v, RING.READ, load(v, RING.WRITTEN));
    Atomics.store(flags, FLAG.STATE, 0);
    return;
  }
  const epoch = Atomics.load(flags, FLAG.EPOCH);
  if (epoch !== Atomics.load(flags, FLAG.PLAYER_EPOCH)) {
    // A seek: skip whatever was buffered before the new epoch began.
    Atomics.store(flags, FLAG.PLAYER_EPOCH, epoch);
    store(v, RING.READ, Math.max(load(v, RING.READ), load(v, RING.EPOCH_START)));
    Atomics.store(flags, FLAG.STATE, 1);
    st.fade = 0;
  }
  if (!Atomics.load(flags, FLAG.PLAYING)) { Atomics.store(flags, FLAG.STATE, 0); return; }
  const read = load(v, RING.READ), avail = load(v, RING.WRITTEN) - read;
  const state = Atomics.load(flags, FLAG.STATE);
  const prime = Atomics.load(flags, FLAG.PRIME_FRAMES) || n * 4;
  if (state !== 2) {
    // Idle, priming or rebuffering: start only with a real cushion, never on the last few frames.
    if (avail < (state === 3 ? prime / 2 : prime)) {
      if (state === 0) Atomics.store(flags, FLAG.STATE, 1);
      return;
    }
    Atomics.store(flags, FLAG.STATE, 2);
    st.fade = 0;
  }
  if (avail < n) {
    Atomics.add(flags, FLAG.UNDERRUNS, 1);
    Atomics.store(flags, FLAG.STATE, 3);
    return;
  }
  const at = read & (cap - 1), first = Math.min(n, cap - at), g = v.master[0]!;
  for (let c = 0; c < 2; c++) {
    const o = out[c] ?? out[0]!, base = c * cap;
    o.set(v.data.subarray(base + at, base + at + first));
    if (first < n) o.set(v.data.subarray(base, base + n - first), first);
  }
  const L = out[0]!, R = out[1];
  for (let i = 0; i < n; i++) {
    const f = st.fade < FADE ? ++st.fade / FADE : 1;
    L[i] = L[i]! * g * f;
    if (R) R[i] = R[i]! * g * f;
  }
  store(v, RING.READ, read + n);
}

/** The song frame the listener hears now (before output latency). */
export function audibleFrame(v: Views): number {
  return load(v, RING.SONG_FRAME) + Math.max(0, load(v, RING.READ) - load(v, RING.EPOCH_START));
}
