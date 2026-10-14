// The live input path (task A3d, F07): the instrument being played runs on the audio thread and is mixed with the render-ahead
// output, so keys answer at once instead of after the ring's buffer (about 200 ms).
//
// Data flow.
//   page ──(live note queue, SharedArrayBuffer, no messages)──> player ──> LivePlayer.process ──> added to the ring's output
//   page ──(bound knob slots in the shared parameter block)───> player ──> the live core's parameters
//   page ──(port message, rare: arm, disarm, audition, values)─> player
// `LivePlayer` owns up to two small EngineCores (the armed channel's, and a temporary one for auditioning a Sound). Each renders in
// the quantum the worklet is given (128 frames), AFTER `playerQuantum` has copied the ring, so the ring path is untouched: the
// render-ahead output is bit-identical with or without a live engine. A note put on the queue is read at the start of the next
// quantum and starts at its first frame: latency = up to one quantum (128 frames, 2.7 ms at 48 kHz) plus the output latency.
//
// The player cannot recover from missing its deadline (there is no thread behind it), so `LiveGuard` watches the time each quantum
// takes (where the worklet has a clock) and the gaps between quanta, and disarms the live engine with a 5 ms fade when it keeps
// being slow or late. The transport sees `FLAG.LIVE_STATE` fall to 0 and `FLAG.LIVE_DISARMS` rise.
import type { PsyfxSeqPlan } from "../engine/psyfxseq.ts";
import { HOLD_KEY, NODE_KEY } from "../engine/bay.ts";
import { EngineCore, type EngineEvent, type FaustMeta, type ModuleCode, type Program } from "../engine/core.ts";
import { compileSong, type Compiled, type ModuleInfo } from "../engine/compile.ts";
import { TEMPO_SYNCED } from "../engine/events.ts";
import { liveSong } from "../engine/live.ts";
import type { Song } from "../schema/song.ts";
import { beatAt, bpmAt, secondsAt, type TempoMap } from "../time.ts";
import { audibleFrame } from "./player.ts";
import { repeatGrid, REPEAT_GATE } from "./repeat.ts";
import { FLAG, LIVE_QUEUE_ENTRIES, type Views } from "./ring.ts";
const PLAYING_STATE = 2; // FLAG.STATE value while the player consumes the ring

// ---------- the note queue ----------

/** Entry kinds. The target is in bits 8 and up of the first Int32: 0 the armed channel, 1 the audition voice. */
/** PRESSURE: `a` the note, `b` the new velocity (for the repeats of a held note). REPEAT: `c` the grid in ticks of 960 per beat (see repeat.ts), 0 = off. */
export const LIVE_NOTE = { ON: 1, OFF: 2, ALL_OFF: 3, PRESSURE: 4, REPEAT: 5 } as const;
export type LiveTarget = 0 | 1;

/** UI side: put one entry on the queue. False (the entry is dropped) when the player is more than the queue behind. Single producer. */
export function pushLiveNote(v: Views, kind: number, a = 0, b = 0, c = 0, target: LiveTarget = 0): boolean {
  const q = v.live, head = Atomics.load(q, 0), tail = Atomics.load(q, 1);
  if (head - tail >= LIVE_QUEUE_ENTRIES) return false;
  const at = 2 + 4 * (head % LIVE_QUEUE_ENTRIES);
  q[at] = kind | (target << 8); q[at + 1] = a; q[at + 2] = b; q[at + 3] = c;
  Atomics.store(q, 0, head + 1);
  return true;
}

type Entry = { kind: number; target: LiveTarget; a: number; b: number; c: number };
/** Player side: take every waiting entry. Single consumer. */
function drain(v: Views, into: Entry[]): number {
  const q = v.live, head = Atomics.load(q, 0);
  let tail = Atomics.load(q, 1), n = 0;
  for (; tail < head; tail++, n++) {
    const at = 2 + 4 * (tail % LIVE_QUEUE_ENTRIES), first = q[at]!;
    into.push({ kind: first & 255, target: ((first >> 8) & 255) as LiveTarget, a: q[at + 1]!, b: q[at + 2]!, c: q[at + 3]! });
  }
  Atomics.store(q, 1, tail);
  return n;
}

