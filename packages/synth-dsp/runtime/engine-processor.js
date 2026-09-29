// Studio engine (M1 spike): one AudioWorkletProcessor runs many Faust DSP instances in ONE
// shared WASM memory. Chrome on arm64 can only reserve a handful of WASM memories per page
// (7 on the main thread in the spike), so one memory per module does not scale.
// Each module type is instantiated once; each voice or effect instance is a region of the
// memory, passed as the `dsp` pointer to the module's exported functions.

const BLOCK = 128;
const TAIL_S = 2; // a released voice is computed for this long, then skipped

const f = Math;
const MATH = {
  _abs: f.abs, _acosf: f.acos, _asinf: f.asin, _atanf: f.atan, _atan2f: f.atan2, _ceilf: f.ceil, _cosf: f.cos,
  _expf: f.exp, _floorf: f.floor, _fmodf: (x, y) => x % y, _logf: f.log, _log10f: f.log10, _max_f: f.max,
  _min_f: f.min, _remainderf: (x, y) => x - f.round(x / y) * y, _powf: f.pow, _roundf: f.round, _sinf: f.sin,
  _sqrtf: f.sqrt, _tanf: f.tan, _acoshf: f.acosh, _asinhf: f.asinh, _atanhf: f.atanh, _coshf: f.cosh,
  _sinhf: f.sinh, _tanhf: f.tanh, _isnanf: Number.isNaN, _isinff: (x) => !isFinite(x),
  _copysignf: (x, y) => (f.sign(x) === f.sign(y) ? x : -x),
};

