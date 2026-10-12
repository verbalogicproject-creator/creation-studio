// Match loudness (the user, 2026-10-12: "what can we do about the volume being so low?"): drive the master limiter's input
// `gain` (limiter 0.2.0) so the song's integrated loudness reaches a target, measured on real offline renders, never guessed.
// The limiter is not linear (more drive is partly limited away), so the gain is refined over up to `maxRenders` renders until
// the measured loudness is within `toleranceLu` of the target. Nothing changes until the caller applies the returned commands:
// one envelope, one undo step.
import type { Command } from "../commands.ts";
import type { NodeAddress, Song } from "../schema/index.ts";
import type { ReleaseMeasure } from "./export.ts";

export type LoudnessOptions = {
  /** Integrated loudness to reach, LUFS. Psytrance masters sit around -8; streaming normalises to -14. */
  targetLufs?: number;
  /** The most input drive allowed into the limiter, dB (the limiter's own range is 0 to 18). */
  maxGainDb?: number;
  toleranceLu?: number;
  maxRenders?: number;
  /** The true-peak limit, dBTP. The limiter catches sample peaks only, so when a render's true peak is over this the
   *  ceiling is lowered by the excess (one more render). Default -1, the streaming limit. */
  truePeakLimitDb?: number;
};
export type LoudnessStep = { gainDb: number; ceilingDb: number; integratedLufs: number; truePeakDb: number };
export type LoudnessPlan = {
  address: NodeAddress;
  targetLufs: number;
  before: LoudnessStep;
  after: LoudnessStep;
  steps: LoudnessStep[];
  /** True when the target was reached within the tolerance; false when the drive cap or the render budget stopped it. */
  reached: boolean;
  /** Plain-words cautions: heavy drive (the mix's dynamics are being crushed), or a true peak still over the limit. */
  warnings: string[];
  commands: Command[];
};

/** The master's limiter (the last one, if there are several): its address and current drive. */
export function masterLimiter(song: Song): { address: NodeAddress; gainDb: number; ceilingDb: number } | undefined {
  const node = [...song.master.inserts.nodes].reverse().find((n) => n.module.id === "limiter" && !n.bypass);
  if (!node) return undefined;
  return { address: { owner: { kind: "master" }, patch: "inserts", node: node.id }, gainDb: Number(node.state.params.gain ?? 0), ceilingDb: Number(node.state.params.ceiling ?? -1) };
}

const withLimiter = (song: Song, nodeId: string, gainDb: number, ceilingDb: number): Song => ({
  ...song,
  master: { ...song.master, inserts: { ...song.master.inserts, nodes: song.master.inserts.nodes.map((n) => n.id === nodeId ? { ...n, state: { ...n.state, params: { ...n.state.params, gain: gainDb, ceiling: ceilingDb } } } : n) } },
});
const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * Measure the song as it is, then search the limiter drive that reaches the target. `measure` renders a song offline and
 * returns its release measurement (the CLI and MCP pass exportSong with the analysis package's releaseReport).
 */
export async function planLoudness(song: Song, measure: (song: Song) => Promise<ReleaseMeasure>, o: LoudnessOptions = {}): Promise<LoudnessPlan> {
  const lim = masterLimiter(song);
  if (!lim) throw new Error("The master has no active limiter. Add a Limiter to the master, then match loudness.");
  const targetLufs = o.targetLufs ?? -8, maxGainDb = Math.min(18, Math.max(0, o.maxGainDb ?? 18));
  const tolerance = o.toleranceLu ?? 0.5, maxRenders = Math.max(1, o.maxRenders ?? 4);
  const nodeId = lim.address.node, tpLimit = o.truePeakLimitDb ?? -1;
  let ceilingDb = lim.ceilingDb;
  const at = async (gainDb: number): Promise<LoudnessStep> => {
    const m = await measure(withLimiter(song, nodeId, gainDb, ceilingDb));
    if (!Number.isFinite(m.integratedLufs)) throw new Error("The song is silent, so there is no loudness to match.");
    return { gainDb, ceilingDb, integratedLufs: m.integratedLufs, truePeakDb: m.truePeakDb };
  };
  const before = await at(lim.gainDb);
  const steps = [before];
  let best = before;
  // Secant-free and safe: each step adds the remaining distance, damped by how much the last step actually moved the
  // loudness (a limiter that is already squashing turns 1 dB of drive into less than 1 LU).
  let slope = 1;
  while (steps.length < maxRenders && Math.abs(best.integratedLufs - targetLufs) > tolerance) {
    const want = round1(Math.min(maxGainDb, Math.max(0, best.gainDb + (targetLufs - best.integratedLufs) / Math.max(0.2, slope))));
    if (want === best.gainDb) break; // pinned at the cap or the floor
    const next = await at(want);
    const moved = next.integratedLufs - best.integratedLufs, pushed = next.gainDb - best.gainDb;
    if (pushed !== 0 && moved / pushed > 0) slope = Math.min(1, moved / pushed);
    steps.push(next);
    if (Math.abs(next.integratedLufs - targetLufs) < Math.abs(best.integratedLufs - targetLufs)) best = next;
  }
  // True peak: lower the ceiling by the excess (inter-sample overs grow with drive), then measure once more.
  if (Number.isFinite(best.truePeakDb) && best.truePeakDb > tpLimit && best.gainDb !== lim.gainDb) {
    ceilingDb = Math.max(-12, round1(best.ceilingDb - (best.truePeakDb - tpLimit) - 0.1));
    best = await at(best.gainDb);
    steps.push(best);
  }
  const reached = Math.abs(best.integratedLufs - targetLufs) <= tolerance;
  const warnings: string[] = [];
  if (best.gainDb > 10) warnings.push(`${best.gainDb.toFixed(1)} dB of drive is heavy limiting: the mix's dynamics are being crushed. A louder mix (faders, a bus compressor) or a lower target sounds better.`);
  if (Number.isFinite(best.truePeakDb) && best.truePeakDb > tpLimit) warnings.push(`True peak ${best.truePeakDb.toFixed(1)} dBTP is still over ${tpLimit} dBTP.`);
  const params: Record<string, number> = {};
  if (best.gainDb !== lim.gainDb) params.gain = best.gainDb;
  if (best.ceilingDb !== lim.ceilingDb) params.ceiling = best.ceilingDb;
  const commands: Command[] = Object.keys(params).length ? [{ op: "set_params", address: lim.address, params } as Command] : [];
  return { address: lim.address, targetLufs, before, after: best, steps, reached, warnings, commands };
}
