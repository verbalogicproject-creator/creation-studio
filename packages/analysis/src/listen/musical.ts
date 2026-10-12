// AL1: the musical layer of the listening report. What is played, where, how tight, and which bars repeat, all measured
// from the signal with our own DSP (dsp.ts: stft, keyOfProfile) and nothing else: no model, no dependency, no cloud.
//
// Everything works on a mono signal at 44.1 kHz and a list of bar spans (seconds), so the same code serves a file whose bars
// came from measured beats and a song render whose bars came from the song's own tempo and meter map.
import { keyOfProfile, stft } from "../dsp.ts";

export type BarSpan = { start: number; end: number; /** 1/16 slots in the bar (16 in 4/4). */ sixteenths: number; /** Beats in the bar (chord windows). */ beats: number };

export type Bands = { subDb: number | null; lowDb: number | null; lowMidDb: number | null; highMidDb: number | null; airDb: number | null };
export type Chord = { name: string; confidence: number };

export type BarMusic = {
  bands: Bands;
  crestDb: number | null;
  onsets: number;
  onsetsPerSecond: number | null;
  /** Signed mean and spread (standard deviation) of the onsets' offsets from the 1/16 grid, in ms, after the file's own latency bias is removed. */
  timing: { meanMs: number; spreadMs: number } | null;
  /** The late share of off-beat 1/16s: mean lateness of the odd 1/16 slots as a fraction of one 1/16 (0 straight, about 0.33 a triplet feel). */
  swing: number | null;
  chord: Chord | null;
  /** Key of the 8 bars around this one (bars i-3 to i+4). */
  key: Chord | null;
  /** 0-based index of the earlier bar this one repeats, or null. */
  repeatOfIndex: number | null;
  /** Beats of this bar where kick and bass share the sub (and beats where a kick was strong enough to judge). */
  subOverlap: { shared: number; judged: number } | null;
  /** Combined sub + low power in dB (the series the drop and breakdown rules read). */
  bassDb: number | null;
  /** Normalised chroma of the bar (12 values, C first); for repeats and key. */
  chroma: number[];
};

export type Groove = { swing: number | null; biasMs: number | null; onsets: number };

const SR = 44100;
const FLOOR_DB = -100;
const db = (p: number) => Math.max(FLOOR_DB, 10 * Math.log10(p + 1e-12));
const r1 = (v: number) => Number(v.toFixed(1));
const r2 = (v: number) => Number(v.toFixed(2));
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2; };

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const pitchClassName = (pc: number) => NAMES[((pc % 12) + 12) % 12]!;

// ---------- chords ----------

const TEMPLATES: { suffix: string; pcs: number[] }[] = [
  { suffix: "", pcs: [0, 4, 7] }, { suffix: "m", pcs: [0, 3, 7] }, { suffix: "sus2", pcs: [0, 2, 7] }, { suffix: "sus4", pcs: [0, 5, 7] }, { suffix: "5", pcs: [0, 7] },
];

/** The best-fitting chord of a 12-value chroma (C first): cosine against major, minor, sus2, sus4 and power templates in all 12 roots. null when the chroma is empty. */
export function chordOf(chroma: number[]): Chord | null {
  const norm = Math.hypot(...chroma);
  if (!(norm > 1e-9)) return null;
  const scored: { name: string; s: number }[] = [];
  for (let root = 0; root < 12; root++) {
    for (const t of TEMPLATES) {
      let dot = 0;
      for (const p of t.pcs) dot += chroma[(root + p) % 12]!;
      scored.push({ name: pitchClassName(root) + t.suffix, s: dot / (norm * Math.sqrt(t.pcs.length)) });
    }
  }
  scored.sort((a, b) => b.s - a.s);
  const best = scored[0]!, second = scored[1]!;
  return { name: best.name, confidence: r2(Math.min(1, Math.max(0, 0.5 * best.s + 3 * (best.s - second.s)))) };
}

// ---------- band energies ----------

const BAND_EDGES = [0, 60, 250, 2000, 6000, SR / 2] as const;

