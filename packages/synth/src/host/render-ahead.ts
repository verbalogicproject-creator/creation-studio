// Render-ahead, without the browser: the loop the render Worker runs, and the quantum the
// audio-thread player runs. Both work on the shared views (ring.ts), so Node tests drive them
// exactly as the Worker and the AudioWorklet do.
import { bayChanged, compileSong, paramsDropped, structureKey, valueChanges, type Compiled, type ModuleInfo } from "../engine/compile.ts";
import { NODE_KEY } from "../engine/bay.ts";
import { EngineCore, type ModuleCode } from "../engine/core.ts";
import type { SampleData } from "../engine/sampler.ts";
import { audioEvents, songEvents } from "../engine/events.ts";
import type { Song } from "../schema/song.ts";
import { beatAt, secondsAt } from "../time.ts";
import { unroll, type Unrolled } from "../unroll.ts";
import { AheadFloor, effectiveAhead, primeFramesFor, type AheadFloorOptions } from "./ahead.ts";
import { audibleFrame } from "./player.ts";
import { FLAG, METER, RING, load, store, type Views } from "./ring.ts";
import { restartBeat, timingChanged } from "./timing.ts";
export { audibleFrame, playerQuantum, type PlayerState } from "./player.ts";

const WINDOW_BEATS = 1;
const liveKey = (key: string, param: string) => `${key}\u0000${param}`;

