import { describe, expect, it } from "vitest";
import { askedFromPrompt, keyFromPitchClasses, keyMatch, tempoMatch } from "@creation-studio/analysis";

describe("tempo match (octave-tolerant)", () => {
  it("accepts the same tempo within 4%", () => expect(tempoMatch(120, 118.4).verdict).toBe("match"));
  it("recognises double time", () => expect(tempoMatch(70, 140).note).toContain("double time"));
  it("recognises half time", () => expect(tempoMatch(152, 76).verdict).toBe("close"));
  it("flags a real miss", () => expect(tempoMatch(70, 100).verdict).toBe("off"));
});

describe("key match", () => {
  it("same key", () => expect(keyMatch("A major", "A major").verdict).toBe("match"));
  it("a fifth apart is close", () => expect(keyMatch("G major", "D major").verdict).toBe("close"));
  it("relative minor is close", () => expect(keyMatch("E-flat major", "C minor").verdict).toBe("close"));
  it("parallel minor is close", () => expect(keyMatch("A major", "A minor").verdict).toBe("close"));
  it("unrelated key is off", () => expect(keyMatch("C major", "F# major").verdict).toBe("off"));
});

describe("asked values from a prompt", () => {
  it("reads BPM and key", () => expect(askedFromPrompt("Gentle chamber music at 70 BPM in G major.")).toEqual({ bpm: 70, key: "G major" }));
  it("reads flats", () => expect(askedFromPrompt("Sleep ambient at 50 BPM in E-flat major").key).toBe("E-flat major"));
  it("returns nulls when absent", () => expect(askedFromPrompt("Something calm")).toEqual({ bpm: null, key: null }));
});

describe("key from MIDI notes", () => {
  it("D major scale histogram → D major", () => {
    expect(keyFromPitchClasses({ D: 45, A: 39, E: 34, B: 29, G: 26, "F#": 17, "C#": 13 })).toBe("D major");
  });
});