function paramIndex(meta) {
  const map = {};
  const walk = (items) => items.forEach((it) => (it.items ? walk(it.items) : (map[it.address.replace(/^\/[^/]+\//, "")] = it.index)));
  walk(meta.ui);
  return map;
}

class StudioEngine extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { modules, instances, chain, params = {} } = options.processorOptions;
    const align = (n) => (n + 15) & ~15;
    let off = 16;
    this.insts = {};
    for (const i of instances) {
      const meta = modules[i.type].meta;
      const n = Math.max(1, i.voices ?? 0);
      const dsps = [];
      for (let v = 0; v < n; v++) { dsps.push(off); off += align(meta.size); }
      this.insts[i.key] = {
        type: i.type, instrument: (i.voices ?? 0) > 0, dsps, idx: paramIndex(meta),
        voices: dsps.map(() => ({ note: -1, gate: false, on: 0, off: -Infinity })),
      };
    }
    // Four stereo buffers (A, B = bus ping-pong, T = voice out, Z = silence) and their pointer arrays.
    this.buf = {};
    for (const name of ["A", "B", "T", "Z"]) { this.buf[name] = [off, off + BLOCK * 4]; off += BLOCK * 8; }
    this.ptr = {};
    for (const name of ["A", "B", "T", "Z"]) { this.ptr[name] = off; off += 8; }
    this.memory = new WebAssembly.Memory({ initial: Math.ceil(off / 65536) + 1 });
    this.bytes = off;
    const env = { memory: this.memory, memoryBase: 0, tableBase: 0, ...MATH };
    this.fx = {};
    for (const [type, { module }] of Object.entries(modules)) this.fx[type] = new WebAssembly.Instance(module, { env }).exports;
    this.f32 = new Float32Array(this.memory.buffer);
    this.i32 = new Int32Array(this.memory.buffer);
    for (const [key, inst] of Object.entries(this.insts)) {
      for (const dsp of inst.dsps) this.fx[inst.type].init(dsp, sampleRate);
      for (const [p, v] of Object.entries(params[key] ?? {})) this.setParam(inst, p, v);
    }
    this.instruments = Object.values(this.insts).filter((i) => i.instrument);
    this.chain = chain.map((k) => this.insts[k]);
    this.queue = [];
    this.stats = { blocks: 0, events: 0, errors: 0, lastError: "", maxActiveVoices: 0, memoryKB: Math.round(off / 1024), dspInstances: Object.values(this.insts).reduce((n, i) => n + i.dsps.length, 0) };
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  onMessage(msg) {
    if (msg.type === "events") {
      for (const ev of msg.events) this.queue.push(ev);
      this.queue.sort((a, b) => a.frame - b.frame);
    } else if (msg.type === "ping") this.port.postMessage({ id: msg.id, frame: currentFrame });
    else if (msg.type === "stats") this.port.postMessage({ id: msg.id, ...this.stats });
  }

  setParam(inst, path, value) {
    const i = inst.idx[path];
    if (i === undefined) return;
    for (const dsp of inst.dsps) this.fx[inst.type].setParamValue(dsp, i, value);
  }

  apply(ev, frame) {
    this.stats.events++;
    const inst = this.insts[ev.key];
    if (!inst) return;
    if (ev.param) return this.setParam(inst, ev.param, ev.value);
    const [st, note, vel] = ev.midi;
    const x = this.fx[inst.type];
    const on = (st & 0xf0) === 0x90 && vel > 0;
    if (on) {
      // Free voice, else the oldest one. A gated voice is closed now and reopened one frame
      // later, so the DSP sees a rising edge.
      const vs = inst.voices;
      let v = vs.findIndex((s) => !s.gate && frame - s.off > TAIL_S * sampleRate);
      if (v < 0) v = vs.findIndex((s) => !s.gate);
      if (v < 0) v = vs.reduce((best, s, k) => (s.on < vs[best].on ? k : best), 0);
      const s = vs[v], dsp = inst.dsps[v];
      x.setParamValue(dsp, inst.idx.freq, 440 * 2 ** ((note - 69) / 12));
      x.setParamValue(dsp, inst.idx.gain, vel / 127);
      if (s.gate) {
        x.setParamValue(dsp, inst.idx.gate, 0);
        this.queue.unshift({ key: ev.key, frame: frame + 1, voice: v });
      } else x.setParamValue(dsp, inst.idx.gate, 1);
      Object.assign(s, { note, gate: true, on: frame, off: Infinity });
    } else if (ev.voice !== undefined) {
      x.setParamValue(inst.dsps[ev.voice], inst.idx.gate, 1);
    } else {
      const s = inst.voices.find((s) => s.gate && s.note === note);
      if (!s) return;
      x.setParamValue(inst.dsps[inst.voices.indexOf(s)], inst.idx.gate, 0);
      Object.assign(s, { gate: false, off: frame });
    }
  }

  setPtr(name, pos) {
    const [l, r] = this.buf[name];
    this.i32[this.ptr[name] >> 2] = l + pos * 4;
    this.i32[(this.ptr[name] >> 2) + 1] = r + pos * 4;
  }

  process(_inputs, outputs) {
    try {
      this.render(outputs[0]);
    } catch (e) {
      this.stats.errors++;
      this.stats.lastError = String(e?.message ?? e);
    }
    return true;
  }

  render(out) {
    const f32 = this.f32, [aL, aR] = this.buf.A.map((b) => b >> 2), [tL, tR] = this.buf.T.map((b) => b >> 2);
    f32.fill(0, aL, aL + BLOCK); f32.fill(0, aR, aR + BLOCK);
    const start = currentFrame;
    let pos = 0, active = 0;
    while (pos < BLOCK) {
      while (this.queue.length && this.queue[0].frame <= start + pos) this.apply(this.queue.shift(), start + pos);
      const next = this.queue.length ? Math.min(BLOCK, Math.max(pos + 1, this.queue[0].frame - start)) : BLOCK;
      const n = next - pos;
      this.setPtr("Z", pos); this.setPtr("T", pos);
      for (const inst of this.instruments) {
        const x = this.fx[inst.type];
        for (let v = 0; v < inst.dsps.length; v++) {
          const s = inst.voices[v];
          if (!s.gate && start + pos - s.off > TAIL_S * sampleRate) continue;
          active++;
          x.compute(inst.dsps[v], n, this.ptr.Z, this.ptr.T);
          for (let k = pos; k < next; k++) { f32[aL + k] += f32[tL + k]; f32[aR + k] += f32[tR + k]; }
        }
      }
      pos = next;
    }
    this.stats.maxActiveVoices = Math.max(this.stats.maxActiveVoices, active);
    // Effects in series over the whole block, ping-ponging between A and B.
    let src = "A", dst = "B";
    for (const inst of this.chain) {
      this.setPtr(src, 0); this.setPtr(dst, 0);
      this.fx[inst.type].compute(inst.dsps[0], BLOCK, this.ptr[src], this.ptr[dst]);
      [src, dst] = [dst, src];
    }
    const [oL, oR] = this.buf[src].map((b) => b >> 2);
    out[0].set(f32.subarray(oL, oL + BLOCK));
    out[1]?.set(f32.subarray(oR, oR + BLOCK));
    this.stats.blocks++;
  }
}

registerProcessor("studio-engine", StudioEngine);
