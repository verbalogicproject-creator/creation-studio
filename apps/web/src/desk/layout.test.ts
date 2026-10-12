import { describe, expect, it } from "vitest";
import { WindowState } from "@creation-studio/synth";
import { builtinLayout, clampGestureRect, clampRect, MIN_WINDOW, resizeRect, snapRect, tileWindows, type Rect } from "./layout.ts";
const win = (id: string, type = "playlist", w = 400, h = 300) => WindowState.parse({ id, type, x: 0, y: 0, w, h });
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("window geometry", () => {
  it("snaps both edges to the bench within eight pixels and reports guides", () => {
    expect(snapRect({ x: 7, y: 96, w: 300, h: 200 }, { w: 800, h: 300 }, []).rect).toEqual({ x: 0, y: 100, w: 300, h: 200 });
    expect(snapRect({ x: 9, y: 50, w: 300, h: 200 }, { w: 800, h: 300 }, []).guides).toEqual([]);
  });
  it("snaps to other windows and picks the closest edge", () => {
    const r = snapRect({ x: 293, y: 51, w: 300, h: 200 }, { w: 1000, h: 700 }, [{ x: 0, y: 50, w: 300, h: 400 }]);
    expect(r.rect.x).toBe(300); expect(r.rect.y).toBe(50);
    expect(r.guides).toEqual([{ axis: "x", at: 300 }, { axis: "y", at: 50 }]);
  });
  it("resizes only the moving edge and preserves the opposite edge", () => {
    expect(snapRect({ x: 50, y: 50, w: 743, h: 300 }, { w: 800, h: 700 }, [], "e").rect.w).toBe(750);
    const r = resizeRect({ x: 100, y: 100, w: 400, h: 300 }, 20, 30, "nw");
    expect(r).toEqual({ x: 120, y: 130, w: 380, h: 270 });
    expect(resizeRect(r, 1000, 1000, "nw").w).toBe(MIN_WINDOW.w);
  });
  it("keeps the opposite edges stationary when north and west resizes reach the bench", () => {
    const resized = resizeRect({ x: 100, y: 100, w: 400, h: 300 }, -200, -150, "nw");
    expect(clampGestureRect(resized, { w: 800, h: 600 }, "nw")).toEqual({ x: 0, y: 0, w: 500, h: 400 });
  });
  it("clamps position and size after a browser shrink without losing the title bar", () => {
    expect(clampRect({ x: 1900, y: -50, w: 1200, h: 800 }, { w: 900, h: 600 })).toEqual({ x: 0, y: 0, w: 900, h: 600 });
    expect(clampRect({ x: -10, y: 400, w: 100, h: 100 }, { w: 200, h: 100 })).toEqual({ x: 0, y: 0, w: 280, h: 160 });
  });
});
describe("Tile and layouts", () => {
  it("places a face window in its slot without stretching it past its fitted size", () => {
    const face = win("face", "plugin", 960, 795), mixer = win("mixer", "mixer", 1200, 700);
    const result = tileWindows([face, mixer], { w: 2400, h: 1600 });
    const placed = result.windows.find((w) => w.id === "face")!, mix = result.windows.find((w) => w.id === "mixer")!;
    expect([placed.w, placed.h]).toEqual([960, 795]);
    expect(mix.w * mix.h).toBeGreaterThan(1200 * 700);
    // and a slot smaller than the face still shrinks it (scrolling beats overlapping)
    const small = tileWindows([win("face", "plugin", 960, 795), win("m", "mixer", 1200, 700)], { w: 1200, h: 800 }).windows.find((w) => w.id === "face")!;
    expect(small.w * small.h).toBeLessThan(960 * 795);
  });
  it("fills the bench with no overlaps, gives the largest window first place and respects minima", () => {
    const result = tileWindows([win("small"), win("big", "mixer", 1200, 700), win("medium", "rack", 700, 500)], { w: 1400, h: 900 });
    expect(result.problem).toBeUndefined();
    const ws = result.windows;
    expect(ws.find((w) => w.id === "big")?.x).toBe(0);
    expect(ws.find((w) => w.id === "big")?.y).toBe(0);
    expect(ws.reduce((area, w) => area + w.w * w.h, 0)).toBe(1400 * 900);
    for (const a of ws) { expect(a.w).toBeGreaterThanOrEqual(280); expect(a.h).toBeGreaterThanOrEqual(160); for (const b of ws) if (a.id !== b.id) expect(overlaps(a, b)).toBe(false); }
  });
  it("reports an impossible Tile without changing any window", () => {
    const ws = [win("a"), win("b")]; const result = tileWindows(ws, { w: 400, h: 200 });
    expect(result.problem).toContain("do not fit"); expect(result.windows).toEqual(ws);
  });
  it("tiles only visible windows", () => {
    const hidden = { ...win("hidden"), minimised: true }; const result = tileWindows([win("a"), hidden], { w: 800, h: 600 });
    expect(result.windows[0]?.w).toBe(800); expect(result.windows[1]).toEqual(hidden);
  });
  it.each(["arrange", "mix", "sound"] as const)("places the %s layout without overlaps", (kind) => {
    const result = builtinLayout(kind, [win("p", "playlist"), win("r", "rack"), win("m", "mixer"), win("i", "instrument"), win("roll", "roll")], { w: 1600, h: 1000 });
    const visible = result.windows.filter((w) => !w.minimised);
    expect(visible.length).toBe(kind === "mix" ? 2 : 3);
    expect(visible.reduce((sum, w) => sum + w.w * w.h, 0)).toBe(1600 * 1000);
    for (const a of visible) for (const b of visible) if (a.id !== b.id) expect(overlaps(a, b)).toBe(false);
  });
  it("uses a minimum-size partition on a short bench", () => {
    const result = builtinLayout("mix", [win("p", "playlist"), win("m", "mixer")], { w: 900, h: 500 });
    expect(result.problem).toBeUndefined();
    expect(result.windows.every((w) => w.w >= 280 && w.h >= 160)).toBe(true);
  });
});
