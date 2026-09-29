// Render-ahead, without the browser: the loop the render Worker runs, and the quantum the
// audio-thread player runs. Both work on the shared views (ring.ts), so Node tests drive them
// exactly as the Worker and the AudioWorklet do.
import { compileSong, type Compiled, type ModuleInfo } from "../engine/compile.ts";
import { EngineCore, type ModuleCode } from "../engine/core.ts";
import { songEvents } from "../engine/events.ts";
import type { Song } from "../schema/song.ts";
import { secondsAt } from "../time.ts";
import { unroll, type Unrolled } from "../unroll.ts";
import { AheadFloor, effectiveAhead, primeFramesFor, type AheadFloorOptions } from "./ahead.ts";
import { FLAG, RING, load, store, type Views } from "./ring.ts";
export { audibleFrame, playerQuantum, type PlayerState } from "./player.ts";

const WINDOW_BEATS = 1;

export type RenderAheadInit = {
  song: Song; modules: Record<string, ModuleCode>; infos: Map<string, ModuleInfo>; sampleRate: number; chunk?: number;
  /** The adaptive ahead floor (ahead.ts): defaults 200 ms minimum, up to what the ring holds. */
  floor?: Partial<AheadFloorOptions>;
  /** Clock in ms for the floor policy; performance.now by default (tests pass a fake). */
  now?: () => number;
};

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
  private floor: AheadFloor;
  private clock: () => number;
  readonly chunk: number;
  private buf: Float32Array[];

  constructor(private v: Views, private init: RenderAheadInit) {
    this.chunk = init.chunk ?? 512;
    this.buf = [new Float32Array(this.chunk), new Float32Array(this.chunk)];
    this.seenSeq = new Int32Array(v.paramSeq.length);
    this.clock = init.now ?? (() => performance.now());
    const ringMs = ((v.cap - this.chunk) / init.sampleRate) * 1000;
    this.floor = new AheadFloor({ ...init.floor, maxMs: Math.min(init.floor?.maxMs ?? ringMs, ringMs) });
    this.setSong(init.song, true);
    this.seek(0);
    this.tuneAhead();
  }

  /**
   * Once per step: feed the floor policy the clock and the player's underrun count, and publish the
   * result for the player (priming amount) and the UI (stats): the floor, and the target in use.
   */
  private tuneAhead() {
    const v = this.v, sr = this.init.sampleRate, flags = v.flags;
    const floorMs = this.floor.update(this.clock(), Atomics.load(flags, FLAG.UNDERRUNS));
    const floorFrames = Math.round((floorMs / 1000) * sr);
    Atomics.store(flags, FLAG.FLOOR_FRAMES, floorFrames);
    Atomics.store(flags, FLAG.PRIME_FRAMES, primeFramesFor(floorFrames));
    Atomics.store(flags, FLAG.EFFECTIVE_FRAMES, this.aheadFrames());
  }

  /** The render-ahead target in frames: the UI's request, unless the floor is higher, within the ring. */
  private aheadFrames(): number {
    const flags = this.v.flags;
    return effectiveAhead(Atomics.load(flags, FLAG.AHEAD_FRAMES) || this.v.cap / 2, Atomics.load(flags, FLAG.FLOOR_FRAMES), this.v.cap - this.chunk);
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

  /** Render until the ring holds the ahead target past the player (or is full). Returns frames rendered. */
  step(): number {
    const v = this.v, cap = v.cap;
    let rendered = 0;
    this.tuneAhead();
    for (;;) {
      const written = load(v, RING.WRITTEN), read = Math.max(load(v, RING.READ), load(v, RING.EPOCH_START));
      if (written - read >= this.aheadFrames()) break;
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
