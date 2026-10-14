// Pitch-keeping time-stretch for audio blocks (INV-008): the Signalsmith Stretch library (MIT, 1.3.2) driven from the engine.
//
// The library ships as an AudioWorklet build: a processor class that holds its WASM and, per 128-frame block, reads the
// window of the input it needs and writes stretched output, with its own latency compensation (a time map: at output time t
// play input position i at rate r, shifted by s semitones). We run that very text in a small scope of our own (a stand-in
// `AudioWorkletProcessor`, `registerProcessor`, `sampleRate`, `currentTime`), so the stretching is the library's code, driven
// from the render Worker (live) or from Node (render, export) by calling `process` block by block with a clock we own.
//
// Two small patches make it synchronous (the engine is): the WASM is instantiated with the synchronous API instead of the
// glue's promise, and the processor's `Module().then(...)` runs at once. Both are checked: if the library text changes, this
// throws and the player falls back to tape (speed and pitch together) instead of playing wrong.
//
// Determinism. The output of an instance depends only on the sequence of blocks it is given; a block's clock is the absolute
// engine frame, and every voice starts from a freshly reset instance with the same warm-up, so the same song renders the
// same samples, whatever the chunk size the engine is asked for.
import stretchSource from "./stretch-source.ts";
import { hermite, type SampleData } from "./sampler.ts";

/** Frames per library block (the Web Audio render quantum the processor was written for). */
export const STRETCH_BLOCK = 128;

type Port = { postMessage(m: unknown): void; onmessage: ((e: { data: unknown[] }) => void) | null };
type Processor = {
  port: Port;
  bufferLength: number;
  inputLatencySeconds: number;
  outputLatencySeconds: number;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
  configure(): void;
  timeMap: unknown[];
  audioBuffers: unknown[];
  audioBuffersStart: number;
  audioBuffersEnd: number;
};
type ProcessorClass = new (options: unknown) => Processor;

let processorClass: ((ctx: { sampleRate: number; currentTime: number }) => ProcessorClass) | undefined;
let unavailable: string | undefined;

const SYNC_WASM_FROM = "instantiateAsync(wasmBinary,wasmBinaryFile,info,receiveInstantiationResult).catch(readyPromiseReject);return{}}";
const SYNC_WASM_TO = "receiveInstantiationResult({instance:new WebAssembly.Instance(new WebAssembly.Module(getBinarySync(wasmBinaryFile)),info)});return wasmExports}";
const SYNC_MODULE_FROM = "Module().then(wasmModule => {";
const SYNC_MODULE_TO = "({ then: (cb) => { const m = {}; Module(m); cb(m); } }).then(wasmModule => {";

function build(): (ctx: { sampleRate: number; currentTime: number }) => ProcessorClass {
  let text = stretchSource();
  for (const [from, to] of [[SYNC_WASM_FROM, SYNC_WASM_TO], [SYNC_MODULE_FROM, SYNC_MODULE_TO]] as const) {
    if (!text.includes(from)) throw new Error("The stretch library changed: its synchronous start-up patch no longer applies.");
    text = text.replace(from, () => to);
  }
  // The text is the library's worklet scope. `with` gives each instance its own sampleRate and a clock we move.
  const make = new Function("AudioWorkletProcessor", "registerProcessor", "ctx", `with (ctx) {\n${text}\n}`) as (base: unknown, reg: unknown, ctx: unknown) => void;
  class Base { port: Port = { postMessage() {}, onmessage: null }; constructor(_options?: unknown) {} }
  return (ctx) => {
    let cls: ProcessorClass | undefined;
    make(Base, (_name: string, c: ProcessorClass) => { cls = c; }, ctx);
    if (!cls) throw new Error("The stretch library did not register its processor.");
    return cls;
  };
}

/** One stretcher: the library's processor with its own WASM instance, driven by `clock` (seconds, set before every block). */
export class Stretcher {
  readonly ctx: { sampleRate: number; currentTime: number };
  private proc: Processor;
  private bl = new Float32Array(STRETCH_BLOCK);
  private br = new Float32Array(STRETCH_BLOCK);
  private msg = 0;

