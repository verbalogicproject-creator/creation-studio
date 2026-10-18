// SPDX-License-Identifier: Apache-2.0
// Raw selected-track source for Ears. The render Worker owns writes; this reader only
// accepts fully stamped engine blocks and follows the same heard cursor as studio-player.
import { BLOCK, RING, load, tapViews, views, type Shared, type TapRing } from "@creation-studio/synth";

declare class AudioWorkletProcessor { readonly port: MessagePort; }

type Options = { processorOptions: { shared: Shared; ring: TapRing; heardFrames: number } };
declare function registerProcessor(name: string, processor: { new(options: Options): AudioWorkletProcessor }): void;

class EarsTapPlayer extends AudioWorkletProcessor {
  private shared: ReturnType<typeof views>;
  private tap: ReturnType<typeof tapViews>;
  private heardFrames: number;
  constructor(options: Options) {
    super();
    this.shared = views(options.processorOptions.shared);
    this.tap = tapViews(options.processorOptions.ring);
    this.heardFrames = options.processorOptions.heardFrames;
    // A selected-track change only replaces the producer ring. Keep this reader and the downstream
    // analysis worklet alive, so changing desk focus does not rebuild two AudioWorkletNodes.
    this.port.onmessage = ({ data }) => {
      if (data?.type !== "source") return;
      this.shared = views(data.shared as Shared);
      this.tap = tapViews(data.ring as TapRing);
      this.heardFrames = data.heardFrames as number;
    };
  }
  private complete(start: number, n: number) {
    if (start < 0) return false;
    for (let at = start, left = n; left > 0;) {
      const offset = at & (this.tap.cap - 1), inBlock = at % BLOCK;
      const count = Math.min(left, BLOCK - inBlock, this.tap.cap - offset);
      if (Atomics.load(this.tap.stamps, Math.floor(offset / BLOCK)) !== BigInt(at - inBlock + BLOCK)) return false;
      at += count; left -= count;
    }
    return true;
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const out = outputs[0] ?? [], left = out[0], right = out[1];
    if (!left) return true;
    left.fill(0); right?.fill(0);
    const n = left.length, end = load(this.shared, RING.READ) - this.heardFrames, start = end - n;
    const epoch = Atomics.load(this.tap.epoch, 0);
    if (!this.complete(start, n)) return true;
    for (let at = start, to = 0; to < n;) {
      const offset = at & (this.tap.cap - 1), count = Math.min(n - to, this.tap.cap - offset);
      left.set(this.tap.data.subarray(offset, offset + count), to);
      right?.set(this.tap.data.subarray(this.tap.cap + offset, this.tap.cap + offset + count), to);
      at += count; to += count;
    }
    // A rebuild resets stamps and increments epoch. Do not let a racing reset leak old PCM.
    if (epoch !== Atomics.load(this.tap.epoch, 0) || !this.complete(start, n)) { left.fill(0); right?.fill(0); }
    return true;
  }
}

registerProcessor("studio-ears-tap-player", EarsTapPlayer);
