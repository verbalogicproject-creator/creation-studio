// The render-ahead target: how many milliseconds of audio the Worker keeps in the ring ahead of the
// player. The UI asks for a value (short while a control is touched, longer while only listening);
// this policy adds a floor that rises when the player runs dry and falls slowly after a clean
// stretch, so a phone that cannot keep 100 ms ahead settles on an amount it can.
//
// Pure and deterministic: no timers, no shared memory. The caller passes the clock and the player's
// underrun counter, so a Node test drives it with made-up numbers (see RenderAhead and ring.ts for
// the Worker side that feeds it).

export type AheadFloorOptions = {
  /** The floor never goes below this (ms). Default 200: LABS 22, what this phone needs. */
  minMs: number;
  /** Nor above this (ms): what the ring can hold. */
  maxMs: number;
  /** How much the floor rises per burst of underruns (ms). Default 100. */
  raiseMs: number;
  /**
   * Underruns that arrive within this time of a rise belong to the same burst: the buffer is still
   * refilling to the new floor. A burst that outlasts it raises the floor again. Default 300.
   */
  settleMs: number;
  /** How much the floor falls after each clean period (ms). Default 100. */
  lowerMs: number;
  /** A period without underruns, this long, lowers the floor by `lowerMs`; then again after each further one. Default 10 000. */
  cleanMs: number;
  /**
   * Remember where it ran dry: after an underrun at floor F, a clean period never lowers it below F + `lowerMs` again. Off by
   * default (the phone's main floor returns to its minimum after a passing hiccup, LABS §22); the shared monitor's short floor
   * learns, or it walks back into the same dropout every couple of clean periods (task L: 3 a minute at 20–35 ms).
   */
  learn?: boolean;
};

export const AHEAD_DEFAULTS = { minMs: 200, raiseMs: 100, settleMs: 300, lowerMs: 100, cleanMs: 10_000 } as const;

export class AheadFloor {
  private readonly o: AheadFloorOptions;
  private floor: number;
  private seen: number | undefined; // the underrun count at the last update
  private lastRaise = -Infinity;
  private lastEvent = -Infinity; // the last underrun or floor change: a clean period is counted from here
  private learned: number; // with `learn`, the lowest floor a clean period may return to

  constructor(opts: Partial<AheadFloorOptions> & Pick<AheadFloorOptions, "maxMs">) {
    const o = { ...AHEAD_DEFAULTS, ...opts };
    // A ring too small for the minimum caps it: the floor can't ask for more than the ring holds.
    this.o = { ...o, minMs: Math.min(o.minMs, o.maxMs) };
    this.floor = this.o.minMs;
    this.learned = this.o.minMs;
  }

  /** The floor now (ms). */
  get ms(): number {
    return this.floor;
  }

  /**
   * Feed the clock (ms, any origin) and the player's running underrun count; returns the floor (ms).
   * The first call only records the count, so a counter that is already above zero is not a burst.
   */
  update(nowMs: number, underruns: number): number {
    const o = this.o;
    if (this.seen === undefined || underruns < this.seen) {
      this.seen = underruns;
      if (this.lastEvent === -Infinity) this.lastEvent = nowMs;
      return this.floor;
    }
    if (underruns > this.seen) {
      this.seen = underruns;
      this.lastEvent = nowMs;
      if (nowMs - this.lastRaise >= o.settleMs && this.floor < o.maxMs) {
        // Learn only from a real rise, from the floor that ran dry, and never above the new floor (a second underrun of the same
        // burst must not lock the floor up).
        const dry = this.floor;
        this.floor = Math.min(o.maxMs, this.floor + o.raiseMs);
        if (o.learn) this.learned = Math.min(this.floor, Math.max(this.learned, dry + o.lowerMs));
        this.lastRaise = nowMs;
      }
    } else if (this.floor > this.learned && nowMs - this.lastEvent >= o.cleanMs) {
      this.floor = Math.max(this.learned, this.floor - o.lowerMs);
      this.lastEvent = nowMs;
    }
    return this.floor;
  }
}

/** The target actually used: what the UI asked for, unless the floor is higher, and never more than the ring holds. Any one unit (ms or frames). */
export const effectiveAhead = (requested: number, floor: number, limit = Infinity): number => Math.min(Math.max(requested, floor), limit);

/**
 * How much must be buffered before the player (re)starts: half the floor, and never less than four
 * quanta. It follows the floor, so after a dropout on a struggling device playback waits for a real
 * cushion instead of restarting on the last few frames.
 */
export const primeFramesFor = (floorFrames: number, quantum = 128): number => Math.max(quantum * 4, Math.round(floorFrames / 2));
