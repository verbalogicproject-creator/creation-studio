// A seeded synthetic singer, for tests and the UI demo. It is not a voice model, only the
// features that make transcription hard: a vowel-like harmonic tone, a voiced "l" between repeated
// syllables (an amplitude dip and a formant change, NOT silence), vibrato, scoops, a flat singer,
// gradual flattening, breath noise and a noise floor. Same options and seed → same samples.
import { fork } from "../rng.ts";

export interface SungNote {
  /** MIDI pitch (fractional allowed). */
  pitch: number;
  /** Seconds. */
  start: number;
  duration: number;
}

export interface SingerOptions {
  sampleRate?: number;
  seed?: number;
  vibrato?: { depthCents: number; rateHz: number };
  /** Each note starts `cents` below its pitch and glides up over `ms`. */
  scoop?: { cents: number; ms: number };
  /** The whole take is this many cents off (negative = flat). */
  detuneCents?: number;
  /** Extra cents lost linearly over the whole phrase (a singer going flat). */
  flattenCents?: number;
  /** Multiplier on the 2nd harmonic (3 makes it louder than the fundamental: octave-error bait). */
  secondHarmonic?: number;
  /** Linear level of breath noise: constant hiss under the voice, full in gaps and after the phrase. */
  breath?: number;
  noiseFloor?: number;
  /** How much a voiced "l" between two touching notes lowers the amplitude (0..1). */
  lDipDepth?: number;
  lDipMs?: number;
  /** Silence and breath after the last note. */
  tailSeconds?: number;
  /** Slow random wander of the pitch, in cents. */
  jitterCents?: number;
  gain?: number;
}

/** Notes from beat positions, for tests: pitches, starts and lengths in beats at a tempo. */
export function notesFromBeats(pitches: readonly number[], starts: readonly number[], lengths: readonly number[], bpm: number): SungNote[] {
  const sec = 60 / bpm;
  return pitches.map((pitch, i) => ({ pitch, start: starts[i] * sec, duration: lengths[i] * sec }));
}

// Vowel "a" and an "l"-like voiced consonant: centre (Hz), bandwidth (Hz) and level of three formants.
const VOWEL = { f: [750, 1150, 2800], bw: [90, 110, 180], a: [1, 0.6, 0.25] } as const;
const ELL = { f: [400, 900, 2400], bw: [80, 120, 200], a: [1, 0.4, 0.1] } as const;
const BLOCK = 64;
const MAX_HARMONICS = 24;
const ATTACK = 0.015;
const RELEASE = 0.04;
const TOUCHING = 0.02;

