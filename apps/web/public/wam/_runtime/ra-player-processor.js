// Render-ahead player: the only work on the audio thread is copying from the ring buffer.
// It waits until `prime` frames are buffered, then counts every quantum it has to leave silent.
class RenderAheadPlayer extends AudioWorkletProcessor {
  constructor({ processorOptions: { data, idx, cap, prime } }) {
    super();
    this.data = new Float32Array(data);
    this.idx = new Int32Array(idx);
    this.cap = cap;
    this.prime = prime;
    this.primed = false;
  }

  process(_inputs, outputs) {
    const out = outputs[0], n = out[0].length, idx = this.idx;
    const w = Atomics.load(idx, 0), r = Atomics.load(idx, 1), avail = w - r;
    if (!this.primed) {
      if (avail < this.prime) return true;
      this.primed = true;
    }
    if (avail < n) { Atomics.add(idx, 2, 1); return true; }
    const p = r % this.cap, first = Math.min(n, this.cap - p);
    for (let c = 0; c < 2; c++) {
      const o = out[c] ?? out[0], base = c * this.cap;
      o.set(this.data.subarray(base + p, base + p + first));
      if (first < n) o.set(this.data.subarray(base, base + n - first), first);
    }
    Atomics.store(idx, 1, r + n);
    Atomics.notify(idx, 1);
    if (avail - n < Atomics.load(idx, 3)) Atomics.store(idx, 3, avail - n);
    return true;
  }
}

registerProcessor("studio-ra-player", RenderAheadPlayer);