// ---------- the guard ----------

export type GuardOptions = {
  /** A quantum is an overrun when rendering it took more than this share of its length (default 0.6). */
  budget?: number;
  /** The last `window` quanta are looked at (default 100, 0.27 s). */
  window?: number;
  /** The guard trips when this many of them were overruns (default 8). */
  maxOverruns?: number;
};

/**
 * The decision to give up the live engine, as pure logic. `record` takes how long a quantum took and how long it is (any unit, the
 * same for both) and says whether to disarm; `late` takes the gap between this quantum and the last one in frames: a gap of more than
 * one and a half quanta means the audio thread was late, which counts as an overrun too.
 */
export class LiveGuard {
  private ring: boolean[];
  private at = 0;
  private count = 0;
  readonly budget: number;
  readonly maxOverruns: number;
  constructor(o: GuardOptions = {}) {
    this.budget = o.budget ?? 0.6;
    this.maxOverruns = o.maxOverruns ?? 8;
    this.ring = new Array<boolean>(o.window ?? 100).fill(false);
  }
  /** One quantum, already judged: `over` says it was an overrun. True: disarm. */
  step(over: boolean): boolean {
    if (this.ring[this.at]) this.count--;
    this.ring[this.at] = over;
    if (over) this.count++;
    this.at = (this.at + 1) % this.ring.length;
    return this.count >= this.maxOverruns;
  }
  /** One rendered quantum took `took` of `length`. True: disarm. */
  record(took: number, length: number): boolean { return this.step(took > this.budget * length); }
  /** The gap since the previous quantum, in frames, against the quantum size. True: disarm. */
  late(gapFrames: number, quantum: number): boolean { return this.step(gapFrames > 1.5 * quantum); }
  /** Quanta currently counted as overruns. */
  get overruns() { return this.count; }
  reset() { this.ring.fill(false); this.count = 0; this.at = 0; }
}

// ---------- the player's live engine ----------

/** A module as the arm message carries it: the compiled WebAssembly.Module, or its bytes to compile here when the Module itself could not be sent. */
export type LiveModule = { module?: WebAssembly.Module; bytes?: ArrayBuffer | Uint8Array; meta: FaustMeta };

/** The arm message: a one-channel program (engine/live.ts) and what it needs. */
export type LiveProgram = {
  /** The compiled program of `liveSong` (without `modules`); the instrument unit key is `instrument`. */
  program: Omit<Program, "modules">;
  modules: Record<string, LiveModule>;
  samples?: Program["samples"];
  /** The unit key notes go to: the channel's instrument (`channels[id].instrument` of the compile). */
  instrument: string;
  /** Knob slots of the shared parameter block that move this program's units: applied each quantum they change, and once at arm if they ever moved. */
  binds?: { slot: number; key: string; param: string }[];
  /** Parameter events to apply at the start (the tempo for tempo-synced modules, values newer than the compile). */
  events?: { key: string; param: string; value: number }[];
  /** The song's tempo map, for note repeat (the grid is the song's own). */
  tempo?: TempoMap;
  loop?: Song["loop"];
};

export type LiveAudition = LiveProgram & { note: number; velocity: number; ms: number };

type Slot = { core: EngineCore; frame: number; instrument: string; binds: { slot: number; key: string; param: string }[]; seen: Int32Array };

const FADE_MS = 5;
const AUDITION_TAIL_MS = 2500;

function toModules(m: Record<string, LiveModule>): Record<string, ModuleCode> {
  const out: Record<string, ModuleCode> = {};
  for (const [type, x] of Object.entries(m)) {
    const module = x.module ?? new WebAssembly.Module((x.bytes instanceof Uint8Array ? x.bytes : new Uint8Array(x.bytes!)) as BufferSource);
    out[type] = { module, meta: x.meta };
  }
  return out;
}

