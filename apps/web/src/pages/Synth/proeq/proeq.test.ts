import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createBandGesture } from "./gesture.ts";
import { freqAt, gainAt, pinchQ, xAt, yAt } from "./geometry.ts";
import { addBand, defaults, fromParams, sectionPlan, type Band } from "./model.ts";
import { response } from "./response.ts";
// Standalone is the qualified model; this port must follow that model at every sample rate.
// @ts-expect-error The standalone build intentionally remains plain JavaScript.
import { response as standaloneResponse } from "../../../../../../tools/proeq/src/response.mjs";
// @ts-expect-error Equation generator is the shared JavaScript source of truth.
import { typescriptDesign } from "../../../../../../tools/proeq/src/equations.mjs";

describe("Pro EQ graph follows the qualified DSP design", () => {
  it("keeps the generated design current", () => {
    expect(readFileSync(new URL("../../../../../../packages/plugin-ui/src/proeq/design.ts", import.meta.url), "utf8")).toBe(typescriptDesign());
  });
  it("agrees with the standalone response across shapes, slopes, domains and rates", () => {
    for (const sr of [44100, 48000, 96000]) for (const type of [0, 1, 2, 3, 4, 5]) for (const slope of [0, 1, 2, 3, 4, 5]) {
      const state = defaults();
      Object.assign(state.bands[0], { on: true, used: true, type, slope, freq: 16000, gain: 12, q: 1.4, stereo: 1 });
      Object.assign(state.bands[3], { on: true, used: true, type, slope, freq: 300, gain: -9, q: 0.5, stereo: 2 });
      for (const domain of [1, 2]) for (const at of [40, 300, 1000, 10000, 16000, 20000]) expect(response(state, at, sr, domain)).toBe(standaloneResponse(state, at, sr, domain));
    }
  });
  it("preserves stable band slots and the supported cut cascade", () => {
    const state = defaults();
    expect(addBand(state)).toBe(1);
    expect(addBand(state)).toBe(2);
    state.bands[0].on = false;
    expect(addBand(state)).toBe(3);
    expect(fromParams({ b3_on: 0, b3_gain: 3 }).bands[2].used).toBe(true);
    expect(sectionPlan({ ...state.bands[0], type: 3, slope: 5 })).toHaveLength(4);
    expect(sectionPlan({ ...state.bands[1], type: 3, slope: 5 })).toHaveLength(1);
  });
  it("maps graph axes and pinch Q without a DOM", () => {
    for (const sr of [44100, 48000, 96000]) for (const f of [10, 100, 1000, 16000]) expect(freqAt(xAt(f, 360, sr), 360, sr)).toBeCloseTo(f, 8);
    for (const g of [-24, -12, 0, 12, 24]) expect(gainAt(yAt(g, 190), 190)).toBeCloseTo(g);
    expect(pinchQ(1, 100, 200)).toBe(0.5);
    expect(pinchQ(1, 100, 0)).toBe(18);
  });
});

function fixture() {
  const commits: Array<[Band, Band]> = [], previews: Band[] = [], restores: Band[] = [], taps: Band[] = [];
  const gesture = createBandGesture({ width: 360, height: 190 }, { preview: (b) => previews.push(b), commit: (a, b) => commits.push([a, b]), restore: (b) => restores.push(b), tap: (b) => taps.push(b) });
  const band = { ...defaults().bands[0], on: true, used: true };
  return { gesture, band, commits, previews, restores, taps };
}
describe("Pro EQ graph gesture contract", () => {
  it("previews many moves, writes exactly once, and leaves the original untouched", () => {
    const f = fixture(), original = { ...f.band };
    f.gesture.down(1, { x: 100, y: 95 }, f.band);
    for (let x = 110; x <= 180; x += 10) f.gesture.move(1, { x, y: 80 });
    expect(f.commits).toHaveLength(0);
    f.gesture.up(1); f.gesture.up(1);
    expect(f.commits).toHaveLength(1); expect(f.previews).toHaveLength(8);
    expect(f.commits[0][0]).toEqual(original); expect(f.band).toEqual(original);
    expect(f.commits[0][1].freq).toBeGreaterThan(original.freq);
  });
  it("cancel restores the live state and commits nothing", () => {
    const f = fixture();
    f.gesture.down(1, { x: 100, y: 95 }, f.band); f.gesture.move(1, { x: 200, y: 50 }); f.gesture.cancel(); f.gesture.up(1);
    expect(f.restores).toEqual([f.band]); expect(f.commits).toHaveLength(0); expect(f.gesture.active).toBe(false);
  });
  it("tap requests number entry without a song edit", () => {
    const f = fixture();
    f.gesture.down(1, { x: 100, y: 95 }, f.band); f.gesture.move(1, { x: 102, y: 96 }); f.gesture.up(1);
    expect(f.taps).toEqual([f.band]); expect(f.previews).toHaveLength(0); expect(f.commits).toHaveLength(0);
  });
  it("second finger pinches Q, slows primary motion, and releases without canceling the primary", () => {
    const f = fixture();
    f.gesture.down(1, { x: 100, y: 95 }, f.band); f.gesture.down(2, { x: 200, y: 95 });
    f.gesture.move(2, { x: 300, y: 95 });
    expect(f.previews.at(-1)!.q).toBeCloseTo(f.band.q / 2, 6);
    f.gesture.move(1, { x: 120, y: 95 });
    expect(xAt(f.previews.at(-1)!.freq, 360) - xAt(f.band.freq, 360)).toBeCloseTo(2, 6);
    f.gesture.up(2);
    expect(f.gesture.hasPointer(2)).toBe(false); expect(f.gesture.active).toBe(true);
    f.gesture.up(1); expect(f.commits).toHaveLength(1); expect(f.taps).toHaveLength(0);
  });
});

describe("removing a band", () => {
  it("frees the slot: a band reset to its defaults reads as unused, a band turned off keeps its place", async () => {
    const { fromParams, removeBand } = await import("@creation-studio/plugin-ui/proeq");
    const used = fromParams({ b3_on: 1, b3_freq: 250, b3_gain: 4 });
    expect(used.bands[2]!.used).toBe(true);
    expect(fromParams({ b3_on: 0, b3_freq: 250, b3_gain: 4 }).bands[2]!.used).toBe(true);
    expect(fromParams({ b3_on: 1, b3_freq: 250, b3_gain: 4, ...removeBand(3) }).bands[2]!.used).toBe(false);
  });
});
