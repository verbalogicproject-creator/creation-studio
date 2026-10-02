// The syllable generator: all 30 words, the start leg, the options. Values are read back through the engine's own reader (curveAt) and the
// converter's track, so what is checked is what the engine would hear. No test pins a measured number.
import { curveAt } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { DEFAULT_GLIDE, DEFAULT_START, DEFAULT_TABLE, ENDING_LETTERS, ENDING_SHARE, HZ_GLIDE_SEGMENTS, LETTER_VOWEL, START_LETTERS, STEP_BEATS, STEP_NAMES, pointHz, startLegBeats, syllablePath, wordText } from "./syllable.ts";
import { VOWEL_FIXTURE, VOWEL_LETTERS, vowel, vowelPort } from "./vowelseam.ts";

const ports = { f1: vowelPort("f1", VOWEL_FIXTURE), f2: vowelPort("f2", VOWEL_FIXTURE) };
const near = (a: number, b: number) => expect(Math.abs(a - b) / b).toBeLessThan(2e-4);
const hz = (p: ReturnType<typeof syllablePath>, axis: "y" | "z", beat: number) => pointHz(curveAt(p[axis], beat, p.lengthBeats, false), axis === "y" ? ports.f1 : ports.f2);

describe("all 30 words", () => {
  for (const table of ["bass", "tenor"] as const) {
    for (const start of START_LETTERS) {
      for (const v of VOWEL_LETTERS) {
        for (const ending of ENDING_LETTERS) {
          it(`${table} ${wordText(start, v, ending)}: start, vowel and ending land on the table`, () => {
            const p = syllablePath(start, v, ending, { table, step: 0.25, bpm: 145, ports });
            const s = vowel(LETTER_VOWEL[start], table), m = vowel(v, table);
            near(hz(p, "y", 0), s.f1);
            near(hz(p, "z", 0), s.f2);
            // The vowel point: just after the start leg, and the middle of the word (before an ending begins).
            for (const beat of [p.legBeats, p.lengthBeats * 0.5]) {
              near(hz(p, "y", beat), m.f1);
              near(hz(p, "z", beat), m.f2);
            }
            const last = ending === "none" ? m : vowel(LETTER_VOWEL[ending], table);
            near(hz(p, "y", p.lengthBeats), last.f1);
            near(hz(p, "z", p.lengthBeats), last.f2);
          });
        }
      }
    }
  }
  it("there are 30 distinct words", () => {
    const words = new Set(START_LETTERS.flatMap((s) => VOWEL_LETTERS.flatMap((v) => ENDING_LETTERS.map((e) => wordText(s, v, e)))));
    expect(words.size).toBe(30);
    expect(wordText("w", "o", "w")).toBe("wow");
    expect(wordText("y", "a", "w")).toBe("yaw");
    expect(wordText("y", "o", "none")).toBe("yo");
  });
  it("wow is u o u, yo is i o, yaw is i a u, wey is u e i", () => {
    const at = (s: Parameters<typeof syllablePath>[0], v: Parameters<typeof syllablePath>[1], e: Parameters<typeof syllablePath>[2]) => {
      const p = syllablePath(s, v, e, { table: "bass", step: 0.5, bpm: 140, ports });
      return [0, p.lengthBeats * 0.5, p.lengthBeats].map((b) => Math.round(hz(p, "y", b)));
    };
    expect(at("w", "o", "w")).toEqual([350, 400, 350]);
    expect(at("y", "o", "none")).toEqual([250, 400, 400]);
    expect(at("y", "a", "w")).toEqual([250, 600, 350]);
    expect(at("w", "e", "y")).toEqual([350, 400, 250]);
  });
});

describe("the start leg", () => {
  it("is 25 ms at 1/8, 1/16 and 1/12 and at 120 and 174 BPM: it does not scale with the step", () => {
    for (const bpm of [120, 174]) {
      const legs = STEP_NAMES.map((n) => syllablePath("y", "o", "none", { step: STEP_BEATS[n], bpm, ports }).legBeats);
      for (const leg of legs) expect(leg * (60 / bpm)).toBeCloseTo(0.025, 5);
      expect(new Set(legs).size).toBe(1);
      expect(legs[0]).toBeCloseTo(startLegBeats(bpm), 6);
    }
  });
  it("the vowel point is reached at the end of the leg and not before", () => {
    const p = syllablePath("y", "a", "none", { table: "bass", step: 0.5, bpm: 120, ports });
    near(hz(p, "y", p.legBeats), 600);
    expect(hz(p, "y", p.legBeats / 2)).toBeGreaterThan(260);
    expect(hz(p, "y", p.legBeats / 2)).toBeLessThan(590);
  });
  it("is held under 40 percent of a very short step (a slow tempo cannot swallow the word)", () => {
    const p = syllablePath("w", "a", "none", { step: 0.25, bpm: 20, ports });
    expect(p.legBeats).toBeLessThanOrEqual(0.25 * 0.4 + 1e-9);
  });
});