export type RenderAheadInit = {
  song: Song; modules: Record<string, ModuleCode>; infos: Map<string, ModuleInfo>; sampleRate: number; chunk?: number;
  /** Decoded samples by asset id for the Drum Kit's pads (never part of the song); more arrive with `addSamples`. */
  samples?: Record<string, SampleData>;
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
  private engineControls = false;
  private songFrame = 0; // song frame at the render cursor
  private sentTo = 0; // playback beat up to which events are queued
  private bound = new Map<number, { key: string; param: string }>();
  /**
   * The current value of every engine parameter moved live (by a bound slot) or changed by a song
   * edit since, so a fresh engine (seek, rebuild, panic) can be given them again. Keyed by unit key + name.
   */
  private live = new Map<string, { key: string; param: string; value: number }>();
  private watched = new Map<number, { key: string; name: string }>();
  private meterChunk = 0;
  private stripCols: Record<string, number> = {};
  private samples: Record<string, SampleData> = {};
  private pendingSamples: { atBeat?: number } | undefined;
  private seenSeq: Int32Array;
  private floor: AheadFloor;
  private clock: () => number;
  readonly chunk: number;
  private buf: Float32Array[];

  constructor(private v: Views, private init: RenderAheadInit) {
    this.chunk = init.chunk ?? 512;
    this.samples = { ...init.samples };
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

  /**
   * Compiled channel keys, so the UI knows where to send notes and strip parameters, and `missingSamples`: the sample asset ids the
   * compiled program needs (a Drum Kit pad, a Sample Synth's sample, an audio pattern on an audio channel) that the engine does not
   * have (never delivered, not decoded, or empty), sorted. It changes with `setSong` and `addSamples`; the Worker posts `keys` after both.
   */
  get keys() {
    return { channels: this.compiled.channels, buses: this.compiled.buses, master: this.compiled.master, meters: { strips: this.stripCols }, missingSamples: this.missingSamples() };
  }

  private missingSamples(): string[] {
    const need = new Set<string>();
    for (const u of this.compiled.program.units) {
      if (u.kind === "sampler") for (const id of u.pads) { if (id) need.add(id); }
      else if (u.kind === "samplesynth" && u.sample) need.add(u.sample);
    }
    for (const p of this.song.patterns) if (p.kind === "audio" && this.compiled.channels[p.channel]?.audio) need.add(p.asset.id);
    return [...need].filter((id) => { const d = this.samples[id]; return !d || d.channels.length === 0 || d.channels[0]!.length === 0; }).sort();
  }

  /**
   * Meter columns of the strips (channel strips, send strips, bus strips and the master), by strip key:
   * the left peak is in the column, the right peak in the next one. Only the first METER.STRIPS strips
   * of the program have columns. It changes with the song's structure; the page reads it from `keys`.
   */
  private computeStripColumns(): Record<string, number> {
    const out: Record<string, number> = {};
    let i = 0;
    for (const u of this.compiled.program.units) if (u.kind === "strip" && i < METER.STRIPS) out[u.key] = METER.WATCH + 2 * i++;
    return out;
  }

  /**
   * Watch a module's parameter or meter (a bargraph such as the limiter's `reduction`) of unit `key`: its
   * value is measured at the end of every rendered chunk into meter column `slot` (0..METER.WATCH-1).
   * The page reads it with `readMeter(views, slot, audibleRingFrame)`. A unit or name that does not exist
   * (yet) reads as NaN.
   */
  watch(slot: number, key: string, name: string) {
    if (!(slot >= 0 && slot < METER.WATCH)) throw new Error(`Meter slot ${slot} is out of range.`);
    this.watched.set(slot, { key, name });
  }

  /**
   * A live MIDI event (a pad tapped, a key pressed) for the instrument of unit `key`, at the render
   * cursor: it is heard once the buffered audio has played (at most the ahead time). The immediate
   * path for playing is task A3d; this is for auditioning and for the agent bridge.
   */
  note(key: string, midi: number[]) {
    this.core.push([{ frame: this.songFrame, key, midi }]);
  }

  /** One row of meter values for the chunk that starts at ring frame `at`, stamped last so a reader never pairs a stamp with old values. */
  private publishMeters(at: number) {
    const v = this.v, row = this.meterChunk++ & (METER.ROWS - 1), base = row * METER.COLS;
    Atomics.store(v.meterStamps, row, -1n);
    v.meterVals.fill(NaN, base, base + METER.WATCH);
    for (const [slot, w] of this.watched) v.meterVals[base + slot] = this.core.readParam(w.key, w.name) ?? NaN;
    for (const [key, col] of Object.entries(this.stripCols)) {
      const [l, r] = this.core.takePeaks(key);
      v.meterVals[base + col] = l;
      v.meterVals[base + col + 1] = r;
    }
    Atomics.store(v.meterStamps, row, BigInt(at));
  }

  /**
   * A new song revision. Note edits (patterns, blocks) need nothing: windows not yet rendered come
   * from the new song. A change of VALUES only (a Faust parameter, a strip's gain, pan or mute) goes
   * to the running engine as parameter events at the render cursor: no seek, no new epoch, heard
   * once the buffered audio has played (at most the ahead time). A change of STRUCTURE (modules,
   * routing, voices, sidechain, delays: `structureKey`) rebuilds the engine: at `atBeat` when given
   * (a seek, which also restores the live values), otherwise the caller seeks.
   *
   * A change of TIMING (the tempo map or the loop, `timingChanged`) is neither: the notes come from
   * the new song, but the mapping between beats and frames that the render cursor and the buffered
   * audio use is the old one. So the render restarts, with a seek, at the audible position, whether
   * or not the structure changed (an unchanged structure keeps its compiled program; the seek only
   * gives it a fresh engine with the live values restored). `atBeat` is the playback beat the
   * listener hears, counted with the OLD song's tempo (the main thread has the old song at hand;
   * the transport computes it before it switches songs); without it the ring's own position is used.
   * `restartBeat` keeps the listener at the same beat through a tempo change and at the same song
   * position through a loop change.
   */
  setSong(song: Song, first = false, atBeat?: number): { rebuild: boolean; restarted: boolean } {
    const before = first ? undefined : this.song;
    const compiled = compileSong(song, this.init.infos);
    const key = structureKey(compiled);
    const previous = first ? undefined : this.compiled;
    const rebuild = first || key !== this.graphKey || paramsDropped(previous!, compiled);
    const retimed = before !== undefined && timingChanged(before, song);
    const changes = previous ? valueChanges(previous, compiled) : [];
    this.song = song;
    this.unrolled = unroll(song);
    this.compiled = compiled;
    this.stripCols = this.computeStripColumns();
    this.graphKey = key;
    // The song's newest value wins over an older live one for the same parameter.
    for (const c of changes) if (this.live.has(liveKey(c.key, c.param))) this.live.set(liveKey(c.key, c.param), c);
    // The same for a control or macro: a song edit of its value (a commit, an undo) replaces the value it was last moved to live.
    const before_ = new Map((previous?.program.bay?.nodes ?? []).map((n) => [n.key, n.value]));
    for (const n of compiled.program.bay?.nodes ?? []) if (before_.get(n.key) !== n.value && this.live.has(liveKey(NODE_KEY, n.key))) this.live.set(liveKey(NODE_KEY, n.key), { key: NODE_KEY, param: n.key, value: n.value });
    if (!rebuild && !retimed) {
      // Patch-bay values (converters, on, sections) first, so the new bases below meet the new rows.
      if (bayChanged(previous!, compiled)) this.core.updateBay(compiled.program.bay);
      // Audio blocks edited while their region plays: the sounding voices follow the new song at the render cursor.
      if (compiled.program.units.some((u) => u.kind === "audio")) {
        const cursor = beatAt(song.tempo, this.songFrame / this.init.sampleRate);
        this.core.replaceAudio(audioEvents(song, compiled, cursor, Math.max(this.sentTo, cursor), this.init.sampleRate, this.unrolled), this.songFrame);
      }
      if (changes.length) this.core.push(changes.map((c) => ({ frame: this.songFrame, key: c.key, param: c.param, value: c.value })));
      return { rebuild: false, restarted: false };
    }
    if (!first && rebuild) this.pruneLive();
    if (before && (retimed || atBeat !== undefined)) {
      const heard = atBeat ?? beatAt(before.tempo, audibleFrame(this.v) / this.init.sampleRate);
      this.seek(retimed ? restartBeat(before, song, heard) : heard);
      return { rebuild, restarted: true };
    }
    this.pendingSamples = undefined;
    this.core = this.makeCore(compiled);
    return { rebuild: !first, restarted: false };
  }

  /** A fresh engine for a compiled song, with the hand-over of the control and macro cables as the page last set it. */
  private makeCore(compiled: Compiled): EngineCore {
    const core = new EngineCore({ ...compiled.program, modules: this.init.modules, samples: this.samples }, this.init.sampleRate);
    core.setEngineControls(this.engineControls);
    return core;
  }

  /**
   * Who applies the cables whose source is a control or a macro. False (the default): the PAGE does, through knob slots (it pushes the
   * value its cables make), and the engine leaves those rows alone. True: the ENGINE does, from the node values the page sends with
   * `setNode` (one value per moved control), and the page must push only each knob's own value (its base) from then on. One switch for
   * the whole song, so a cable is never applied by both sides.
   */
  setEngineControls(on: boolean) {
    this.engineControls = on;
    this.core.setEngineControls(on);
  }

  /** Move a control or macro node (key `control:<id>`, `control:<id>/y`, `macro:<channel>/<id>`) to `value` (0..1) at the render cursor: the same event a bound slot makes. */
  setNode(nodeKey: string, value: number) {
    this.live.set(liveKey(NODE_KEY, nodeKey), { key: NODE_KEY, param: nodeKey, value });
    this.core.push([{ frame: this.songFrame, key: NODE_KEY, param: nodeKey, value }]);
  }

  /** The value the running engine last applied to a parameter (see `EngineCore.appliedValue`), as of the last rendered chunk. */
  appliedValue(key: string, param: string): number | undefined {
    return this.core.appliedValue(key, param);
  }

  /**
   * Module code for types the song has gained since the start (Add track: Acid, a new effect). Call it BEFORE the `setSong` that uses
   * them: a song naming a type nobody gave this class is refused by `setSong` with the compiler's plain error ("Module x isn't
   * installed.") and the engine keeps playing the song it had, untouched.
   */
  addModules(modules: Record<string, ModuleCode>, infos: Map<string, ModuleInfo>) {
    Object.assign(this.init.modules, modules);
    for (const [type, info] of infos) this.init.infos.set(type, info);
  }

  /**
   * Samples that arrived after the engine was built (a pad or a Sample Synth was given a sample, or a
   * slow download finished). An instrument that refers to one gets it by a rebuild at the audible
   * position (`atBeat`, playback beats as for `setSong`), like a change of structure; nothing else is
   * touched. The rebuild is deferred to the start of the next `step`, so several batches that arrive
   * within one step cost one rebuild. While the player has not started consuming the ring (idle or
   * priming) the rebuild is in place (the unplayed audio is rewound and re-rendered, no new epoch, so
   * Play is not delayed or made to drop out); while it plays, it is a seek with a new epoch.
   * Returns whether a rebuild is now pending.
   */
  addSamples(samples: Record<string, SampleData>, atBeat?: number): boolean {
    Object.assign(this.samples, samples);
    // An audio channel reads its assets when an event plays, so a take that arrives late is wanted by any audio pattern that names it.
    const audioWanted = this.compiled.program.units.some((u) => u.kind === "audio") && this.song.patterns.some((p) => p.kind === "audio" && p.asset.id in samples);
    const wanted = audioWanted || this.compiled.program.units.some((u) => (u.kind === "sampler" && u.pads.some((id) => id !== null && id in samples)) || (u.kind === "samplesynth" && u.sample !== null && u.sample in samples));
    if (!wanted) return false;
    if (!this.pendingSamples) this.pendingSamples = { atBeat };
    return true;
  }

  /** The deferred rebuild of `addSamples`: once, before the next chunk is rendered. */
  private flushSamples() {
    const p = this.pendingSamples;
    if (!p) return;
    this.pendingSamples = undefined;
    const v = this.v, state = Atomics.load(v.flags, FLAG.STATE);
    if (state >= 2) { this.seek(p.atBeat ?? beatAt(this.song.tempo, audibleFrame(v) / this.init.sampleRate)); return; }
    // Not consuming yet: rewind the unplayed audio and render it again with the samples, same epoch.
    store(v, RING.WRITTEN, Math.max(load(v, RING.READ), load(v, RING.EPOCH_START)));
    this.startEngine(beatAt(this.song.tempo, audibleFrame(v) / this.init.sampleRate));
  }

  /** Forget remembered values whose unit no longer exists. */
  private pruneLive() {
    const keys = new Set(this.compiled.program.units.flatMap((u) => ("key" in u ? [u.key] : [])));
    for (const [k, l] of this.live) if (l.key !== NODE_KEY && !keys.has(l.key)) this.live.delete(k);
  }

  /**
   * Link a parameter-block slot to an engine parameter (a strip's gainDb, a module's cutoff…).
   * `seq` is the slot's change counter as the main thread read it when it called bind: a move made
   * after that, even in the same tick, is applied. Without it the counter is read now (for a caller
   * that shares a thread with this class, as the tests do). A bind never applies a value by itself.
   */
  bind(slot: number, key: string, param: string, seq?: number) {
    this.bound.set(slot, { key, param });
    this.seenSeq[slot] = seq ?? Atomics.load(this.v.paramSeq, slot);
  }

  /** Start a new epoch at `beat`: fresh engine state with the live values restored; the player drops what it had buffered. */
  seek(beat: number) {
    this.startEngine(beat);
    const written = load(this.v, RING.WRITTEN);
    store(this.v, RING.EPOCH_START, written);
    store(this.v, RING.SONG_FRAME, this.songFrame);
    Atomics.add(this.v.flags, FLAG.EPOCH, 1);
  }

  /** A fresh engine at `beat` with the live values restored; the ring and the epoch are the caller's business. */
  private startEngine(beat: number) {
    this.pendingSamples = undefined;
    this.core = this.makeCore(this.compiled);
    this.sentTo = beat;
    this.songFrame = this.frame(beat);
    // Values moved live (or edited in the song since) hold from the first rendered frame, without a glide.
    if (this.live.size) this.core.push([...this.live.values()].map((l) => ({ frame: this.songFrame, key: l.key, param: l.param, value: l.value, rampFrames: 0 })));
  }

  /** Render until the ring holds the ahead target past the player (or is full). Returns frames rendered. */
  step(): number {
    const v = this.v, cap = v.cap;
    let rendered = 0;
    this.flushSamples();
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
      this.publishMeters(written);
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
      const value = this.v.params[slot]!;
      this.live.set(liveKey(target.key, target.param), { key: target.key, param: target.param, value });
      this.core.push([{ frame: this.songFrame, key: target.key, param: target.param, value }]);
    }
  }
}
