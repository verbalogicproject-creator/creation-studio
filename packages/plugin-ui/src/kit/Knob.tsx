import { MOD_CHIP_MIME, useModulation } from "./modulation.ts";
import { parameterAttributes } from "./sag.ts";
import { useEffect, useRef, useState } from "react";
import type { ParamBridge } from "../bridge.ts";
import type { Item } from "../layouts/types.ts";
import { angleOf, arcPath, polar } from "./geometry.ts";
import { commitTyped, resetParam, startDrag, stepParam, type Drag } from "./gestures.ts";
import { ParamMenu } from "./ParamMenu.tsx";
import { Port } from "./Port.tsx";
import { useViewKeydown } from "./realm.ts";
import { isModulated, specOfParam, stateProps, useParam, type ForcedState } from "./state.ts";
import { clamp, formatValue, parseValue, rangeOf, toNorm, type ValueFormat } from "./values.ts";

export type KnobProps = {
  bridge: ParamBridge;
  param: string;
  /** The legend; defaults to the parameter's label or name. */
  label?: string;
  /** L is 52 to 56 px, S is 36 to 44 px. */
  size?: "L" | "S";
  /** The layout item's overrides (taper, percent, unit, note). */
  item?: Pick<Item, "taper" | "percent" | "unit" | "note">;
  /** Forced look, for tests and the mockups only. */
  state?: ForcedState;
  disabled?: boolean;
};

const PX = { L: 54, S: 40 } as const;

/**
 * A knob: 270 degrees of travel with engraved ticks, an amber arc for the set value (from the centre when the range
 * crosses zero), a patina arc for the cable's range and a patina dot for the live value, a port in its legend, and a
 * number entry under it. Drag (Shift for fine), double-click to reset, wheel and arrow keys; Escape cancels a drag.
 */
