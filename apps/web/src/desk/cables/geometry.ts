import type { ConnectionSource } from "@creation-studio/synth";
export type Point = { x: number; y: number };
export type Anchor = Point & { window: string };
export type Box = { id: string; x: number; y: number; w: number; h: number };
export type CableMode = "full" | "dim" | "focused" | "off";
export const COLOURS: Record<ConnectionSource["kind"], string> = { macro: "#d7af65", control: "#d7af65", modulator: "#84b9aa", note: "#a8a4e0", shape: "#de939f", song: "#97b9dc", meter: "#aabc78" };
export const portShape = (kind: ConnectionSource["kind"]): "round" | "hex" | "square" => kind === "note" ? "square" : kind === "meter" ? "round" : "hex";
export function cableOpacity(mode: CableMode, ends: readonly (string | undefined)[], focus?: string, hover = false): number {
  if (mode === "off") return 0;
  if (hover || mode === "full" || (mode === "focused" && focus !== undefined && ends.includes(focus))) return 1;
  return 0.45;
}
export function cablePath(a: Point, b: Point): string {
  const sag = Math.min(100, Math.max(20, Math.hypot(b.x - a.x, b.y - a.y) * 0.18));
  return `M ${a.x} ${a.y} C ${a.x} ${a.y + sag}, ${b.x} ${b.y + sag}, ${b.x} ${b.y}`;
}
/** A missing end becomes a short tail directed into the bench, with the missing end's name. */
export function cableGeometry(source: Anchor | undefined, target: Anchor | undefined, width: number, height: number) {
  if (!source && !target) return undefined;
  const visible = source ?? target!;
  const tail = { x: Math.max(12, Math.min(width - 12, visible.x + (visible.x > width / 2 ? -52 : 52))), y: Math.max(12, Math.min(height - 12, visible.y + (visible.y > height / 2 ? -24 : 24))) };
  const a = source ?? tail, b = target ?? tail;
  return { a, b, path: cablePath(a, b), stub: !source || !target, labelAt: !source ? a : b, ends: [source?.window, target?.window] };
}