export type LivePlayerOptions = {
  /** A clock in milliseconds, for the guard (the worklet may have none: then only late quanta count). */
  now?: () => number;
  guard?: GuardOptions;
  /** Called when the guard disarms the live engine: for the port message to the page. */
  onDisarm?: (reason: string) => void;
};

/** The audio-thread side of the live path: put it after `playerQuantum` in the worklet's `process`. */
export class LivePlayer {
  private main?: Slot;
  private audition?: Slot & { offFrame: number; endFrame: number; note: number };
  private fade = 0; // frames of fade-out left after a disarm
  private fading?: Slot;
  private guard: LiveGuard;
  private entries: Entry[] = [];
  private scratch = [new Float32Array(128), new Float32Array(128)];
  private lastAbs = NaN;
  private tempo?: TempoMap;
  private repeatTicks = 0;
  private held = new Map<number, number>(); // pitch -> the velocity its repeats use
  /** Who applies the cables of controls and macros in the live engine (as `RenderAhead.setEngineControls`): the page (false, the default) or the engine. */
  private engineControls = false;

  constructor(private v: Views, readonly sampleRate: number, private o: LivePlayerOptions = {}) {
    this.guard = new LiveGuard(o.guard);
  }

  get armed(): boolean { return !!this.main && !this.fading; }
  /** The armed core, for tests and diagnostics. */
  get core(): EngineCore | undefined { return this.main?.core; }
  get auditioning(): boolean { return !!this.audition; }

  private build(p: LiveProgram): Slot {
    const core = new EngineCore({ ...p.program, modules: toModules(p.modules), samples: p.samples }, this.sampleRate);
    core.setEngineControls(this.engineControls);
    const slot: Slot = { core, frame: 0, instrument: p.instrument, binds: p.binds ?? [], seen: new Int32Array(this.v.paramSeq.length) };
    // Knobs that moved before arming hold their value; the others follow the song's value the program was compiled with.
    for (const b of slot.binds) {
      const seq = Atomics.load(this.v.paramSeq, b.slot);
      slot.seen[b.slot] = seq;
      if (seq !== 0) core.push([{ frame: 0, key: b.key, param: b.param, value: this.v.params[b.slot]!, rampFrames: 0 }]);
    }
    if (p.tempo) core.setSeqTempo(p.tempo, p.loop);
    if (p.events?.length) core.push(p.events.map((e) => ({ frame: 0, key: e.key, param: e.param, value: e.value, rampFrames: 0 })));
    return slot;
  }

  /** Arm: build the one-channel engine (a moment of work on the audio thread, once). Replaces an armed one. */
  arm(p: LiveProgram): void {
    this.fading = undefined; this.fade = 0;
    this.main = this.build(p);
    if (p.tempo) this.tempo = p.tempo;
    this.held.clear();
    this.guard.reset();
    this.lastAbs = NaN;
    Atomics.store(this.v.flags, FLAG.LIVE_STATE, 1);
  }

  /** Disarm: the sound fades out over 5 ms, then the engine is freed. */
  disarm(): void {
    if (!this.main || this.fading) return;
    this.fading = this.main;
    this.fade = Math.max(1, Math.round((FADE_MS / 1000) * this.sampleRate));
    Atomics.store(this.v.flags, FLAG.LIVE_STATE, 0);
  }

  /** Hand the control and macro cables to the live engine (true) or leave them to the page (false); kept for the engines armed later. */
  setEngineControls(on: boolean): void {
    this.engineControls = on;
    this.main?.core.setEngineControls(on);
  }

  /** The song's tempo map (note repeat follows it). */
  setTempo(t: TempoMap, loop?: Song["loop"]): void { this.tempo = t; this.main?.core.setSeqTempo(t, loop); }

  /** New values for the running program (a song edit that is only values): applied at the next quantum. */
  values(changes: { key: string; param: string; value: number }[], sequencers?: PsyfxSeqPlan[]): void {
    const s = this.main;
    if (s && sequencers) s.core.updateSequencers(sequencers);
    if (s && changes.length) s.core.push(changes.map((e) => ({ frame: s.frame, key: e.key, param: e.param, value: e.value })));
  }

