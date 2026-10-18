import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ParamBridge } from "../bridge.ts";
import { DRAG_PX, FINE, startDrag, stepValue, type Drag } from "./gestures.ts";
import { ParamMenu } from "./ParamMenu.tsx";
import { Port } from "./Port.tsx";
import { useViewKeydown } from "./realm.ts";
import { parameterAttributes } from "./sag.ts";
import { isModulated, specOfParam, stateProps, useParam, type ForcedState } from "./state.ts";
import { clamp, formatValue, fromNorm, parseValue, rangeOf, snap, toNorm, type Range } from "./values.ts";

/** Level faders can reserve the last quarter for headroom without changing the parameter's range or values. */
function sliderScale(range: Range, initial: number, defaultPosition?: number) {
  const base = toNorm(range, initial), pivot = defaultPosition === undefined ? base : clamp(defaultPosition, .01, .99);
  const bend = base > 0 && base < 1;
  return {
    norm(value: number) {
      const n = toNorm(range, value);
      return !bend ? n : n <= base ? n / base * pivot : pivot + (n - base) / (1 - base) * (1 - pivot);
    },
    value(position: number) {
      const n = clamp(position, 0, 1);
      return fromNorm(range, !bend ? n : n <= pivot ? n / pivot * base : base + (n - pivot) / (1 - pivot) * (1 - base));
    },
  };
}

/** Shared controller for the slider's pointer, wheel, keyboard and exact-value gestures. */
export function compactSliderGesture(bridge: ParamBridge, param: string, defaultPosition?: number) {
  const spec = specOfParam(bridge, param), range = rangeOf(spec);
  const scale = sliderScale(range, spec.default, defaultPosition);
  const current = () => { const v = bridge.get(param); return v.gesture ?? (v.automation?.playing ? v.applied : undefined) ?? v.base; };
  const set = async (value: number) => {
    const next = snap(range, value);
    if (next === current()) return false;
    const gesture = bridge.begin([param]); gesture.set(param, next);
    return (await gesture.commit()) === true;
  };
  return {
    set,
    drag(width: number): Drag {
      let position = scale.norm(current());
      const drag = startDrag(bridge, param, range);
      return {
        get open() { return drag.open; },
        move(dx, fine) {
          if (!drag.open || dx === 0) return;
          position = clamp(position + dx / Math.max(1, width) * (fine ? FINE : 1), 0, 1);
          drag.move((toNorm(range, scale.value(position)) - toNorm(range, current())) * DRAG_PX);
        },
        end: () => drag.end(), cancel: () => drag.cancel(),
      };
    },
    reset: () => set(spec.default),
    step: (direction: 1 | -1, fine = false) => set(stepValue(range, current(), direction, fine)),
    key(key: string, fine = false): Promise<boolean> | undefined {
      if (["ArrowRight", "ArrowUp"].includes(key)) return set(stepValue(range, current(), 1, fine));
      if (["ArrowLeft", "ArrowDown"].includes(key)) return set(stepValue(range, current(), -1, fine));
      if (key === "Home") return set(range.min);
      if (key === "End") return set(range.max);
      if (key === "PageUp" || key === "PageDown") return set(scale.value(scale.norm(current()) + (key === "PageUp" ? .1 : -.1)));
      return undefined;
    },
  };
}

export type CompactSliderProps = { bridge: ParamBridge; param: string; label?: string; width?: number; defaultPosition?: number; disabled?: boolean; state?: ForcedState };

