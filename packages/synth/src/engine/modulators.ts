// The modulators of the patch bay (task A8-mod): an LFO, an envelope follower and a random source. A modulator is a node
// in any song patch (module id `lfo`, `envfollow` or `random`) with no audio: once per engine block the
// patch-bay runtime asks it for a value in unit space (0..1), and the cables of the bay carry that value to their targets
// (depth, range and curve are the cable's, not the modulator's).
//
// Rules, the same as for every other source of the bay:
//  - DETERMINISTIC. A value is a function of the song's position (playback seconds, or the beat inside the loop) and of the
//    note that last restarted it, never of wall time or of the chunk size; the runtime works at absolute block edges.
//    A seek gives a fresh engine, and the same value the playing engine had at that frame (free-running, no edit since).
//  - A rate edit never jumps. The parameters that set the speed (`rate_hz`, `sync`, `retrig`) re-anchor the phase at the next
//    block edge (the phase there is kept, the new rate continues from it). The price: an edit is not replayed by a seek,
//    which starts from the song's stored values again.
//  - The seed of the random values is the song's seed plus the owner and node ids, so two songs with one seed agree and
//    two nodes do not.
import { hash01 } from "./random-hash.ts";

export type ModType = "lfo" | "envfollow" | "random";
export const MOD_TYPES: readonly ModType[] = ["lfo", "envfollow", "random"];
export const isModType = (id: string): id is ModType => (MOD_TYPES as readonly string[]).includes(id);

export type ModParam = { label: string; unit: string; min: number; max: number; def: number; curve: "lin" | "log"; step?: number; choices?: string };

/** Note values of `sync` (1..10), in beats (a quarter note is 1): the same table as the delay's. 0 is free (Hz). */
export const SYNC_BEATS: readonly number[] = [0, 1, 1.5, 0.5, 0.75, 0.25, 0.375, 1 / 3, 2 / 3, 2, 1 / 6];
const SYNC_CHOICES = "0 free (Hz), 1 1/4, 2 1/4 dotted, 3 1/8, 4 1/8 dotted, 5 1/16, 6 1/16 dotted, 7 1/8 triplet, 8 1/4 triplet, 9 1/2, 10 1/16 triplet";
/** The LFO's bar divisions, appended after the ten note values (values are saved in songs: never renumber): sync 11..14 is a cycle of this many bars. */
export const BAR_SYNC: Readonly<Record<number, number>> = { 11: 1, 12: 2, 13: 4, 14: 8 };
const LFO_SYNC_CHOICES = `${SYNC_CHOICES}, 11 1 bar, 12 2 bars, 13 4 bars, 14 8 bars`;

export const LFO_SHAPES = ["sine", "triangle", "saw up", "saw down", "square", "sample and hold"] as const;

const RATE: ModParam = { label: "Rate", unit: "Hz", min: 0.01, max: 50, def: 1, curve: "log" };
const SYNC: ModParam = { label: "Sync", unit: "", min: 0, max: 10, def: 0, curve: "lin", step: 1, choices: SYNC_CHOICES };
const LFO_SYNC: ModParam = { ...SYNC, max: 14, choices: LFO_SYNC_CHOICES };
const RETRIG: ModParam = { label: "Retrigger", unit: "", min: 0, max: 1, def: 0, curve: "lin", step: 1, choices: "0 free-running from the song position, 1 restart on each note-on of the channel" };

export const MOD_PARAMS: Record<ModType, Record<string, ModParam>> = {
  lfo: {
    shape: { label: "Shape", unit: "", min: 0, max: 5, def: 0, curve: "lin", step: 1, choices: "0 sine, 1 triangle, 2 saw up, 3 saw down, 4 square, 5 sample and hold" },
    rate_hz: RATE, sync: LFO_SYNC,
    phase: { label: "Phase", unit: "", min: 0, max: 1, def: 0, curve: "lin" },
    retrig: RETRIG,
    smooth_ms: { label: "Smooth", unit: "ms", min: 0, max: 500, def: 0, curve: "lin" },
    anchor: { label: "Anchor", unit: "", min: 0, max: 1, def: 0, curve: "lin", step: 1, choices: "0 the song start (as before), 1 restart on each bar line (a note value of the tempo sync; not with retrigger)" },
  },
  envfollow: {
    attack_ms: { label: "Attack", unit: "ms", min: 1, max: 1000, def: 10, curve: "log" },
    release_ms: { label: "Release", unit: "ms", min: 1, max: 5000, def: 200, curve: "log" },
    floor_db: { label: "Floor", unit: "dB", min: -96, max: -6, def: -60, curve: "lin" },
  },
  random: {
    rate_hz: RATE, sync: SYNC, retrig: RETRIG,
    smooth_ms: { label: "Glide", unit: "ms", min: 0, max: 2000, def: 0, curve: "lin" },
  },
};