function bandSeries(x: Float32Array): { times: Float64Array; power: Float64Array[] } {
  const size = 4096, hop = 1024, binHz = SR / size;
  const edge = BAND_EDGES.map((hz) => Math.ceil(hz / binHz));
  const times: number[] = [];
  const power: number[][] = [[], [], [], [], []];
  const scale = 16 / (3 * size * size); // sine of amplitude A through a Hann window: sum of one-sided |X|^2 = 3 N^2 A^2 / 32, so power A^2 / 2 = 16 / (3 N^2) * sum
  stft(x, size, hop, (mag, t) => {
    times.push((t * hop + size / 2) / SR);
    for (let b = 0; b < 5; b++) {
      let e = 0;
      for (let k = Math.max(1, edge[b]!); k < Math.min(size / 2, edge[b + 1]!); k++) e += mag[k]! * mag[k]!;
      power[b]!.push(e * scale);
    }
  });
  return { times: Float64Array.from(times), power: power.map((p) => Float64Array.from(p)) };
}

// ---------- onsets ----------

/** Onset times in seconds, to about a millisecond: a log-spectral flux picks the frames, the 1 ms energy rise inside each places the attack. */
export function fineOnsets(x: Float32Array): number[] {
  const size = 1024, hop = 128;
  const flux: number[] = [];
  let prev: Float64Array | null = new Float64Array(238); // silence before the file, so a note on the first frame is an onset
  const kLo = 2, kHi = 240; // ~43 Hz to ~10 kHz
  stft(x, size, hop, (mag) => {
    const cur = new Float64Array(kHi - kLo);
    let f = 0;
    for (let k = kLo; k < kHi; k++) {
      cur[k - kLo] = Math.log1p(1000 * mag[k]!);
      if (prev) f += Math.max(0, cur[k - kLo]! - prev[k - kLo]!);
    }
    flux.push(f / (kHi - kLo));
    prev = cur;
  });
  const n = flux.length;
  if (n < 3) return [];
  let gmax = 0;
  for (const v of flux) gmax = Math.max(gmax, v);
  if (!(gmax > 0)) return [];
  // Local mean over +-0.3 s by prefix sums.
  const cs = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cs[i + 1] = cs[i]! + flux[i]!;
  const w = Math.round(0.3 * SR / hop), nb = Math.round(0.03 * SR / hop), gap = Math.round(0.04 * SR / hop);
  const picks: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const v = flux[i]!;
    if (v < 0.08 * gmax) continue;
    const a = Math.max(0, i - w), b = Math.min(n, i + w + 1);
    if (v < 1.8 * ((cs[b]! - cs[a]!) / (b - a)) + 0.04 * gmax) continue;
    let isMax = true;
    for (let j = Math.max(0, i - nb); j <= Math.min(n - 1, i + nb) && isMax; j++) if (flux[j]! > v || (flux[j]! === v && j < i)) isMax = false;
    if (!isMax) continue;
    if (picks.length && i - picks.at(-1)! < gap) continue;
    picks.push(i);
  }
  // Refine in the time domain: 1 ms blocks of absolute value; the steepest rise inside the frame's span is the attack.
  const blk = Math.round(SR / 1000);
  const out: number[] = [];
  for (const i of picks) {
    const s0 = i * hop - blk * 2, s1 = Math.min(x.length, i * hop + size + hop);
    const nbk = Math.floor((s1 - Math.max(0, s0)) / blk);
    if (nbk < 4) continue;
    // 2 ms RMS every 1 ms; the attack is where the rise first passes a quarter of the way from the span's floor to its peak.
    const o0 = Math.max(0, s0), e: number[] = [];
    for (let j = 0; j < nbk; j++) { let q2 = 0; const o = o0 + j * blk, m = Math.min(2 * blk, x.length - o); for (let q = 0; q < m; q++) q2 += x[o + q]! * x[o + q]!; e.push(m > 0 ? Math.sqrt(q2 / m) : 0); }
    const floor = Math.min(...e.slice(0, 4)), top = Math.max(...e);
    let best = 0;
    while (best < nbk - 1 && e[best]! < floor + 0.25 * (top - floor)) best++;
    out.push((Math.max(0, s0) + best * blk) / SR);
  }
  return out;
}

// ---------- chroma ----------