/** Render the notes as mono PCM. */
export function renderSinger(notes: readonly SungNote[], options: SingerOptions = {}): Float32Array {
  const { sampleRate = 48000, seed = 1, vibrato, scoop, detuneCents = 0, flattenCents = 0, secondHarmonic = 1, breath = 0, noiseFloor = 0.002, lDipDepth = 0.55, lDipMs = 50, tailSeconds = 0.3, jitterCents = 4, gain = 0.25 } = options;
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  if (sorted.length === 0) return new Float32Array(Math.round(tailSeconds * sampleRate));
  const first = sorted[0].start;
  const last = Math.max(...sorted.map((n) => n.start + n.duration));
  const total = Math.ceil((last + tailSeconds) * sampleRate);
  const out = new Float32Array(total);
  const noise = fork(seed, "noise");
  const breathNoise = fork(seed, "breath");
  const wander = fork(seed, "jitter");
  // Pitch wander: one random value per 50 ms, interpolated (never a step).
  const wanderPoints = Array.from({ length: Math.ceil((last + tailSeconds) / 0.05) + 2 }, () => (wander() * 2 - 1) * jitterCents);
  const jitterAt = (t: number) => {
    const p = t / 0.05;
    const i = Math.floor(p);
    return wanderPoints[i] * (1 - (p - i)) + wanderPoints[i + 1] * (p - i);
  };
  const halfDip = lDipMs / 2000;
  const dipAt = (t: number, centre: number) => (Math.abs(t - centre) < halfDip ? 0.5 * (1 + Math.cos((Math.PI * (t - centre)) / halfDip)) : 0);
  const gains = new Float64Array(MAX_HARMONICS + 1);
  let phase = 0;
  let idx = -1;
  let breathState = 0;
  let noiseState = 0;
  for (let n = 0; n < total; n++) {
    const t = n / sampleRate;
    while (idx + 1 < sorted.length && sorted[idx + 1].start <= t) idx++;
    let amp = 0;
    let blend = 0;
    let cents = 0;
    if (idx >= 0) {
      const note = sorted[idx];
      const prev = sorted[idx - 1];
      const next = sorted[idx + 1];
      const end = note.start + note.duration;
      const touchingPrev = prev !== undefined && Math.abs(prev.start + prev.duration - note.start) < TOUCHING;
      const touchingNext = next !== undefined && Math.abs(end - next.start) < TOUCHING;
      const into = t - note.start;
      if (t < end || touchingNext) amp = 1;
      else amp = Math.max(0, 1 - (t - end) / RELEASE);
      if (!touchingPrev) amp *= Math.sin(Math.min(1, into / ATTACK) * (Math.PI / 2)) ** 2;
      const dip = Math.max(touchingPrev ? dipAt(t, note.start + 0.015) : 0, touchingNext ? dipAt(t, next.start + 0.015) : 0);
      amp *= 1 - lDipDepth * dip;
      blend = dip;
      cents = note.pitch * 100 + detuneCents + jitterAt(t);
      cents -= last > first ? (flattenCents * (t - first)) / (last - first) : 0;
      if (vibrato) cents += vibrato.depthCents * Math.sin(2 * Math.PI * vibrato.rateHz * into) * Math.min(1, into / 0.12);
      if (scoop && into < scoop.ms / 1000) cents -= scoop.cents * (1 - into / (scoop.ms / 1000)) ** 2;
    }
    const f0 = 440 * 2 ** ((cents / 100 - 69) / 12);
    if (amp > 0 && n % BLOCK === 0) fillGains(gains, f0, blend, sampleRate, secondHarmonic);
    let voice = 0;
    if (amp > 0) {
      phase += (2 * Math.PI * f0) / sampleRate;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
      for (let h = 1; h <= MAX_HARMONICS && gains[h] > 0; h++) voice += gains[h] * Math.sin(h * phase);
    }
    // Breath: low-passed noise, a little under the voice and fully open when the voice is not sounding.
    let sample = amp * gain * voice;
    if (breath > 0) {
      breathState += 0.35 * (breathNoise() * 2 - 1 - breathState);
      sample += breath * (0.15 + 0.85 * (1 - amp)) * breathState * 1.6;
    }
    noiseState = noise() * 2 - 1;
    out[n] = sample + noiseFloor * noiseState;
  }
  return out;
}

/** Per-harmonic gains for the current fundamental: formant-shaped, morphing toward "l" by `blend`. */
function fillGains(gains: Float64Array, f0: number, blend: number, sampleRate: number, secondHarmonic: number): void {
  let energy = 0;
  let count = 0;
  for (let h = 1; h <= MAX_HARMONICS; h++) {
    const hz = h * f0;
    if (hz > sampleRate * 0.42 || hz > 6000) break;
    let shape = 0.05;
    for (let k = 0; k < 3; k++) {
      const centre = VOWEL.f[k] * (1 - blend) + ELL.f[k] * blend;
      const width = VOWEL.bw[k] * (1 - blend) + ELL.bw[k] * blend;
      const level = VOWEL.a[k] * (1 - blend) + ELL.a[k] * blend;
      shape += level / (1 + ((hz - centre) / width) ** 2);
    }
    gains[h] = (shape / h) * (h === 2 ? secondHarmonic : 1);
    energy += gains[h] ** 2;
    count = h;
  }
  gains[count + 1] = 0;
  const scale = energy > 0 ? Math.sqrt(2 / energy) : 0; // unit RMS whatever the pitch or vowel
  for (let h = 1; h <= count; h++) gains[h] *= scale;
}
