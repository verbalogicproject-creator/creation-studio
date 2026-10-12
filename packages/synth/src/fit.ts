// INV-036, the kick and bass fit: how long the kick's tail lasts against when the first bass note after it starts, and how much of
// the bass sits under that tail in the 30 to 120 Hz band. Pure maths on two power series (one value per hop), so one core serves
// the offline render (1 ms hops of band-limited samples) and the live analysis feed (about 21 ms hops of band powers).
//
// Reading of the verdict (the brief's words): clean = the bass note starts after the kick's tail has fallen 30 dB; tight = it starts
// inside the tail but sits more than 3 dB under the kick there; muddy = it starts inside the tail and is within 3 dB of the kick (or
// louder). The 30 to 120 Hz band is where both live, and the same band decides the tail, so a high click does not count.
import { SPECTRUM, bandHz } from "./engine/spectrum.ts";
import type { Song } from "./schema/song.ts";
import { unroll } from "./unroll.ts";

export const FIT_BAND = { lowHz: 30, highHz: 120 } as const;
/** How far below its peak the kick's tail must fall to count as over (dB). */
export const TAIL_DB = 30;
/** A level counts as "sounding" when it is within this many dB of the signal's own peak. */
export const ONSET_DB = 30;
/** The overlap is tight when the bass is more than this far under the kick inside the tail (dB). */
export const TIGHT_DB = 3;
/** Below this power (linear, a full-scale sine is 0.5) a track is taken to be silent. */
const SILENT = 1e-9;

export type FitVerdict = "clean" | "tight" | "muddy" | "unknown";

export type Fit = {
  verdict: FitVerdict;
  /** The kick's onset, ms into the series. */
  kickAtMs: number;
  /** How long the kick's tail lasts from its onset to 30 dB under its peak, ms (at least this, when `tailOpen`). */
  tailMs: number;
  /** True when the series ended before the tail finished falling. */
  tailOpen: boolean;
  /** When the first bass note after the kick starts, counted from the kick's onset, ms; undefined when no bass note follows before the next kick. */
  bassStartMs: number | undefined;
  /** How long the bass starts inside the kick's tail, ms (0 when clean). */
  overlapMs: number;
  /** The bass's level against the kick's across the overlap, dB (negative = under the kick); undefined when there is no overlap. */
  overlapDb: number | undefined;
  /** Why the verdict is "unknown", in words. */
  note?: string;
};

const db = (p: number) => 10 * Math.log10(Math.max(1e-30, p));

/** Indices where the series rises through `thr` from below (a hit's start). */
function risings(p: ArrayLike<number>, thr: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.length; i++) if (p[i]! >= thr && (i === 0 ? false : p[i - 1]! < thr)) out.push(i);
  if (p.length > 0 && p[0]! >= thr) out.unshift(0);
  return out;
}

/**
 * The fit from two power series on the same grid (`hopMs` apart). `hit` picks the kick hit: a number counts from the first, "last"
 * takes the last one whose tail is closed (else the last one), which is what the live view wants.
 */