  /** A knob slot that belongs to the armed channel, bound after arming. */
  bind(b: { slot: number; key: string; param: string }): void {
    const s = this.main;
    if (!s || s.binds.some((x) => x.slot === b.slot)) return;
    s.binds.push(b);
    const seq = Atomics.load(this.v.paramSeq, b.slot);
    s.seen[b.slot] = seq;
    if (seq !== 0) s.core.push([{ frame: s.frame, key: b.key, param: b.param, value: this.v.params[b.slot]!, rampFrames: 0 }]);
  }

  /** Preview one note of a temporary instrument (a Sound being auditioned), without touching the armed channel. Replaces a running audition. */
  startAudition(p: LiveAudition): void {
    const slot = this.build(p), sr = this.sampleRate;
    const note = Math.max(0, Math.min(127, p.note | 0)), vel = Math.max(1, Math.min(127, Math.round(p.velocity)));
    slot.core.push([{ frame: 0, key: slot.instrument, midi: [0x90, note, vel] }]);
    const offFrame = Math.max(1, Math.round((p.ms / 1000) * sr));
    slot.core.push([{ frame: offFrame, key: slot.instrument, midi: [0x80, note, 0] }]);
    this.audition = { ...slot, offFrame, endFrame: offFrame + Math.round((AUDITION_TAIL_MS / 1000) * sr), note };
  }

  /** Handle a port message from the page (the worklet's `port.onmessage`). Unknown messages are ignored. */
  handle(msg: { type: string } & Record<string, unknown>): void {
    if (msg.type === "arm") this.arm(msg.live as LiveProgram);
    else if (msg.type === "disarm") this.disarm();
    else if (msg.type === "values") this.values(msg.changes as { key: string; param: string; value: number }[], msg.sequencers as PsyfxSeqPlan[] | undefined);
    else if (msg.type === "audition") this.startAudition(msg.audition as LiveAudition);
    else if (msg.type === "bind") this.bind(msg.bind as { slot: number; key: string; param: string });
    else if (msg.type === "tempo") this.setTempo(msg.tempo as TempoMap, msg.loop as Song["loop"] | undefined);
    else if (msg.type === "engineControls") this.setEngineControls(!!msg.on);
  }

  /** What the repeat needs to know of the queue: which notes are held, at what velocity, and the grid. */
  private track(e: Entry) {
    if (e.kind === LIVE_NOTE.ON) this.held.set(e.a & 127, e.c ? 127 : Math.max(1, Math.min(127, e.b)));
    else if (e.kind === LIVE_NOTE.OFF) this.held.delete(e.a & 127);
    else if (e.kind === LIVE_NOTE.ALL_OFF) this.held.clear();
    else if (e.kind === LIVE_NOTE.PRESSURE && this.held.has(e.a & 127)) this.held.set(e.a & 127, Math.max(1, Math.min(127, e.b)));
    else if (e.kind === LIVE_NOTE.REPEAT) this.repeatTicks = Math.max(0, e.c);
  }

