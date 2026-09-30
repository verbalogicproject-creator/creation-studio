// The root note of a sample chunk (A5-tune): which MIDI note the Sample Synth should call "the sample as recorded".
// Runs the same pitch tracker as sing-to-notes (McLeod, pitch.ts) over the whole chunk and takes the median of the
// voiced frames. Pure TypeScript, no DOM: the page and Node use it alike.
import { trackPitch, type PitchFrame } from "./pitch.ts";

export interface RootResult {
  /** The nearest MIDI note (an integer), 60 when nothing pitched was found. */
  midi: number;
  /** How far the chunk is from that note, -50..+50 (positive = sharp). */
  cents: number;
  /** 0..1: how sure the tracker is (voiced share of the sounding frames, and how steady the pitch is). */
  confidence: number;
  /** confidence >= PITCHED_CONFIDENCE: the chunk has a pitch worth calling a root. */
  pitched: boolean;
}

/** `pitched` is `confidence >= 0.6`. */
export const PITCHED_CONFIDENCE = 0.6;

/** A frame counts as voiced when the tracker found a period and the period is clear. */
const VOICED_CLARITY = 0.85;
/** A frame counts as sounding when it is at least this share of the loudest frame (a decaying tail is not held against the chunk). */
const SOUNDING = 0.1;
/** The pitch must stay within this many cents of the median for a frame to count as steady. */
const STEADY_CENTS = 50;
const TRACK_MIN_HZ = 40;
const TRACK_MAX_HZ = 2000;

const midiOfHz = (hz: number) => 69 + 12 * Math.log2(hz / 440);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/** Magnitude of `x` (Hann-windowed) at `hz`, the largest of three bins within 1.5 percent (a little drift or detuning is allowed). */
function partial(x: Float32Array, sampleRate: number, hz: number): number {
  let best = 0;
  for (const f of [hz * 0.985, hz, hz * 1.015]) {
    const w = 2 * Math.PI * f / sampleRate, c = 2 * Math.cos(w);
    let s1 = 0, s2 = 0;
    const n = x.length;
    for (let i = 0; i < n; i++) {
      const s = x[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))) + c * s1 - s2;
      s2 = s1; s1 = s;
    }
    best = Math.max(best, Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)));
  }
  return best;
}

/**
 * How well the tracker's fundamental is carried by the sound itself: a real tone has energy at f0 (or at worst at 2 f0).
 * A chord or two unrelated tones make the tracker find a common "virtual" period far below them; the lowest partial of
 * such a sound sits at the 3rd harmonic or higher of that period, or on no harmonic at all. 1 when the fundamental is there, 0.5 at the 2nd, 0.2 beyond.
 */
function fundamentalSupport(x: Float32Array, sampleRate: number, f0: number): number {
  const top = Math.min(12, Math.floor((0.45 * sampleRate) / f0));
  const mags: number[] = [];
  for (let k = 1; k <= top; k++) mags.push(partial(x, sampleRate, k * f0));
  const max = Math.max(...mags);
  if (max <= 0) return 0;
  const lowest = mags.findIndex((m) => m >= 0.15 * max) + 1;
  return lowest === 1 ? 1 : lowest === 2 ? 0.5 : 0.2;
}

/**
 * Root note of `pcm` (mono, any sample rate). The result is deterministic. `confidence` is
 * (voiced frames / sounding frames) x (share of voiced frames within 50 cents of the median) x (mean clarity of the voiced frames, rescaled)
 * x (fundamental support, see above), so noise (few voiced frames), a chord (no energy at the period the tracker found) and a pitch
 * that glides (zap) all come out low.
 */
export function rootOf(pcm: Float32Array, sampleRate: number): RootResult {
  const none: RootResult = { midi: 60, cents: 0, confidence: 0, pitched: false };
  if (pcm.length < sampleRate * 0.02) return none;
  // At most ~200 frames however long the chunk is (a 10 s loop costs as much as a 2 s one).
  const hopMs = Math.max(10, (pcm.length / sampleRate) * 1000 / 200);
  const frames: PitchFrame[] = trackPitch(pcm, sampleRate, { hopMs, minHz: TRACK_MIN_HZ, maxHz: TRACK_MAX_HZ });
  const loudest = frames.reduce((m, f) => Math.max(m, f.rms), 0);
  if (loudest < 1e-4) return none;
  const sounding = frames.filter((f) => f.rms >= SOUNDING * loudest);
  const voiced = sounding.filter((f) => f.hz !== null && f.clarity >= VOICED_CLARITY);
  if (voiced.length === 0) return none;
  const midis = voiced.map((f) => midiOfHz(f.hz!));
  const mid = median(midis);
  const steady = midis.filter((m) => Math.abs(m - mid) * 100 <= STEADY_CENTS).length / midis.length;
  const clarity = voiced.reduce((s, f) => s + f.clarity, 0) / voiced.length;
  const voicing = voiced.length / sounding.length;
  // The part around the loudest voiced frame (0.3 s) tells whether the fundamental is really in the sound.
  const at = voiced.reduce((a, f) => (f.rms > a.rms ? f : a)).t, from = Math.max(0, Math.min(pcm.length - 1, Math.round((at - 0.05) * sampleRate)));
  const seg = pcm.subarray(from, Math.min(pcm.length, from + Math.round(0.3 * sampleRate)));
  const support = seg.length >= 0.05 * sampleRate ? fundamentalSupport(seg, sampleRate, 440 * 2 ** ((mid - 69) / 12)) : 1;
  const confidence = Math.max(0, Math.min(1, voicing * steady * Math.min(1, (clarity - 0.5) / 0.45) * support));
  const midi = Math.round(mid);
  return { midi, cents: Math.round((mid - midi) * 1000) / 10, confidence: Math.round(confidence * 1000) / 1000, pitched: confidence >= PITCHED_CONFIDENCE };
}
