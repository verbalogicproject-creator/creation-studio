// Beat-aligned slices of a take for the sampler pads: cut every N beats on the measured beat
// grid (essentia), so pads line up with the music. Slices are regions, not files.
import { getAsset, updateAsset } from "@creation-studio/core";
import { analyzeAsset } from "@creation-studio/analysis";

export type Slice = { index: number; start: number; end: number };

/**
 * Beat-aligned slices of a take. `everyBeats` cuts on every Nth beat of the measured grid; `subdivide` (2, 4)
 * then divides each of those pieces into that many equal parts, so `{ everyBeats: 1, subdivide: 4 }` is 1/16 notes.
 */
export async function slices(id: string, opts: { everyBeats?: number; max?: number; subdivide?: number } = {}): Promise<{ bpm: number | null; slices: Slice[] }> {
  let a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  if (!a.meta?.analysis) a = await analyzeAsset(id);
  const beats = ((a.meta.analysis as { firstBeats?: number[] })?.firstBeats ?? []) as number[];
  const every = opts.everyBeats ?? 2;
  const max = opts.max ?? 16;
  const out: Slice[] = [];
  if (beats.length > every) {
    const parts = Math.max(1, Math.min(8, Math.round(opts.subdivide ?? 1)));
    for (let i = 0; i + every < beats.length && out.length < max; i += every) {
      for (let k = 0; k < parts && out.length < max; k++) {
        const a = beats[i], b = beats[i + every];
        out.push({ index: out.length, start: a + ((b - a) * k) / parts, end: a + ((b - a) * (k + 1)) / parts });
      }
    }
  } else {
    // No beat grid (ambient takes): equal slices.
    const d = a.duration ?? 0;
    const n = Math.min(max, 8);
    for (let i = 0; i < n; i++) out.push({ index: i, start: (d * i) / n, end: (d * (i + 1)) / n });
  }
  updateAsset(id, { meta: { slices: out } });
  return { bpm: a.bpm, slices: out };
}
