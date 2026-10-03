// Original minimal Faust ABI host. No Faust compiler/runtime code is shipped.
const f = Math;
export const mathImports = {
  _expf: f.exp, _powf: f.pow, _tanf: f.tan, _sinf: f.sin, _cosf: f.cos,
  _sqrtf: f.sqrt, _logf: f.log, _floorf: f.floor, _ceilf: f.ceil,
  _max_f: f.max, _min_f: f.min, _abs: f.abs,
};
export function parameterList(meta) {
  const out = [];
  const walk = items => items.forEach(it => {
    if (it.items) walk(it.items);
    else if (it.address !== undefined && it.index !== undefined) {
      const tags = Object.assign({}, ...(it.meta ?? []));
      out.push({ name: it.address.replace(/^\/[^/]+\//, ""), address: it.address, index: it.index,
        type: it.type, min: it.min ?? 0, max: it.max ?? 1, default: it.init ?? 0, step: it.step ?? 1,
        curve: tags.scale === "log" ? "log" : "lin", ...(tags.unit ? { unit: tags.unit } : {}),
        ...(tags.plate ? { plate: tags.plate } : {}), ...(tags.label ? { label: tags.label.replaceAll("_", " ") } : {}),
        ...(tags.hidden === "1" ? { hidden: true } : {}) });
    }
  });
  walk(meta.ui); return out.sort((a, b) => a.name.localeCompare(b.name));
}

export class WasmEQ {
  constructor(module, meta, sampleRate = 48000, capacity = 1024) {
    this.meta = meta; this.sampleRate = sampleRate; this.capacity = capacity;
    this.dsp = 16; this.ptrs = (16 + meta.size + 15) & ~15; this.base = this.ptrs + 64;
    this.memory = new WebAssembly.Memory({ initial: Math.ceil((this.base + capacity * 16) / 65536) + 1 });
    this.exports = new WebAssembly.Instance(module, { env: { memory: this.memory, memoryBase: 0, tableBase: 0, ...mathImports } }).exports;
    // Both deliverables import memory: one is instantiated with a dedicated memory here.
    this.f32 = new Float32Array(this.memory.buffer); this.i32 = new Int32Array(this.memory.buffer);
    for (let c = 0; c < 2; c++) {
      this.i32[(this.ptrs >> 2) + c] = this.base + c * capacity * 4;
      this.i32[(this.ptrs >> 2) + 8 + c] = this.base + (c + 2) * capacity * 4;
    }
    this.inputs = [0, 1].map(c => this.f32.subarray((this.base >> 2) + c * capacity, (this.base >> 2) + (c + 1) * capacity));
    this.outputs = [2, 3].map(c => this.f32.subarray((this.base >> 2) + c * capacity, (this.base >> 2) + (c + 1) * capacity));
    this.index = Object.fromEntries(parameterList(meta).map(p => [p.name, p.index]));
    this.exports.init(this.dsp, sampleRate);
  }
  set(params) {
    for (const [name, value] of Object.entries(params)) {
      const index = this.index[name];
      if (index === undefined || !Number.isFinite(value)) throw new Error(`Invalid DSP parameter: ${name}`);
      this.exports.setParamValue(this.dsp, index, value);
    }
  }
  compute(left, right, count = left.length, outL, outR) {
    if (count > this.capacity) throw new Error("DSP block exceeds capacity.");
    this.inputs[0].set(left.subarray(0, count)); this.inputs[1].set((right ?? left).subarray(0, count));
    this.exports.compute(this.dsp, count, this.ptrs, this.ptrs + 32);
    if (outL) outL.set(this.outputs[0].subarray(0, count));
    if (outR) outR.set(this.outputs[1].subarray(0, count));
    return this.outputs;
  }
  clear() { this.exports.instanceClear(this.dsp); }
}
