// The meter maths: peak in dBFS with fall-off, the clip hold, gain reduction in dB, the text, and one
// frame's reading from what the transport gives. No DOM.
import { describe, expect, it } from "vitest";
import { CLIP_HOLD_MS, FALL_DB_PER_S, dbText, isClipping, levelFill, peakToDb, readingOf, reductionDb, reductionFill, reductionReadout, SIGNAL_FLOOR_DB, type MeterReading, stepPeak, type MeterSource } from "./meters.ts";

describe("peak in dBFS", () => {
  it("is 20 log10 of the linear peak, floored", () => {
    expect(peakToDb(1)).toBeCloseTo(0, 9);
    expect(peakToDb(0.5)).toBeCloseTo(-6.0206, 3);
    expect(peakToDb(0)).toBe(-120);
  });
  it("rises at once and falls at about 20 dB a second", () => {
    let s = stepPeak(undefined, 1, 0);
    expect(s.db).toBeCloseTo(0, 9);
    s = stepPeak(s, 0, 500); // silence for half a second
    expect(s.db).toBeCloseTo(-FALL_DB_PER_S * 0.5, 6);
    s = stepPeak(s, 0, 1500);
    expect(s.db).toBeCloseTo(-FALL_DB_PER_S * 1.5, 6);
    // A new, lower peak does not pull it up; a higher one takes it at once.
    expect(stepPeak(s, 0.01, 1501).db).toBeCloseTo(s.db - 0.02, 1);
    expect(stepPeak(s, 0.5, 1501).db).toBeCloseTo(-6.02, 1);
    expect(stepPeak(undefined, 0, 0).db).toBe(-120);
  });
  it("never falls below the floor however long it is silent", () => {
    expect(stepPeak(stepPeak(undefined, 1, 0), 0, 60_000).db).toBe(-120);
  });
  it("marks a clip above -0.1 dBFS and holds it for one second", () => {
    const hot = stepPeak(undefined, 10 ** (-0.05 / 20), 1000);
    expect(isClipping(hot, 1000)).toBe(true);
    expect(isClipping(hot, 1000 + CLIP_HOLD_MS - 1)).toBe(true);
    expect(isClipping(hot, 1000 + CLIP_HOLD_MS)).toBe(false);
    // A peak at -0.2 dBFS is not a clip; a quieter frame afterwards keeps the mark until its time is up.
    expect(isClipping(stepPeak(undefined, 10 ** (-0.2 / 20), 0), 0)).toBe(false);
    const later = stepPeak(hot, 0.1, 1200);
    expect(isClipping(later, 1200)).toBe(true);
    expect(isClipping(later, 2100)).toBe(false);
    expect(isClipping(undefined, 0)).toBe(false);
  });
  it("fills from -60 dBFS (empty) to 0 dBFS (full)", () => {
    expect(levelFill(-60)).toBe(0);
    expect(levelFill(-30)).toBeCloseTo(0.5, 9);
    expect(levelFill(0)).toBe(1);
    expect(levelFill(6)).toBe(1);
    expect(levelFill(-100)).toBe(0);
  });
});

describe("gain reduction", () => {
  it("is 20 log10(1 - x) for the engine's linear x", () => {
    expect(reductionDb(0)).toBe(0);
    expect(reductionDb(0.5)).toBeCloseTo(-6.0206, 3);
    expect(reductionDb(0.1)).toBeCloseTo(-0.9151, 3);
    expect(reductionDb(0.99)).toBeCloseTo(-40, 6);
  });
  it("is bounded: nothing or nonsense is 0 dB, and the most is -60 dB", () => {
    expect(reductionDb(-0.2)).toBe(0);
    expect(reductionDb(Number.NaN)).toBe(0);
    expect(reductionDb(1)).toBe(-60);
    expect(reductionDb(1.5)).toBe(-60);
  });
  it("fills a bar up to 24 dB", () => {
    expect(reductionFill(0)).toBe(0);
    expect(reductionFill(-12)).toBeCloseTo(0.5, 9);
    expect(reductionFill(-40)).toBe(1);
  });
});

