// Final output protection uses the shipped Faust limiter, live and offline.
import { FAUST_MATH, type ModuleCode } from "./core.ts";

export const OUTPUT_CEILING_DB = -1;
export const OUTPUT_LIMITER_KEY = "@output/limiter";

/** One persistent stereo Faust instance for the browser's final AudioWorklet. */
export class OutputLimiter {
  private dsp = 16;
  private ins: number;
  private outs: number;
  private data: Float32Array;
  private inputs: number[];
  private outputs: number[];
  private reductionIndex: number;
  private fx: { init(dsp: number, sr: number): void; setParamValue(dsp: number, index: number, value: number): void; getParamValue(dsp: number, index: number): number; compute(dsp: number, n: number, ins: number, outs: number): void };
  constructor(code: ModuleCode, sampleRate: number, private quantum = 128) {
    if (code.meta.inputs !== 2 || code.meta.outputs !== 2) throw new Error("Output limiter must be stereo.");
    this.ins = (this.dsp + code.meta.size + 15) & ~15;
    this.outs = this.ins + 8;
    const base = this.outs + 8, bytes = quantum * 4;
    const memory = new WebAssembly.Memory({ initial: Math.ceil((base + 4 * bytes) / 65536) + 1 });
    this.fx = new WebAssembly.Instance(code.module, { env: { memory, memoryBase: 0, tableBase: 0, ...FAUST_MATH } }).exports as unknown as typeof this.fx;
    this.data = new Float32Array(memory.buffer);
    this.inputs = [base / 4, (base + bytes) / 4];
    this.outputs = [(base + 2 * bytes) / 4, (base + 3 * bytes) / 4];
    const ptrs = new Int32Array(memory.buffer);
    this.inputs.forEach((p, c) => { ptrs[this.ins / 4 + c] = p * 4; });
    this.outputs.forEach((p, c) => { ptrs[this.outs / 4 + c] = p * 4; });
    this.fx.init(this.dsp, sampleRate);
    const paramIndex = (items: typeof code.meta.ui, name: string): number | undefined => {
      for (const item of items) {
        if (item.address?.endsWith(`/${name}`)) return item.index;
        const found = item.items && paramIndex(item.items, name);
        if (found !== undefined) return found;
      }
    };
    const ceiling = paramIndex(code.meta.ui, "ceiling"), truePeak = paramIndex(code.meta.ui, "true_peak"), reduction = paramIndex(code.meta.ui, "reduction");
    if (ceiling === undefined || truePeak === undefined || reduction === undefined) throw new Error("Output limiter lacks a true-peak guard parameter.");
    this.reductionIndex = reduction;
    this.fx.setParamValue(this.dsp, ceiling, OUTPUT_CEILING_DB);
    this.fx.setParamValue(this.dsp, truePeak, 1);
    // No post-limiter gain, parameter messages or bypass.
  }
  process(input: readonly Float32Array[], output: readonly Float32Array[], n: number) {
    for (let at = 0; at < n; at += this.quantum) {
      const count = Math.min(this.quantum, n - at);
      for (let c = 0; c < 2; c++) {
        const p = this.inputs[c]!;
        this.data.fill(0, p, p + count);
        const channel = input[c] ?? input[0];
        if (channel) this.data.set(channel.subarray(at, at + count), p);
      }
      this.fx.compute(this.dsp, count, this.ins, this.outs);
      for (let c = 0; c < 2; c++) output[c]?.set(this.data.subarray(this.outputs[c]!, this.outputs[c]! + count), at);
    }
  }

  /** Linear gain reduction of the last processed quantum (0 means the guard did not work). */
  get reduction() { return this.fx.getParamValue(this.dsp, this.reductionIndex); }
}
