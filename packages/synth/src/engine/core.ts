// The engine core: runs a compiled program of units (instruments, Faust effects, mixer strips,
// delays) with every Faust instance in ONE shared WASM memory (Chrome on arm64 allows only a
// handful of memories per page, LABS §18). Each module type is instantiated once; each voice or
// effect is a region of the memory, passed as the `dsp` pointer to the module's functions.
//
// Rules the tests hold it to:
// - The whole graph renders per event span, so a parameter change at frame 64 affects an effect
//   from frame 64, not from the next block (Astra F06).
// - Events apply in a stable order (frame, then arrival); a voice retrigger keeps its place and
//   carries the voice's generation, so it can't reopen a voice that was reassigned since.
// - The same events rendered in any chunk sizes give identical samples.
// No DOM, no globals: the same file runs in the AudioWorklet, render Workers, Node export and vitest.

import { BayRuntime, HOLD_KEY, NODE_KEY, type BayOut, type BayPlan, type BaySink } from "./bay.ts";
import { AudioPlayer, type AudioPlay } from "./audioplayer.ts";
import { Sampler, type SampleData } from "./sampler.ts";
import { WavetableSynth, type WavetableData } from "./wavetable.ts";
import { OracleUnit, type OracleUnitSpec, type OraclePlan, type OracleOperation, type OracleState } from "./oracle.ts";
import { SampleSynth } from "./samplesynth.ts";
import { VOICE, VOICE_LANES } from "./voice.ts";
import { seqFrame, seqWithParams, SEQ_RATES, type SeqValues, type PsyfxPattern, type PsyfxSeqClock, type PsyfxSeqPlan } from "./psyfxseq.ts";
import { guard, RingDelay } from "./ringdelay.ts";

export const BLOCK = 128;
const CH = 2;
const SLEEP_AFTER = 2048; // frames of silence after note-off before a voice sleeps
const SLEEP_LEVEL = 1e-5; // -100 dBFS
const SMOOTH_FRAMES = 240; // 5 ms at 48 kHz: default glide for JS gain/pan changes

export type FaustMeta = { size: number; inputs: number; outputs: number; ui: FaustUiItem[] };
type FaustUiItem = { items?: FaustUiItem[]; address?: string; index?: number };
export type ModuleCode = { module: WebAssembly.Module; meta: FaustMeta };

/** One step of the program. Buffers are stereo scratch buffers numbered 0..buffers-1. */
export type Unit =
  | { kind: "clear"; buf: number }
  | { kind: "instrument"; key: string; type: string; voices: number; out: number; seq?: { pattern: PsyfxPattern; seed: number } }
  /** A native sample player (the Drum Kit, sampler.ts): `pads` are the asset ids of the 8 pads (null = empty), looked up in `Program.samples`. */
  | { kind: "sampler"; key: string; type: string; out: number; pads: (string | null)[]; padOuts?: (number | null)[] }
  /** Native two-table instrument; factory pyramids are generated/cached in the Worker. */
  | { kind: "wavetable"; key: string; type: string; out: number; data: WavetableData }
  /** Oracle (C2): the generative clip grid. Live-only; its cells arrive by `updateOracle`, so `structureKey` stays stable. */
  | OracleUnitSpec
  /** A native chromatic sampler: one sample across the keyboard. */
  | { kind: "samplesynth"; key: string; type: string; out: number; sample: string | null; root: number; loop: boolean }
  /** The audio player of an audio channel (audioplayer.ts): plays the `audio` events of its key from `Program.samples`. `stretch: "rate"`: a pattern conformed to the song tempo plays faster or slower, pitch and all (time-stretch that keeps the pitch is later). */
  | { kind: "audio"; key: string; out: number; stretch: "rate" }
  /** A Faust effect: reads the listed buffers (stereo each: main, then sidechain key), writes `out` (and its further outputs, a stereo pair each, to `outs`). */
  | { kind: "effect"; key: string; type: string; in: number[]; out: number; outs?: number[] }
  /**
   * A mixer strip or send, and every summing point of a patch graph (an edge with its level): out += in × gain × duck ×
   * balance(pan), unless muted. `mono`: the input's two sides are averaged first (a stereo edge into a mono port).
   */
  | { kind: "strip"; key: string; in: number; out: number; gainDb?: number; pan?: number; mute?: boolean; mono?: boolean; canvasRouting?: boolean }
  /** Latency compensation: delays a buffer in place by a fixed number of samples. */
  | { kind: "delay"; key: string; buf: number; samples: number }
  /**
   * A feedback edge (graph.ts, ringdelay.ts): `ringread` overwrites `buf` with what `ringwrite` of the same `ring` stored
   * `samples` ago (at least a block), at `gain` capped below 1 and soft-clipped, so a loop stays bounded. The read runs
   * before the node that feeds it back, in the same block.
   */
  | { kind: "ringread"; key: string; ring: string; buf: number; samples: number; gain: number }
  | { kind: "ringwrite"; key: string; ring: string; buf: number };

export type Program = {
  modules: Record<string, ModuleCode>;
  buffers: number;
  units: Unit[];
  /** The buffer that holds the final mix. */
  output: number;
  /** This master strip's meters/stem/analysis read the protected final output, after its fader. */
  outputStrip?: string;
  /** Initial Faust parameter values by unit key. */
  params?: Record<string, Record<string, number>>;
  /** Decoded sample data by asset id, for the sampler units. Read only; shared by any number of engines. */
  samples?: Record<string, SampleData>;
  /** The patch-bay rows the engine applies itself (note, meter and song sources), from `compileSong`. */
  bay?: BayPlan;
  /** Psy FX uses the same playback clock live and offline. */
  seqClock?: PsyfxSeqClock;
  /** Oracle grids arrive through the value path; never included in structureKey. */
  oraclePlans?: Record<string, OraclePlan>;
};

/**
 * A timed event. `midi` for instruments; `param` for Faust or strip parameters (gainDb, pan, mute, duck).
 *
 * `slide` on a note-on is legato (a 303 slide): when a voice of the instrument is still held (its gate
 * is up), that voice takes the new pitch and velocity instead of a second voice starting. The gate has
 * no new edge, so the module does not restart its envelopes, and it glides the pitch over its own
 * slide time. Without a held voice the note starts normally, so a slide after a rest, or after a seek
 * into the gap, is an ordinary note. The previous note's note-off must not be sent (or is ignored: it
 * names a pitch no voice holds any more), see `songEvents`.
 */
export type EngineEvent = { frame: number; key: string; midi?: number[]; param?: string; value?: number; rampFrames?: number; slide?: boolean;
  /** Set on the events the patch bay makes itself: they are not a new base for the parameter they move. */
  bay?: boolean;
  /** Play an audio region on an `audio` unit (see `AudioPlay`). */
  audio?: AudioPlay;
  /** Oracle launch phase is requestedFrame even if this event reaches the render cursor late. */
  oracle?: { operation: OracleOperation; requestedFrame: number };
  /** On a note-on: the note is accented (velocity 127 is sent too); the patch bay's `accent` and `accent_build` sources read it. */
  accent?: boolean;
  /** For an instrument unit: its accent circuit is this value at this frame (the transport re-derives it from the notes before each window). */
  accentAnchor?: number };

type Queued = EngineEvent & { seq: number; retrigger?: { voice: number; gen: number } };

type VoiceWatch = { key: string; out: Float64Array; next: number; pattern?: PsyfxPattern; value?: SeqValues; enabled: boolean; seed: number };

