// Match loudness: the search over the master limiter's drive, with a fake measure (a soft limiter model) so no render runs.
import { describe, expect, it } from "vitest";
import { Song } from "../src/index.ts";
import { masterLimiter, planLoudness } from "../src/node/loudness.ts";

const song = (nodes: { id: string; module: string; params?: Record<string, number>; bypass?: boolean }[]) => Song.parse({
  schemaVersion: 1, id: "l", title: "L", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
  master: { inserts: { nodes: nodes.map((n) => ({ id: n.id, module: { id: n.module, version: "0.2.0" }, state: { params: n.params ?? {} }, bypass: n.bypass ?? false })) } },
});
/** A song at -14 LUFS dry; drive adds loudness 1:1 until -9, then each dB adds only 0.3 LU (the limiter squashes). */
const fakeMeasure = (dryLufs = -14) => async (s: Song) => {
  const gain = Number(masterLimiter(s)!.gainDb);
  const raw = dryLufs + gain, knee = -9;
  return { integratedLufs: raw <= knee ? raw : knee + (raw - knee) * 0.3, truePeakDb: -1.2, samplePeakDb: -1, loudnessRange: 4 };
};

describe("match loudness", () => {
  it("finds the master limiter (the last active one) or explains what is missing", async () => {
    expect(masterLimiter(song([{ id: "eq", module: "proeq" }]))).toBeUndefined();
    expect(masterLimiter(song([{ id: "a", module: "limiter", params: { gain: 3 } }, { id: "b", module: "limiter", bypass: true }]))).toMatchObject({ gainDb: 3, address: { node: "a" } });
    await expect(planLoudness(song([]), fakeMeasure())).rejects.toThrow(/no active limiter/);
  });
  it("reaches a target below the limiter's knee in one step, as one undoable set_params", async () => {
    const plan = await planLoudness(song([{ id: "lim", module: "limiter" }]), fakeMeasure(), { targetLufs: -10 });
    expect(plan.reached).toBe(true);
    expect(plan.after.gainDb).toBe(4);
    expect(plan.commands).toEqual([{ op: "set_params", address: { owner: { kind: "master" }, patch: "inserts", node: "lim" }, params: { gain: 4 } }]);
  });
  it("pushes harder where the limiter squashes, and never past the drive cap", async () => {
    const loud = await planLoudness(song([{ id: "lim", module: "limiter" }]), fakeMeasure(), { targetLufs: -8, maxRenders: 6 });
    expect(Math.abs(loud.after.integratedLufs - -8)).toBeLessThanOrEqual(0.5);
    expect(loud.after.gainDb).toBeGreaterThan(6);
    const capped = await planLoudness(song([{ id: "lim", module: "limiter" }]), fakeMeasure(-30), { targetLufs: -8, maxGainDb: 6 });
    expect(capped.after.gainDb).toBeLessThanOrEqual(6);
    expect(capped.reached).toBe(false);
  });
  it("changes nothing when the song is already on target", async () => {
    const plan = await planLoudness(song([{ id: "lim", module: "limiter", params: { gain: 4 } }]), fakeMeasure(), { targetLufs: -10 });
    expect(plan.steps).toHaveLength(1);
    expect(plan.commands).toEqual([]);
  });
});