function frameChromas(x: Float32Array): { times: number[]; chromas: number[][] } {
  const size = 8192, hop = 2048, binHz = SR / size;
  const lo = Math.ceil(60 / binHz), hi = Math.floor(2400 / binHz);
  const frames: { peaks: { midi: number; w: number }[]; top: number }[] = [];
  const times: number[] = [];
  stft(x, size, hop, (mag, t) => {
    times.push((t * hop + size / 2) / SR);
    let top = 0;
    for (let k = lo; k <= hi; k++) top = Math.max(top, mag[k]!);
    const peaks: { midi: number; w: number }[] = [];
    if (top > 0) {
      for (let k = lo + 1; k < hi; k++) {
        const m = mag[k]!;
        if (m <= mag[k - 1]! || m < mag[k + 1]! || m < top * 0.05) continue;
        const a = Math.log(mag[k - 1]! + 1e-12), b = Math.log(m + 1e-12), c = Math.log(mag[k + 1]! + 1e-12);
        const d = (0.5 * (a - c)) / (a - 2 * b + c || 1);
        peaks.push({ midi: 69 + 12 * Math.log2(((k + d) * binHz) / 440), w: Math.sqrt(m / top) });
      }
    }
    frames.push({ peaks, top });
  });
  let maxTop = 0;
  for (const f of frames) maxTop = Math.max(maxTop, f.top);
  // Tuning from the whole signal's peaks (a circular mean of the fractional semitone), as in dsp.chroma.
  let cx = 0, cy = 0;
  for (const f of frames) if (f.top >= maxTop * 0.01) for (const p of f.peaks) { const a = 2 * Math.PI * (p.midi - Math.round(p.midi)); cx += p.w * Math.cos(a); cy += p.w * Math.sin(a); }
  const offset = Math.atan2(cy, cx) / (2 * Math.PI);
  const chromas = frames.map((f) => {
    const c = new Array(12).fill(0) as number[];
    if (f.top < maxTop * 0.01) return c; // below -40 dB of the loudest frame: silence, not harmony
    // Weight a frame by its own level too (square root of amplitude), so a faint tail does not outvote the chord it came from.
    const lvl = Math.sqrt(f.top / maxTop);
    for (const p of f.peaks) c[(((Math.round(p.midi - offset) % 12) + 12) % 12)]! += p.w * lvl;
    return c;
  });
  return { times, chromas };
}

const normalise = (v: number[]) => { const s = v.reduce((a, b) => a + b, 0); return s > 1e-9 ? v.map((x) => x / s) : v.map(() => 0); };
const cosine = (a: number[], b: number[]) => { const na = Math.hypot(...a), nb = Math.hypot(...b); return na > 1e-9 && nb > 1e-9 ? a.reduce((s, v, i) => s + v * b[i]!, 0) / (na * nb) : 0; };

// ---------- the sub-band overlap rule ----------

/** The sub band (under 60 Hz) as a 20 ms RMS series at a 5 ms hop. */
function subEnvelope(x: Float32Array): Float64Array {
  const biquad = (q: number) => {
    const w0 = (2 * Math.PI * 60) / SR, alpha = Math.sin(w0) / (2 * q), c = Math.cos(w0);
    const a0 = 1 + alpha;
    return { b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - alpha) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
  };
  const stages = [biquad(0.5412), biquad(1.3066)]; // a 4th-order Butterworth
  const blk = Math.round(SR * 0.005), nb = Math.floor(x.length / blk);
  const pow = new Float64Array(nb);
  // A DC blocker (about 10 Hz) first: a slow drift or offset is not bass, and would hold the "sub" up.
  let dcX = 0, dcY = 0;
  for (let i = 0; i < nb * blk; i++) {
    const xi = x[i]!;
    dcY = xi - dcX + 0.9986 * dcY; dcX = xi;
    let v = dcY;
    for (const s of stages) {
      const y = s.b0 * v + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
      s.x2 = s.x1; s.x1 = v; s.y2 = s.y1; s.y1 = y; v = y;
    }
    pow[Math.floor(i / blk)]! += v * v;
  }
  const env = new Float64Array(nb);
  for (let i = 0; i < nb; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - 3); j <= i; j++) { s += pow[j]!; c++; } env[i] = Math.sqrt(s / (c * blk)); }
  return env;
}

/**
 * Per bar, on each beat where a kick stands out in the sub band (its peak just after the beat is within 6 dB of the bar's strongest and at least twice
 * the level the sub holds between the hits), ask whether something else keeps the sub up between the hits: the quietest point of the beat after the kick has
 * gone is still within 8 dB of the level the sub holds, and that level is not negligible (within 30 dB of the kick). A bass that is gated or rolls between
 * rests, as the psy roll does, leaves deep gaps; a held bass under the kick does not. A simple rule over one band (a 20 ms RMS of the signal under 60 Hz),
 * not a source separation.
 */
