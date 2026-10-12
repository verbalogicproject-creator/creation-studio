import { describe, expect, it } from "vitest";
import { PsyfxSeq, parsePsyfxSeq, seqAt, seqFrame, seqWithParams, seedOf } from "../src/index.ts";

const pattern = () => parsePsyfxSeq({ lanes: { pitch: Array.from({ length: 16 }, (_, i) => i), gate: Array(16).fill(1), prob: Array(16).fill(0.5) } });
describe("Psy FX sequencer", () => {
  it("defaults to empty, clamps, pads and trims without throwing on invalid data", () => {
    const empty = parsePsyfxSeq(undefined);
    expect(empty.steps).toBe(16); expect(empty.rate).toBe("1/16"); expect(empty.swing).toBe(0);
    expect(empty.lanes.gate).toEqual(Array(16).fill(0)); expect(empty.lanes.prob).toEqual(Array(16).fill(1));
    for (const data of [null, [], "bad", { rate: "1/7" }, { lanes: { pitch: [NaN] } }, { lanes: { gate: [Infinity] } }]) expect(parsePsyfxSeq(data)).toEqual(empty);
    const p = parsePsyfxSeq({ steps: 99, swing: 3, lanes: { pitch: [-100, 100], filter: [-1, 2], gate: [2], fx: [-2], prob: [3] } });
    expect(p.steps).toBe(64); expect(p.swing).toBe(0.75); expect(p.lanes.pitch.slice(0, 2)).toEqual([-24, 24]);
    expect(p.lanes.filter.slice(0, 2)).toEqual([0, 1]); expect(p.lanes.gate[0]).toBe(1); expect(p.lanes.fx[0]).toBe(0); expect(p.lanes.prob[0]).toBe(1);
    expect(parsePsyfxSeq({ steps: 1, swing: -1 }).steps).toBe(16);
    expect(PsyfxSeq.safeParse({ lanes: { fx: ["bad"] } }).success).toBe(false);
  });
  it("delays odd steps and preserves pairs at every rate", () => {
    for (const [rate, step] of [["1/16", 0.25], ["1/8", 0.5], ["1/32", 0.125], ["1/8T", 1 / 3], ["1/16T", 1 / 6]] as const) {
      const p = parsePsyfxSeq({ ...pattern(), rate, swing: 0.5 });
      expect(seqAt(p, step, 145, 1).step).toBe(0);
      expect(seqAt(p, step * 1.5 - 1e-6, 145, 1).step).toBe(0);
      expect(seqAt(p, step * 1.5, 145, 1).step).toBe(1);
      expect(seqAt(p, step * 2, 145, 1).step).toBe(2);
    }
  });
  it("seek and arbitrary traversal have identical seeded values", () => {
    const p = pattern(), seed = seedOf("42:channel/node");
    const probes = [0, 12000, 24000, 8 * 24000];
    const clock = { tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: false, start: 0, end: 4 } };
    for (const chunk of [37, 100, 128, 4096]) {
      const traversed = new Map<number, ReturnType<typeof seqFrame>>();
      let frame = 0;
      for (const probe of probes) {
        while (frame < probe) { seqFrame(p, frame, 48000, clock, seed); frame += Math.min(chunk, probe - frame); }
        traversed.set(probe, seqFrame(p, frame, 48000, clock, seed));
      }
      for (const probe of probes) expect(traversed.get(probe)).toEqual(seqFrame(pattern(), probe, 48000, clock, seed));
    }
    const a = Array.from({ length: 128 }, (_, i) => seqAt(p, i / 4, 145, seed).passed);
    expect(a).toEqual(Array.from({ length: 128 }, (_, i) => seqAt(p, i / 4, 145, seed).passed));
    expect(new Set(a).size).toBe(2);
    expect(a).not.toEqual(Array.from({ length: 128 }, (_, i) => seqAt(p, i / 4, 145, seedOf("42:other/node")).passed));
    expect(a.slice(0, 16)).not.toEqual(a.slice(16, 32));
    expect(seqAt(parsePsyfxSeq({ lanes: { gate: [1], prob: [0] } }), 0, 145, seed).gate).toBe(0);
    expect(seqAt(parsePsyfxSeq({ lanes: { gate: [1], prob: [1] } }), 0, 145, seed).gate).toBe(1);
  });
  it("real params override timing; frame quantisation follows tempo changes and loop seams", () => {
    const p = seqWithParams(pattern(), { seq_steps: 32, seq_rate: 1, seq_swing: 0.5 });
    expect(p.steps).toBe(32); expect(p.rate).toBe("1/8"); expect(p.swing).toBe(0.5);
    const clock = { tempo: [{ beat: 0, bpm: 120 }, { beat: 1, bpm: 60 }], loop: { enabled: true, start: 0, end: 2 } };
    expect(seqFrame(p, 0, 48000, clock, 1).nextFrame).toBe(18000);
    expect(seqFrame(p, 24000, 48000, clock, 1).nextFrame).toBe(60000);
    expect(seqFrame(p, 71999, 48000, clock, 1).nextFrame).toBe(72000);
    expect(seqFrame(p, 72000, 48000, clock, 1).value.step).toBe(0);
  });
});
