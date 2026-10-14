import { describe, expect, it } from "vitest";
import { oracleConformStale, oracleGate, pitchClass } from "@creation-studio/analysis/gate";

const target = { bpm: 120, key: { tonic: "C", mode: "minor" as const } };
describe("Oracle gate with injected measurements", () => {
  it("admits exact tempo/key and skips speech without inventing measurements", () => {
    expect(oracleGate({ bpm: 120, key: "C minor" }, target)).toMatchObject({ verdict: "ok", semitones: 0, sourceBpm: 120 });
    expect(oracleGate({ bpm: null, key: null }, target, "speech")).toEqual({ bpm: null, key: null, verdict: "skipped", semitones: 0 });
  });
  it.each([60, 240, 110, 130])("normalizes half/double and close tempo %s", (bpm) => {
    expect(oracleGate({ bpm, key: "C minor" }, target).verdict).toBe("stretched");
  });
  it.each([["Bb minor", 2], ["D minor", -2], ["B minor", 1], ["Db minor", -1]])("transposes %s by %s semitones", (key, semitones) => {
    expect(oracleGate({ bpm: 110, key: String(key) }, target)).toMatchObject({ verdict: "transposed", semitones, sourceBpm: 110 });
  });
  it("accepts enharmonic spellings and ignores key only for unpitched rows", () => {
    expect(pitchClass("f♯")).toBe(pitchClass("Gb"));
    expect(oracleGate({ bpm: 120, key: "invalid" }, target, "unpitched").verdict).toBe("ok");
    expect(oracleGate({ bpm: 120, key: null }, target).verdict).toBe("rejected");
    expect(oracleGate({ bpm: 120, key: "unknown" }, { bpm: 120 }).verdict).toBe("ok");
  });
  it.each([{ bpm: 90, key: "C minor" }, { bpm: null, key: "C minor" }, { bpm: 0, key: "C minor" },
    { bpm: 120, key: "Eb minor" }, { bpm: 120, key: "C major" }, { bpm: 120, key: "nonsense" }])("rejects outside the contract: %j", (measured) => {
    expect(oracleGate(measured, target).verdict).toBe("rejected");
  });
  it("records sourceBpm independently of pitch correction and detects stale bakes", () => {
    const gate = { ...oracleGate({ bpm: 60, key: "D minor" }, target), conformedAt: { bpm: 120, key: "C minor" } };
    expect(gate).toMatchObject({ verdict: "transposed", sourceBpm: 120, semitones: -2 });
    expect(oracleConformStale(gate, target)).toBe(false);
    expect(oracleConformStale(gate, { ...target, bpm: 121 })).toBe(true);
    expect(oracleConformStale(gate, { ...target, key: { tonic: "C", mode: "major" } })).toBe(true);
    expect(oracleConformStale(undefined, target)).toBe(true);
  });
});
