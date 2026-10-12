// Original TypeScript implementation of the published audfprint/Wang method; the pure core is in landmarks-core.ts.
import { LANDMARK_RATE, LANDMARK_SIZE, LANDMARK_HOP, LANDMARK_VERSION, landmarkProvenance, pairPeaks, peakPicker, type LandmarkFingerprint } from "./landmarks-core.ts";
import { decodeFrames, ffmpegProvenance } from "./process.ts";

export * from "./landmarks-core.ts";

export async function landmarkFingerprint(file: string): Promise<LandmarkFingerprint> {
  const picker = peakPicker();
  const durationSeconds = await decodeFrames(file, LANDMARK_RATE, LANDMARK_SIZE, LANDMARK_HOP, (x, t) => picker.frame(x, t));
  return { schema: "fingerprint.landmarks/v1", version: LANDMARK_VERSION, durationSeconds, hashes: pairPeaks(picker.finish()), provenance: [await ffmpegProvenance(), landmarkProvenance] };
}