export function fitFromPower(kick: ArrayLike<number>, bass: ArrayLike<number>, hopMs: number, hit: number | "last" = 0): Fit {
  const n = Math.min(kick.length, bass.length);
  let kPeak = 0, bPeak = 0;
  for (let i = 0; i < n; i++) { kPeak = Math.max(kPeak, kick[i]!); bPeak = Math.max(bPeak, bass[i]!); }
  const none = (note: string): Fit => ({ verdict: "unknown", kickAtMs: 0, tailMs: 0, tailOpen: false, bassStartMs: undefined, overlapMs: 0, overlapDb: undefined, note });
  if (kPeak < SILENT) return none("The kick is silent here, so there is nothing to fit the bass against.");
  if (bPeak < SILENT) return none("The bass is silent here, so it cannot clash with the kick.");
  const kOn = kPeak * 10 ** (-ONSET_DB / 10), bOn = bPeak * 10 ** (-ONSET_DB / 10);
  const hits = risings(kick.length === n ? kick : Array.from(kick).slice(0, n), kOn);
  if (hits.length === 0) return none("No kick hit found.");
  const tailEnd = (from: number, until: number) => {
    // The hit's own peak, then the first hop after it that is TAIL_DB under that peak.
    let pk = 0, at = from;
    const peakWindow = Math.min(until, from + Math.max(2, Math.round(40 / hopMs)));
    for (let i = from; i < peakWindow; i++) if (kick[i]! > pk) { pk = kick[i]!; at = i; }
    const thr = pk * 10 ** (-TAIL_DB / 10);
    for (let i = at; i < until; i++) if (kick[i]! <= thr) return { end: i, open: false };
    return { end: until, open: true };
  };
  const bounds = (k: number) => hits[k + 1] ?? n;
  let k: number;
  if (hit === "last") {
    k = hits.length - 1;
    if (tailEnd(hits[k]!, bounds(k)).open && k > 0) k--;
  } else k = Math.min(hit, hits.length - 1);
  const from = hits[k]!, until = bounds(k);
  const tail = tailEnd(from, until);
  // The first bass note after the kick: already sounding at the kick's onset counts as starting there.
  let bassAt: number | undefined;
  if (bass[from]! >= bOn) bassAt = from;
  else for (let i = from + 1; i < until; i++) if (bass[i]! >= bOn && bass[i - 1]! < bOn) { bassAt = i; break; }
  const base = { kickAtMs: from * hopMs, tailMs: (tail.end - from) * hopMs, tailOpen: tail.open, bassStartMs: bassAt === undefined ? undefined : (bassAt - from) * hopMs };
  if (bassAt === undefined || bassAt >= tail.end) return { ...base, verdict: "clean", overlapMs: 0, overlapDb: undefined };
  let ke = 0, be = 0;
  for (let i = bassAt; i < tail.end; i++) { ke += kick[i]!; be += bass[i]!; }
  const overlapDb = db(be) - db(ke);
  return { ...base, verdict: overlapDb < -TIGHT_DB ? "tight" : "muddy", overlapMs: (tail.end - bassAt) * hopMs, overlapDb };
}

/** Two biquads (high-pass then low-pass, RBJ, Q 0.7071) as one pass: deterministic, the same on every machine. */
function bandLimit(x: Float32Array, sr: number): Float64Array {
  const make = (type: "hp" | "lp", hz: number) => {
    const w = (2 * Math.PI * hz) / sr, c = Math.cos(w), a = Math.sin(w) / (2 * Math.SQRT1_2), a0 = 1 + a;
    const b = type === "hp" ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [(1 - c) / 2, 1 - c, (1 - c) / 2];
    return { b0: b[0]! / a0, b1: b[1]! / a0, b2: b[2]! / a0, a1: (-2 * c) / a0, a2: (1 - a) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
  };
  const stages = [make("hp", FIT_BAND.lowHz), make("hp", FIT_BAND.lowHz), make("lp", FIT_BAND.highHz), make("lp", FIT_BAND.highHz)];
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let v = x[i]!;
    for (const s of stages) {
      const y = s.b0 * v + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
      s.x2 = s.x1; s.x1 = v; s.y2 = s.y1; s.y1 = y; v = y;
    }
    out[i] = v;
  }
  return out;
}

/** The length of the moving mean-square (ms): one period of 50 Hz, so a bass or kick tone leaves no ripple in its own envelope. */
export const SMOOTH_MS = 20;

/** The 30 to 120 Hz power of a signal, a trailing moving mean-square of `SMOOTH_MS` read every `hopMs` (offline). */
export function bandPowerSeries(signal: Float32Array, sampleRate: number, hopMs = 1): Float64Array {
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000)), win = Math.max(hop, Math.round((sampleRate * SMOOTH_MS) / 1000));
  const y = bandLimit(signal, sampleRate);
  const cum = new Float64Array(y.length + 1);
  for (let i = 0; i < y.length; i++) cum[i + 1] = cum[i]! + y[i]! * y[i]!;
  const out = new Float64Array(Math.floor(y.length / hop));
  for (let h = 0; h < out.length; h++) {
    const end = (h + 1) * hop, start = Math.max(0, end - win);
    out[h] = (cum[end]! - cum[start]!) / win;
  }
  return out;
}

/** The fit of a kick signal and a bass signal (mono, the same sample rate and length or the shorter one counts). Deterministic. */
export function measureFit(kick: Float32Array, bass: Float32Array, sampleRate: number, hit: number | "last" = 0): Fit {
  const hopMs = 1;
  return fitFromPower(bandPowerSeries(kick, sampleRate, hopMs), bandPowerSeries(bass, sampleRate, hopMs), hopMs, hit);
}