export function Knob({ bridge, param, label, size = "S", item, state, disabled }: KnobProps) {
  const modulation = useModulation();
  const routes = modulation?.routes(param).filter((r) => !r.bypass) ?? [];
  const newest = modulation?.routes(param).at(-1);
  const [modProblem, setModProblem] = useState<string>();
  const addRoute = async (source: number) => { if (!await modulation?.add(source, param)) setModProblem("All routes are in use. Remove a route in Matrix first."); else setModProblem(undefined); };
  const [ghost, setGhost] = useState<number>();
  useEffect(() => { if (modulation?.selected === undefined) setGhost(undefined); }, [modulation?.selected]);
  const spec = specOfParam(bridge, param);
  const v = useParam(bridge, param);
  const r = rangeOf(spec, item?.taper);
  const fmt: ValueFormat = { ...(item?.unit ?? spec.unit ? { unit: item?.unit ?? spec.unit } : {}), ...(item?.percent ? { percent: true } : {}), ...(item?.note ? { note: item.note } : {}) };
  const legend = label ?? spec.label ?? param;
  const off = !!disabled || !spec.caps.editable;
  const set = v.gesture ?? v.base;
  const modulated = isModulated(v) || routes.length > 0;
  const text = formatValue(set, fmt);
  const px = PX[size], c = px / 2, rad = c - 5;
  const n = toNorm(r, set);
  const bipolar = r.min < 0 && r.max > 0;
  const zero = bipolar ? toNorm(r, 0) : 0;
  const range = v.modulation?.range;
  const ticks = Array.from({ length: 11 }, (_, i) => polar(c, c, rad + 3, angleOf(i / 10)));
  const ticksIn = Array.from({ length: 11 }, (_, i) => polar(c, c, rad + 1, angleOf(i / 10)));
  const [cx, cy] = polar(c, c, rad - 6, angleOf(n));
  const [ix, iy] = polar(c, c, rad - 1, angleOf(n));
  const live = v.applied === undefined ? undefined : toNorm(r, v.applied);
  const sp = stateProps(`pf-knob is-${size}`, state, off, modulated);

  const dragRef = useRef<Drag | undefined>(undefined);
  const lastY = useRef(0);
  const dialRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [bad, setBad] = useState(false);

  useEffect(() => () => { dragRef.current?.cancel(); }, [bridge, param]);

  // Escape cancels an open drag from anywhere.
  useViewKeydown(dialRef, (e) => { if (e.key === "Escape" && dragRef.current?.open) { dragRef.current.cancel(); dragRef.current = undefined; } });
  // A wheel notch is one step; it needs a listener that may stop the page from scrolling.
  useEffect(() => {
    const el = dialRef.current;
    if (!el || off) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); void stepParam(bridge, param, r, e.deltaY < 0 ? 1 : -1, e.shiftKey); };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bridge, param, off, r.min, r.max, r.curve, r.step]);

  const commitText = async (raw: string): Promise<boolean> => {
    const parsed = parseValue(raw, fmt);
    if (parsed === undefined) { setBad(true); return false; }
    setBad(false);
    setEditing(undefined);
    await commitTyped(bridge, param, r, clamp(parsed, r.min, r.max));
    return true;
  };

  return (
    <ParamMenu bridge={bridge} param={param}><div {...sp} data-param={param} data-cable-count={v.modulation?.cables ?? 0} data-mod-route-count={routes.length}>
      <span className="pf-legend">{legend}<Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} />{(v.modulation?.cables ?? 0) > 0 && <span className="pf-cable-count" title={`${v.modulation!.cables} cables`} aria-label={`${v.modulation!.cables} cables`}>{v.modulation!.cables}</span>}</span>
      <div
        {...parameterAttributes(bridge.address, param)}
        ref={dialRef}
        className="pf-dial"
        role="slider"
        tabIndex={0}
        aria-label={legend}
        aria-valuemin={r.min}
        aria-valuemax={r.max}
        aria-valuenow={set}
        aria-valuetext={text}
        aria-orientation="vertical"
        aria-disabled={off ? true : undefined}
        style={{ width: px, height: px }}
        onDragOver={off || !modulation?.accepts(param) ? undefined : (e) => { if (!e.dataTransfer.types.includes(MOD_CHIP_MIME) || modulation.selected === undefined) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setGhost(modulation.selected); }}
        onFocus={() => { if (modulation?.accepts(param)) setGhost(modulation.selected); }}
        onBlur={() => setGhost(undefined)}
        onDragLeave={() => setGhost(undefined)}
        onDrop={off || !modulation?.accepts(param) ? undefined : (e) => {
          e.preventDefault(); setGhost(undefined);
          try { const data = JSON.parse(e.dataTransfer.getData(MOD_CHIP_MIME)); if (data.address === bridge.address) void addRoute(data.source); } catch { /* unrelated drag */ }
          modulation.select(undefined);
        }}
        onPointerDown={off ? undefined : (e) => { if (e.button !== 0) return; if (e.altKey && newest) {
          if (e.shiftKey) { void bridge.set(newest.bipolarParam, newest.bipolar ? 0 : 1); return; }
          dragRef.current = startDrag(bridge, newest.depthParam, rangeOf(specOfParam(bridge, newest.depthParam)));
        } else dragRef.current = startDrag(bridge, param, r); lastY.current = e.clientY; e.currentTarget.setPointerCapture?.(e.pointerId); }}
        onPointerMove={off ? undefined : (e) => { const d = dragRef.current; if (!d?.open) return; d.move(lastY.current - e.clientY, e.shiftKey); lastY.current = e.clientY; }}
        onPointerUp={off ? undefined : () => { const d = dragRef.current; dragRef.current = undefined; void d?.end(); }}
        onLostPointerCapture={() => { const d = dragRef.current; dragRef.current = undefined; void d?.end(); }}
        onPointerCancel={off ? undefined : () => { dragRef.current?.cancel(); dragRef.current = undefined; }}
        onDoubleClick={off ? undefined : () => { void resetParam(bridge, param); }}
        onKeyDown={off ? undefined : (e) => {
          const up = e.key === "ArrowUp" || e.key === "ArrowRight", down = e.key === "ArrowDown" || e.key === "ArrowLeft";
          if (e.key === "Escape") { modulation?.select(undefined); setGhost(undefined); }
          if (e.key === "Enter" && modulation?.selected !== undefined && modulation.accepts(param)) {
            e.preventDefault(); void addRoute(modulation.selected); modulation.select(undefined);
          } else if (up || down) {
            e.preventDefault();
            if (e.altKey && newest) {
              if (e.shiftKey) void bridge.set(newest.bipolarParam, newest.bipolar ? 0 : 1);
              else void stepParam(bridge, newest.depthParam, rangeOf(specOfParam(bridge, newest.depthParam)), up ? 1 : -1);
            } else void stepParam(bridge, param, r, up ? 1 : -1, e.shiftKey);
          }
        }}
      >
        <svg viewBox={`0 0 ${px} ${px}`} width={px} height={px} aria-hidden="true">
          {ticks.map((t, i) => <line key={i} className="pf-tick" x1={ticksIn[i]![0]} y1={ticksIn[i]![1]} x2={t[0]} y2={t[1]} />)}
          <path className="pf-track" d={arcPath(c, c, rad, 0, 1)} />
          {range && <path className="pf-mod-arc" d={arcPath(c, c, rad + 3, toNorm(r, range[0]), toNorm(r, range[1]))} />}
          {v.automation?.armed && <path className="pf-record-arc" d={arcPath(c, c, rad + 3, 0.85, 1)} />}
          <path className="pf-value-arc" d={arcPath(c, c, rad, bipolar ? zero : 0, n)} />
          {v.automation?.playing && live !== undefined && <path className="pf-mod-arc" d={arcPath(c, c, rad, 0, live)} />}
          <circle className="pf-cap" cx={c} cy={c} r={rad - 4} />
          {Array.from(new Set(routes.map((route) => route.source.id))).sort((a, b) => routes.filter((r) => r.source.id === a).reduce((n, r) => n + Math.abs(r.depth), 0) - routes.filter((r) => r.source.id === b).reduce((n, r) => n + Math.abs(r.depth), 0)).map((source, index) => {
            const group = routes.filter((route) => route.source.id === source), info = group[0]!.source;
            let lo = 0, hi = 0;
            for (const route of group) {
              lo += route.range[0]; hi += route.range[1];
            }
            return <path key={source} className="pf-source-ring" data-mod-source={source} stroke={info.color} fill="none" strokeWidth="1.5"
              d={arcPath(c, c, rad + 2 - index * Math.min(1.5, 12 / routes.length), Math.max(0, n + lo), Math.min(1, n + hi))} />;
          })}
          {ghost !== undefined && modulation?.selected !== undefined && <path className="pf-ghost-ring" fill="none" strokeWidth="2" strokeDasharray="2 2"
            stroke={modulation.sources.find((s) => s.id === ghost)?.color} d={arcPath(c, c, rad + 4, Math.max(0, n - (modulation.sources.find((s) => s.id === ghost)?.signed ? .5 : 0)), Math.min(1, n + .5))} />}
          <line className="pf-index" x1={cx} y1={cy} x2={ix} y2={iy} />
          {live !== undefined && <circle className="pf-live-dot" cx={polar(c, c, rad + 3, angleOf(live))[0]} cy={polar(c, c, rad + 3, angleOf(live))[1]} r={2} />}
        </svg>
      </div>
      <input {...parameterAttributes(bridge.address, param)}
        className="pf-entry"
        type="text"
        inputMode="text"
        aria-label={`${legend} value`}
        aria-invalid={bad ? true : undefined}
        aria-disabled={off ? true : undefined}
        readOnly={off}
        value={editing ?? text}
        onFocus={(e) => { if (!off) { setEditing(text); e.currentTarget.select(); } }}
        onChange={(e) => setEditing(e.target.value)}
        onBlur={() => { setEditing(undefined); setBad(false); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); const input = e.currentTarget; void commitText(editing ?? text).then((ok) => { if (ok) input.blur(); }); }
          else if (e.key === "Escape") { e.preventDefault(); setEditing(undefined); setBad(false); e.currentTarget.blur(); }
        }}
      />
      {modProblem && <span role="alert">{modProblem}</span>}
      <span className="pf-live" aria-live="off">{v.applied !== undefined ? formatValue(v.applied, fmt) : ""}</span>
    </div></ParamMenu>
  );
}