/** A 14 px horizontal hit area; the number appears on hover/drag. Exact values share the parameter menu (R9). */
export function CompactSlider({ bridge, param, label, width, defaultPosition, disabled, state }: CompactSliderProps) {
  const spec = specOfParam(bridge, param), value = useParam(bridge, param), range = rangeOf(spec);
  const legend = label ?? spec.label ?? param, off = !!disabled || state === "disabled" || !spec.caps.editable;
  const scale = sliderScale(range, spec.default, defaultPosition);
  const norm = scale.norm(value.gesture ?? value.base), text = formatValue(value.gesture ?? value.base, { unit: spec.unit });
  const control = useMemo(() => compactSliderGesture(bridge, param, defaultPosition), [bridge, param, defaultPosition]);
  const ref = useRef<HTMLDivElement>(null), entry = useRef<HTMLInputElement>(null), drag = useRef<Drag | undefined>(undefined), last = useRef(0);
  const [hovered, setHovered] = useState(false), [focused, setFocused] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number; width: number }>();
  const place = () => { const rect = ref.current?.getBoundingClientRect(); if (rect) setAt({ left: rect.left, top: rect.top - 4, width: rect.width }); };
  const [active, setActive] = useState(false), [editing, setEditing] = useState<string>(), [bad, setBad] = useState(false);
  const menuBridge = useMemo<ParamBridge>(() => ({ ...bridge, menu: {
    items: (p) => [{ id: "compact-value", label: "Type a value", disabled: off }, ...(bridge.menu?.items(p) ?? [])],
    run: async (p, id) => { if (id !== "compact-value") return bridge.menu?.run(p, id) ?? false; if (off) return false; place(); setEditing(formatValue(bridge.get(param).base, { unit: spec.unit })); setBad(false); return true; },
  } }), [bridge, param, off, spec.unit]);
  useEffect(() => { if (editing !== undefined) { entry.current?.focus(); entry.current?.select(); } }, [editing !== undefined]);
  useEffect(() => () => drag.current?.cancel(), [control]);
  const cancel = () => { drag.current?.cancel(); drag.current = undefined; setActive(false); };
  useViewKeydown(ref, (e) => { if (e.key === "Escape" && drag.current) { e.preventDefault(); cancel(); } });
  useEffect(() => {
    const el = ref.current;
    if (!el || off) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); if (e.deltaY && !drag.current) void control.step(e.deltaY < 0 ? 1 : -1, e.shiftKey); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [control, off]);
  useEffect(() => {
    const el = ref.current, view = el?.ownerDocument.defaultView;
    if (!el || !view || !(hovered || focused || active || editing !== undefined)) return;
    view.addEventListener("resize", place); el.ownerDocument.addEventListener("scroll", place, true);
    return () => { view.removeEventListener("resize", place); el.ownerDocument.removeEventListener("scroll", place, true); };
  }, [hovered, focused, active, editing !== undefined]);
  const readout = <>{text}{value.applied !== undefined && <span className="pf-compact-live">, applied {formatValue(value.applied, { unit: spec.unit })}</span>}</>;
  const finish = () => { const d = drag.current; drag.current = undefined; setActive(false); void d?.end(); };
  return <ParamMenu bridge={menuBridge} param={param}><div {...stateProps("pf-compact-slider", active ? "active" : state, off, isModulated(value))} data-param={param}
    style={width === undefined ? undefined : { width: clamp(width, 38, 120) }}>
    <div ref={ref} {...parameterAttributes(bridge.address, param)} className="pf-compact-hit" role="slider" tabIndex={off ? -1 : 0}
      aria-label={legend} aria-orientation="horizontal" aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={value.gesture ?? value.base} aria-valuetext={text} aria-disabled={off || undefined}
      onPointerEnter={() => { place(); setHovered(true); }} onPointerLeave={() => setHovered(false)}
      onFocus={() => { place(); setFocused(true); }} onBlur={() => setFocused(false)}
      onPointerDown={off ? undefined : (e) => { if (e.button !== 0 || drag.current) return; e.preventDefault(); e.currentTarget.focus(); drag.current = control.drag(e.currentTarget.getBoundingClientRect().width); last.current = e.clientX; setActive(true); e.currentTarget.setPointerCapture?.(e.pointerId); }}
      onPointerMove={off ? undefined : (e) => { if (!drag.current) return; drag.current.move(e.clientX - last.current, e.shiftKey); last.current = e.clientX; }}
      onPointerUp={finish} onLostPointerCapture={finish} onPointerCancel={cancel}
      onDoubleClick={off ? undefined : () => { cancel(); void control.reset(); }}
      onKeyDown={off ? undefined : (e) => { if (drag.current) return; if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); void control.key(e.key, e.shiftKey); } }}>
      <span className="pf-compact-track" aria-hidden="true" />
      <span className="pf-compact-fill" style={{ width: `${norm * 100}%` }} aria-hidden="true" />
      {value.applied !== undefined && <span className="pf-compact-applied" style={{ width: `${scale.norm(value.applied) * 100}%` }} aria-hidden="true" />}
      <span className="pf-compact-detent" style={{ left: `${scale.norm(spec.default) * 100}%` }} aria-hidden="true" />
      <span className="pf-compact-thumb" style={{ left: `${norm * 100}%` }} aria-hidden="true" />
      <span className="pf-compact-readout" style={{ left: `${norm * 100}%` }} aria-hidden="true">{readout}</span>
    </div>
    <Port address={bridge.address} param={param} cabled={(value.modulation?.cables ?? 0) > 0} />
    {at && ref.current && (editing !== undefined || hovered || focused || active) && createPortal(<div className="pf pf-compact-popup" style={{ left: at.left + norm * at.width, top: at.top }}>
    {editing === undefined ? <span role="tooltip">{readout}</span> : <input ref={entry} className="pf-entry pf-compact-entry" aria-label={`${legend} value`} aria-invalid={bad || undefined} value={editing}
      onChange={(e) => setEditing(e.target.value)} onBlur={() => setEditing(undefined)} onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") { e.preventDefault(); setEditing(undefined); ref.current?.focus(); }
        if (e.key === "Enter") { e.preventDefault(); const parsed = parseValue(editing, { unit: spec.unit }); if (parsed === undefined) { setBad(true); return; } void control.set(parsed); setEditing(undefined); ref.current?.focus(); }
      }} />}</div>, ref.current.ownerDocument.body)}
  </div></ParamMenu>;
}
