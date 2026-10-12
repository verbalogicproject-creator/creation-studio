// The page's side of live identify: audio is fingerprinted here and only landmark hashes with times leave the page.
import { LANDMARK_FRAME_SECONDS, LANDMARK_RATE, landmarksOf } from "../../../../../packages/analysis/src/fingerprint/landmarks-core.ts";
import { bindLiveFingerprint, type Landmark } from "../../../../../packages/analysis/src/live/identify.ts";

/** Box-filter decimation to the landmark rate (11025 Hz), mono. A box average is the anti-alias filter. */
export function resampleForLandmarks(pcm: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === LANDMARK_RATE) return pcm;
  const ratio = sampleRate / LANDMARK_RATE, out = new Float32Array(Math.floor(pcm.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = i * ratio, b = Math.min(pcm.length, (i + 1) * ratio);
    let sum = 0, weight = 0;
    for (let k = Math.floor(a); k < Math.ceil(b); k++) { const w = Math.min(k + 1, b) - Math.max(k, a); sum += pcm[k]! * w; weight += w; }
    out[i] = weight > 0 ? sum / weight : 0;
  }
  return out;
}
export function fingerprintExcerpt(pcm: Float32Array, sampleRate: number): Landmark[] {
  return landmarksOf(resampleForLandmarks(pcm, sampleRate))
    .map((l) => ({ hash: l.hash, timeSeconds: l.frame * LANDMARK_FRAME_SECONDS }))
    .filter((l) => l.timeSeconds <= 8);
}
bindLiveFingerprint(fingerprintExcerpt);
