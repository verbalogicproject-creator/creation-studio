// DOM-free two-pointer band gesture. The view supplies graph coordinates and routes output to
// liveParam / one command. A second pointer slows primary motion and pinches Q simultaneously.
import { freqAt, gainAt, pinchQ, xAt, yAt, type Point, type Size } from "./geometry.ts";
import { type Band } from "./model.ts";
export type GestureOutput = { preview(band: Band): void; commit(before: Band, after: Band): void; tap(band: Band): void; restore(band: Band): void };
export function createBandGesture(size: Size, out: GestureOutput, sr = 48000, slop = 6) {
  let state: { primary: number; before: Band; last: Band; origin: Point; at: Point; moved: boolean; pointers: Map<number, Point>; pinch?: { q: number; distance: number } } | undefined;
  const distance = () => {
    const points = [...state!.pointers.values()];
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  };
  return {
    get active() { return state !== undefined; },
    hasPointer(id: number) { return state?.pointers.has(id) ?? false; },
    down(id: number, point: Point, band?: Band) {
      if (state) {
        if (state.pointers.size < 2 && !state.pointers.has(id)) {
          state.pointers.set(id, point);
          state.pinch = { q: state.last.q, distance: Math.max(1, distance()) };
          // A two-finger gesture is never a tap, even if the first finger did not move.
          state.moved = true;
        }
        return;
      }
      if (!band) return;
      state = { primary: id, before: { ...band }, last: { ...band }, origin: point, at: point, moved: false, pointers: new Map([[id, point]]) };
    },
    move(id: number, point: Point, fine = false) {
      const s = state;
      if (!s || !s.pointers.has(id)) return;
      s.pointers.set(id, point);
      if (!s.moved && Math.hypot(point.x - s.origin.x, point.y - s.origin.y) <= slop) return;
      s.moved = true;
      const next = { ...s.last };
      if (id === s.primary) {
        const scale = fine || s.pointers.size > 1 ? 0.1 : 1;
        next.freq = freqAt(xAt(s.last.freq, size.width, sr) + (point.x - s.at.x) * scale, size.width, sr);
        if (s.last.type < 3) next.gain = gainAt(yAt(s.last.gain, size.height) + (point.y - s.at.y) * scale, size.height);
        s.at = point;
      }
      if (s.pinch && s.pointers.size > 1) next.q = pinchQ(s.pinch.q, s.pinch.distance, distance());
      for (const field of ["freq", "gain", "q"] as const) next[field] = Number(next[field].toFixed(6));
      s.last = next; out.preview(next);
    },
    up(id: number) {
      const s = state;
      if (!s || !s.pointers.has(id)) return;
      if (id !== s.primary) { s.pointers.delete(id); s.pinch = undefined; return; }
      state = undefined;
      if (!s.moved) out.tap(s.last);
      else if (["freq", "gain", "q"].some((field) => s.before[field as "freq"] !== s.last[field as "freq"])) out.commit(s.before, s.last);
    },
    cancel() {
      if (!state) return;
      const before = state.before; state = undefined; out.restore(before);
    },
  };
}
