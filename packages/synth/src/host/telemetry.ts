/** Ratios of chunk wall time to audio time. No allocations in record(); messages are throttled separately. */
export type CpuStats = { load: number; loadPeak: number; ringMs: number; underruns: number };
export class RenderTelemetry {
  load = 0;
  loadLong = 0;
  private initialized = false;
  private lastPost = -Infinity;
  // Monotonic deque: ample for 10 seconds of 128-frame chunks even at 192 kHz.
  private times = new Float64Array(32768);
  private peaks = new Float64Array(32768);
  private head = 0;
  private tail = 0;
  private expire(now: number) {
    while (this.head < this.tail && this.times[this.head & 32767]! < now - 10_000) this.head++;
  }
  record(now: number, renderMs: number, audioMs: number) {
    const load = Math.max(0, renderMs) / audioMs;
    if (!this.initialized) { this.load = this.loadLong = load; this.initialized = true; }
    else {
      this.load += (load - this.load) * (1 - Math.exp(-audioMs / 500));
      this.loadLong += (load - this.loadLong) * (1 - Math.exp(-audioMs / 3000));
    }
    this.expire(now);
    while (this.tail > this.head && this.peaks[(this.tail - 1) & 32767]! <= load) this.tail--;
    if (this.tail - this.head === 32768) this.head++;
    this.times[this.tail & 32767] = now;
    this.peaks[this.tail++ & 32767] = load;
  }
  peak(now: number): number {
    this.expire(now);
    return this.head < this.tail ? this.peaks[this.head & 32767]! : 0;
  }
  shouldPost(now: number): boolean {
    if (now - this.lastPost < 250) return false;
    this.lastPost = now;
    return true;
  }
}