/** The parameters that set a modulator's speed: an edit re-anchors the phase. */
const TIMING = new Set(["rate_hz", "sync", "retrig", "anchor"]);

/** What a modulator needs to know about the song's clock at one block edge. */
export type ModClock = {
  /** Playback seconds (runs on through the loop). */
  seconds: number;
  /** Playback beat (runs on through the loop). */
  beat: number;
  /** Beat inside the song: the playback beat folded into the loop. */
  pos: number;
  bpm: number;
  /** Bars since beat 0 at `pos` (a whole number on a bar line; the meter map's own count), `barsPlay` the same for the playback beat, `barIndex` the whole bars of `pos` and `inBar` the beats since its bar line. Missing: 4/4 from `beat`/`pos`. */
  bars?: number;
  barsPlay?: number;
  barIndex?: number;
  inBar?: number;
};

export type ModPlan = {
  key: string;
  type: ModType;
  /** The instrument unit of the channel: its note-ons restart a retriggering modulator. */
  instrument?: string;
  /** The strip an envelope follower listens to (the post-fader level). */
  strip?: string;
  seed: number;
  params: Record<string, number>;
};

/** A string to an integer seed (FNV-1a). */
export function seedOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** The unit-space value of an LFO shape at phase `p` (0..1, one cycle); `held` is the value of the cycle for sample and hold. */
export function lfoShape(shape: number, p: number, held: number): number {
  switch (Math.round(shape)) {
    case 1: return 1 - Math.abs(2 * p - 1);
    case 2: return p;
    case 3: return 1 - p;
    case 4: return p < 0.5 ? 1 : 0;
    case 5: return held;
    default: return 0.5 - 0.5 * Math.cos(2 * Math.PI * p);
  }
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
type P = Record<string, number>;

export class Modulator {
  /** The last value, unit space. */
  value = 0;
  readonly key: string;
  readonly type: ModType;
  instrument?: string;
  strip?: string;
  seed: number;
  private p: P;
  /** Phase anchor: `phase0` cycles at clock reading `x0` (seconds when free, beats when synced). */
  private phase0 = 0;
  private x0 = 0;
  /** The bar the anchor was set in: a bar-anchored cycle keeps an edit's phase only until the next bar line. */
  private bar0: number | undefined;
  /** The frame of the note that last restarted the modulator (the hash input of its random values). */
  private noteFrame = 0;
  private pending?: P;
  private started = false;
  /** Envelope follower state. */
  private env = 0;

  constructor(plan: ModPlan, private dtMs: number) {
    this.key = plan.key; this.type = plan.type; this.seed = plan.seed;
    this.p = { ...Object.fromEntries(Object.entries(MOD_PARAMS[plan.type]).map(([k, s]) => [k, s.def])), ...plan.params };
    this.setPlan(plan);
  }

  /** The wiring of a new plan of the same structure (state is kept). */
  setPlan(plan: ModPlan) {
    this.instrument = plan.instrument; this.strip = plan.strip; this.seed = plan.seed;
  }

  paramValue(name: string): number | undefined { return (this.pending ?? this.p)[name]; }

  get retriggers() { return this.type !== "envfollow" && (this.pending ?? this.p).retrig! >= 0.5; }

  /** A parameter edit (an engine event). Speed parameters take effect at the next block edge, with the phase kept. */
  setParam(name: string, value: number) {
    if (!(name in MOD_PARAMS[this.type])) return;
    if (TIMING.has(name)) { this.pending = { ...(this.pending ?? this.p), [name]: value }; return; }
    this.p[name] = value;
    if (this.pending) this.pending[name] = value;
  }

  private sync(p: P) { return SYNC_BEATS[Math.round(p.sync ?? 0)] ?? 0; }
  /** Bars per cycle of a bar division (LFO sync 11..14), else 0. */
  private bars(p: P) { return this.type === "lfo" ? BAR_SYNC[Math.round(p.sync ?? 0)] ?? 0 : 0; }
  /** A note value restarting on each bar line (anchor 1; not with retrigger, which restarts on notes). */
  private anchored(p: P) { return this.type === "lfo" && (p.anchor ?? 0) >= 0.5 && p.retrig! < 0.5 && this.sync(p) > 0; }
  /** The clock reading the phase counts in: bars for a bar division, beats since the bar line when anchored, beats when synced, seconds when free. A synced, free-running modulator follows the loop; a retriggering one counts on. */
  private x(p: P, c: ModClock) {
    if (this.bars(p) > 0) return p.retrig! >= 0.5 ? (c.barsPlay ?? c.beat / 4) : (c.bars ?? c.pos / 4);
    if (this.anchored(p)) return c.inBar ?? c.pos % 4;
    return this.sync(p) > 0 ? (p.retrig! >= 0.5 ? c.beat : c.pos) : c.seconds;
  }
  /** Cycles per unit of `x`. */
  private rate(p: P) {
    const n = this.bars(p);
    if (n > 0) return 1 / n;
    const b = this.sync(p);
    return b > 0 ? 1 / b : Math.min(50, Math.max(0.01, p.rate_hz!));
  }
  /** Unwrapped phase (cycles) under parameters `p`, without the phase offset. */
  private cycles(p: P, c: ModClock) {
    if (this.anchored(p) && this.bar0 !== (c.barIndex ?? Math.floor(c.pos / 4))) return this.x(p, c) * this.rate(p); // a new bar line: the cycle restarts
    return this.phase0 + (this.x(p, c) - this.x0) * this.rate(p);
  }

  /** A note-on of the channel at clock `c` (the note's own frame): a retriggering modulator restarts its cycle there. */
  retrig(c: ModClock, frame: number) {
    if (!this.retriggers) return;
    if (this.pending) { this.p = { ...this.p, ...this.pending }; this.pending = undefined; }
    this.phase0 = 0;
    this.x0 = this.x(this.p, c);
    this.bar0 = c.barIndex ?? Math.floor(c.pos / 4);
    this.noteFrame = frame;
  }

  /**
   * The value at clock `c`. `advance` false reads without moving any state (a note-on in the middle of a block).
   * `peak` is the linear post-fader level of the follower's strip.
   */
  tick(c: ModClock, peak: number, advance = true): number {
    if (this.pending) {
      // Re-anchor: the phase here stays what the old speed made it; the new speed continues from it.
      const total = this.cycles(this.p, c);
      this.p = { ...this.p, ...this.pending };
      this.pending = undefined;
      this.phase0 = total;
      this.x0 = this.x(this.p, c);
      this.bar0 = c.barIndex ?? Math.floor(c.pos / 4);
    }
    const p = this.p;
    if (this.type === "envfollow") {
      const floor = Math.min(p.floor_db!, -1);
      const db = 20 * Math.log10(Math.max(peak, 1e-9));
      const target = clamp01((db - floor) / -floor);
      if (advance) {
        const tau = (target > this.env ? p.attack_ms! : p.release_ms!) / 2.2; // 10 to 90 % takes 2.2 time constants
        this.env = tau <= 0 ? target : this.env + (1 - Math.exp(-this.dtMs / tau)) * (target - this.env);
        this.value = this.env;
      }
      return this.env;
    }
    const total = this.cycles(p, c) + (this.type === "lfo" ? p.phase! : 0);
    const n = Math.floor(total), frac = total - n;
    let raw: number;
    if (this.type === "lfo") {
      const shape = Math.round(p.shape!);
      raw = lfoShape(shape, frac, shape === 5 ? hash01(this.seed, this.noteFrame, n) : 0);
      const smooth = p.smooth_ms!;
      if (smooth > 0 && (shape === 4 || shape === 5)) {
        if (!advance) return this.started ? this.value : raw;
        raw = this.started ? this.value + (1 - Math.exp(-this.dtMs / smooth)) * (raw - this.value) : raw;
      }
    } else {
      // Random: a new value each cycle, gliding from the last over `smooth_ms` (closed form, so a seek agrees).
      const v = hash01(this.seed, this.noteFrame, n);
      const glide = p.smooth_ms!;
      if (glide > 0) {
        const b = this.sync(p), period = b > 0 ? (b * 60) / c.bpm : 1 / this.rate(p);
        const w = Math.min(1, (frac * period * 1000) / glide);
        raw = hash01(this.seed, this.noteFrame, n - 1) * (1 - w) + v * w;
      } else raw = v;
    }
    if (advance) { this.value = raw; this.started = true; }
    return raw;
  }
}
