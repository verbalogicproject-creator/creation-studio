// DOM-free drag of the cutoff/reso point. One command per gesture: preview while dragging, commit on release,
// restore on cancel. A second finger (or Shift) moves the point ten times finer.
import { freqAt, resoAt, xAt, yOfReso } from "./model.ts";
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Pos = { cutoff: number; reso: number };
export type GestureOutput = { preview(p: Pos): void; commit(before: Pos, after: Pos): void; restore(before: Pos): void };
export function createPointGesture(size: Size, out: GestureOutput) {
  let s: { primary: number; before: Pos; last: Pos; at: Point; pointers: Map<number, Point>; moved: boolean } | undefined;
  return {
    get active() { return s !== undefined; },
    hasPointer(id: number) { return s?.pointers.has(id) ?? false; },
    down(id: number, at: Point, from?: Pos) {
      if (s) { if (s.pointers.size < 2 && !s.pointers.has(id)) s.pointers.set(id, at); return; }
      if (from) s = { primary: id, before: { ...from }, last: { ...from }, at, pointers: new Map([[id, at]]), moved: false };
    },
    move(id: number, at: Point, fine = false) {
      if (!s || !s.pointers.has(id)) return;
      s.pointers.set(id, at);
      if (id !== s.primary) return;
      const k = fine || s.pointers.size > 1 ? 0.1 : 1;
      const x = xAt(s.last.cutoff, size.width) + (at.x - s.at.x) * k, y = yOfReso(s.last.reso, size.height) + (at.y - s.at.y) * k;
      s.at = at; s.moved = true;
      s.last = { cutoff: Number(freqAt(x, size.width).toFixed(3)), reso: Number(resoAt(y, size.height).toFixed(4)) };
      out.preview(s.last);
    },
    up(id: number) {
      if (!s || !s.pointers.has(id)) return;
      if (id !== s.primary) { s.pointers.delete(id); return; }
      const g = s; s = undefined;
      if (g.moved && (g.before.cutoff !== g.last.cutoff || g.before.reso !== g.last.reso)) out.commit(g.before, g.last);
    },
    cancel() { if (!s) return; const b = s.before; s = undefined; out.restore(b); },
  };
}