function subOverlaps(x: Float32Array, bars: BarSpan[]): ({ shared: number; judged: number } | null)[] {
  const env = subEnvelope(x), step = 0.005;
  const at = (t: number) => env[Math.min(env.length - 1, Math.max(0, Math.round(t / step)))] ?? 0;
  const peakIn = (t0: number, t1: number) => { let m = 0; for (let t = t0; t <= t1; t += step) m = Math.max(m, at(t)); return m; };
  return bars.map((bar) => {
    const beatLen = (bar.end - bar.start) / bar.beats;
    if (beatLen < 0.15) return null;
    const beats = Array.from({ length: bar.beats }, (_, i) => {
      const t0 = bar.start + i * beatLen, next = t0 + beatLen;
      const hold: number[] = [], after: number[] = [];
      for (let t = t0 + 0.15 * beatLen; t <= next - 0.06 * beatLen; t += step) hold.push(at(t));
      for (let t = t0 + 0.3 * beatLen; t <= next - 0.02; t += step) after.push(at(t));
      return { peak: peakIn(t0 - 0.01, t0 + 0.08), hold: median(hold), low: after.length ? Math.min(...after) : 0, complete: next <= x.length / SR };
    });
    const top = Math.max(...beats.map((b) => b.peak));
    if (!(top > 10 ** (-60 / 20))) return null;
    const judged = beats.filter((b) => b.complete && b.peak >= top * 0.5 && b.peak >= 2 * b.hold);
    return { judged: judged.length, shared: judged.filter((b) => b.hold >= b.peak * 0.03 && b.low >= b.hold * 0.4).length };
  });
}

// ---------- the whole musical pass ----------

