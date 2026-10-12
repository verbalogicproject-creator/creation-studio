// SPDX-License-Identifier: Apache-2.0
import { yin, type Pitch } from "./pitch.ts";
import { LoudnessMeter, type Loudness } from "./loudness.ts";
import { ONSET_HZ, tempoOf, type Tempo } from "./tempo.ts";
export { yin, type Pitch } from "./pitch.ts";
export { LoudnessMeter, kCoefficients, lufsOf, type Loudness } from "./loudness.ts";
export { tempoOf, type Tempo } from "./tempo.ts";
export const LIVE_PROVENANCE = Object.freeze({ tool: "AL3 TypeScript DSP", licence: "Apache-2.0", weights: null });

export type LiveReadings = { schema: "listen.live/v1"; sampleRate: number; seconds: number; pitch: Pitch | null; loudness: Loudness; onsetStrength: number; tempo: Tempo };

/** Stateful streaming shell around pure estimators. PCM is retained only in a rolling eight-second RAM ring. */
export class LiveEars {
  private loudness: LoudnessMeter;
  private audio: Float32Array;
  private audioAt = 0;
  private frames = 0;
  private decimation: number;
  private pitchRing = new Float32Array(1024);
  private pitchFrame = new Float32Array(1024);
  private scratch = new Float64Array(512);
  private pitchAt = 0;
  private downSum = 0;
  private downN = 0;
  private pitch: Pitch | null = null;
  private onsets = new Float32Array(8 * ONSET_HZ);
  private onsetAt = 0;
  private onsetCount = 0;
  private onsetPower = 0;
  private powerRing: Float64Array;
  private powerAt = 0;
  private previousPower = 0;
  private onsetStrength = 0;
  private tempo: Tempo = { bpm: null, confidence: 0, locked: false };
  private stable = 0;
  constructor(readonly sampleRate: number) {
    if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw new Error("Unsupported sample rate");
    this.decimation = Math.max(1, Math.floor(sampleRate / 12000));
    this.audio = new Float32Array(Math.ceil(sampleRate * 8));
    this.powerRing = new Float64Array(Math.round(sampleRate * 0.04));
    this.loudness = new LoudnessMeter(sampleRate);
  }
  resetLoudness() { this.loudness = new LoudnessMeter(this.sampleRate); }
  push(left: Float32Array, right?: Float32Array): LiveReadings {
    for (let i = 0; i < left.length; i++) {
      const l = Number.isFinite(left[i]) ? left[i]! : 0, r = right ? (Number.isFinite(right[i]) ? right[i]! : 0) : undefined;
      const mono = r === undefined ? l : (l + r) * 0.5;
      this.audio[this.audioAt] = mono; this.audioAt = (this.audioAt + 1) % this.audio.length;
      this.loudness.push(l, r);
      this.downSum += mono; this.downN++;
      if (this.downN === this.decimation) { this.pitchRing[this.pitchAt] = this.downSum / this.downN; this.pitchAt = (this.pitchAt + 1) % 1024; this.downN = 0; this.downSum = 0; }
      const power = r === undefined ? l * l : (l * l + r * r) * 0.5;
      this.onsetPower += power - this.powerRing[this.powerAt]!;
      this.powerRing[this.powerAt] = power; this.powerAt = (this.powerAt + 1) % this.powerRing.length;
      this.frames++;
      // Fractional hop clock works at 44.1 kHz as well as 48 kHz.
      if (Math.floor(this.frames * ONSET_HZ / this.sampleRate) > this.onsetCount) {
        // A 40 ms energy envelope removes carrier ripple. Require an 8% rise in RMS
        // to exclude held low notes; a 5 ms raw RMS would invent beats from their phase.
        const power = Math.max(0, this.onsetPower / this.powerRing.length);
        const rms = Math.sqrt(power), previousRms = Math.sqrt(this.previousPower), rise = rms - previousRms;
        this.onsetStrength = rise > 0.08 * rms ? rise : 0;
        this.previousPower = power;
        this.onsets[this.onsetAt] = this.onsetStrength; this.onsetAt = (this.onsetAt + 1) % this.onsets.length; this.onsetCount++;
        if (this.onsetCount % 100 === 0) {
          const n = Math.min(this.onsetCount, this.onsets.length), ordered = new Float32Array(n);
          for (let j = 0; j < n; j++) ordered[j] = this.onsets[(this.onsetAt - n + j + this.onsets.length) % this.onsets.length]!;
          const next = tempoOf(ordered);
          this.stable = next.bpm !== null && this.tempo.bpm !== null && Math.abs(next.bpm - this.tempo.bpm) <= 0.5 && next.confidence >= 0.55 ? this.stable + 1 : 0;
          this.tempo = { ...next, locked: this.stable >= 4 };
        }
      }
      // About 24 tuner updates/s, bounded work independent of caller block size.
      if (this.frames % 2048 === 0 && this.frames >= 1024 * this.decimation) {
        for (let j = 0; j < 1024; j++) this.pitchFrame[j] = this.pitchRing[(this.pitchAt + j) % 1024]!;
        this.pitch = yin(this.pitchFrame, this.sampleRate / this.decimation, this.scratch);
      }
    }
    return this.read();
  }
  read(): LiveReadings { return { schema: "listen.live/v1", sampleRate: this.sampleRate, seconds: this.frames / this.sampleRate, pitch: this.pitch, loudness: this.loudness.read(), onsetStrength: this.onsetStrength, tempo: this.tempo }; }
  excerpt(): Float32Array {
    const n = Math.min(this.frames, this.audio.length), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.audio[(this.audioAt - n + i + this.audio.length) % this.audio.length]!;
    return out;
  }
}