type Voice = { percGroup?: number; note: number; accent: boolean; /** MIDI velocity (1..127) of the note the voice plays, for the patch bay's per-voice rows. */ vel: number; gate: boolean; on: number; gen: number; asleep: boolean; quiet: number };
/** `retrig` counts slides and wraps here (a module's slider range is 0 to RETRIG_WRAP - 1; f32 counts exactly far beyond it). */
const RETRIG_WRAP = 1000000;
export type AudioTap = (pcm: Float32Array, left: number, right: number, n: number, frame: number) => void;
// Only the prebuilt routing Blend can pause: its settled fade has no audio history.
type BlendState = { mix: number; gain: number; left: number; copy: boolean };
type FaustUnit = { blend?: BlendState; preTap?: AudioTap; postTap?: AudioTap; kind: "instrument" | "effect"; key: string; type: string; dsps: number[]; idx: Record<string, number>; meta: FaustMeta; voices: Voice[]; unit: Unit; ins: number; outs: number };
type Ramp = { value: number; target: number; step: number; left: number };
type StripState = { unit: Extract<Unit, { kind: "strip" }>; gain: Ramp; pan: Ramp; mute: Ramp; duck: Ramp; peakL: number; peakR: number; /** Peak of the current block, for the patch bay. */ blk: number; /** Where a stem tap collects this block's output of the strip (`tapStrips`). */ tap?: { l: Float32Array; r: Float32Array }; /** Raw post-strip PCM for the on-demand audio-tap path. */ audioTap?: AudioTap; audio?: Float32Array };
type SamplerState = { unit: Extract<Unit, { kind: "sampler" }>; sampler: Sampler };
type SynthState = { unit: Extract<Unit, { kind: "samplesynth" | "wavetable" }>; synth: SampleSynth | WavetableSynth };
type OracleStateUnit = { unit: OracleUnitSpec; oracle: OracleUnit };
type AudioState = { unit: Extract<Unit, { kind: "audio" }>; player: AudioPlayer };
type DelayState = { unit: Extract<Unit, { kind: "delay" }>; ring: Float32Array[]; at: number };
type RingStep = { rd: Extract<Unit, { kind: "ringread" }> | undefined; wr: Extract<Unit, { kind: "ringwrite" }> | undefined; delay: RingDelay };

const f = Math;
/** The math functions a Faust wasm module imports from JavaScript (`env._powf` and so on). */
export const FAUST_MATH = {
  _abs: f.abs, _acosf: f.acos, _asinf: f.asin, _atanf: f.atan, _atan2f: f.atan2, _ceilf: f.ceil, _cosf: f.cos,
  _expf: f.exp, _floorf: f.floor, _fmodf: (x: number, y: number) => x % y, _logf: f.log, _log10f: f.log10, _max_f: f.max,
  _min_f: f.min, _remainderf: (x: number, y: number) => x - f.round(x / y) * y, _powf: f.pow, _roundf: f.round, _sinf: f.sin,
  _sqrtf: f.sqrt, _tanf: f.tan, _acoshf: f.acosh, _asinhf: f.asinh, _atanhf: f.atanh, _coshf: f.cosh,
  _sinhf: f.sinh, _tanhf: f.tanh, _isnanf: Number.isNaN, _isinff: (x: number) => !isFinite(x),
  _copysignf: (x: number, y: number) => (f.sign(x) === f.sign(y) ? x : -x),
};

type FaustExports = {
  init(dsp: number, sr: number): void;
  instanceClear(dsp: number): void;
  compute(dsp: number, n: number, ins: number, outs: number): void;
  setParamValue(dsp: number, index: number, value: number): void;
  getParamValue(dsp: number, index: number): number;
};

