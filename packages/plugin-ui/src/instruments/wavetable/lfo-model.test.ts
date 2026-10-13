import { describe, expect, it, vi } from "vitest";
import { curveAt, moduleSpec, SYNC_BEATS } from "@creation-studio/synth";
import { readFileSync } from "node:fs";
import { mockBridge } from "../../bridge.ts";
import { commitLfoDrawing, lfoDrawingOf, lfoPreset, lfoPreview, LFO_DIVISIONS, LFO_PRESETS, moveLfoPoint, paintLfoPoint, paintLfoStroke, readLfoDrawing, removeLfoPoint, snapLfoPhase, type LfoTableView } from "./lfo-model.ts";

const spec = moduleSpec("wavetable", JSON.parse(readFileSync(new URL("../../../../../apps/web/public/wam/wavetable/descriptor.json", import.meta.url), "utf8")));
describe("one-cycle LFO editing", () => {
  it("snaps phase to all four grids and clamps both endpoints", () => {
    for (const grid of [4, 8, 16, 32] as const) {
      expect(snapLfoPhase(.61, grid) * grid % 1).toBe(0);
      expect(snapLfoPhase(-2, grid)).toBe(0); expect(snapLfoPhase(2, grid)).toBe(1);
    }
  });
  it("adds or replaces a point, preserves other curves and does not mutate the saved shape", () => {
    const saved = lfoPreset("Half-time wobble"), before = structuredClone(saved);
    const added = paintLfoPoint(saved, .62, 2, 8, true);
    expect(added.points.find((p) => p.beat === .625)).toEqual({ beat: .625, value: 1, curve: "hold", tension: 0 });
    const replaced = paintLfoPoint(added, .625, .1, 8);
    expect(replaced.points.filter((p) => p.beat === .625)).toHaveLength(1);
    expect(replaced.points.find((p) => p.beat === .625)!.curve).toBe("hold");
    expect(saved).toEqual(before);
    expect(added.points.find((p) => p.beat === .25)).toEqual(saved.points[1]);
  });
  it("moves a selected point in sorted order and merges a collision without duplicates", () => {
    const saved = lfoPreset("Half-time wobble");
    const moved = moveLfoPoint(saved, 1, .9, .3, 8, true);
    expect(moved.points.map((p) => p.beat)).toEqual([0, .5, .875, 1]);
    expect(moved.points[2]).toMatchObject({ value: .3, curve: "hold", tension: .3 });
    expect(moveLfoPoint(saved, 1, .5, .4, 8).points).toHaveLength(3);
    expect(moveLfoPoint(saved, -1, 0, 0, 4)).toBe(saved);
  });
  it("removes exactly one point, including endpoints and the last remaining point", () => {
    const saved = lfoPreset("Triangle");
    expect(removeLfoPoint(saved, 1).points.map((p) => p.beat)).toEqual([0, 1]);
    expect(removeLfoPoint({ points: [saved.points[0]!] }, 0)).toEqual({ points: [] });
    expect(saved.points).toHaveLength(3);
  });
  it("fills skipped pen columns in either direction and Shift makes held steps", () => {
    const forward = paintLfoStroke({ points: [] }, { phase: 0, value: 0 }, { phase: 1, value: 1 }, 4, true);
    expect(forward.points.map((p) => [p.beat, p.value, p.curve])).toEqual([[0, 0, "hold"], [.25, .25, "hold"], [.5, .5, "hold"], [.75, .75, "hold"], [1, 1, "hold"]]);
    expect(paintLfoStroke({ points: [] }, { phase: 1, value: 1 }, { phase: 0, value: 0 }, 4, true)).toEqual(forward);
  });
  it("presets are valid, distinct cycles and kick drop finishes with a zero hold", () => {
    const shapes = LFO_PRESETS.map(lfoPreset);
    expect(new Set(shapes.map((s) => JSON.stringify(s))).size).toBe(shapes.length);
    for (const shape of shapes) expect(readLfoDrawing(shape)).toEqual(shape);
    expect(curveAt(lfoPreset("Kick drop").points, .5, 1, true)).toBe(0);
    expect(curveAt(lfoPreset("Square").points, .2, 1, true)).toBe(1);
    expect(curveAt(lfoPreset("Square").points, .6, 1, true)).toBe(0);
    expect(lfoPreview({ points: [] }, 4)).toBe("");
  });
  it("refuses non-finite, out-of-cycle or unknown-curve data", () => {
    for (const p of [{ beat: 2, value: 0 }, { beat: 0, value: NaN }, { beat: 0, value: .5, curve: "invalid" }]) expect(readLfoDrawing({ points: [p] })).toBeUndefined();
    expect(readLfoDrawing({ points: Array.from({ length: 257 }, () => ({ beat: 0, value: 0 })) })).toBeUndefined();
  });
  it("reads saved drawings through the host rather than a local cache, including undo replacements", () => {
    const bridge = mockBridge(spec).bridge;
    let saved = lfoPreset("Saw down");
    (bridge.table as LfoTableView).lfoShape = (lfo) => lfo === 3 ? saved : undefined;
    expect(lfoDrawingOf(bridge, 3)).toEqual(saved);
    saved = lfoPreset("Square"); expect(lfoDrawingOf(bridge, 3)).toEqual(saved);
    expect(lfoDrawingOf(bridge, 2)).toBeUndefined();
  });
  it("does not write on model moves and submits exactly one data action at commit", async () => {
    const bridge = mockBridge(spec).bridge, action = vi.fn().mockResolvedValue(true); bridge.action = action;
    let draft = lfoPreset("Triangle");
    for (const phase of [.13, .23, .4]) draft = paintLfoPoint(draft, phase, .7, 16);
    expect(action).not.toHaveBeenCalled();
    expect(await commitLfoDrawing(bridge, 4, draft)).toBe(true);
    expect(action).toHaveBeenCalledExactlyOnceWith("lfo-shape", { lfo: 4, shape: draft });
    action.mockResolvedValue(false); expect(await commitLfoDrawing(bridge, 4, draft)).toBe(false);
  });
  it("takes dotted and triplet divisions from the shared sync table", () => {
    expect(LFO_DIVISIONS.map((d) => d.beats)).toEqual(SYNC_BEATS.slice(1));
    expect(LFO_DIVISIONS.some((d) => d.name.includes("dotted"))).toBe(true);
    expect(LFO_DIVISIONS.some((d) => d.name.includes("triplet"))).toBe(true);
  });
});
