// The geometry of the XY pad and the pad, kept out of the components so it is tested. Unit values: x runs left to right, y runs bottom to top.
import { clamp01 } from "./controls/logic.ts";

export type Box = { left: number; top: number; width: number; height: number };
export type XY = { x: number; y: number };

/** The value under a point: the pad's left edge is 0 and its right edge 1; its bottom edge is 0 and its top 1. A point outside the box is held at the edge. */
export function xyFromPoint(box: Box, clientX: number, clientY: number): XY {
  return { x: box.width <= 0 ? 0 : clamp01((clientX - box.left) / box.width), y: box.height <= 0 ? 0 : clamp01(1 - (clientY - box.top) / box.height) };
}

/** Where the puck is drawn, in percent of the box from the left and from the top. */
export const puckAt = (v: XY): { left: number; top: number } => ({ left: clamp01(v.x) * 100, top: (1 - clamp01(v.y)) * 100 });

export const XY_STEP = 0.05;

/**
 * The keyboard: arrows move x, Shift with an arrow moves y (Right and Up go up, Left and Down go down); `fine` (Alt) is a tenth as far.
 * undefined for any other key.
 */
export function xyKey(v: XY, key: string, shift: boolean, fine = false): XY | undefined {
  const dir = key === "ArrowRight" || key === "ArrowUp" ? 1 : key === "ArrowLeft" || key === "ArrowDown" ? -1 : 0;
  if (dir === 0) return undefined;
  const step = (fine ? XY_STEP / 10 : XY_STEP) * dir;
  return shift ? { x: v.x, y: clamp01(Number((v.y + step).toFixed(6))) } : { x: clamp01(Number((v.x + step).toFixed(6))), y: v.y };
}

/** A pad's hit height kept as a velocity: a hit at the top of the pad is 1, at the bottom 0.3 (a pad tapped at its foot is soft, never silent). */
export function padVelocity(box: Box, clientY: number): number {
  if (box.height <= 0) return 1;
  return Number((0.3 + 0.7 * clamp01(1 - (clientY - box.top) / box.height)).toFixed(3));
}

/** A typed value for one axis of the pad, in percent (0 to 100), to unit space; undefined when it is not a number. */
export function fromPercent(text: string): number | undefined {
  const n = Number(text.trim().replace("%", ""));
  return text.trim() === "" || !Number.isFinite(n) ? undefined : clamp01(n / 100);
}