describe("the ending", () => {
  it("takes the last third: the vowel holds to two thirds, then the line moves to the ending", () => {
    const p = syllablePath("w", "a", "y", { table: "bass", step: 0.6, bpm: 130, ports });
    near(hz(p, "y", 0.6 * (1 - ENDING_SHARE)), 600);
    expect(hz(p, "y", 0.6 * 0.85)).toBeLessThan(590);
    expect(hz(p, "y", 0.6 * 0.85)).toBeGreaterThan(260);
  });
  it("no ending holds the vowel to the end of the step", () => {
    const p = syllablePath("w", "a", "none", { table: "bass", step: 0.5, bpm: 130, ports });
    near(hz(p, "y", 0.5), 600);
    expect(p.lengthBeats).toBe(0.5);
  });
});

describe("the options", () => {
  it("the table changes the formants (tenor i is 290, bass i is 250)", () => {
    const bass = syllablePath("y", "o", "none", { table: "bass", step: 0.5, bpm: 140, ports });
    const tenor = syllablePath("y", "o", "none", { table: "tenor", step: 0.5, bpm: 140, ports });
    expect(Math.round(hz(bass, "y", 0))).toBe(250);
    expect(Math.round(hz(tenor, "y", 0))).toBe(290);
    expect(bass.y).not.toEqual(tenor.y);
  });
  it("glide pitch is two points per leg; glide hz adds points that lie on a straight line in Hz", () => {
    const pitch = syllablePath("y", "a", "w", { table: "bass", glide: "pitch", step: 0.5, bpm: 120, ports });
    const straight = syllablePath("y", "a", "w", { table: "bass", glide: "hz", step: 0.5, bpm: 120, ports });
    expect(pitch.y).toHaveLength(4);
    expect(straight.y.length).toBeGreaterThan(pitch.y.length);
    expect(straight.y).toHaveLength(4 + 2 * (HZ_GLIDE_SEGMENTS - 1));
    // Middle of the a -> w leg (350 to 600): straight in Hz is the arithmetic mean, straight in pitch is the geometric mean.
    const from = 0.5 * (1 - ENDING_SHARE), mid = from + (0.5 - from) / 2;
    expect(hz(straight, "y", mid)).toBeCloseTo((600 + 350) / 2, 0);
    expect(hz(pitch, "y", mid)).toBeCloseTo(Math.sqrt(600 * 350), 0);
    // Same start and end either way.
    near(hz(straight, "y", 0.5), hz(pitch, "y", 0.5));
  });
  it("the defaults are the three placeholder constants", () => {
    expect([DEFAULT_TABLE, DEFAULT_START, DEFAULT_GLIDE]).toEqual(["bass", "y", "pitch"]);
    const a = syllablePath(DEFAULT_START, "o", "none", { step: 0.25, bpm: 140, ports });
    const b = syllablePath(DEFAULT_START, "o", "none", { table: DEFAULT_TABLE, glide: DEFAULT_GLIDE, step: 0.25, bpm: 140, ports });
    expect(a).toEqual(b);
  });
  it("every point is a valid shape point: 0..1, in beat order, inside the step", () => {
    for (const glide of ["pitch", "hz"] as const) {
      const p = syllablePath("w", "e", "y", { glide, step: 1 / 3, bpm: 174, ports });
      for (const pts of [p.y, p.z]) {
        pts.forEach((q, i) => {
          expect(q.value).toBeGreaterThanOrEqual(0);
          expect(q.value).toBeLessThanOrEqual(1);
          expect(q.beat).toBeLessThanOrEqual(p.lengthBeats + 1e-9);
          if (i > 0) expect(q.beat).toBeGreaterThanOrEqual(pts[i - 1]!.beat);
        });
      }
    }
  });
  it("the ports' own ranges are used (a wider real descriptor changes the unit values, not the Hz)", () => {
    const wide = { f1: { min: 100, max: 2000 }, f2: { min: 400, max: 4000 } };
    const p = syllablePath("y", "a", "none", { table: "bass", step: 0.5, bpm: 120, ports: wide });
    const hzAt = (b: number) => pointHz(curveAt(p.y, b, p.lengthBeats, false), wide.f1);
    near(hzAt(0), 250);
    near(hzAt(0.5), 600);
    expect(p.y).not.toEqual(syllablePath("y", "a", "none", { table: "bass", step: 0.5, bpm: 120, ports }).y);
  });
});