  /**
   * Note repeat: for every grid line of the song that falls inside this quantum, re-trigger each held note, to the frame. While the player
   * plays, the quantum's span of song time comes from the ring (the audible frame, less this quantum) and the tempo map; while it does
   * not, the live engine runs on its own clock at the first tempo, so the grid still holds steady.
   */
  private schedule(s: Slot, n: number) {
    if (this.repeatTicks <= 0 || this.held.size === 0) return;
    const sr = this.sampleRate, tempo = this.tempo ?? [{ beat: 0, bpm: 120 }] as TempoMap;
    const playing = !!Atomics.load(this.v.flags, FLAG.PLAYING) && Atomics.load(this.v.flags, FLAG.STATE) === PLAYING_STATE;
    const start = playing ? audibleFrame(this.v) - n : s.frame; // frames of the span's first frame, on the clock that has the grid
    const bpm0 = bpmAt(tempo, 0);
    const beat = (frame: number) => (playing ? beatAt(tempo, frame / sr) : (frame / sr) * (bpm0 / 60));
    const frameOf = (b: number) => (playing ? Math.round(secondsAt(tempo, b) * sr) : Math.round((b * 60 * sr) / bpm0));
    const step = this.repeatTicks / 960, events: EngineEvent[] = [];
    for (const g of repeatGrid(beat(start), beat(start + n), this.repeatTicks)) {
      const at = s.frame + Math.max(0, Math.min(n - 1, frameOf(g) - start));
      const gate = Math.max(1, Math.round(REPEAT_GATE * step * 60 * sr / (playing ? bpmAt(tempo, g) : bpm0)));
      for (const [pitch, vel] of this.held) {
        events.push({ frame: at, key: s.instrument, midi: [0x90, pitch, vel] });
        events.push({ frame: at + gate, key: s.instrument, midi: [0x80, pitch, 0] });
      }
    }
    if (events.length) s.core.push(events);
  }

  private apply(s: Slot, e: Entry) {
    const events: EngineEvent[] = [];
    if (e.kind === LIVE_NOTE.ON) events.push({ frame: s.frame, key: s.instrument, midi: [0x90, e.a & 127, e.c ? 127 : Math.max(1, Math.min(127, e.b))], ...(e.c ? { accent: true } : {}) });
    else if (e.kind === LIVE_NOTE.OFF) events.push({ frame: s.frame, key: s.instrument, midi: [0x80, e.a & 127, 0] });
    else if (e.kind === LIVE_NOTE.ALL_OFF) events.push({ frame: s.frame, key: s.instrument, midi: [0xb0, 123, 0] });
    if (events.length) s.core.push(events);
  }

  private render(s: Slot, out: Float32Array[], n: number, gain: number, ramp?: { from: number; frames: number }) {
    const sc = this.scratch;
    if (sc[0]!.length < n) this.scratch = [new Float32Array(n), new Float32Array(n)];
    const [l, r] = this.scratch as [Float32Array, Float32Array];
    // The armed instrument follows the audible song position during playback;
    // stopped auditions run from their own frame zero at the song tempo.
    if (s === this.main && Atomics.load(this.v.flags, FLAG.STATE) === PLAYING_STATE) {
      s.core.setSeqClockOffset(audibleFrame(this.v) - s.frame);
    } else s.core.setSeqClockOffset(0);
    s.core.render(s.frame, n, [l, r]);
    s.frame += n;
    const L = out[0]!, R = out[1];
    for (let i = 0; i < n; i++) {
      const g = ramp ? gain * Math.max(0, (ramp.from - i) / ramp.frames) : gain;
      L[i]! += l[i]! * g;
      if (R) R[i]! += r[i]! * g;
    }
  }