// ---------- the live reader ----------

/** The 30 to 120 Hz power (linear) of one analysis-feed row of band levels in dB, a full-scale sine being 0 dB. */
export function feedBandPower(bandsDb: ArrayLike<number>): number {
  let p = 0;
  for (let i = 0; i < SPECTRUM.BANDS && i < bandsDb.length; i++) {
    const hz = bandHz(i);
    if (hz >= FIT_BAND.lowHz && hz <= FIT_BAND.highHz) p += 10 ** (bandsDb[i]! / 10);
  }
  return p;
}

/** The hop of the analysis feed, ms. */
export const feedHopMs = (sampleRate: number) => (SPECTRUM.HOP / sampleRate) * 1000;

/** A rolling window of the two units' band power, fed one feed row at a time; `fit()` measures the latest finished kick hit. */
export class LiveFit {
  private kick: number[] = [];
  private bass: number[] = [];
  constructor(readonly hopMs: number, readonly keep = 192) {}
  push(kickBandsDb: ArrayLike<number>, bassBandsDb: ArrayLike<number>) {
    this.kick.push(feedBandPower(kickBandsDb));
    this.bass.push(feedBandPower(bassBandsDb));
    if (this.kick.length > this.keep) { this.kick.shift(); this.bass.shift(); }
  }
  get length() { return this.kick.length; }
  reset() { this.kick = []; this.bass = []; }
  fit(): Fit { return fitFromPower(this.kick, this.bass, this.hopMs, "last"); }
}

// ---------- the words ----------

const ms = (v: number) => `${Math.round(v)} ms`;

/** The lamp's short label. */
export const fitLabel = (f: Fit): string => (f.verdict === "clean" ? "Clean" : f.verdict === "tight" ? "Tight" : f.verdict === "muddy" ? "Muddy" : "No reading");

/** The sentence a hover or focus shows, with the numbers. */
export function fitSentence(f: Fit): string {
  if (f.verdict === "unknown") return f.note ?? "No reading yet.";
  const tail = `The kick's tail lasts ${f.tailOpen ? "at least " : ""}${ms(f.tailMs)}`;
  if (f.bassStartMs === undefined) return `${tail}; no bass note starts before the next kick.`;
  const start = `the first bass note starts at ${ms(f.bassStartMs)}`;
  if (f.verdict === "clean") return `${tail}; ${start}, after the tail is gone. Nothing overlaps.`;
  const under = f.overlapDb! < 0 ? `${Math.abs(f.overlapDb!).toFixed(1)} dB under the kick` : `${f.overlapDb!.toFixed(1)} dB over the kick`;
  return `${tail}; ${start}. ${ms(f.overlapMs)} overlap, the bass ${under} in the 30 to 120 Hz band.`;
}

/** The usual fixes, as text only; none for a clean fit. */
export function fitFixes(f: Fit): string[] {
  if (f.verdict !== "tight" && f.verdict !== "muddy") return [];
  return ["Shorten the kick's decay.", "Start the first bass note later.", "Put a sidechain on the bass."];
}

// ---------- which tracks, which bar ----------

/** The song's kick and bass tracks: the channel that plays the Kick module (else one named kick), and the one that plays Psy Bass (else one named bass). */
export function fitChannels(song: Song): { kick: string | undefined; bass: string | undefined } {
  const plays = (c: Song["channels"][number], id: string) => c.instrument?.nodes.some((n) => n.module.id === id) ?? false;
  const pick = (module: string, name: RegExp) => (song.channels.find((c) => plays(c, module)) ?? song.channels.find((c) => name.test(c.name)))?.id;
  return { kick: pick("kick", /kick/i), bass: pick("psybass", /bass/i) };
}

/** The first 4-beat bar (beat to start from) where the kick hits and a bass note follows within the same bar; 0 when there is none. */
export function fitBar(song: Song, kick: string, bass: string): number {
  const tl = unroll(song).timeline;
  const k = tl.tracks.find((t) => t.id === kick)?.notes ?? [], b = tl.tracks.find((t) => t.id === bass)?.notes ?? [];
  for (const kn of k) {
    const bar = Math.floor(kn.time / 4) * 4;
    if (b.some((bn) => bn.time > kn.time && bn.time < bar + 4)) return bar;
  }
  return 0;
}
