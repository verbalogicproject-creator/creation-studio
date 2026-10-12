import { Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { modeOf, pitchOf, pitchText, PITCH_RANGE, setStretchCommand, type AudioPatternOf } from "./stretchmode.ts";

const song = (stretch?: object) => Song.parse({
  schemaVersion: 1, id: "s", title: "S", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 132 }],
  channels: [{ id: "take", name: "Take", kind: "audio" }],
  patterns: [{ id: "a", kind: "audio", name: "take", lengthBeats: 8, asset: { id: "t", provider: "test" }, ...(stretch ? { stretch } : {}), channel: "take" }],
  lanes: [{ id: "L0", blocks: [] }],
});
const take = (s: Song) => s.patterns[0] as AudioPatternOf;

describe("a take's mode and pitch (INV-008)", () => {
  it("is tape with no shift until the take says otherwise", () => {
    expect(modeOf(take(song()))).toBe("tape");
    expect(pitchOf(take(song()))).toBe(0);
    expect(pitchOf(take(song({ sourceBpm: 120, semitones: -3 })))).toBe(-3);
    expect(pitchText(3)).toBe("+3 st");
    expect(pitchText(-2)).toBe("-2 st");
    expect(pitchText(0)).toBe("0 st");
  });
  it("the command keeps the tempo the take was made at, and a take that was not conformed is made at the song's tempo", () => {
    const conformed = song({ sourceBpm: 100, semitones: 2 });
    expect(setStretchCommand(conformed, take(conformed), { mode: "stretch" })).toEqual({ op: "update", coll: "patterns", id: "a", patch: { stretch: { sourceBpm: 100, semitones: 2, mode: "stretch" } } });
    const plain = song();
    expect(setStretchCommand(plain, take(plain), { semitones: 5 })).toEqual({ op: "update", coll: "patterns", id: "a", patch: { stretch: { sourceBpm: 132, semitones: 5, mode: "tape" } } });
  });
  it("the pitch is whole semitones inside the range", () => {
    const s = song();
    const shift = (n: number) => (setStretchCommand(s, take(s), { semitones: n }) as unknown as { patch: { stretch: { semitones: number } } }).patch.stretch.semitones;
    expect(shift(2.6)).toBe(3);
    expect(shift(99)).toBe(PITCH_RANGE);
    expect(shift(-99)).toBe(-PITCH_RANGE);
  });
  it("a pattern carrying mode stretch reads as stretch", () => {
    const p = { ...take(song({ sourceBpm: 100 })), stretch: { sourceBpm: 100, semitones: 0, mode: "stretch" } } as AudioPatternOf;
    expect(modeOf(p)).toBe("stretch");
  });
});
