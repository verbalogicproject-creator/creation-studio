// Beat-aligned slices of a take for the sampler pads: cut every N beats on the measured beat
// grid (essentia), so pads line up with the music. Slices are regions, not files.
import { getAsset, updateAsset } from "@creation-studio/core";
import { analyzeAsset } from "@creation-studio/analysis";

export type Slice = { index: number; start: number; end: number };

export async function slices(id: string, opts: { everyBeats?: number; max?: number } = {}): Promise<{ bpm: number | null; slices: Slice[] }> {
  let a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  if (!a.meta?.analysis) a = await analyzeAsset(id);
  const beats = ((a.meta.analysis as { firstBeats?: number[] })?.firstBeats ?? []) as number[];
  const every = opts.everyBeats ?? 2;
  const max = opts.max ?? 16;
  const out: Slice[] = [];
  if (beats.length > every) {
    for (let i = 0; i + every < beats.length && out.length < max; i += every) out.push({ index: out.length, start: beats[i], end: beats[i + every] });
  } else {
    // No beat grid (ambient takes): equal slices.
    const d = a.duration ?? 0;
    const n = Math.min(max, 8);
    for (let i = 0; i < n; i++) out.push({ index: i, start: (d * i) / n, end: (d * (i + 1)) / n });
  }
  updateAsset(id, { meta: { slices: out } });
  return { bpm: a.bpm, slices: out };
}
