import { memo, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { type Shape, type ShapePoint } from "@creation-studio/synth";
import { clipEnvelope, editPoints, hitClip, localBeat, strokePoints, valueAtY, visiblePoints, type ClipClock, type ClipHit } from "../autoclip.ts";
import { modMini } from "../playlist.ts";
import { ContextSheet, type CtxItem } from "../controls/ContextSheet.tsx";
import type { Sample } from "../shapes.ts";
import type { Command } from "@creation-studio/synth";

const CURVES: { label: string; curve: ShapePoint["curve"]; tension?: number }[] = [
  { label: "Smooth", curve: "linear", tension: 0.5 },
  { label: "Linear", curve: "linear" },
  { label: "Exponential", curve: "exponential" },
  { label: "Logarithmic", curve: "logarithmic" },
  { label: "Hold", curve: "hold" },
  { label: "Gain", curve: "gain" },
  { label: "Equal power", curve: "equal-power" },
];

type Props = {
  viewport?: { left: number; right: number };
  shape: Shape; clock: ClipClock; height: number; tool: "paint" | "select" | "erase";
  grid: number; steps: boolean; enabled: boolean; block: string;
  select: () => void; open: () => void; menu: () => void; toggleSteps: () => void;
  commit: (label: string, commands: Command[]) => void;
};
/** The body edits automation; the title and right-edge grip still arrange the clip. Drafts never enter undo. */
export const AutoClip = memo(function AutoClip(o: Props) {
  const layer = o.shape.layers.find((l) => !l.muted) ?? o.shape.layers[0];
  const [draft, setDraft] = useState<ShapePoint[]>();
  const [menu, setMenu] = useState<ClipHit>();
  const drag = useRef<{ id: number; shape: Shape; points: ShapePoint[]; hit?: ClipHit; x: number; y: number; samples: Sample[]; moved: boolean; draft?: ShapePoint[] } | undefined>(undefined);
  useEffect(() => { drag.current = undefined; setDraft(undefined); }, [o.shape, o.tool, o.enabled]);
  if (!layer) return null;
  const points = draft ?? layer.points;
  const h = o.height, width = o.clock.length * o.clock.ppb;
  const point = (e: RPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(h, e.clientY - rect.top));
    return { x, y, beat: localBeat(x, o.clock), value: valueAtY(y, h) };
  };
  const save = (next: ShapePoint[], label: string) => o.commit(label, clipEnvelope(o.shape, layer.id, next));
  const change = (edit: Parameters<typeof editPoints>[1]) => save(editPoints(layer.points, edit, o.clock.patternLength, o.grid), "Edit automation point");
  const items: CtxItem[] = menu ? [
    ...(menu.kind === "point" ? [{ id: "delete", label: "Delete point", disabled: points.length <= 1, onSelect: () => change({ kind: "delete", index: menu.index }) }] : []),
    ...CURVES.map((c): CtxItem => ({ id: c.label, label: c.label, onSelect: () => change({ kind: "curve", index: menu.index, curve: c.curve, tension: c.tension }) })),
    { id: "reset-bend", label: "Reset bend", onSelect: () => change({ kind: "tension", index: menu.index, tension: 0 }) },
    { id: "steps", label: "Step mode", pressed: o.steps, onSelect: o.toggleSteps },
    { id: "clip", label: "Clip actions", onSelect: o.menu },
    { id: "open", label: "Open Shape window", onSelect: o.open },
  ] : [];
  const preview = draft ? { ...o.shape, layers: o.shape.layers.map((l) => l.id === layer.id ? { ...l, points } : l) } : o.shape;
  const window = o.viewport ?? { left: 0, right: width }, visibleWidth = window.right - window.left;
  const previewClock = { ...o.clock, offset: o.clock.offset + window.left / o.clock.ppb, length: visibleWidth / o.clock.ppb };
  const curve = modMini(preview, Math.min(1024, Math.max(32, Math.ceil(visibleWidth / 2))), previewClock);
  const cancel = () => { drag.current = undefined; setDraft(undefined); };
  return <>
    <svg data-ctl={`playlist.block.${o.block}.automation`} data-param-port="automation" aria-label="Automation: P draws, E edits points; right-click for curves" role="application"
      style={{ position: "absolute", left: 0, top: 14, width, height: h, pointerEvents: o.enabled && o.tool !== "erase" ? "auto" : "none", touchAction: "none", cursor: o.tool === "paint" ? "crosshair" : "default" }}
      viewBox={`0 0 ${width} ${h}`} preserveAspectRatio="none"
      onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); cancel(); o.open(); }}
      onContextMenu={(e) => {
        e.preventDefault(); e.stopPropagation(); cancel(); o.select();
        const r = e.currentTarget.getBoundingClientRect();
        const hit = hitClip(points, e.clientX - r.left, e.clientY - r.top, h, o.clock);
        if (o.tool === "select" && hit) setMenu(hit); else o.menu();
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
        const p = point(e);
        if (width >= 44 && p.x >= width - 8) return; // The existing resize grip belongs to the playlist gesture machine.
        e.stopPropagation(); e.preventDefault(); o.select();
        if (drag.current) { cancel(); return; }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { id: e.pointerId, shape: o.shape, points: layer.points, hit: hitClip(layer.points, p.x, p.y, h, o.clock), x: p.x, y: p.y, samples: [{ beat: p.x / o.clock.ppb + o.clock.offset, value: p.value }], moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        e.stopPropagation();
        const p = point(e); d.moved ||= Math.hypot(p.x - d.x, p.y - d.y) > 3;
        let next: ShapePoint[];
        if (o.tool === "paint") {
          d.samples.push({ beat: p.x / o.clock.ppb + o.clock.offset, value: p.value });
          next = strokePoints(d.points, d.samples, o.clock.patternLength, o.steps ? o.grid : undefined);
        } else if (d.hit?.kind === "point") {
          // Keep the instance's cycle while crossing a seam; neighbour clamps stop point order swapping.
          const beat = p.x / o.clock.ppb + o.clock.offset - d.hit.cycle * o.clock.patternLength;
          next = editPoints(d.points, { kind: "move", index: d.hit.index, beat, value: p.value }, o.clock.patternLength, e.altKey ? 0 : o.grid);
        } else if (d.hit?.kind === "segment") {
          const a = d.points[d.hit.index]!, b = d.points[d.hit.index + 1]!;
          const direction = b.value >= a.value ? 1 : -1;
          next = editPoints(d.points, { kind: "tension", index: d.hit.index, tension: a.tension + direction * (d.y - p.y) / h * 2 }, o.clock.patternLength, o.grid);
        } else return;
        d.draft = next; setDraft(next);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        e.stopPropagation();
        const p = point(e);
        d.moved ||= Math.hypot(p.x - d.x, p.y - d.y) > 3;
        let next = d.moved ? d.draft : undefined;
        if (o.tool === "paint") {
          d.samples.push({ beat: p.x / o.clock.ppb + o.clock.offset, value: p.value });
          next = strokePoints(d.points, d.samples, o.clock.patternLength, o.steps ? o.grid : undefined);
        } else if (d.moved && d.hit?.kind === "point") {
          next = editPoints(d.points, { kind: "move", index: d.hit.index, beat: p.x / o.clock.ppb + o.clock.offset - d.hit.cycle * o.clock.patternLength, value: p.value }, o.clock.patternLength, e.altKey ? 0 : o.grid);
        } else if (d.moved && d.hit?.kind === "segment") {
          const a = d.points[d.hit.index]!, b = d.points[d.hit.index + 1]!;
          next = editPoints(d.points, { kind: "tension", index: d.hit.index, tension: a.tension + (b.value >= a.value ? 1 : -1) * (d.y - p.y) / h * 2 }, o.clock.patternLength, o.grid);
        } else if (!d.hit && !d.moved) next = editPoints(d.points, { kind: "add", beat: p.beat, value: p.value }, o.clock.patternLength, e.altKey ? 0 : o.grid);
        // A concurrent edit, undo or Make unique cancels the stale gesture rather than overwriting it.
        if (next && d.shape === o.shape) save(next, o.tool === "paint" ? "Draw automation" : "Edit automation point");
        cancel();
      }}
      onPointerCancel={cancel} onLostPointerCapture={cancel}>
      <polyline points={curve.map((v, i) => `${window.left + i / Math.max(1, curve.length - 1) * visibleWidth},${(1 - v) * h}`).join(" ")} fill="none" stroke="var(--blk, var(--cs-amber))" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      {o.tool === "select" && visiblePoints(points, o.clock, window).map((p) => <circle key={`${p.cycle}/${p.index}`} cx={p.x} cy={(1 - p.value) * h} r={3} fill="var(--cs-text)" stroke="var(--blk, var(--cs-amber))" />)}
    </svg>
    <ContextSheet open={!!menu} onClose={() => setMenu(undefined)} ctl="playlist.automation.point" title="Automation segment" items={items} />
  </>;
});
