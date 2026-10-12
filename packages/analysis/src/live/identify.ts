// SPDX-License-Identifier: Apache-2.0
// AL2 seam: fingerprints only cross the local HTTP route, never microphone PCM.
// AL2 is absent in this checkout. The coordinator binds its permissive landmark implementation.
export type Landmark = { hash: number; timeSeconds: number };
export type IdentifyMatch = { takeId: string; offsetSeconds: number; confidence: number };
export type IdentifyResult = { matches: IdentifyMatch[] };
export type FingerprintExcerpt = (pcm: Float32Array, sampleRate: number) => Landmark[] | Promise<Landmark[]>;
export type IdentifyLandmarks = (landmarks: Landmark[]) => Promise<IdentifyResult>;
let fingerprint: FingerprintExcerpt | undefined;
/** Bind AL2's pure browser fingerprint implementation once at app startup. */
export function bindLiveFingerprint(implementation: FingerprintExcerpt) { fingerprint = implementation; }
export async function fingerprintLive(pcm: Float32Array, sampleRate: number): Promise<Landmark[]> {
  if (!fingerprint) throw new Error("Live identify is waiting for the local landmark index.");
  return fingerprint(pcm, sampleRate);
}
