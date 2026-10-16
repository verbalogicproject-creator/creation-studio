// INV-013: raw insert PCM only crosses the render boundary. FFTs run in the reader's realm.
import { BLOCK, type AudioTap } from "../engine/core.ts";
import { SPECTRUM, SpectrumTap } from "../engine/spectrum.ts";

export type TapSide = "pre" | "post";
export const TAP_LIMIT = 4; // Four signal taps: two faces with input + output.
export type TapRing = { data: SharedArrayBuffer; stamps: SharedArrayBuffer; epoch: SharedArrayBuffer; cap: number };
export type TapViews = { data: Float32Array; stamps: BigInt64Array; epoch: Int32Array; cap: number };
export type AudioTapLease = { readonly closed: boolean; ring: TapRing; stop(): void };
export const tapViews = (ring: TapRing): TapViews => ({ data: new Float32Array(ring.data), stamps: new BigInt64Array(ring.stamps), epoch: new Int32Array(ring.epoch), cap: ring.cap });

export function createTapRing(cap: number): TapRing {
  if (cap < SPECTRUM.SIZE || (cap & (cap - 1))) throw new Error("Tap capacity must be a power of two >= FFT size.");
  const ring = { data: new SharedArrayBuffer(cap * 2 * 4), stamps: new SharedArrayBuffer(cap / BLOCK * 8), epoch: new SharedArrayBuffer(4), cap };
  resetTap(tapViews(ring));
  return ring;
}

export function resetTap(v: TapViews) {
  for (let row = 0; row < v.stamps.length; row++) Atomics.store(v.stamps, row, -1n);
  Atomics.add(v.epoch, 0, 1);
}

/** Called for an event span (never crossing an absolute engine block). No FFT or allocation. */
export function copyTap(v: TapViews, pcm: Float32Array, left: number, right: number, n: number, frame: number) {
  // Ring time need not have the same block phase as engine time after a seek.
  for (let done = 0; done < n;) {
    const at = frame + done, offset = at & (v.cap - 1), count = Math.min(n - done, BLOCK - (at % BLOCK));
    const row = Math.floor(offset / BLOCK);
    const contiguous = at % BLOCK === 0 || Atomics.load(v.stamps, row) === BigInt(at);
    Atomics.store(v.stamps, row, -1n);
    for (let k = 0; k < count; k++) {
      v.data[offset + k] = pcm[left + done + k]!;
      v.data[v.cap + offset + k] = pcm[right + done + k]!;
    }
    Atomics.store(v.stamps, row, contiguous ? BigInt(at + count) : -1n);
    done += count;
  }
}

/** Exact, complete FFT window ending at `end` (hop-aligned audible ring time). Reject overwritten/incomplete rows. */
export function readTap(v: TapViews, end: number, left: Float32Array, right: Float32Array): boolean {
  const epoch = Atomics.load(v.epoch, 0), start = end - left.length;
  if (start < 0 || end % BLOCK || left.length % BLOCK) return false;
  for (let k = 0; k < left.length; k += BLOCK) {
    const at = start + k, offset = at & (v.cap - 1), row = offset / BLOCK, stamp = BigInt(at + BLOCK);
    if (Atomics.load(v.stamps, row) !== stamp) return false;
    left.set(v.data.subarray(offset, offset + BLOCK), k);
    right.set(v.data.subarray(v.cap + offset, v.cap + offset + BLOCK), k);
    if (Atomics.load(v.stamps, row) !== stamp) return false;
  }
  return epoch === Atomics.load(v.epoch, 0);
}

/** Page-side leases. Tokens make stale/double stop harmless even after a slot is reused. */
export class TapPool {
  private slots = new Map<number, { stop(): void }>();
  constructor(private cap: number, private sampleRate: number, private heard: () => number,
    private send: (slot: number, key: string | null, side: TapSide, ring?: TapRing) => void) {}
  get size() { return this.slots.size; }
  open(key: string, side: TapSide) {
    if (this.size >= TAP_LIMIT) return undefined;
    let slot = 0;
    while (this.slots.has(slot)) slot++;
    const ring = createTapRing(this.cap), v = tapViews(ring), fft = new SpectrumTap(this.sampleRate);
    const left = new Float32Array(SPECTRUM.SIZE), right = new Float32Array(SPECTRUM.SIZE), out = new Float32Array(SPECTRUM.BANDS);
    let closed = false, last = -1, epoch = -1;
    const lease = {
      get closed() { return closed; },
      read: (): Float32Array | undefined => {
        if (closed) return undefined;
        const end = Math.floor(this.heard() / SPECTRUM.HOP) * SPECTRUM.HOP;
        const current = Atomics.load(v.epoch, 0);
        if (end === last && current === epoch) return out;
        if (!readTap(v, end, left, right)) return undefined;
        fft.analyseWindow(left, right, out);
        last = end; epoch = current;
        return out;
      },
      stop: () => {
        if (closed) return;
        closed = true;
        this.slots.delete(slot);
        this.send(slot, null, side);
      },
    };
    this.slots.set(slot, lease);
    this.send(slot, key, side, ring);
    return lease;
  }
  /** A raw PCM lease for a worklet that performs its own analysis. It consumes the same four-slot budget as spectrum readers. */
  openAudio(key: string, side: TapSide): AudioTapLease | undefined {
    if (this.size >= TAP_LIMIT) return undefined;
    let slot = 0;
    while (this.slots.has(slot)) slot++;
    const ring = createTapRing(this.cap);
    let closed = false;
    const lease: AudioTapLease = {
      get closed() { return closed; },
      ring,
      stop: () => {
        if (closed) return;
        closed = true;
        this.slots.delete(slot);
        this.send(slot, null, side);
      },
    };
    this.slots.set(slot, lease);
    this.send(slot, key, side, ring);
    return lease;
  }
  close() { for (const lease of this.slots.values()) lease.stop(); }
}

export function tapWriter(v: TapViews, toRingFrame: (frame: number) => number): AudioTap {
  return (pcm, left, right, n, frame) => copyTap(v, pcm, left, right, n, toRingFrame(frame));
}