export function musicalBars(x: Float32Array, bars: BarSpan[]): { bars: BarMusic[]; groove: Groove } {
  // Band energies.
  const bs = bandSeries(x);
  const bandPower = bars.map((bar) => {
    const sums = [0, 0, 0, 0, 0];
    let c = 0;
    for (let i = 0; i < bs.times.length; i++) {
      const t = bs.times[i]!;
      if (t < bar.start || t >= bar.end) continue;
      for (let b = 0; b < 5; b++) sums[b]! += bs.power[b]![i]!;
      c++;
    }
    return c ? sums.map((s) => s / c) : null;
  });

  // Onsets and the groove, with the file's own latency bias taken from the on-the-8th slots.
  const onsetT = fineOnsets(x);
  type Hit = { slot: number; dev: number; slotMs: number };
  const hits: Hit[][] = bars.map(() => []);
  const raw: number[] = [];
  const barOf = (t: number, bar: BarSpan) => t >= bar.start - (bar.end - bar.start) / bar.sixteenths / 2 && t < bar.end - (bar.end - bar.start) / bar.sixteenths / 2;
  let cursor = 0;
  for (const t of onsetT) {
    while (cursor < bars.length - 1 && t >= bars[cursor]!.end - (bars[cursor]!.end - bars[cursor]!.start) / bars[cursor]!.sixteenths / 2) cursor++;
    const bar = bars[cursor];
    if (!bar || !barOf(t, bar)) continue;
    const slotLen = (bar.end - bar.start) / bar.sixteenths;
    const slot = Math.round((t - bar.start) / slotLen);
    const dev = (t - (bar.start + slot * slotLen)) * 1000;
    hits[cursor]!.push({ slot, dev, slotMs: slotLen * 1000 });
    if (slot % 2 === 0) raw.push(dev);
  }
  const allDev = hits.flat().map((h) => h.dev);
  const bias = raw.length >= 3 ? median(raw) : allDev.length ? median(allDev) : 0;
  const swingAll: number[] = [];

  // Chords, key and repeats from beat-synchronous chroma.
  const fc = frameChromas(x);
  const beatChroma = (bar: BarSpan) => {
    const L = (bar.end - bar.start) / bar.beats;
    const sum = new Array(12).fill(0) as number[];
    for (let b = 0; b < bar.beats; b++) {
      const v = new Array(12).fill(0) as number[];
      for (let i = 0; i < fc.times.length; i++) {
        const t = fc.times[i]!;
        if (t < bar.start + b * L || t >= bar.start + (b + 1) * L) continue;
        for (let k = 0; k < 12; k++) v[k]! += fc.chromas[i]![k]!;
      }
      const nv = normalise(v);
      for (let k = 0; k < 12; k++) sum[k]! += nv[k]!;
    }
    return sum;
  };
  const barChroma = bars.map(beatChroma);
  const overlaps = subOverlaps(x, bars);

  const rows: BarMusic[] = bars.map((bar, i) => {
    const bp = bandPower[i];
    const bands: Bands = bp ? { subDb: r1(db(bp[0]!)), lowDb: r1(db(bp[1]!)), lowMidDb: r1(db(bp[2]!)), highMidDb: r1(db(bp[3]!)), airDb: r1(db(bp[4]!)) } : { subDb: null, lowDb: null, lowMidDb: null, highMidDb: null, airDb: null };
    const a = Math.floor(bar.start * SR), b = Math.min(x.length, Math.floor(bar.end * SR));
    let peak = 0, sq = 0;
    for (let k = a; k < b; k++) { const v = x[k]!; peak = Math.max(peak, Math.abs(v)); sq += v * v; }
    const rms = b > a ? Math.sqrt(sq / (b - a)) : 0;
    const hs = hits[i]!;
    const devs = hs.map((h) => h.dev - bias);
    const mean = devs.length ? devs.reduce((s, v) => s + v, 0) / devs.length : 0;
    const spread = devs.length > 1 ? Math.sqrt(devs.reduce((s, v) => s + (v - mean) ** 2, 0) / devs.length) : 0;
    const odd = hs.filter((h) => h.slot % 2 === 1);
    const swing = odd.length >= 2 ? odd.reduce((s, h) => s + (h.dev - bias) / h.slotMs, 0) / odd.length : null;
    if (swing !== null) swingAll.push(...odd.map((h) => (h.dev - bias) / h.slotMs));
    const nz = barChroma[i]!.some((v) => v > 1e-9);
    return {
      bands, crestDb: rms > 1e-6 ? r1(20 * Math.log10(peak / rms)) : null,
      onsets: hs.length, onsetsPerSecond: bar.end > bar.start ? r2(hs.length / (bar.end - bar.start)) : null,
      timing: hs.length ? { meanMs: r1(mean), spreadMs: r1(spread) } : null, swing: swing === null ? null : r2(swing),
      chord: nz && (bp ? db(bp.reduce((s, v) => s + v, 0)) > -70 : false) ? chordOf(barChroma[i]!) : null,
      key: null, repeatOfIndex: null, subOverlap: overlaps[i] ?? null,
      bassDb: bp ? r1(db(bp[0]! + bp[1]!)) : null,
      chroma: normalise(barChroma[i]!),
    };
  });

  // Key over time: the 8 bars around each bar.
  for (let i = 0; i < rows.length; i++) {
    const sum = new Array(12).fill(0) as number[];
    for (let j = Math.max(0, i - 3); j <= Math.min(rows.length - 1, i + 4); j++) for (let k = 0; k < 12; k++) sum[k]! += barChroma[j]![k]!;
    if (sum.some((v) => v > 1e-9) && rows[i]!.chord) { const k = keyOfProfile(sum); rows[i]!.key = { name: `${k.key} ${k.scale}`, confidence: k.strength }; }
  }

  // Repeats: a bar whose chroma, band profile and onset count match an earlier bar.
  const total = (r: BarMusic) => (r.bands.subDb === null ? -100 : db(["subDb", "lowDb", "lowMidDb", "highMidDb", "airDb"].reduce((s, k) => s + 10 ** ((r.bands[k as keyof Bands] ?? -100) / 10), 0)));
  const loud = rows.map((r) => total(r) > -60 && r.chord !== null);
  const clamp = (v: number | null) => Math.max(-70, v ?? -70);
  for (let i = 1; i < rows.length; i++) {
    if (!loud[i]) continue;
    let best = -1, bestSim = 0.96;
    for (let j = 0; j < i; j++) {
      if (!loud[j]) continue;
      const sim = cosine(rows[i]!.chroma, rows[j]!.chroma);
      if (sim < bestSim + (best < 0 ? 0 : 0.005)) continue;
      const bi = rows[i]!.bands, bj = rows[j]!.bands;
      const keys: (keyof Bands)[] = ["subDb", "lowDb", "lowMidDb", "highMidDb", "airDb"];
      const diff = keys.reduce((s, k) => s + Math.abs(clamp(bi[k]) - clamp(bj[k])), 0) / keys.length;
      const oi = rows[i]!.onsets, oj = rows[j]!.onsets;
      if (diff > 3.5 || Math.abs(oi - oj) > Math.max(2, 0.25 * Math.max(oi, oj))) continue;
      best = j; bestSim = sim;
    }
    if (best >= 0) rows[i]!.repeatOfIndex = best;
  }

  return { bars: rows, groove: { swing: swingAll.length >= 2 ? r2(swingAll.reduce((s, v) => s + v, 0) / swingAll.length) : null, biasMs: allDev.length ? r1(bias) : null, onsets: onsetT.length } };
}