describe("the text", () => {
  it("has the value with its unit, a minus sign that is a minus, and a dash for no reading", () => {
    expect(dbText(-12.34)).toBe("−12.3 dB");
    expect(dbText(0)).toBe("0.0 dB");
    expect(dbText(-0.04)).toBe("0.0 dB");
    expect(dbText(2.5)).toBe("+2.5 dB");
    expect(dbText(-120)).toBe("−∞ dB");
    expect(dbText(undefined)).toBe("—");
    expect(dbText(Number.NaN)).toBe("—");
  });
});

describe("one frame's reading", () => {
  const strip: MeterSource = { kind: "strip", target: { kind: "master", param: "gainDb" } };
  const comp: MeterSource = { kind: "reduction", owner: "bass", node: "comp" };
  it("has no reading when the transport gave nothing, or NaN (not measured yet)", () => {
    expect(readingOf(undefined, strip, undefined, 0).reading).toBeUndefined();
    expect(readingOf({ left: Number.NaN, right: Number.NaN }, strip, undefined, 0).reading).toBeUndefined();
    expect(readingOf({ value: Number.NaN }, comp, undefined, 0).reading).toBeUndefined();
  });
  it("a strip's reading is the larger channel, with its fill and clip flag, and its state carries on", () => {
    const one = readingOf({ left: 0.25, right: 0.5 }, strip, undefined, 0);
    expect(one.reading).toMatchObject({ kind: "level", clip: false });
    expect((one.reading as { db: number }).db).toBeCloseTo(-6.02, 1);
    expect((one.reading as { fill: number }).fill).toBeCloseTo(0.9, 1);
    const clipped = readingOf({ left: 1.2, right: 0 }, strip, one.state, 10);
    expect(clipped.reading).toMatchObject({ kind: "level", clip: true });
    const fall = readingOf({ left: 0, right: 0 }, strip, clipped.state, 1010);
    expect((fall.reading as { db: number }).db).toBeCloseTo(peakToDb(1.2) - FALL_DB_PER_S, 1);
    expect((fall.reading as { clip: boolean }).clip).toBe(false);
    // One channel missing (mono strip) still reads.
    expect(readingOf({ left: 0.5, right: Number.NaN }, strip, undefined, 0).reading).toMatchObject({ kind: "level" });
  });
  it("a reduction's reading is in dB with a fill and no clip mark", () => {
    const r = readingOf({ value: 0.5 }, comp, undefined, 0);
    expect(r.reading).toMatchObject({ kind: "reduction" });
    expect((r.reading as { db: number }).db).toBeCloseTo(-6.02, 1);
    expect(r.state).toBeUndefined();
  });
});

describe("the keyed compressor's reduction readout (P3.7)", () => {
  const red = (x: number): MeterReading => ({ kind: "reduction", db: reductionDb(x), fill: reductionFill(reductionDb(x)) });
  const lvl = (db: number): MeterReading => ({ kind: "level", db, fill: levelFill(db), clip: false });
  it("shows the reduction while there is a signal", () => {
    const r = reductionReadout(red(0.5), lvl(-12));
    expect(r.kind).toBe("reduction");
    expect(r.kind === "reduction" && r.db).toBeCloseTo(reductionDb(0.5), 9);
  });
  it("reads a full-reduction meter on silence as no signal, not as a reduction (LABS 67: 0.99 on silence)", () => {
    expect(reductionReadout(red(0.99), lvl(-120)).kind).toBe("nosignal");
    expect(reductionReadout(red(0), lvl(-120)).kind).toBe("nosignal");
    // The same 0.99 with a loud strip is real: the input is estimated above the floor.
    expect(reductionReadout(red(0.99), lvl(-30)).kind).toBe("reduction");
    // The estimate is the level plus the reduction, so the floor is on the input, not on the output.
    expect(reductionReadout(red(0.5), lvl(SIGNAL_FLOOR_DB + reductionDb(0.5) - 1)).kind).toBe("nosignal");
  });
  it("waits while either meter is missing", () => {
    expect(reductionReadout(undefined, lvl(-12)).kind).toBe("waiting");
    expect(reductionReadout(red(0.5), undefined).kind).toBe("waiting");
  });
});
