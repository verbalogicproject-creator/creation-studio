import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WindowState } from "@creation-studio/synth";
import { HistoryBody, NO_AUDIO } from "./HistoryBody.tsx";
import { BANDS, FLOOR_DB, ROWS, SURFACE, SpectrumRing, ageOfT, bandHz, bandOfX, chooseMode, hoverAt, hzOfX, surfaceIndex, surfacePositions, updateSurface } from "./model.ts";

const spectrum = (v: number) => new Float32Array(BANDS).fill(v);

describe("the ring", () => {
  it("reads newest first and is empty before the first push", () => {
    const r = new SpectrumRing(4, 2);
    expect(r.at(0)).toBeUndefined();
    r.push([-10, -20]); r.push([-30, -40]);
    expect([...r.at(0)!]).toEqual([-30, -40]);
    expect([...r.at(1)!]).toEqual([-10, -20]);
    expect(r.at(2)).toBeUndefined();
    expect(r.count).toBe(2);
  });
  it("wraps and keeps the last rows in order", () => {
    const r = new SpectrumRing(3, 1);
    for (let i = 1; i <= 7; i++) r.push([-i]);
    expect([0, 1, 2].map((a) => r.at(a)![0])).toEqual([-7, -6, -5]);
    expect(r.at(3)).toBeUndefined();
    expect(r.pushed).toBe(7);
  });
  it("turns a non-finite value into the floor", () => {
    const r = new SpectrumRing(2, 2);
    r.push([NaN, -Infinity]);
    expect(r.at(0)![0]).toBe(FLOOR_DB);
  });
});

describe("the surface geometry", () => {
  it("writes only y, only when a spectrum has been pushed, and puts the newest in front", () => {
    const ring = new SpectrumRing(8, 4);
    const pos = surfacePositions(8, 4);
    const before = pos.slice();
    expect(updateSurface(pos, ring, ring.pushed)).toBe(0);
    ring.push([0, 0, 0, 0]);
    expect(updateSurface(pos, ring, 0)).toBe(8);
    for (let i = 0; i < pos.length; i += 3) { expect(pos[i]).toBe(before[i]); expect(pos[i + 2]).toBe(before[i + 2]); }
    expect(pos[1]).toBeCloseTo(SURFACE.height);      // row 0 is the newest
    expect(pos[(1 * 4) * 3 + 1]).toBe(0);            // the rest has no data yet
    expect(pos[2]).toBeGreaterThan(pos[(7 * 4) * 3 + 2]!);
    // No change without a push: nothing is rewritten.
    const copy = pos.slice();
    expect(updateSurface(pos, ring, ring.pushed)).toBe(0);
    expect(pos).toEqual(copy);
  });
  it("shifts older spectra back one row per push, in the same arrays", () => {
    const ring = new SpectrumRing(4, 1);
    const pos = surfacePositions(4, 1);
    ring.push([0]); updateSurface(pos, ring, 0);
    ring.push([FLOOR_DB]); updateSurface(pos, ring, 1);
    expect(pos[1]).toBe(0);
    expect(pos[4]).toBeCloseTo(SURFACE.height);
    expect(ring.pushed).toBe(2);
  });
  it("has a triangle index for every grid cell", () => {
    expect(surfaceIndex(ROWS, BANDS).length).toBe((ROWS - 1) * (BANDS - 1) * 6);
    expect(surfacePositions().length).toBe(ROWS * BANDS * 3);
  });
});

describe("the mode choice", () => {
  const ok = { reducedMotion: false, webgl: true };
  it("keeps the wanted mode", () => {
    expect(chooseMode("surface", ok)).toEqual({ mode: "surface", forced: false });
    expect(chooseMode("ridges", ok).mode).toBe("ridges");
  });
  it("forces Flat under reduced motion, and says why", () => {
    const c = chooseMode("surface", { ...ok, reducedMotion: true });
    expect(c.mode).toBe("flat"); expect(c.forced).toBe(true); expect(c.reason).toMatch(/reduced motion/);
  });
  it("forces Flat without WebGL, and says why", () => {
    const c = chooseMode("ridges", { ...ok, webgl: false });
    expect(c.mode).toBe("flat"); expect(c.reason).toMatch(/WebGL/);
  });
  it("does not explain a Flat the viewer chose", () => {
    expect(chooseMode("flat", { reducedMotion: true, webgl: false })).toEqual({ mode: "flat", forced: false });
  });
});

describe("the hover maths", () => {
  it("maps x to Hz on a log axis from 20 Hz to 20 kHz", () => {
    expect(hzOfX(0)).toBeCloseTo(20); expect(hzOfX(1)).toBeCloseTo(20000); expect(hzOfX(0.5)).toBeCloseTo(632.5, 0);
    expect(hzOfX(-1)).toBeCloseTo(20);
  });
  it("finds the band, and the band's note", () => {
    expect(bandOfX(0)).toBe(0); expect(bandOfX(1)).toBe(BANDS - 1); expect(bandOfX(0.5)).toBe(64);
    const ring = new SpectrumRing(); ring.push(spectrum(-12));
    const h = hoverAt(ring, 0.5, 0)!;
    expect(h.hz).toBeCloseTo(bandHz(64));
    expect(h.note).toMatch(/^[A-G]#?\d/);
    expect(h.db).toBe(-12); expect(h.secondsAgo).toBe(0);
    expect(hoverAt(ring, 0.5, 5)).toBeUndefined();
  });
  it("turns the time axis into seconds ago (right is newest)", () => {
    expect(ageOfT(1)).toBe(0); expect(ageOfT(0)).toBe(ROWS - 1);
    const ring = new SpectrumRing(); for (let i = 0; i < 20; i++) ring.push(spectrum(-i));
    expect(hoverAt(ring, 0.1, 10)!.secondsAgo).toBeCloseTo(0.8);
  });
});

describe("the window", () => {
  it("shows the placeholder, with the modes, when the audio is off and there is no WebGL", () => {
    const win = { id: "w1", type: "history", ref: { kind: "song" }, x: 0, y: 0, w: 900, h: 420, z: 0, minimised: false, maximised: false } as WindowState;
    const html = renderToStaticMarkup(<HistoryBody window={win} />);
    expect(html).toContain(NO_AUDIO);
    expect(html).toContain("Surface"); expect(html).toContain("Ridges"); expect(html).toContain("Flat"); expect(html).toContain("Pause");
    expect(html).toContain("No WebGL".replace("No", "no"));
  });
});

describe("ridge ages", () => {
  it("are the rows the painter draws, so the readout names the ridge under the pointer", async () => {
    const { ridgeAge, RIDGE_COUNT } = await import("./paint.ts");
    const step = Math.floor(ROWS / RIDGE_COUNT);
    expect(ridgeAge(0, ROWS)).toBe(0);
    expect(ridgeAge(RIDGE_COUNT - 1, ROWS)).toBe((RIDGE_COUNT - 1) * step);
    expect(ridgeAge(RIDGE_COUNT - 1, ROWS)).toBeLessThan(ROWS);
  });
});
