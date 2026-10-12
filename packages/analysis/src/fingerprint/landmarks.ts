// Original TypeScript implementation of the published audfprint/Wang method:
// mono spectrogram -> local spectral maxima -> (f1,f2,dt) peak pairs -> aligned hash votes.
// Method reference: https://github.com/dpwe/audfprint (MIT). No reference code/dependency vendored.
import { fft } from "../dsp.ts";
import { decodeFrames, ffmpegProvenance, type FingerprintProvenance } from "./process.ts";

export const LANDMARK_RATE = 11025;
export const LANDMARK_SIZE = 512;
export const LANDMARK_HOP = 256;
export const LANDMARK_FRAME_SECONDS = LANDMARK_HOP / LANDMARK_RATE;
export const LANDMARK_VERSION = "landmarks/v1:11025:512:256:peaks5:fan4";
export type Peak = { frame: number; bin: number; strength: number };
export type Landmark = { hash: number; frame: number };
export type LandmarkFingerprint = { schema: "fingerprint.landmarks/v1"; version: string; durationSeconds: number; hashes: Landmark[]; provenance: FingerprintProvenance[] };
export const landmarkProvenance: FingerprintProvenance = { block: "identify excerpt", tool: "own TypeScript STFT, local peaks, peak-pair hashes, aligned votes (published audfprint/Wang method)", version: LANDMARK_VERSION, licence: "project code (original implementation); audfprint method reference: MIT" };

/** Nine bits per frequency, seven per delta. No lossy string digest/collision truncation. */
export function landmarkHash(f1: number, f2: number, dt: number): number { return (f1 * 512 + f2) * 128 + dt; }

// A rolling seven-frame spectrogram; select up to five strongest peaks per quarter second.
// Multiplicative level changes add a constant in log magnitude, preserving maxima and ranks.
function peakPicker() {
  const spectra: { frame: number; db: Float64Array }[] = [], peaks: Peak[] = [];
  let bucket = -1, candidates: Peak[] = [];
  const flush = () => { peaks.push(...candidates.sort((a, b) => b.strength - a.strength || a.frame - b.frame || a.bin - b.bin).slice(0, 5)); candidates = []; };
  const inspect = (i: number) => {
    const cur = spectra[i]!, top = Math.max(...cur.db.subarray(3, 250));
    if (top < -90) return;
    const nextBucket = Math.floor(cur.frame * LANDMARK_FRAME_SECONDS / 0.25);
    if (nextBucket !== bucket) { flush(); bucket = nextBucket; }
    for (let bin = 3; bin < 250; bin++) {
      const strength = cur.db[bin]!;
      if (strength < top - 35) continue;
      let maximum = true;
      for (let t = Math.max(0, i - 3); t <= Math.min(spectra.length - 1, i + 3) && maximum; t++) {
        for (let k = Math.max(3, bin - 3); k <= Math.min(249, bin + 3); k++) {
          const v = spectra[t]!.db[k]!;
          if (v > strength || (v === strength && (spectra[t]!.frame < cur.frame || (t === i && k < bin)))) { maximum = false; break; }
        }
      }
      if (maximum) candidates.push({ frame: cur.frame, bin, strength });
    }
  };
  const win = Float64Array.from({ length: LANDMARK_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / LANDMARK_SIZE));
  let inspected = -1;
  return {
    frame(x: Float32Array, frame: number) {
      const re = new Float64Array(LANDMARK_SIZE), im = new Float64Array(LANDMARK_SIZE);
      for (let i = 0; i < LANDMARK_SIZE; i++) re[i] = x[i]! * win[i]!;
      fft(re, im);
      const db = Float64Array.from({ length: LANDMARK_SIZE / 2 }, (_, k) => 10 * Math.log10((re[k]! ** 2 + im[k]! ** 2) / LANDMARK_SIZE ** 2 + 1e-16));
      spectra.push({ frame, db });
      const i = spectra.length - 4;
      if (i >= 0) { inspect(i); inspected = frame - 3; }
      if (spectra.length > 7) spectra.shift();
    },
    finish() {
      for (let i = 0; i < spectra.length; i++) if (spectra[i]!.frame > inspected) inspect(i);
      flush();
      return peaks.sort((a, b) => a.frame - b.frame || a.bin - b.bin);
    },
  };
}

export function pairPeaks(peaks: readonly Peak[]): Landmark[] {
  const hashes: Landmark[] = [];
  for (let i = 0; i < peaks.length; i++) {
    const a = peaks[i]!;
    let pairs = 0;
    for (let j = i + 1; j < peaks.length && pairs < 4; j++) {
      const b = peaks[j]!, dt = b.frame - a.frame;
      if (dt > 100) break; // 2.32 s target zone
      if (dt < 2 || Math.abs(b.bin - a.bin) > 100) continue;
      hashes.push({ hash: landmarkHash(a.bin, b.bin, dt), frame: a.frame });
      pairs++;
    }
  }
  return hashes;
}

export function landmarksOf(signal: Float32Array): Landmark[] {
  const picker = peakPicker();
  for (let at = 0, frame = 0; at + LANDMARK_SIZE <= signal.length; at += LANDMARK_HOP, frame++) picker.frame(signal.subarray(at, at + LANDMARK_SIZE), frame);
  return pairPeaks(picker.finish());
}

export async function landmarkFingerprint(file: string): Promise<LandmarkFingerprint> {
  const picker = peakPicker();
  const durationSeconds = await decodeFrames(file, LANDMARK_RATE, LANDMARK_SIZE, LANDMARK_HOP, (x, t) => picker.frame(x, t));
  return { schema: "fingerprint.landmarks/v1", version: LANDMARK_VERSION, durationSeconds, hashes: pairPeaks(picker.finish()), provenance: [await ffmpegProvenance(), landmarkProvenance] };
}