  /**
   * One quantum: read the queue, apply knob moves, render the live engine and add it into `out` (which already holds the ring's
   * audio), scaled by the master gain `gain`. `absFrame` (the worklet's `currentFrame`) lets the guard see a late quantum.
   */
  process(out: Float32Array[], n: number, gain: number, absFrame?: number): void {
    const main = this.main, aud = this.audition;
    if (!main && !aud) return;
    const t0 = this.o.now?.();
    this.entries.length = 0;
    drain(this.v, this.entries);
    if (main && !this.fading) {
      for (const e of this.entries) if (e.target === 0) { this.track(e); this.apply(main, e); }
      this.schedule(main, n);
      for (const b of main.binds) {
        const seq = Atomics.load(this.v.paramSeq, b.slot);
        if (seq === main.seen[b.slot]) continue;
        main.seen[b.slot] = seq;
        main.core.push([{ frame: main.frame, key: b.key, param: b.param, value: this.v.params[b.slot]! }]);
      }
      this.render(main, out, n, gain);
      Atomics.add(this.v.flags, FLAG.LIVE_QUANTA, 1);
    } else if (main && this.fading) {
      this.render(main, out, n, gain, { from: this.fade, frames: Math.max(1, Math.round((FADE_MS / 1000) * this.sampleRate)) });
      this.fade -= n;
      if (this.fade <= 0) { this.fading = undefined; this.main = undefined; this.fade = 0; }
    }
    if (aud) {
      // The audition owns the queue's target-1 entries (a held audition note can be released early).
      for (const e of this.entries) if (e.target === 1) this.apply(aud, e);
      this.render(aud, out, n, gain);
      if (aud.frame >= aud.endFrame) this.audition = undefined;
    }
    if (main && !this.fading) {
      // One verdict per quantum: slow (the clock) or late (the gap since the last quantum).
      let over = false;
      if (t0 !== undefined) over = this.o.now!() - t0 > this.guard.budget * (n / this.sampleRate) * 1000;
      if (absFrame !== undefined) {
        if (!Number.isNaN(this.lastAbs) && absFrame - this.lastAbs > 1.5 * n) over = true;
        this.lastAbs = absFrame;
      }
      const trip = this.guard.step(over);
      if (over) Atomics.add(this.v.flags, FLAG.LIVE_OVERRUNS, 1);
      if (trip) {
        Atomics.add(this.v.flags, FLAG.LIVE_DISARMS, 1);
        this.disarm();
        this.o.onDisarm?.("The live engine kept missing its deadline, so it was switched off.");
      }
    }
  }
}

/**
 * The arm message for channel `channelId` of `song`, compiled on the page (it has the module descriptors): the one-channel program,
 * the modules it needs (`modules` holds the compiled code of every module type; only the types used are sent), the unit key notes go to,
 * the knob slots that belong to this channel (`binds` are the page's bindings of slot to unit key and parameter), and the tempo for the
 * modules that sync to it at playback beat `beat`. Undefined when the channel has no instrument. `compiled` is returned for the
 * page's diffing of later song edits (`valueChanges`, `structureKey`).
 */
export function buildLiveProgram(
  song: Song, channelId: string, infos: Map<string, ModuleInfo>, modules: Record<string, ModuleCode>,
  opts: { samples?: Program["samples"]; binds?: { slot: number; key: string; param: string }[]; beat?: number } = {},
): { live: LiveProgram; compiled: Compiled } | undefined {
  const one = liveSong(song, channelId);
  if (!one) return undefined;
  const compiled = compileSong(one, infos);
  const instrument = compiled.channels[channelId]?.instrument;
  if (!instrument) return undefined;
  const at = opts.beat ?? 0;
  // The Wavetable's bar-anchored LFOs (W4) also take the song beat and the meter's bar length and origin, as the render-ahead path writes them.
  const meterAt = [...song.meter].filter((p) => p.beat <= at).sort((x, y) => x.beat - y.beat).at(-1) ?? { beat: 0, numerator: 4, denominator: 4 };
  const tempo = compiled.program.units.flatMap((u) => ((u.kind === "effect" || u.kind === "instrument" || u.kind === "samplesynth" || u.kind === "wavetable") && TEMPO_SYNCED.has(u.type)
    ? [{ key: u.key, param: "bpm", value: bpmAt(song.tempo, at) }, ...(u.type === "wavetable" ? [{ key: u.key, param: "beat", value: at }, { key: u.key, param: "beats_per_bar", value: (meterAt.numerator * 4) / meterAt.denominator }, { key: u.key, param: "bar_origin", value: meterAt.beat }] : [])]
    : []));
  const mods: Record<string, LiveModule> = {};
  for (const t of compiled.types) if (modules[t]) mods[t] = { module: modules[t]!.module, meta: modules[t]!.meta };
  const program = compiled.program;
  return { compiled, live: { program, modules: mods, ...(opts.samples ? { samples: opts.samples } : {}), instrument, binds: (opts.binds ?? []).filter((b) => b.key.startsWith(`${channelId}/`) || b.key === NODE_KEY || b.key === HOLD_KEY), events: tempo, tempo: song.tempo, loop: song.loop } };
}
