// The feedback ring (DK1b spike, `docs/reviews/how-it-works-2026-10-11.md` §7.4): an exact delay of N
// samples whose READ happens before its WRITE in each block, so a feedback edge can feed a node that
// runs earlier in the same block. N must be at least the block length (the planner enforces
// `minFeedback`), so the samples a block reads were all written by earlier blocks. Output equals the
// input N samples ago, at any chunk size; a seek or stop clears it. Feedback edges also carry a gain
// below unity and a soft-clip guard (`guard`), so a loop with gain cannot run away.
export const FEEDBACK_MAX_GAIN = 0.98;

export class RingDelay {
  private buf: Float32Array[];
  private w = 0;

  constructor(readonly delay: number, readonly channels = 2) {
    if (!Number.isInteger(delay) || delay < 1) throw new Error(`A ring delay needs a whole number of samples ≥ 1 (got ${delay}).`);
    this.buf = Array.from({ length: channels }, () => new Float32Array(delay));
  }

  /** The delayed signal for the next `n` samples (n ≤ delay), before this block's input is written. */
  read(out: Float32Array[], n: number) {
    if (n > this.delay) throw new Error(`Read ${n} samples from a ${this.delay}-sample ring: feedback needs a delay of at least a block.`);
    const len = this.delay;
    for (let c = 0; c < this.channels; c++) {
      const b = this.buf[c]!, o = out[c]!;
      for (let i = 0, r = this.w; i < n; i++, r = r + 1 === len ? 0 : r + 1) o[i] = b[r]!;
    }
  }

  /** This block's input, written after every reader ran. */
  write(input: Float32Array[], n: number) {
    const len = this.delay;
    for (let c = 0; c < this.channels; c++) {
      const b = this.buf[c]!, x = input[c]!;
      for (let i = 0, w = this.w; i < n; i++, w = w + 1 === len ? 0 : w + 1) b[w] = x[i]!;
    }
    this.w = (this.w + n) % len;
  }

  clear() {
    for (const b of this.buf) b.fill(0);
    this.w = 0;
  }
}

/** A feedback edge's level: its gain capped below unity, then a soft clip (tanh) that keeps a loop bounded. */
export function guard(x: Float32Array, n: number, gain: number) {
  const g = Math.max(-FEEDBACK_MAX_GAIN, Math.min(FEEDBACK_MAX_GAIN, gain));
  for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i]! * g);
}
