import { describe, expect, it } from "vitest";
import { beyondSlop, boxBounds, floorTo, snapGrid, snapTo, stepOf } from "../pages/Synth/grid.ts";
import { floorTo as rollFloor, snapTo as rollSnap, stepOf as rollStep } from "../pages/Synth/roll.ts";
import { snapTo as playlistSnap } from "../pages/Synth/playlist.ts";
describe("shared gesture arithmetic preserves the editor contracts", () => {
  it("uses strict six-pixel slop", () => { expect(beyondSlop({ x: 0, y: 0 }, { x: 6, y: 0 })).toBe(false); expect(beyondSlop({ x: 0, y: 0 }, { x: 6.01, y: 0 })).toBe(true); });
  it("normalises a backwards selection box", () => { expect(boxBounds({ x: 8, y: 9 }, { x: 2, y: 3 })).toEqual({ x0: 2, x1: 8, y0: 3, y1: 9 }); });
  it("matches existing tick rounding, fine snapping and flooring including triplets", () => {
    for (const beat of [-1, 0, 0.1666666667, 0.25, 1.999999999, 5.125]) for (const grid of [0.25, 1 / 6, 1 / 960]) for (const mode of [{ snap: true, fine: false }, { snap: true, fine: true }, { snap: false, fine: false }]) {
      expect(snapTo(beat, grid, mode)).toBe(rollSnap(beat, grid, mode)); expect(floorTo(beat, grid, mode)).toBe(rollFloor(beat, grid, mode)); expect(stepOf(grid, mode)).toBe(rollStep(grid, mode)); expect(snapGrid(beat, grid)).toBe(playlistSnap(beat, grid));
    }
  });
});