/** Rules over the bar series for the events that need the musical columns: the drop, the breakdown and the kick/bass overlap. */
export function musicEvents(rows: { bar: number; startSeconds: number; bassDb: number | null; onsetsPerSecond: number | null; subOverlap: { shared: number; judged: number } | null }[]): { kind: "bass-drop" | "breakdown" | "overlap"; bar: number; atSeconds: number; text: string }[] {
  const events: { kind: "bass-drop" | "breakdown" | "overlap"; bar: number; atSeconds: number; text: string }[] = [];
  const at = (i: number) => rows[i]!;
  // The drop: the largest rise of sub + low energy, with an onset density that jumps with it.
  let bestRise = 6, bestAt = -1;
  for (let i = 1; i < rows.length; i++) {
    const a = at(i - 1), b = at(i);
    if (a.bassDb === null || b.bassDb === null || a.onsetsPerSecond === null || b.onsetsPerSecond === null) continue;
    const rise = b.bassDb - a.bassDb;
    if (rise >= bestRise && b.onsetsPerSecond >= Math.max(1.3 * a.onsetsPerSecond, a.onsetsPerSecond + 1)) { bestRise = rise; bestAt = i; }
  }
  if (bestAt >= 0) {
    const a = at(bestAt - 1), b = at(bestAt);
    events.push({ kind: "bass-drop", bar: b.bar, atSeconds: b.startSeconds, text: `the drop at bar ${b.bar}: sub+low +${bestRise.toFixed(0)} dB, onsets ${a.onsetsPerSecond!.toFixed(1)} to ${b.onsetsPerSecond!.toFixed(1)} per s` });
  }
  // The breakdown: low energy 12 dB under the track's strong level for 4 bars or more.
  const lows = rows.map((r) => r.bassDb).filter((v): v is number => v !== null && v > -80).sort((a, b) => a - b);
  if (lows.length >= 8) {
    const ref = lows[Math.floor(lows.length * 0.8)]!;
    let i = 0;
    while (i < rows.length) {
      if ((at(i).bassDb ?? -100) <= ref - 12) {
        let j = i;
        while (j + 1 < rows.length && (at(j + 1).bassDb ?? -100) <= ref - 12) j++;
        if (j - i + 1 >= 4) events.push({ kind: "breakdown", bar: at(i).bar, atSeconds: at(i).startSeconds, text: `breakdown bars ${at(i).bar}-${at(j).bar}: sub+low at least 12 dB down for ${j - i + 1} bars` });
        i = j + 1;
      } else i++;
    }
  }
  // Kick and bass sharing the sub: runs of bars where at least three quarters of the judged kicks have the sub held right up to the next one.
  const flagged = rows.map((r) => r.subOverlap !== null && r.subOverlap.judged >= 2 && r.subOverlap.shared >= Math.ceil(0.75 * r.subOverlap.judged));
  for (let i = 0; i < rows.length; i++) {
    if (!flagged[i]) continue;
    let j = i;
    while (j + 1 < rows.length && flagged[j + 1]) j++;
    events.push({ kind: "overlap", bar: at(i).bar, atSeconds: at(i).startSeconds, text: `kick and bass overlap in the sub, bars ${at(i).bar}${j > i ? `-${at(j).bar}` : ""}: the sub never lets go between the kicks (no gaps)` });
    i = j;
  }
  return events.sort((a, b) => a.bar - b.bar);
}
