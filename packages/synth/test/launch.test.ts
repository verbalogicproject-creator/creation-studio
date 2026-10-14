import { describe, expect, it } from "vitest";
import { nextBoundary } from "../src/engine/launch.ts";
import { beatAt, secondsAt } from "../src/time.ts";

const sr = 48000, tempo = [{ beat: 0, bpm: 120 }], meter = [{ beat: 0, numerator: 4, denominator: 4 }];
const loop = { enabled: false, start: 0, end: 16 };
const frame = (beat: number, t = tempo) => Math.round(secondsAt(t, beat) * sr);

describe("Oracle launch boundaries", () => {
  it.each([["immediate", 0.25], ["beat", 1], ["bar", 4], ["2bars", 8], ["4bars", 16]] as const)("%s at a fractional beat", (q, target) => {
    expect(nextBoundary(q, frame(0.25), tempo, meter, loop, sr)).toBe(frame(target));
  });
  it.each([["beat", 5], ["bar", 8], ["2bars", 8], ["4bars", 16]] as const)("%s is strictly next on a line", (q, target) => {
    expect(nextBoundary(q, frame(4), tempo, meter, loop, sr)).toBe(frame(target));
  });
  it.each([["beat", 1], ["bar", 3.5], ["2bars", 7], ["4bars", 14]] as const)("%s in 7/8 uses quarter-note beats", (q, target) => {
    expect(nextBoundary(q, frame(0.25), tempo, [{ beat: 0, numerator: 7, denominator: 8 }], loop, sr)).toBe(frame(target));
  });
  it("follows meter changes, including partial bars", () => {
    const m = [meter[0]!, { beat: 8, numerator: 7, denominator: 8 }];
    expect(nextBoundary("bar", frame(7.9), tempo, m, loop, sr)).toBe(frame(8));
    expect(nextBoundary("bar", frame(8.1), tempo, m, loop, sr)).toBe(frame(11.5));
    expect(nextBoundary("2bars", frame(8.1), tempo, m, loop, sr)).toBe(frame(15));
    expect(nextBoundary("4bars", frame(7.9), tempo, m, loop, sr)).toBe(frame(15));
    expect(nextBoundary("bar", frame(4.5), tempo, [meter[0]!, { beat: 5, numerator: 3, denominator: 4 }], loop, sr)).toBe(frame(5));
  });
  it("the wrap is a launch line; subsequent launches use wrapped meter position", () => {
    const l = { enabled: true, start: 4, end: 12 };
    expect(nextBoundary("4bars", frame(11.5), tempo, meter, l, sr)).toBe(frame(12));
    expect(nextBoundary("bar", frame(12.5), tempo, meter, l, sr)).toBe(frame(16));
    expect(nextBoundary("bar", frame(28.5), tempo, meter, l, sr)).toBe(frame(32));
    expect(nextBoundary("bar", frame(4.5), tempo, meter, { enabled: true, start: 1, end: 5 }, sr)).toBe(frame(5));
  });
  it("converts through tempo changes using the transport clock even after wrap", () => {
    const t = [{ beat: 0, bpm: 120 }, { beat: 2, bpm: 60 }];
    expect(nextBoundary("bar", frame(1, t), t, meter, loop, sr)).toBe(3 * sr);
    const l = { enabled: true, start: 0, end: 4 };
    const boundary = nextBoundary("bar", frame(4.1, t), t, meter, l, sr);
    expect(beatAt(t, boundary / sr)).toBe(8);
  });
});