function paramIndex(meta: FaustMeta): Record<string, number> {
  const map: Record<string, number> = {};
  const walk = (items: FaustUiItem[]) => items.forEach((it) => (it.items ? walk(it.items) : it.address && it.index !== undefined && (map[it.address.replace(/^\/[^/]+\//, "")] = it.index)));
  walk(meta.ui);
  return map;
}

const ramp = (value: number): Ramp => ({ value, target: value, step: 0, left: 0 });
const dbToGain = (db: number) => (db <= -96 ? 0 : 10 ** (db / 20));

export class EngineCore {
  readonly sampleRate: number;
  readonly memory: WebAssembly.Memory;
  readonly stats = { blocks: 0, events: 0, activeVoices: 0, maxActiveVoices: 0, memoryKB: 0, dspInstances: 0, canvasCopies: 0, canvasComputes: 0, canvasMuted: 0 };
  private f32: Float32Array;
  private canvasRouting: boolean;
  private silent: Uint8Array;
  /** Span-local peaks of canonical (positive-zero) unity routing buffers. */
  private routingPeaks: Float64Array;
  private i32: Int32Array;
  private fx: Record<string, FaustExports> = {};
  private faust = new Map<string, FaustUnit>();
  private strips = new Map<string, StripState>();
  /** The last value an event (or the patch bay) set on a strip parameter, by `key\0param`, for `appliedValue`. */
  private stripApplied = new Map<string, number>();
  private delays = new Map<string, DelayState>();
  private samplers = new Map<string, SamplerState>();
  private synths = new Map<string, SynthState>();
  private audios = new Map<string, AudioState>();
  private oracles = new Map<string, OracleStateUnit>();
  /** The engine frame of the first frame of the block being rendered (audio regions are positioned by absolute frame). */
  private blockStart = 0;
  private order: (FaustUnit | StripState | DelayState | SamplerState | SynthState | AudioState | OracleStateUnit | RingStep | { clear: number })[] = [];
  private bufBase: number;
  private tBase: number; // voice scratch buffer
  private zBase: number; // silence
  private queue: Queued[] = [];
  private head = 0;
  private seq = 0;
  private output: number;
  private outputStrip: string | undefined;
  /** The patch bay's runtime, when the song has rows the engine owns. */
  private bay?: BayRuntime;
  private bayStarted = false;
  private seqClock?: PsyfxSeqClock;
  private clockOffset = 0;
  private sequencers: FaustUnit[] = [];
  private voiceWatches = new Map<string, VoiceWatch>();
  private voiceRows: VoiceWatch[] = [];
  private voiceSink?: (key: string, row: Float64Array, frame: number) => void;
  /** Allocate once at subscription; capture/copy is absent when the last reader closes. */
  tapVoices(keys: readonly string[], sink?: (key: string, row: Float64Array, frame: number) => void) {
    for (const key of this.voiceWatches.keys()) if (!keys.includes(key)) {
      const synth = this.synths.get(key)?.synth;
      if (synth instanceof WavetableSynth) synth.watchVoice(false);
      this.voiceWatches.delete(key);
    }
    for (const key of keys) if (!this.voiceWatches.has(key)) {
      this.voiceWatches.set(key, { key, out: new Float64Array(VOICE.COLS), next: -Infinity, enabled: false, seed: 0 });
      const synth = this.synths.get(key)?.synth;
      if (synth instanceof WavetableSynth) synth.watchVoice(true);
    }
    this.voiceRows = [...this.voiceWatches.values()];
    this.voiceSink = sink;
  }
  private publishVoices(frame: number) {
    for (let index = 0; index < this.voiceRows.length; index++) {
      const watch = this.voiceRows[index]!, key = watch.key;
      if (frame < watch.next) continue;
      watch.next = frame + Math.ceil(this.sampleRate / VOICE.HZ);
      const out = watch.out, synth = this.synths.get(key)?.synth;
      out[VOICE.KIND] = 0; out[VOICE.FRAME] = frame + this.clockOffset;
      if (synth instanceof WavetableSynth) synth.copyVoice(out);
      else if (watch.pattern) {
        const p = watch.pattern, v = watch.value, u = this.faust.get(key)!;
        let first: Voice | undefined;
        for (const voice of u.voices) if (!voice.asleep) { first = voice; break; }
        out[VOICE.KIND] = 2; out[VOICE.ACTIVE] = first ? 1 : 0; out[VOICE.NOTE] = first?.note ?? -1;
        out[VOICE.ON] = watch.enabled ? 1 : 0;
        out[VOICE.STEPS] = Math.round(Math.max(16, Math.min(64, this.readParam(key, "seq_steps") ?? p.steps)));
        out[VOICE.RATE] = Math.round(Math.max(0, Math.min(4, this.readParam(key, "seq_rate") ?? SEQ_RATES.indexOf(p.rate))));
        out[VOICE.SWING] = Math.max(0, Math.min(0.75, this.readParam(key, "seq_swing") ?? p.swing));
        out[VOICE.SEED] = watch.seed;
        out[VOICE.STEP] = v?.step ?? -1; out[VOICE.PITCH] = v?.pitch ?? 0; out[VOICE.FILTER] = v?.filter ?? 0;
        out[VOICE.GATE] = v?.gate ?? 0; out[VOICE.FX] = v?.fx ?? 0; out[VOICE.PROB] = v?.prob ?? 1; out[VOICE.PASSED] = v?.passed ? 1 : 0;
        for (let lane = 0; lane < VOICE_LANES.length; lane++) for (let i = 0; i < 64; i++)
          out[VOICE.DATA + lane * 64 + i] = p.lanes[VOICE_LANES[lane]!][i] ?? (lane === 4 ? 1 : 0);
      }
      this.voiceSink?.(key, out, frame);
    }
  }
  private seqPlans = new Map<string, Omit<PsyfxSeqPlan, "key">>();
  private baySink: BaySink = { stripPeak: (key) => this.strips.get(key)?.blk ?? 0, readParam: (key, name) => this.readParam(key, name) };

  constructor(program: Program, sampleRate: number, options: { canvasFastPath?: boolean; offline?: boolean } = {}) {
    this.sampleRate = sampleRate;
    this.canvasRouting = options.canvasFastPath !== false && program.units.some((u) => u.kind === "effect" && u.type === "canvas-blend" || u.kind === "strip" && u.canvasRouting);
    this.silent = new Uint8Array(program.buffers);
    this.routingPeaks = new Float64Array(program.buffers * 3);
    this.seqClock = program.seqClock;
    this.output = program.output;
    this.outputStrip = program.outputStrip;
    const align = (n: number) => (n + 15) & ~15;
    let off = 16;
    const faustUnits = program.units.filter((u): u is Extract<Unit, { kind: "instrument" | "effect" }> => u.kind === "instrument" || u.kind === "effect");
    const layout = faustUnits.map((u) => {
      const code = program.modules[u.type];
      if (!code) throw new Error(`No module code for ${u.type}.`);
      const n = u.kind === "instrument" ? Math.max(1, u.voices) : 1;
      const dsps: number[] = [];
      for (let v = 0; v < n; v++) { dsps.push(off); off += align(code.meta.size); }
      // A pointer array per unit: up to 8 input and 8 output channel pointers.
      const ptr = off; off += 16 * 4;
      return { u, code, dsps, ptr };
    });
    this.bufBase = off; off += program.buffers * CH * BLOCK * 4;
    this.tBase = off; off += CH * BLOCK * 4;
    this.zBase = off; off += 8 * BLOCK * 4;
    this.memory = new WebAssembly.Memory({ initial: Math.ceil(off / 65536) + 1 });
    this.stats.memoryKB = Math.round(off / 1024);
    const env = { memory: this.memory, memoryBase: 0, tableBase: 0, ...FAUST_MATH };
    for (const type of new Set(faustUnits.map((u) => u.type))) {
      this.fx[type] = new WebAssembly.Instance(program.modules[type]!.module, { env }).exports as unknown as FaustExports;
    }
    this.f32 = new Float32Array(this.memory.buffer);
    this.i32 = new Int32Array(this.memory.buffer);
    for (const { u, code, dsps, ptr } of layout) {
      const fu: FaustUnit = {
        ...(options.canvasFastPath !== false && u.type === "canvas-blend" ? { blend: { mix: 1, gain: 0, left: Math.floor(0.005 * sampleRate) + 2, copy: false } } : {}),
        kind: u.kind, key: u.key, type: u.type, dsps, idx: paramIndex(code.meta), meta: code.meta, unit: u,
        voices: dsps.map(() => ({ note: -1, accent: false, vel: 0, gate: false, on: 0, gen: 0, asleep: true, quiet: 0 })),
        ins: ptr, outs: ptr + 8 * 4,
      };
      for (const dsp of dsps) this.fx[u.type]!.init(dsp, sampleRate);
      for (const [p, v] of Object.entries(program.params?.[u.key] ?? {})) this.setFaustParam(fu, p, v);
      if (u.kind === "effect") fu.voices[0]!.asleep = false;
      this.faust.set(u.key, fu);
      if (u.kind === "instrument" && u.seq) { this.sequencers.push(fu); this.seqPlans.set(u.key, u.seq); }
      this.stats.dspInstances += dsps.length;
    }
    const rings = new Map<string, RingDelay>();
    for (const u of program.units) {
      if (u.kind === "strip") {
        const s: StripState = { unit: options.canvasFastPath === false ? { ...u, canvasRouting: false } : u, gain: ramp(dbToGain(u.gainDb ?? 0)), pan: ramp(u.pan ?? 0), mute: ramp(u.mute ? 0 : 1), duck: ramp(1), peakL: 0, peakR: 0, blk: 0 };
        this.strips.set(u.key, s);
        this.order.push(s);
      } else if (u.kind === "delay") {
        const d: DelayState = { unit: u, ring: [new Float32Array(Math.max(1, u.samples)), new Float32Array(Math.max(1, u.samples))], at: 0 };
        this.delays.set(u.key, d);
        this.order.push(d);
      } else if (u.kind === "sampler") {
        const st: SamplerState = { unit: u, sampler: new Sampler(Array.from({ length: 8 }, (_, i) => (u.pads[i] ? program.samples?.[u.pads[i]!] : undefined)), sampleRate, program.params?.[u.key]) };
        this.samplers.set(u.key, st);
        this.order.push(st);
      } else if (u.kind === "wavetable") {
        const st: SynthState = { unit: u, synth: new WavetableSynth(sampleRate, u.data, program.params?.[u.key], program.samples) };
        this.synths.set(u.key, st);
        this.order.push(st);
      } else if (u.kind === "samplesynth") {
        const st: SynthState = { unit: u, synth: new SampleSynth(u.sample ? program.samples?.[u.sample] : undefined, sampleRate, u.root, u.loop, program.params?.[u.key]) };
        this.synths.set(u.key, st);
        this.order.push(st);
      } else if (u.kind === "oracle") {
        const oracle = new OracleUnit(u, program.samples, sampleRate, options.offline);
        const plan = program.oraclePlans?.[u.key];
        if (plan) oracle.update(plan);
        for (const [name, value] of Object.entries(program.params?.[u.key] ?? {})) oracle.setParam(name, value);
        const st = { unit: u, oracle };
        this.oracles.set(u.key, st);
        this.order.push(st);
      } else if (u.kind === "audio") {
        const st: AudioState = { unit: u, player: new AudioPlayer(program.samples, sampleRate, { offline: options.offline }) };
        this.audios.set(u.key, st);
        this.order.push(st);
      } else if (u.kind === "ringread" || u.kind === "ringwrite") {
        let delay = rings.get(u.ring);
        if (!delay) {
          const rd = program.units.find((x): x is Extract<Unit, { kind: "ringread" }> => x.kind === "ringread" && x.ring === u.ring);
          if (!rd) throw new Error(`Feedback ring ${u.ring} is written but never read.`);
          delay = new RingDelay(rd.samples, CH);
          rings.set(u.ring, delay);
        }
        this.order.push(u.kind === "ringread" ? { rd: u, wr: undefined, delay } : { rd: undefined, wr: u, delay });
      } else if (u.kind === "clear") this.order.push({ clear: u.buf });
      else this.order.push(this.faust.get(u.key)!);
    }
    if (program.bay && (program.bay.rows.length > 0 || (program.bay.modulators?.length ?? 0) > 0 || (program.bay.shapes?.length ?? 0) > 0)) this.bay = new BayRuntime(program.bay, sampleRate);
  }

  /** Live tape substitutions of stretched audio (the stretch guard, LABS §119): current ones only. */
  get stretchFallbacks() { return [...this.audios.values()].flatMap((a) => a.player.stretchFallbacks).concat([...this.oracles.values()].flatMap((a) => a.oracle.player.stretchFallbacks)); }

  /** Release native audio voices before discarding an engine. */
  releaseAudio(): void { for (const a of this.audios.values()) a.player.panic(); for (const a of this.oracles.values()) a.oracle.panic(); }

  /** Patch-bay counters (evaluations, ticks) for tests and diagnostics; undefined without rows. */
  get bayStats() { return this.bay?.stats; }

  /** A new plan with the same structure (converters, `on`, sections...): taken at the next block edge, no rebuild. */
  updateBay(plan: BayPlan | undefined) {
    if (plan && this.bay) this.bay.update(plan);
  }

  /**
   * Hand the cables whose source is a control or a macro to the engine (true, the default) or to the page (false): see `BayRuntime.ownNodes`.
   * The live render sets it false until the page has switched to `setControl`, so nothing is applied twice.
   */
  setEngineControls(own: boolean) {
    this.bay?.setOwnNodes(own);
  }

  /**
   * READ-BACK: the value the engine last applied to parameter `param` of unit `key`, as the listener's engine has it now (the last block
   * edge or event). A Faust parameter: what its module holds (voice 0 of an instrument; a parameter with per-voice cables holds the
   * first voice's), in the module's units. A strip (`${channel}/strip`, a send): `gainDb`, `pan` or `mute` (1 = muted), in dB, -1..1, 0/1.
   * A control or macro node: key `@node`, param `control:<id>[/y]` or `macro:<channel>/<id>`, in unit space (0..1; undefined before the
   * first block). undefined when the unit or the parameter is not in the program.
   */
  appliedValue(key: string, param: string): number | undefined {
    if (key === NODE_KEY) return this.bay?.nodeValue(param);
    const mod = this.bay?.modulatorRead(key, param);
    if (mod !== undefined) return mod;
    const strip = this.strips.get(key);
    if (strip) {
      const set = this.stripApplied.get(`${key}\0${param}`);
      if (set !== undefined) return set;
      return param === "gainDb" ? strip.unit.gainDb ?? 0 : param === "pan" ? strip.unit.pan ?? 0 : param === "mute" ? (strip.unit.mute ? 1 : 0) : undefined;
    }
    const native = this.synths.get(key)?.synth;
    if (native instanceof WavetableSynth) return native.appliedParam(param);
    return this.readParam(key, param);
  }

  /** Engine frame + `offset` = the playback frame, for the song sources (export starts at a beat, with latency). */
  setBayClock(offsetFrames: number) {
    this.clockOffset = offsetFrames;
    if (this.bay) this.bay.offsetFrames = offsetFrames;
  }

  /** Lane/seed edits keep the held voices and their sweep history. */
  updateSequencers(plans: readonly PsyfxSeqPlan[]) {
    for (const plan of plans) if (this.seqPlans.has(plan.key)) this.seqPlans.set(plan.key, plan);
  }

  /** Replace a grid without replacing its player or touching sounding phases. */
  updateOracle(key: string, plan?: OraclePlan) { this.oracles.get(key)?.oracle.update(plan); }

  observeOracle(sink?: (state: OracleState) => void) { for (const a of this.oracles.values()) a.oracle.observe(sink); }

  /** Live monitoring follows the audible playhead and current tempo. */
  setSeqClockOffset(offsetFrames: number) { this.clockOffset = offsetFrames; }

  setSeqTempo(tempo: PsyfxSeqClock["tempo"], loop?: PsyfxSeqClock["loop"]) {
    if (this.seqClock) this.seqClock = { ...this.seqClock, tempo, ...(loop ? { loop } : {}) };
  }

  /**
   * Read a module's parameter or meter (a Faust bargraph such as the limiter's and compressor's
   * `reduction`) from the instance of unit `key`; `voice` picks the instrument voice. The value is the one
   * the module left at the end of the last rendered block. undefined when the unit or the name is unknown.
   */
  readParam(key: string, name: string, voice = 0): number | undefined {
    const oracle = this.oracles.get(key)?.oracle;
    if (oracle) return oracle.param(name);
    const native = this.synths.get(key)?.synth;
    if (native instanceof WavetableSynth) return native.param(name);
    const u = this.faust.get(key);
    // A modulator (LFO, envelope follower, random) of the patch bay has one meter, `value` (0..1), as of the last block edge; so has a
    // painted shape's layer axis, under the key `shape:<shape id>/<layer id>/<axis>` (undefined on a note clock before its first note).
    if (!u) return name === "value" ? this.bay?.modulatorValue(key) : this.bay?.modulatorRead(key, name);
    const i = u.idx[name], dsp = u.dsps[voice];
    return i === undefined || dsp === undefined ? undefined : this.fx[u.type]!.getParamValue(dsp, i);
  }

  private taps?: Map<string, StripState>;
  private tapCb?: (key: string, l: Float32Array, r: Float32Array, frame: number) => void;

  /**
   * STEMS: after every block, call `cb(key, left, right, frame)` with the output of each listed strip as it was added to its bus (post-fader, post-pan,
   * post-mute, post-duck of that strip; the strip's own inserts are before it, sends and the master chain are not in it). `frame` is the engine frame of
   * the block's first sample; the arrays are only valid during the call. Unknown keys are ignored.
   */
  tapStrips(keys: readonly string[], cb: (key: string, l: Float32Array, r: Float32Array, frame: number) => void) {
    this.taps = new Map();
    for (const key of keys) {
      const s = this.strips.get(key);
      if (!s) continue;
      s.tap = { l: new Float32Array(BLOCK), r: new Float32Array(BLOCK) };
      this.taps.set(key, s);
    }
    this.tapCb = cb;
  }

  private unitTaps?: { key: string; buf: number }[];
  private unitTapCb?: (key: string, l: Float32Array, r: Float32Array, frame: number) => void;

  /**
   * ANALYSIS (T22): after every block, call `cb(key, left, right, frame)` with the output buffer of each listed unit: an effect, an instrument,
   * a sampler, a sample synth or an audio player (its own output, before what follows it), or a strip (what it added to its bus, as `tapStrips`).
   * The arrays are views into the engine's memory, valid only during the call. Unknown keys are ignored; a later call replaces the list.
   */
  tapUnits(keys: readonly string[], cb: (key: string, l: Float32Array, r: Float32Array, frame: number) => void) {
    const out: { key: string; buf: number }[] = [];
    for (const key of keys) {
      const s = this.strips.get(key);
      if (s) { if (!s.tap) s.tap = { l: new Float32Array(BLOCK), r: new Float32Array(BLOCK) }; out.push({ key, buf: -1 }); continue; }
      const u = this.faust.get(key)?.unit ?? this.samplers.get(key)?.unit ?? this.synths.get(key)?.unit ?? this.audios.get(key)?.unit ?? this.oracles.get(key)?.unit;
      if (u && "out" in u) out.push({ key, buf: u.out });
    }
    this.unitTaps = out;
    this.unitTapCb = cb;
  }

  /** Insert main input/output, or a strip's post-fader/post-pan/post-mute/post-duck output, captured before scratch buffers can be reused. */
  tapAudio(key: string, side: "pre" | "post", cb?: AudioTap): boolean {
    const strip = this.strips.get(key);
    if (strip) {
      // A strip has one meaningful face: the signal it contributes to its bus.
      if (side !== "post") return false;
      strip.audioTap = cb;
      if (cb && !strip.audio) strip.audio = new Float32Array(BLOCK * 2);
      return true;
    }
    const unit = this.faust.get(key);
    if (!unit || unit.kind !== "effect") return false;
    if (side === "pre") unit.preTap = cb;
    else unit.postTap = cb;
    return true;
  }

  /** Queue events. Order is stable: by frame, then by arrival. */
  push(events: EngineEvent[]) {
    if (this.head > 0) { this.queue = this.queue.slice(this.head); this.head = 0; }
    for (const e of events) this.insert({ ...e, seq: this.seq++ });
  }

  /**
   * The song's audio placements changed while playing (an audio block moved, resized, muted or deleted), no rebuild. `events` are the
   * `audio` events of the NEW song from the render cursor `frame` on (`audioEvents`): those that already cover `frame` reconcile the
   * sounding voices (the old ones fade out over 5 ms, a new one starts mid-way); the later ones replace the audio events the old song
   * queued. Notes and parameters in the queue are untouched.
   */
  replaceAudio(events: EngineEvent[], frame: number) {
    if (this.audios.size === 0) return;
    this.queue = this.queue.slice(this.head).filter((q) => !(q.audio && this.audios.has(q.key)));
    this.head = 0;
    const future: EngineEvent[] = [];
    for (const [key, st] of this.audios) {
      const mine = events.filter((e) => e.key === key && e.audio);
      st.player.reconcile(mine.filter((e) => e.audio!.startFrame <= frame && e.audio!.endFrame > frame).map((e) => e.audio!), frame);
      for (const e of mine) if (e.audio!.startFrame > frame) future.push(e);
    }
    this.push(future);
  }

  /** Events still waiting, in the order they will apply (for tests and diagnostics). */
  pending(): { frame: number; key: string; retrigger: boolean }[] {
    return this.queue.slice(this.head).map((q) => ({ frame: q.frame, key: q.key, retrigger: !!q.retrigger }));
  }

  private insert(q: Queued) {
    // Binary search for the first entry that sorts after q (frame, then seq).
    let lo = this.head, hi = this.queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1, m = this.queue[mid]!;
      if (m.frame < q.frame || (m.frame === q.frame && m.seq <= q.seq)) lo = mid + 1;
      else hi = mid;
    }
    this.queue.splice(lo, 0, q);
  }

  private setFaustParam(u: FaustUnit, name: string, value: number) {
    const i = u.idx[name];
    if (i === undefined) return;
    for (const dsp of u.dsps) this.fx[u.type]!.setParamValue(dsp, i, value);
    if (u.blend && (name === "mix" || name === "out_gain")) {
      // Match the f32 slider actually held by Faust, including repeated bay writes.
      const v = this.fx[u.type]!.getParamValue(u.dsps[0]!, i), b = u.blend;
      if (name === "mix" && v !== b.mix) { b.mix = v; b.left = Math.floor(0.005 * this.sampleRate) + 2; b.copy = false; }
      if (name === "out_gain" && v !== b.gain) { b.gain = v; b.copy = false; }
    }
  }

  /** A parameter the patch bay sets (at `frame`): not a new base for it. */
  private applyBay(o: BayOut, frame: number) {
    this.apply({ frame, key: o.key, param: o.param, value: o.value, ...(o.ramp === undefined ? {} : { rampFrames: o.ramp }), bay: true, seq: 0 }, frame);
  }

  private apply(ev: Queued, frame: number) {
    this.stats.events++;
    if (ev.accentAnchor !== undefined) { this.bay?.anchorAccent(ev.key, ev.accentAnchor, frame); return; }
    // A control or macro moved from outside (the live transport, a recorded ride, a test): a node of the patch bay, not a unit.
    if (ev.key === NODE_KEY && ev.param !== undefined && ev.value !== undefined) { this.bay?.setNode(ev.param, ev.value); return; }
    if (ev.key === HOLD_KEY && ev.param !== undefined && ev.value !== undefined) { this.bay?.holdNode(ev.param, ev.value > 0); return; }
    // A parameter of a modulator node belongs to the bay's runtime.
    if (this.bay && ev.param !== undefined && ev.value !== undefined && this.bay.modulatorParam(ev.key, ev.param, ev.value, ev.bay)) return;
    // A parameter the bay cables is a new BASE: what is applied is the modulated value.
    if (this.bay && ev.param !== undefined && ev.value !== undefined && !ev.bay) {
      const m = this.bay.base(ev.key, ev.param, ev.value);
      if (m !== undefined) ev = { ...ev, value: m };
    }
    const strip = this.strips.get(ev.key);
    if (strip && ev.param) {
      const r = ev.param === "gainDb" ? strip.gain : ev.param === "pan" ? strip.pan : ev.param === "mute" ? strip.mute : ev.param === "duck" ? strip.duck : null;
      if (!r || ev.value === undefined) return;
      const target = ev.param === "gainDb" ? dbToGain(ev.value) : ev.param === "mute" ? (ev.value ? 0 : 1) : ev.value;
      this.stripApplied.set(`${ev.key}\0${ev.param}`, ev.value);
      const frames = ev.rampFrames ?? (ev.param === "duck" ? 0 : SMOOTH_FRAMES);
      if (frames <= 0) Object.assign(r, { value: target, target, step: 0, left: 0 });
      else Object.assign(r, { target, step: (target - r.value) / frames, left: frames });
      // A fader moved by an ordinary event: the sends that follow it (post-fader) are set again with its new base.
      if (this.bay && !ev.bay && ev.param === "gainDb") for (const o of this.bay.dependents(ev.key, ev.param)) this.applyBay(o, frame);
      return;
    }
    const oracle = this.oracles.get(ev.key)?.oracle;
    if (oracle) {
      if (ev.oracle) oracle.operation(ev.oracle.operation, ev.oracle.requestedFrame, frame);
      else if (ev.param !== undefined && ev.value !== undefined) oracle.setParam(ev.param, ev.value);
      else if (ev.midi) oracle.midi(ev.midi, frame);
      return;
    }
    const au = this.audios.get(ev.key);
    if (au) {
      if (ev.audio) au.player.play(ev.audio, frame);
      else if (ev.midi && (ev.midi[0]! & 0xf0) === 0xb0 && (ev.midi[1] === 120 || ev.midi[1] === 123)) au.player.panic();
      return;
    }
    const sm = this.samplers.get(ev.key);
    if (sm) {
      if (ev.param) return ev.value === undefined ? undefined : sm.sampler.setParam(ev.param, ev.value);
      if (!ev.midi) return;
      const [st = 0, a = 0, b = 0] = ev.midi, type = st & 0xf0;
      if (type === 0x90 && b > 0) { sm.sampler.noteOn(a, b, !!ev.accent); this.bayNote(ev.key, a, b, frame, undefined, undefined, false, !!ev.accent); }
      else if (type === 0xb0 && (a === 120 || a === 123)) sm.sampler.panic(a === 120);
      return; // note-offs: a drum hit plays to its end
    }
    const sy = this.synths.get(ev.key);
    if (sy) {
      if (ev.param) return ev.value === undefined ? undefined : sy.synth.setParam(ev.param, ev.value);
      if (!ev.midi) return;
      const [st = 0, a = 0, b = 0] = ev.midi, type = st & 0xf0;
      if (type === 0x90 && b > 0) { sy.synth.noteOn(a, b, !!ev.slide); this.bayNote(ev.key, a, b, frame, undefined, undefined, !!ev.slide, !!ev.accent); }
      else if (type === 0x80 || type === 0x90) sy.synth.noteOff(a);
      else if (type === 0xb0 && (a === 120 || a === 123)) sy.synth.panic(a === 120);
      else if (type === 0xb0 && a === 1 && sy.synth instanceof WavetableSynth) sy.synth.setParam("mod_wheel", b / 127);
      return;
    }
    const u = this.faust.get(ev.key);
    if (!u) return;
    if (ev.param) {
      if (ev.value === undefined) return;
      this.setFaustParam(u, ev.param, ev.value);
      // A knob or a song edit on a parameter that has per-voice rows: the awake voices keep their own offsets.
      if (this.bay && !ev.bay) { const vt = this.bay.voiceTargets.find((x) => x.key === u.key && x.param === ev.param); if (vt) this.setVoiceTarget(vt, frame); }
      return;
    }
    const x = this.fx[u.type]!;
    if (ev.retrigger) {
      const s = u.voices[ev.retrigger.voice]!;
      if (s.gen === ev.retrigger.gen && s.gate) x.setParamValue(u.dsps[ev.retrigger.voice]!, u.idx.gate!, 1);
      return;
    }
    if (!ev.midi || u.kind !== "instrument") return;
    const [st = 0, a = 0, b = 0] = ev.midi;
    const type = st & 0xf0;
    if (type === 0x90 && b > 0) return ev.slide && this.slideTo(u, a, b, frame, !!ev.accent) ? undefined : this.noteOn(u, a, b, frame, ev.seq, !!ev.accent);
    if (type === 0x80 || type === 0x90) return this.noteOff(u, a, frame);
    if (type === 0xb0 && (a === 120 || a === 123)) return this.panic(u, a === 120);
    // Pitch bend, aftertouch, other controllers: not used by the current modules.
  }

  /**
   * The patch bay's note sources: the new note's velocity and pitch go into the targets they cable. A parameter of the
   * unit itself goes to the voice that takes the note (`dsp`'s instance); anything else at the note's frame.
   */
  private bayNote(key: string, note: number, vel: number, frame: number, u?: FaustUnit, dsp?: number, legato = false, accent = false) {
    if (!this.bay) return;
    for (const o of this.bay.noteOn(key, note, vel, frame, legato, accent)) {
      const i = u && dsp !== undefined && o.key === u.key ? u.idx[o.param] : undefined;
      if (i !== undefined) this.fx[u!.type]!.setParamValue(dsp!, i, o.value);
      else this.applyBay(o, frame);
    }
  }

  private noteOn(u: FaustUnit, note: number, vel: number, frame: number, seq: number, accent = false) {
    // A sleeping voice, else a released one, else the oldest. A gated voice is closed now and
    // reopened one frame later, so the DSP sees a rising edge.
    const vs = u.voices;
    const x = this.fx[u.type]!;
    // Perc groups are captured at note-on and shared across Perc instrument nodes.
    // A closed-hat Sound can therefore choke an open-hat Sound on another track.
    const group = u.type === "perc" ? Math.round(x.getParamValue(u.dsps[0]!, u.idx.choke_group!)) : 0;
    if (group > 0) for (const other of this.faust.values()) if (other.type === "perc") {
      other.voices.forEach((voice, k) => {
        if (!voice.asleep && voice.percGroup === group) {
          const fx = this.fx[other.type]!;
          fx.setParamValue(other.dsps[k]!, other.idx.choke_on!, 1);
          fx.setParamValue(other.dsps[k]!, other.idx.gate!, 0);
          voice.gate = false;
          voice.gen++; // Invalidate a queued reopening from a stolen voice.
        }
      });
    }
    let v = vs.findIndex((s) => s.asleep);
    if (v < 0) v = vs.findIndex((s) => !s.gate);
    if (v < 0) v = vs.reduce((best, s, k) => (s.on < vs[best]!.on ? k : best), 0);
    const s = vs[v]!, dsp = u.dsps[v]!;
    if (u.type === "perc") {
      x.setParamValue(dsp, u.idx.choke_on!, 0);
      s.percGroup = group;
      x.setParamValue(dsp, u.idx.retrig!, (x.getParamValue(dsp, u.idx.retrig!) + 1) % RETRIG_WRAP);
    }
    x.setParamValue(dsp, u.idx.freq!, 440 * 2 ** ((note - 69) / 12));
    x.setParamValue(dsp, u.idx.gain!, vel / 127);
    // A module that has an `accent_on` voice parameter (the kick) is told whether this note is accented, before its gate.
    if (u.idx.accent_on !== undefined) x.setParamValue(dsp, u.idx.accent_on, accent ? 1 : 0);
    // The engine's own time, for a module that wants it (the Lite Synth's free LFO phase): seconds of the note-on, before the gate.
    if (u.idx.song_time !== undefined) x.setParamValue(dsp, u.idx.song_time, frame / this.sampleRate);
    this.bayNote(u.key, note, vel, frame, u, dsp, false, accent);
    const wasGated = s.gate;
    Object.assign(s, { note, accent, vel, gate: true, on: frame, gen: s.gen + 1, asleep: false, quiet: 0 });
    if (wasGated) {
      x.setParamValue(dsp, u.idx.gate!, 0);
      this.insert({ frame: frame + 1, key: u.key, seq, retrigger: { voice: v, gen: s.gen } });
    } else x.setParamValue(dsp, u.idx.gate!, 1);
  }

  /**
   * Legato: move the most recently started held voice to `note`. False when no voice is held (the caller
   * then plays an ordinary note). The voice keeps its start time and generation, so a pending retrigger
   * for an earlier use of it still cannot reach it, and the note-off of `note` finds it.
   */
  private slideTo(u: FaustUnit, note: number, vel: number, frame: number, accent = false): boolean {
    let pick = -1;
    u.voices.forEach((s, k) => { if (s.gate && (pick < 0 || s.on >= u.voices[pick]!.on)) pick = k; });
    if (pick < 0) return false;
    const x = this.fx[u.type]!, dsp = u.dsps[pick]!;
    x.setParamValue(dsp, u.idx.freq!, 440 * 2 ** ((note - 69) / 12));
    x.setParamValue(dsp, u.idx.gain!, vel / 127);
    this.bayNote(u.key, note, vel, frame, u, dsp, true, accent);
    // A module that has a `retrig` parameter (a counter) is told a slide landed: it can re-arm a
    // tempo-locked envelope timer without a gate edge. Modules without it are untouched.
    if (u.idx.retrig !== undefined) x.setParamValue(dsp, u.idx.retrig, (x.getParamValue(dsp, u.idx.retrig) + 1) % RETRIG_WRAP);
    u.voices[pick]!.note = note;
    u.voices[pick]!.vel = vel;
    u.voices[pick]!.accent = accent;
    return true;
  }

  private noteOff(u: FaustUnit, note: number, _frame: number) {
    // The oldest held voice with this note: overlapping same-pitch notes release in order.
    let pick = -1;
    u.voices.forEach((s, k) => { if (s.gate && s.note === note && (pick < 0 || s.on < u.voices[pick]!.on)) pick = k; });
    if (pick < 0) return;
    this.fx[u.type]!.setParamValue(u.dsps[pick]!, u.idx.gate!, 0);
    u.voices[pick]!.gate = false;
  }

  /** CC 123 (all notes off) releases every voice; CC 120 (all sound off) also silences them. */
  private panic(u: FaustUnit, sound: boolean) {
    const x = this.fx[u.type]!;
    u.voices.forEach((s, k) => {
      x.setParamValue(u.dsps[k]!, u.idx.gate!, 0);
      s.gate = false;
      if (sound) { x.instanceClear(u.dsps[k]!); s.asleep = true; }
    });
  }

  private bufIndex(buf: number, ch: number) {
    return (this.bufBase >> 2) + (buf * CH + ch) * BLOCK;
  }

  /** Render n frames starting at `start` into out[0], out[1] (from offset `at`). Any n. */
  render(start: number, n: number, out: Float32Array[], at = 0) {
    for (let done = 0; done < n; ) {
      // Blocks end on absolute multiples of BLOCK, so any chunking splits the audio the same way.
      const frame = start + done;
      const len = Math.min(BLOCK - (frame % BLOCK), n - done);
      if (this.bay && (frame % BLOCK === 0 || !this.bayStarted)) this.tickBay(frame);
      this.renderBlock(start + done, len);
      // The master's controls remain on its pre-guard strip; its observations describe the final mix.
      const master = this.outputStrip && this.strips.get(this.outputStrip);
      if (master) {
        for (let c = 0; c < 2; c++) {
          const samples = this.f32.subarray(this.bufIndex(this.output, c), this.bufIndex(this.output, c) + len);
          let peak = 0;
          for (const x of samples) peak = Math.max(peak, Math.abs(x));
          if (c === 0) { master.peakL = Math.max(master.peakL, peak); master.tap?.l.set(samples); }
          else { master.peakR = Math.max(master.peakR, peak); master.tap?.r.set(samples); }
          master.blk = Math.max(master.blk, peak);
        }
      }
      if (this.taps) for (const [key, s] of this.taps) this.tapCb!(key, s.tap!.l.subarray(0, len), s.tap!.r.subarray(0, len), start + done);
      if (this.unitTaps) for (const t of this.unitTaps) {
        if (t.buf < 0) { const s = this.strips.get(t.key)!; this.unitTapCb!(t.key, s.tap!.l.subarray(0, len), s.tap!.r.subarray(0, len), start + done); }
        else this.unitTapCb!(t.key, this.f32.subarray(this.bufIndex(t.buf, 0), this.bufIndex(t.buf, 0) + len), this.f32.subarray(this.bufIndex(t.buf, 1), this.bufIndex(t.buf, 1) + len), start + done);
      }
      const o = this.output;
      out[0]!.set(this.f32.subarray(this.bufIndex(o, 0), this.bufIndex(o, 0) + len), at + done);
      out[1]?.set(this.f32.subarray(this.bufIndex(o, 1), this.bufIndex(o, 1) + len), at + done);
      done += len;
    }
  }

  /** The patch bay reads its sources and sets its targets, at the first frame of a block; then the block peaks start again. */
  private tickBay(frame: number) {
    this.bayStarted = true;
    for (const o of this.bay!.tick(this.baySink, frame)) this.applyBay(o, frame);
    // Rows that run per voice (a shape on a note clock, the instrument's own note velocity or pitch) into its own parameters:
    // every awake voice gets base + the unit-wide rows + its own rows.
    for (const vt of this.bay!.voiceTargets) this.setVoiceTarget(vt, frame);
    for (const s of this.strips.values()) s.blk = 0;
  }

  /** Give every awake voice of the instrument its own value of a parameter that has per-voice rows. */
  private setVoiceTarget(vt: { id: string; key: string; param: string }, frame: number) {
    const u = this.faust.get(vt.key), i = u?.idx[vt.param];
    if (!u || u.kind !== "instrument" || i === undefined) return;
    const x = this.fx[u.type]!;
    u.voices.forEach((s, v) => {
      if (s.asleep) return;
      const value = this.bay!.voiceOut(vt.id, { on: s.on, note: s.note, vel: s.vel, accent: s.accent }, frame);
      if (value !== undefined) x.setParamValue(u.dsps[v]!, i, value);
    });
  }

  private renderBlock(start: number, len: number) {
    let pos = 0;
    this.blockStart = start;
    while (pos < len) {
      while (this.head < this.queue.length && this.queue[this.head]!.frame <= start + pos) this.apply(this.queue[this.head++]!, start + pos);
      const nextFrame = this.head < this.queue.length ? this.queue[this.head]!.frame - start : len;
      const seqEnd = this.tickSequencers(start + pos);
      if (this.voiceWatches.size) this.publishVoices(start + pos);
      const next = Math.min(len, Math.max(pos + 1, Math.min(nextFrame, seqEnd - start)));
      this.renderSpan(pos, next, (start + next) % BLOCK === 0);
      pos = next;
    }
    if (this.head > 256) { this.queue = this.queue.slice(this.head); this.head = 0; }
    let active = 0;
    for (const u of this.faust.values()) if (u.kind === "instrument") for (const s of u.voices) if (!s.asleep) active++;
    for (const sm of this.samplers.values()) active += sm.sampler.activeVoices;
    for (const sy of this.synths.values()) active += sy.synth.activeVoices;
    for (const a of this.audios.values()) active += a.player.activeVoices;
    for (const a of this.oracles.values()) active += a.oracle.activeVoices;
    this.stats.activeVoices = active;
    this.stats.maxActiveVoices = Math.max(this.stats.maxActiveVoices, active);
    this.stats.blocks++;
  }

  /** Host-written lanes, after this frame's parameter events and bay writes.
   * Split at a step/loop boundary, independent of the caller's chunk size.
   */
  private tickSequencers(frame: number): number {
    if (!this.seqClock) return Infinity;
    let next = Infinity;
    for (const u of this.sequencers) {
      const plan = this.seqPlans.get(u.key)!;
      const params = Object.fromEntries(["seq_on", "seq_steps", "seq_rate", "seq_swing"].map((p) => [p, this.readParam(u.key, p) ?? 0]));
      const watch = this.voiceWatches.get(u.key);
      if (params.seq_on! < 0.5) {
        if (watch) { watch.pattern = plan.pattern; watch.value = undefined; watch.enabled = false; watch.seed = plan.seed; }
        continue;
      }
      const pattern = seqWithParams(plan.pattern, params);
      const at = seqFrame(pattern, frame + this.clockOffset, this.sampleRate, this.seqClock, plan.seed);
      if (watch) { watch.pattern = pattern; watch.value = at.value; watch.enabled = params.seq_on! >= 0.5; watch.seed = plan.seed; }
      next = Math.min(next, at.nextFrame - this.clockOffset);
      for (const [p, v] of Object.entries({ seq_value_pitch: at.value.pitch, seq_value_filter: at.value.filter,
        seq_value_fx: at.value.fx, seq_value_gate: at.value.gate })) this.setFaustParam(u, p, v);
    }
    return next;
  }

  /** Run every unit, in program order, over frames [pos, next) of the current block. */
  private renderSpan(pos: number, next: number, blockEnd: boolean) {
    const n = next - pos, f32 = this.f32;
    if (this.canvasRouting) { this.silent.fill(0); this.routingPeaks.fill(0); }
    for (const step of this.order) {
      if ("clear" in step) {
        if (this.canvasRouting) { this.silent[step.clear] = 1; this.routingPeaks[step.clear * 3 + 2] = 0; }
        for (let c = 0; c < CH; c++) f32.fill(0, this.bufIndex(step.clear, c) + pos, this.bufIndex(step.clear, c) + next);
      } else if ("sampler" in step) {
        if (this.canvasRouting) { this.silent[step.unit.out] = 0; this.routingPeaks[step.unit.out * 3 + 2] = 0; }
        const o = step.unit.out, oL = this.bufIndex(o, 0), oR = this.bufIndex(o, 1);
        f32.fill(0, oL + pos, oL + next);
        f32.fill(0, oR + pos, oR + next);
        const routed = step.unit.padOuts?.map((b): [number, number] | undefined => (b === null || b === undefined ? undefined : [this.bufIndex(b, 0), this.bufIndex(b, 1)]));
        if (routed) for (const r of routed) if (r) { f32.fill(0, r[0] + pos, r[0] + next); f32.fill(0, r[1] + pos, r[1] + next); }
        step.sampler.render(f32, oL, oR, pos, next, routed);
      } else if ("oracle" in step) {
        if (this.canvasRouting) { this.silent[step.unit.out] = 0; this.routingPeaks[step.unit.out * 3 + 2] = 0; }
        const oL = this.bufIndex(step.unit.out, 0), oR = this.bufIndex(step.unit.out, 1);
        f32.fill(0, oL + pos, oL + next); f32.fill(0, oR + pos, oR + next);
        step.oracle.render(f32, oL, oR, pos, next, this.blockStart + pos);
      } else if ("player" in step) {
        if (this.canvasRouting) { this.silent[step.unit.out] = 0; this.routingPeaks[step.unit.out * 3 + 2] = 0; }
        const o = step.unit.out, oL = this.bufIndex(o, 0), oR = this.bufIndex(o, 1);
        f32.fill(0, oL + pos, oL + next);
        f32.fill(0, oR + pos, oR + next);
        step.player.render(f32, oL, oR, pos, next, this.blockStart + pos);
      } else if ("synth" in step) {
        if (this.canvasRouting) { this.silent[step.unit.out] = 0; this.routingPeaks[step.unit.out * 3 + 2] = 0; }
        const o = step.unit.out, oL = this.bufIndex(o, 0), oR = this.bufIndex(o, 1);
        f32.fill(0, oL + pos, oL + next);
        f32.fill(0, oR + pos, oR + next);
        step.synth.render(f32, oL, oR, pos, next);
      } else if ("voices" in step) {
        if (this.canvasRouting && "out" in step.unit) { this.silent[step.unit.out] = 0; this.routingPeaks[step.unit.out * 3 + 2] = 0; }
        if (step.kind === "instrument") this.runInstrument(step, pos, next, blockEnd);
        else this.runEffect(step, pos, n);
      } else if ("rd" in step) {
        const u = step.rd ?? step.wr!;
        const io = [0, 1].map((c) => f32.subarray(this.bufIndex(u.buf, c) + pos, this.bufIndex(u.buf, c) + next));
        if (step.rd) { if (this.canvasRouting) { this.silent[step.rd.buf] = 0; this.routingPeaks[step.rd.buf * 3 + 2] = 0; } step.delay.read(io, n); for (const x of io) guard(x, n, step.rd.gain); }
        else step.delay.write(io, n);
      } else if ("ring" in step) {
        if (this.canvasRouting) { this.silent[step.unit.buf] = 0; this.routingPeaks[step.unit.buf * 3 + 2] = 0; }
        for (let c = 0; c < CH; c++) {
          const ring = step.ring[c]!, base = this.bufIndex(step.unit.buf, c);
          let at = step.at;
          for (let k = pos; k < next; k++) {
            const x = f32[base + k]!;
            f32[base + k] = ring[at]!;
            ring[at] = x;
            if (++at === ring.length) at = 0;
          }
          if (c === CH - 1) step.at = at;
        }
      } else this.runStrip(step, pos, next);
    }
  }

  private setPtrs(u: FaustUnit, bufs: number[], outBuf: number, pos: number) {
    const i32 = this.i32;
    let k = 0;
    for (const b of bufs) for (let c = 0; c < CH && k < u.meta.inputs; c++) i32[(u.ins >> 2) + k++] = (this.bufIndex(b, c) + pos) * 4;
    while (k < u.meta.inputs) i32[(u.ins >> 2) + k++] = this.zBase + pos * 4;
    const more = (u.unit as { outs?: number[] }).outs;
    for (let c = 0; c < u.meta.outputs; c++) {
      // Outputs beyond the main pair go to the further output buffers, a pair each; without one they land on the main pair's right side (as before).
      const extra = c >= CH && more ? more[Math.floor(c / CH) - 1] : undefined;
      i32[(u.outs >> 2) + c] = outBuf < 0 ? this.tBase + (c * BLOCK + pos) * 4 : extra !== undefined ? (this.bufIndex(extra, c % CH) + pos) * 4 : (this.bufIndex(outBuf, Math.min(c, CH - 1)) + pos) * 4;
    }
  }

  private runInstrument(u: FaustUnit, pos: number, next: number, blockEnd: boolean) {
    const unit = u.unit as Extract<Unit, { kind: "instrument" }>;
    const f32 = this.f32, x = this.fx[u.type]!, n = next - pos;
    const oL = this.bufIndex(unit.out, 0), oR = this.bufIndex(unit.out, 1), tL = this.tBase >> 2, tR = tL + BLOCK;
    f32.fill(0, oL + pos, oL + next);
    f32.fill(0, oR + pos, oR + next);
    this.setPtrs(u, [], -1, pos);
    for (let v = 0; v < u.dsps.length; v++) {
      const s = u.voices[v]!;
      if (s.asleep) continue;
      x.compute(u.dsps[v]!, n, u.ins, u.outs);
      if (u.meta.outputs === 1) f32.copyWithin(tR + pos, tL + pos, tL + next);
      for (let k = pos; k < next; k++) {
        const l = f32[tL + k]!, r = f32[tR + k]!;
        f32[oL + k] += l; f32[oR + k] += r;
        // Consecutive silent samples on every channel, counted per sample so chunking can't change it.
        s.quiet = (l > 0 ? l : -l) < SLEEP_LEVEL && (r > 0 ? r : -r) < SLEEP_LEVEL ? s.quiet + 1 : 0;
      }
      // A released, silent voice sleeps (its state frozen) until its next note; decided only at
      // absolute block ends, so every chunking decides at the same frame.
      if (blockEnd && !s.gate && s.quiet >= SLEEP_AFTER) s.asleep = true;
    }
  }

  private runEffect(u: FaustUnit, pos: number, n: number) {
    const unit = u.unit as Extract<Unit, { kind: "effect" }>;
    u.preTap?.(this.f32, this.bufIndex(unit.in[0]!, 0) + pos, this.bufIndex(unit.in[0]!, 1) + pos, n, this.blockStart + pos);
    const b = u.blend;
    if (this.canvasRouting) { this.silent[unit.out] = 0; this.routingPeaks[unit.out * 3 + 2] = 0; }
    // Enter the fast path only at a block edge, after a real compute has
    // initialized/settled Faust's finite fade. An event inside a block cancels
    // it immediately, preserving the engine's sample-accurate event contract.
    if (b && (this.blockStart + pos) % BLOCK === 0) {
      b.copy = b.left === 0 && b.gain === 0 && (b.mix === 0 || b.mix === 1);
    }
    if (b?.copy) {
      const input = unit.in[b.mix === 1 ? 2 : 0]!;
      for (let c = 0; c < CH; c++) {
        const from = this.bufIndex(input, c) + pos, to = this.bufIndex(unit.out, c) + pos;
        this.f32.copyWithin(to, from, from + n);
      }
      this.silent[unit.out] = this.silent[input]!;
      this.routingPeaks.copyWithin(unit.out * 3, input * 3, input * 3 + 3);
      this.stats.canvasCopies++;
    } else {
      this.setPtrs(u, unit.in, unit.out, pos);
      this.fx[u.type]!.compute(u.dsps[0]!, n, u.ins, u.outs);
      if (b) { b.left = Math.max(0, b.left - n); this.stats.canvasComputes++; }
    }
    if (u.meta.outputs === 1) { const L = this.bufIndex(unit.out, 0), R = this.bufIndex(unit.out, 1); this.f32.copyWithin(R + pos, L + pos, L + pos + n); }
    u.postTap?.(this.f32, this.bufIndex(unit.out, 0) + pos, this.bufIndex(unit.out, 1) + pos, n, this.blockStart + pos);
  }

  private runStrip(s: StripState, pos: number, next: number) {
    // These canvas routes write their own cleared buffer. No other strip's
    // accumulation is skipped, and taps still receive the ordinary signed-zero
    // samples. Wait for all ramps so solo transitions keep their existing fade.
    const stable = s.unit.canvasRouting && s.mute.left === 0 && s.gain.left === 0 && s.pan.left === 0 && s.duck.left === 0;
    if (stable && !s.tap && !s.audioTap && this.silent[s.unit.out] &&
      (s.mute.value === 0 || this.silent[s.unit.in])) {
      this.stats.canvasMuted++;
      return;
    }
    const cleared = this.canvasRouting && this.silent[s.unit.out] === 1;
    if (this.canvasRouting) { this.silent[s.unit.out] = 0; this.routingPeaks[s.unit.out * 3 + 2] = 0; }
    const f32 = this.f32;
    const iL = this.bufIndex(s.unit.in, 0), iR = this.bufIndex(s.unit.in, 1);
    const oL = this.bufIndex(s.unit.out, 0), oR = this.bufIndex(s.unit.out, 1);
    const tick = (r: Ramp) => { if (r.left > 0) { r.value += r.step; if (--r.left === 0) r.value = r.target; } return r.value; };
    let pl = s.peakL, pr = s.peakR, pb = s.blk;
    const mono = s.unit.mono === true;
    const audio = s.audioTap ? s.audio! : undefined;
    if (stable && !mono && s.gain.value === 1 && s.duck.value === 1 && s.mute.value === 1 && s.pan.value === 0) {
      // Reuse span peaks only for a sole unity copy of a known canonical
      // buffer; arbitrary sums still add samples and retain their zero signs.
      const peaks = this.routingPeaks, source = s.unit.in * 3, output = s.unit.out * 3;
      let ml = 0, mr = 0;
      if (cleared && peaks[source + 2]) {
        f32.copyWithin(oL + pos, iL + pos, iL + next);
        f32.copyWithin(oR + pos, iR + pos, iR + next);
        ml = peaks[source]!; mr = peaks[source + 1]!;
        if (s.tap) { s.tap.l.set(f32.subarray(iL + pos, iL + next), pos); s.tap.r.set(f32.subarray(iR + pos, iR + next), pos); }
        // Indexed copies: a `subarray` view per span would allocate on the render path for as long as Ears listens (Grok, Wave 2b).
        if (audio) for (let k = pos; k < next; k++) { audio[k] = f32[iL + k]!; audio[BLOCK + k] = f32[iR + k]!; }
      } else {
        for (let k = pos; k < next; k++) {
          const a = f32[iL + k]!, b = f32[iR + k]!;
          f32[oL + k] += a; f32[oR + k] += b;
          if (s.tap) { s.tap.l[k] = a; s.tap.r[k] = b; }
          if (audio) { audio[k] = a; audio[BLOCK + k] = b; }
          const aa = a < 0 ? -a : a, bb = b < 0 ? -b : b;
          if (aa > ml) ml = aa;
          if (bb > mr) mr = bb;
        }
      }
      // Unity addition into a clear normalizes -0. These are also the
      // output's peaks, so a subsequent neutral copy needs no second scan.
      if (cleared) { peaks[output] = ml; peaks[output + 1] = mr; peaks[output + 2] = 1; }
      if (s.unit.key !== this.outputStrip) { s.peakL = Math.max(pl, ml); s.peakR = Math.max(pr, mr); s.blk = Math.max(pb, ml, mr); }
      s.audioTap?.(audio!, pos, BLOCK + pos, next - pos, this.blockStart + pos);
      return;
    }
    for (let k = pos; k < next; k++) {
      const g = tick(s.gain) * tick(s.duck) * tick(s.mute);
      const p = tick(s.pan);
      // Balance: centre is unity on both sides; panning turns the other side down.
      const l = p <= 0 ? 1 : 1 - p, r = p >= 0 ? 1 : 1 + p;
      const xl = f32[iL + k]!, xr = f32[iR + k]!, m = mono ? (xl + xr) * 0.5 : 0;
      const a = (mono ? m : xl) * g * l, b = (mono ? m : xr) * g * r;
      f32[oL + k] += a;
      f32[oR + k] += b;
      if (s.tap) { s.tap.l[k] = a; s.tap.r[k] = b; }
      if (audio) { audio[k] = a; audio[BLOCK + k] = b; }
      const aa = a < 0 ? -a : a, bb = b < 0 ? -b : b;
      if (aa > pl) pl = aa;
      if (bb > pr) pr = bb;
      if (aa > pb) pb = aa;
      if (bb > pb) pb = bb;
    }
    if (s.unit.key !== this.outputStrip) { s.peakL = pl; s.peakR = pr; s.blk = pb; }
    s.audioTap?.(audio!, pos, BLOCK + pos, next - pos, this.blockStart + pos);
  }

  /**
   * The largest post-fader sample of strip `key` (left, right) since the last call, then reset. A meter
   * reads it once per rendered chunk. [0, 0] for an unknown strip.
   */
  takePeaks(key: string): [number, number] {
    const s = this.strips.get(key);
    if (!s) return [0, 0];
    const p: [number, number] = [s.peakL, s.peakR];
    s.peakL = s.peakR = 0;
    return p;
  }
}
