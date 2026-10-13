// The DSP build's metadata and impulse checks, hosted entirely in the helper.
// No imports into the app or synth-dsp's source tree.
import type { FaustMetadata, FaustParameter, FaustUi } from "./protocol.ts";

export function parameters(meta: FaustMetadata): FaustParameter[] {
  const result: FaustParameter[] = [];
  const walk = (items: FaustUi[]) => {
    for (const item of items) {
      if (item.items) walk(item.items);
      else if (item.address !== undefined && item.index !== undefined) {
        const attrs = Object.assign({}, ...(item.meta ?? [])) as Record<string, string>;
        const button = item.type === "button" || item.type === "checkbox";
        result.push({ name: item.address.replace(/^\/[^/]+\//, ""), address: item.address, index: item.index, type: item.type ?? "unknown",
          min: button ? 0 : item.min ?? 0, max: button ? 1 : item.max ?? 1, default: item.init ?? 0, step: button ? 1 : item.step ?? 0, curve: attrs.scale === "log" ? "log" : "lin",
          ...(attrs.unit ? { unit: attrs.unit } : {}), ...(attrs.hidden === "1" ? { hidden: true } : {}), ...(attrs.label ? { label: attrs.label.replace(/_/g, " ") } : {}), ...(attrs.plate ? { plate: attrs.plate } : {}) });
      }
    }
  };
  walk(meta.ui);
  return result.sort((a, b) => a.address.localeCompare(b.address));
}

export function checkImports(module: WebAssembly.Module, allow: Record<string, string>): string[] {
  const imports = WebAssembly.Module.imports(module).filter((i) => i.kind === "function").map((i) => i.name).sort();
  const bad = imports.filter((i) => !allow[i] || allow[i] === "NOT ALLOWED");
  if (bad.length) throw new Error(`The Faust program imports unapproved JavaScript math: ${bad.join(", ")}. A sample-rate square must use sq(), not x*x.`);
  return imports;
}

const MATH: Record<string, (...args: number[]) => number> = {
  _abs: Math.abs, _acosf: Math.acos, _asinf: Math.asin, _atanf: Math.atan, _atan2f: Math.atan2, _ceilf: Math.ceil, _cosf: Math.cos, _expf: Math.exp,
  _floorf: Math.floor, _fmodf: (x, y) => x % y, _logf: Math.log, _log10f: Math.log10, _max_f: Math.max, _min_f: Math.min,
  _remainderf: (x, y) => x - Math.round(x / y) * y, _powf: Math.pow, _roundf: Math.round, _sinf: Math.sin, _sqrtf: Math.sqrt, _tanf: Math.tan,
  _acoshf: Math.acosh, _asinhf: Math.asinh, _atanhf: Math.atanh, _coshf: Math.cosh, _sinhf: Math.sinh, _tanhf: Math.tanh,
  _isnanf: (x) => Number(Number.isNaN(x)), _isinff: (x) => Number(!Number.isFinite(x)), _copysignf: (x, y) => Math.sign(x) === Math.sign(y) ? x : -x,
  _fabsf: Math.abs, _fmaxf: Math.max, _fminf: Math.min,
};
type DspExports = { init(dsp: number, sr: number): void; compute(dsp: number, n: number, ins: number, outs: number): void; setParamValue(dsp: number, index: number, value: number): void; getParamValue(dsp: number, index: number): number };
const BLOCK = 128;
export function instance(module: WebAssembly.Module, meta: FaustMetadata) {
  const align = (n: number) => Math.ceil(n / 16) * 16;
  const dsp = 16, inputs = align(dsp + meta.size), outputs = align(inputs + 4 * meta.inputs), bufs = align(outputs + 4 * meta.outputs);
  const end = bufs + (meta.inputs + meta.outputs) * BLOCK * 4;
  const memory = new WebAssembly.Memory({ initial: Math.ceil(end / 65536) + 1 });
  const x = new WebAssembly.Instance(module, { env: { memory, memoryBase: 0, tableBase: 0, ...MATH } }).exports as unknown as DspExports;
  const f32 = new Float32Array(memory.buffer), i32 = new Int32Array(memory.buffer);
  for (let i = 0; i < meta.inputs; i++) i32[inputs / 4 + i] = bufs + i * BLOCK * 4;
  for (let i = 0; i < meta.outputs; i++) i32[outputs / 4 + i] = bufs + (meta.inputs + i) * BLOCK * 4;
  x.init(dsp, 48000);
  return {
    set: (index: number, value: number) => x.setParamValue(dsp, index, value), get: (index: number) => x.getParamValue(dsp, index),
    input: (i: number) => f32.subarray(bufs / 4 + i * BLOCK, bufs / 4 + (i + 1) * BLOCK),
    output: (i: number) => f32.subarray(bufs / 4 + (meta.inputs + i) * BLOCK, bufs / 4 + (meta.inputs + i + 1) * BLOCK),
    compute: () => x.compute(dsp, BLOCK, inputs, outputs),
  };
}

export function checkParameters(module: WebAssembly.Module, meta: FaustMetadata): void {
  const dsp = instance(module, meta), list = parameters(meta), names = new Set<string>();
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  for (const p of list) {
    if (names.has(p.name)) throw new Error(`Duplicate Faust parameter address ${p.name}.`);
    names.add(p.name);
    if (!/bargraph/.test(p.type) && !near(dsp.get(p.index), p.default)) throw new Error(`Parameter ${p.name} does not read its declared default.`);
    if (p.index + 4 > meta.size || p.index % 4 !== 0) throw new Error(`Parameter ${p.name} has an invalid memory offset.`);
    for (const value of [p.min, p.max, p.default]) { dsp.set(p.index, value); if (!near(dsp.get(p.index), value)) throw new Error(`Parameter ${p.name} does not read back a written value.`); }
  }
}

/** Same -140 dBFS impulse method as the DSP build. Main audio only: an
 * analysis tap must never make an earlier timestamp look like audio latency. */
export function measureLatency(module: WebAssembly.Module, meta: FaustMetadata, values: Record<string, number>, frames: number): number {
  const dsp = instance(module, meta), list = new Map(parameters(meta).map((p) => [p.name, p.index]));
  for (const [param, value] of Object.entries(values)) {
    const index = list.get(param);
    if (index === undefined) throw new Error(`No parameter ${param} for the latency probe.`);
    dsp.set(index, value);
  }
  for (let i = 0; i < meta.inputs; i++) dsp.input(i)[0] = 1;
  for (let block = 0; block * BLOCK < frames; block++) {
    dsp.compute();
    for (let i = 0; i < BLOCK; i++) for (let c = 0; c < Math.min(2, meta.outputs); c++) if (Math.abs(dsp.output(c)[i]!) > 1e-7) return block * BLOCK + i;
    for (let i = 0; i < meta.inputs; i++) dsp.input(i)[0] = 0;
  }
  return -1;
}
