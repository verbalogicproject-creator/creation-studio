// Studio engine core: runs many Faust DSP instances in ONE shared WASM memory.
// Chrome on arm64 can only reserve a handful of WASM memories per page (LABS.md §18), so each
// module type is instantiated once and every voice or effect instance is a region of the
// memory, passed as the `dsp` pointer to the module's exported functions.
// The same core runs in the AudioWorklet (live), in render-ahead Workers and offline, so
// all three produce the same samples. It has no globals: the host passes frames and rate.

export const BLOCK = 128;
const SLEEP_AFTER = 2048; // frames of silence after note-off before a voice sleeps
const SLEEP_LEVEL = 1e-5; // -100 dBFS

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

export class EngineCore {
  /**
   * @param {{ modules: Record<string, {module: WebAssembly.Module, meta: any}>,
   *   instances: {key: string, type: string, voices?: number}[], chain: string[],
   *   params?: Record<string, Record<string, number>>, sampleRate: number }} opts
   */
  constructor({ modules, instances, chain, params = {}, sampleRate }) {
    this.sampleRate = sampleRate;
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
        voices: dsps.map(() => ({ note: -1, gate: false, on: 0, asleep: true, quiet: 0 })),
      };
    }
    // Four stereo buffers (A, B = bus ping-pong, T = voice out, Z = silence) and their pointer arrays.
    this.buf = {};
    for (const name of ["A", "B", "T", "Z"]) { this.buf[name] = [off, off + BLOCK * 4]; off += BLOCK * 8; }
    this.ptr = {};
    for (const name of ["A", "B", "T", "Z"]) { this.ptr[name] = off; off += 8; }
    this.memory = new WebAssembly.Memory({ initial: Math.ceil(off / 65536) + 1 });
    const env = { memory: this.memory, memoryBase: 0, tableBase: 0, ...MATH };
    this.fx = {};
    for (const type of new Set(instances.map((i) => i.type))) this.fx[type] = new WebAssembly.Instance(modules[type].module, { env }).exports;
    this.f32 = new Float32Array(this.memory.buffer);
    this.i32 = new Int32Array(this.memory.buffer);
    for (const [key, inst] of Object.entries(this.insts)) {
      for (const dsp of inst.dsps) this.fx[inst.type].init(dsp, sampleRate);
      for (const [p, v] of Object.entries(params[key] ?? {})) this.setParam(inst, p, v);
    }
    this.instruments = Object.values(this.insts).filter((i) => i.instrument);
    this.chain = chain.map((k) => this.insts[k]);
    this.queue = [];
    /** Optional hook, called after the instruments and before the chain: (busL, busR, startFrame, n). */
    this.mixIn = null;
    this.stats = { blocks: 0, events: 0, activeVoices: 0, maxActiveVoices: 0, memoryKB: Math.round(off / 1024), dspInstances: Object.values(this.insts).reduce((n, i) => n + i.dsps.length, 0) };
  }

  /** events: {key, frame, midi: [status, note, vel]} | {key, frame, param, value} */
  push(events) {
    for (const ev of events) this.queue.push(ev);
    this.queue.sort((a, b) => a.frame - b.frame);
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
    const x = this.fx[inst.type];
    if (ev.voice !== undefined) return x.setParamValue(inst.dsps[ev.voice], inst.idx.gate, 1);
    const [st, note, vel] = ev.midi;
    if ((st & 0xf0) === 0x90 && vel > 0) {
      // A sleeping voice, else a released one, else the oldest. A gated voice is closed now
      // and reopened one frame later, so the DSP sees a rising edge.
      const vs = inst.voices;
      let v = vs.findIndex((s) => s.asleep);
      if (v < 0) v = vs.findIndex((s) => !s.gate);
      if (v < 0) v = vs.reduce((best, s, k) => (s.on < vs[best].on ? k : best), 0);
      const s = vs[v], dsp = inst.dsps[v];
      x.setParamValue(dsp, inst.idx.freq, 440 * 2 ** ((note - 69) / 12));
      x.setParamValue(dsp, inst.idx.gain, vel / 127);
      if (s.gate) {
        x.setParamValue(dsp, inst.idx.gate, 0);
        this.queue.unshift({ key: ev.key, frame: frame + 1, voice: v });
      } else x.setParamValue(dsp, inst.idx.gate, 1);
      Object.assign(s, { note, gate: true, on: frame, asleep: false, quiet: 0 });
    } else {
      const s = inst.voices.find((s) => s.gate && s.note === note);
      if (!s) return;
      x.setParamValue(inst.dsps[inst.voices.indexOf(s)], inst.idx.gate, 0);
      s.gate = false;
    }
  }

  setPtr(name, pos) {
    const [l, r] = this.buf[name];
    this.i32[this.ptr[name] >> 2] = l + pos * 4;
    this.i32[(this.ptr[name] >> 2) + 1] = r + pos * 4;
  }

  /** Render n frames starting at `start` into out[0], out[1] (from offset `at`). Any n. */
  render(start, n, out, at = 0) {
    for (let done = 0; done < n; ) {
      const len = Math.min(BLOCK, n - done);
      const [oL, oR] = this.renderBlock(start + done, len);
      out[0].set(this.f32.subarray(oL, oL + len), at + done);
      out[1]?.set(this.f32.subarray(oR, oR + len), at + done);
      done += len;
    }
  }

  renderBlock(start, len) {
    const f32 = this.f32, [aL, aR] = this.buf.A.map((b) => b >> 2), [tL, tR] = this.buf.T.map((b) => b >> 2);
    f32.fill(0, aL, aL + len); f32.fill(0, aR, aR + len);
    let pos = 0;
    while (pos < len) {
      while (this.queue.length && this.queue[0].frame <= start + pos) this.apply(this.queue.shift(), start + pos);
      const next = this.queue.length ? Math.min(len, Math.max(pos + 1, this.queue[0].frame - start)) : len;
      const n = next - pos;
      this.setPtr("Z", pos); this.setPtr("T", pos);
      for (const inst of this.instruments) {
        const x = this.fx[inst.type];
        for (let v = 0; v < inst.dsps.length; v++) {
          const s = inst.voices[v];
          if (s.asleep) continue;
          x.compute(inst.dsps[v], n, this.ptr.Z, this.ptr.T);
          let peak = 0;
          for (let k = pos; k < next; k++) {
            const l = f32[tL + k], r = f32[tR + k];
            f32[aL + k] += l; f32[aR + k] += r;
            const a = l > 0 ? l : -l;
            if (a > peak) peak = a;
          }
          // A released voice that stays silent goes to sleep until its next note.
          if (!s.gate && peak < SLEEP_LEVEL) { if ((s.quiet += n) >= SLEEP_AFTER) s.asleep = true; }
          else s.quiet = 0;
        }
      }
      pos = next;
    }
    let active = 0;
    for (const inst of this.instruments) for (const s of inst.voices) if (!s.asleep) active++;
    this.stats.activeVoices = active;
    this.stats.maxActiveVoices = Math.max(this.stats.maxActiveVoices, active);
    this.mixIn?.(f32.subarray(aL, aL + len), f32.subarray(aR, aR + len), start, len);
    // Effects in series, ping-ponging between A and B.
    let src = "A", dst = "B";
    for (const inst of this.chain) {
      this.setPtr(src, 0); this.setPtr(dst, 0);
      this.fx[inst.type].compute(inst.dsps[0], len, this.ptr[src], this.ptr[dst]);
      [src, dst] = [dst, src];
    }
    this.stats.blocks++;
    return this.buf[src].map((b) => b >> 2);
  }
}
