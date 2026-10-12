import type { ParamBridge } from "@creation-studio/plugin-ui";
import { clamp, snap } from "@creation-studio/plugin-ui/kit";

export const KICK_FIELDS = ["tune", "pitch_amount", "pitch_decay", "hold", "decay"] as const;
export type KickField = (typeof KICK_FIELDS)[number];
export type KickShape = Record<KickField, number>;
export type Point = { x: number; y: number };
export const PLOT = { width: 868, height: 300, left: 22, right: 822, top: 90, bottom: 266, seconds: 2.1 };

/** Envelope preview, in parameter units; this is not a measured audio trace. */
export const pitchAt = (s: KickShape, t: number) => s.tune * 2 ** (s.pitch_amount * Math.exp(-Math.max(0, t) / s.pitch_decay) / 12);
export const ampAt = (s: KickShape, t: number) => Math.exp(-Math.max(0, t - s.hold) / s.decay);
export const timeX = (seconds: number) => PLOT.left + Math.sqrt(clamp(seconds / PLOT.seconds, 0, 1)) * (PLOT.right - PLOT.left);
export const xTime = (x: number) => clamp((x - PLOT.left) / (PLOT.right - PLOT.left), 0, 1) ** 2 * PLOT.seconds;
export const pitchY = (hz: number) => PLOT.bottom - Math.log2(clamp(hz, 30, 5760) / 30) / Math.log2(5760 / 30) * (PLOT.bottom - PLOT.top);
export const yPitch = (y: number) => 30 * 192 ** clamp((PLOT.bottom - y) / (PLOT.bottom - PLOT.top), 0, 1);
export const ampY = (amp: number) => PLOT.bottom - clamp(amp, 0, 1) * (PLOT.bottom - PLOT.top);

export function handlePoint(field: KickField, shape: KickShape): Point {
  switch (field) {
    case "pitch_amount": return { x: PLOT.left, y: pitchY(pitchAt(shape, 0)) };
    case "pitch_decay": return { x: timeX(shape.pitch_decay), y: pitchY(pitchAt(shape, shape.pitch_decay)) };
    case "tune": return { x: PLOT.right, y: pitchY(shape.tune) };
    case "hold": return { x: timeX(shape.hold), y: ampY(1) };
    case "decay": return { x: timeX(shape.hold + shape.decay), y: ampY(Math.exp(-1)) };
  }
}

/** Inverse handle mapping. Pitch controls move vertically; time controls move horizontally. */
export function valueAt(field: KickField, point: Point, shape: KickShape): number {
  switch (field) {
    case "pitch_amount": return 12 * Math.log2(yPitch(point.y) / shape.tune);
    case "tune": return yPitch(point.y);
    case "pitch_decay": return xTime(point.x);
    case "hold": return xTime(point.x);
    case "decay": return xTime(point.x) - shape.hold;
  }
}

export function curvePath(shape: KickShape, kind: "amp" | "pitch"): string {
  return Array.from({ length: 241 }, (_, i) => {
    const x = PLOT.left + i / 240 * (PLOT.right - PLOT.left);
    const t = xTime(x);
    const y = kind === "amp" ? ampY(ampAt(shape, t)) : pitchY(pitchAt(shape, t));
    return `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
}

/** One open bridge gesture, regardless of the number of pointer moves; a tap makes no undo. */
export function createKickGesture(bridge: ParamBridge, field: KickField, shape: KickShape, start: Point) {
  const spec = bridge.spec.params.find((p) => p.name === field)!;
  const handle = handlePoint(field, shape);
  const before = shape[field];
  const gesture = bridge.begin([field]);
  let open = true, value = before;
  return {
    move(point: Point, fine = false) {
      if (!open) return;
      const scale = fine ? 0.1 : 1;
      const at = { x: handle.x + (point.x - start.x) * scale, y: handle.y + (point.y - start.y) * scale };
      value = snap(spec, valueAt(field, at, shape));
      if (value !== before || bridge.get(field).gesture !== undefined) gesture.set(field, value);
    },
    commit() { if (!open) return false; open = false; if (value === before) { gesture.cancel(); return false; } return gesture.commit(); },
    cancel() { if (open) gesture.cancel(); open = false; },
  };
}

/** Arrow movement has the same geometry and range limits as dragging, in one undo step. */
export function nudgeKick(bridge: ParamBridge, field: KickField, shape: KickShape, dx: number, dy: number) {
  const at = handlePoint(field, shape);
  const g = createKickGesture(bridge, field, shape, at);
  g.move({ x: at.x + dx, y: at.y + dy });
  return g.commit();
}
