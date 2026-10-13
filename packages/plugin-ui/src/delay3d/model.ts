// DOM-free polar geometry and the shared 0–10 musical time contract.
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const BEATS = [0, 1, 1.5, 0.5, 0.75, 0.25, 0.375, 1 / 3, 2 / 3, 2, 1 / 6];
export const LISTENER = { width: 202, height: 202, x: 101, y: 101, near: 56, far: 85, handle: 12 };
export function position(az: number, distance: number) {
  const a = az * Math.PI / 180, radius = LISTENER.near + (LISTENER.far - LISTENER.near) * clamp(distance, 0, 1);
  return { x: LISTENER.x + Math.sin(a) * radius, y: LISTENER.y - Math.cos(a) * radius };
}
export function polar(x: number, y: number) {
  const dx = x - LISTENER.x, dy = LISTENER.y - y;
  return { az: Math.atan2(dx, dy) * 180 / Math.PI, dist: clamp((Math.hypot(dx, dy) - LISTENER.near) / (LISTENER.far - LISTENER.near), 0, 1) };
}
export function tapBeats(params: Record<string, number>, n: number) {
  const bpm = params.bpm ?? 145;
  const seconds = params.sync ? BEATS[Math.round(params.sync)]! * 60 / bpm : (params.time_ms ?? 375) / 1000;
  return clamp(seconds * (params[`tap${n}_mult`] ?? n), 0.001, 8) * bpm / 60;
}