  private constructor(readonly sampleRate: number) {
    this.ctx = { sampleRate, currentTime: 0 };
    const cls = processorClass!(this.ctx);
    this.proc = new cls({ numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    if (!this.proc.port.onmessage) throw new Error("The stretch processor did not start.");
  }

  /** A stretcher for `sampleRate`, or undefined when the library cannot run here (no `Function`, a changed library, no WASM). */
  static create(sampleRate: number): Stretcher | undefined {
    if (unavailable !== undefined) return undefined;
    try {
      processorClass ??= build();
      return new Stretcher(sampleRate);
    } catch (e) {
      unavailable = String((e as Error)?.message ?? e);
      return undefined;
    }
  }

  static get reason(): string | undefined { return unavailable; }

  /** Input latency plus output latency, in frames: how far the library's input window leads its output. */
  get latencyFrames(): number { return this.proc.bufferLength; }

  private call(method: string, ...args: unknown[]): void { this.proc.port.onmessage!({ data: [this.msg++, method, ...args] }); }

  /** Forget everything: a pooled stretcher is as good as new. */
  reset(): void {
    this.proc.timeMap = [{ active: false, input: 0, output: 0, rate: 1, semitones: 0, tonalityHz: 8000, formantSemitones: 0, formantCompensation: false, formantBaseHz: 0, loopStart: 0, loopEnd: 0 }];
    this.proc.audioBuffers = [];
    this.proc.audioBuffersStart = this.proc.audioBuffersEnd = 0;
    this.proc.configure();
    this.ctx.currentTime = 0;
  }

  /**
   * Play `[left, right]` (at the stretcher's sample rate) from input second `input`, at `rate` input seconds per output second and `semitones`
   * of pitch shift, the output second `at` being the one that carries `input`. `loop`: the input seconds [start, end) that wrap.
   */
  start(left: Float32Array, right: Float32Array, at: number, input: number, rate: number, semitones: number, loop?: { start: number; end: number }): void {
    this.reset();
    this.call("addBuffers", [left, right]);
    this.call("schedule", { active: true, output: at, input, rate, semitones, loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? 0 });
  }

  /** The next block of output (STRETCH_BLOCK frames) for the clock `seconds`: [left, right], valid until the next call. */
  block(seconds: number): [Float32Array, Float32Array] {
    this.ctx.currentTime = seconds;
    this.proc.process([[]], [[this.bl, this.br]]);
    return [this.bl, this.br];
  }
}

/** Idle stretchers by sample rate: each holds a WASM instance, so a finished voice hands its one back. */
const pool = new Map<number, Stretcher[]>();
export const STRETCH_POOL_MAX = 16;
const checkedOut = new Set<Stretcher>();
const offlineInstances = new WeakSet<Stretcher>();

export function stretchCapacityReached(): boolean { return checkedOut.size >= STRETCH_POOL_MAX; }

/** Offline instances never borrow from, enlarge, or consume the live pool. */
export function takeStretcher(sampleRate: number, offline = false): Stretcher | undefined {
  if (offline) {
    const s = Stretcher.create(sampleRate);
    if (s) offlineInstances.add(s);
    return s;
  }
  if (stretchCapacityReached()) return undefined;
  const s = pool.get(sampleRate)?.pop() ?? Stretcher.create(sampleRate);
  if (s) checkedOut.add(s);
  return s;
}

export function giveStretcher(s: Stretcher): void {
  if (offlineInstances.has(s) || !checkedOut.delete(s)) return;
  const list = pool.get(s.sampleRate) ?? [];
  list.push(s);
  pool.set(s.sampleRate, list);
}

/** Make `count` stretchers ready (their start-up takes a few ms each, so a live engine does it before the first stretched block). */
export function warmStretchers(sampleRate: number, count: number): void {
  const taken: Stretcher[] = [];
  for (let k = 0; k < count; k++) { const s = takeStretcher(sampleRate); if (s) taken.push(s); }
  for (const s of taken) giveStretcher(s);
}

/** The asset at `rate`, resampled once (Hermite, as the tape player reads) and kept while the asset is. */
const resampled = new WeakMap<SampleData, Map<number, Float32Array[]>>();
export function channelsAt(data: SampleData, rate: number): Float32Array[] {
  if (data.rate === rate) return data.channels;
  let byRate = resampled.get(data);
  if (!byRate) resampled.set(data, (byRate = new Map()));
  let hit = byRate.get(rate);
  if (!hit) {
    const ratio = data.rate / rate;
    hit = data.channels.map((ch) => {
      const n = Math.max(1, Math.round(ch.length / ratio)), out = new Float32Array(n), last = ch.length - 1;
      const at = (j: number) => ch[j < 0 ? 0 : j > last ? last : j]!;
      for (let k = 0; k < n; k++) {
        const x = k * ratio, i = Math.floor(x);
        out[k] = hermite(at(i - 1), at(i), at(i + 1), at(i + 2), x - i);
      }
      return out;
    });
    byRate.set(rate, hit);
  }
  return hit;
}
