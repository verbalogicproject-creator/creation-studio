import { WasmEQ } from "./wasm.mjs";

class ProEQProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { module, meta, params } = options.processorOptions;
    this.eq = new WasmEQ(module, meta, sampleRate, 128);
    this.eq.set(params);
    this.listenEQ = new WasmEQ(module, meta, sampleRate, 128);
    this.listen = null; this.listenGain = 0; this.listenPole = Math.exp(-1 / (.02 * sampleRate));
    this.rings = Array.from({ length: 4 }, () => new Float32Array(8192));
    this.zeros = new Float32Array(128); this.head = 0; this.since = 0; this.resolution = 4096; this.visible = true;
    this.match = null; this.inPeak = 0; this.outPeak = 0;
    this.port.onmessage = ({ data }) => {
      if (data.destroy) { this.destroyed = true; return; }
      if (data.params) this.eq.set(data.params);
      if ("listen" in data) {
        this.listen = data.listen;
        if (data.listen) this.lastListen = data.listen;
        if (this.listen) this.listenEQ.set({ b1_on: 1, b1_type: 5, b1_freq: data.listen.freq, b1_q: data.listen.q, b1_stereo: 0 });
      }
      if (data.config) { this.visible = data.visible; this.resolution = data.resolution; }
      if (data.match) this.match = { left: Math.round(5 * sampleRate), pre: 0, post: 0, frames: 0 };
      if (data.cancelMatch) this.match = null;
    };
  }
  process(inputs, outputs) {
    if (this.destroyed) return false;
    const input = inputs[0], output = outputs[0];
    const left = input[0] ?? this.zeros, right = input[1] ?? left, count = output[0].length;
    const wet = this.eq.compute(left, right, count);
    let listen;
    if (this.listen || this.listenGain > 1e-5) listen = this.listenEQ.compute(left, right, count);
    let preE = 0, postE = 0;
    for (let i = 0; i < count; i++) {
      const l = left[i], r = right[i], wl = wet[0][i], wr = wet[1][i];
      let auditionL = wl, auditionR = wr;
      if (listen) {
        const dl = l - listen[0][i], dr = r - listen[1][i];
        const mode = this.lastListen?.stereo ?? 0;
        auditionL = mode === 0 ? dl : mode === 1 ? (dl + dr) * .5 : (dl - dr) * .5;
        auditionR = mode === 0 ? dr : auditionL;
      }
      this.listenGain = (this.listen ? 1 : 0) + this.listenPole * (this.listenGain - (this.listen ? 1 : 0));
      output[0][i] = wl + this.listenGain * (auditionL - wl);
      output[1][i] = wr + this.listenGain * (auditionR - wr);
      this.inPeak = Math.max(this.inPeak, Math.abs(l), Math.abs(r)); this.outPeak = Math.max(this.outPeak, Math.abs(wl), Math.abs(wr));
      preE += (l * l + r * r) * .5; postE += (wl * wl + wr * wr) * .5;
      if (this.visible) {
        this.rings[0][this.head] = l; this.rings[1][this.head] = r;
        this.rings[2][this.head] = wl; this.rings[3][this.head] = wr;
      }
      this.head = (this.head + 1) % 8192;
    }
    if (this.match) {
      if (preE / count > 1e-6) { this.match.pre += preE; this.match.post += postE; this.match.frames += count; }
      this.match.left -= count;
      if (this.match.left <= 0) { this.port.postMessage({ matched: this.match }); this.match = null; }
    }
    this.since += count;
    if (this.since >= sampleRate / 30) {
      this.since = 0;
      this.port.postMessage({ meters: [this.inPeak, this.outPeak] }); this.inPeak = this.outPeak = 0;
      if (this.visible) {
        const channels = this.rings.map(ring => {
          const data = new Float32Array(this.resolution), start = (this.head - this.resolution + 8192) % 8192;
          for (let i = 0; i < data.length; i++) data[i] = ring[(start + i) % 8192];
          return data;
        });
        this.port.postMessage({ channels, sr: sampleRate }, channels.map(c => c.buffer));
      }
    }
    return true;
  }
}
registerProcessor("proeq", ProEQProcessor);
