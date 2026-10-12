import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { FaceProps } from "@creation-studio/plugin-ui";
import { Glass, Readout, KeyStrip, Knob, Meter, PresetStrip, useAnalysisFeed, meterNorm, useParam, formatValue, resetParam } from "@creation-studio/plugin-ui/kit";
import { createKickGesture, curvePath, handlePoint, KICK_FIELDS, nudgeKick, pitchAt, PLOT, timeX, type KickField, type KickShape, type Point } from "./model.ts";
import { createGestureScope } from "./gesture-scope.ts";

const LABELS: Record<KickField, string> = { tune: "Tune", pitch_amount: "Sweep", pitch_decay: "Sweep time", hold: "Hold", decay: "Decay" };
const TIMES = [0, 0.01, 0.04, 0.1, 0.3, 0.7, 1.2, 2.1];
const format = (field: KickField, value: number) => formatValue(value, { unit: field === "tune" ? "Hz" : field === "pitch_amount" ? "st" : "s" });

export function KickFace({ bridge: source, host, history }: FaceProps) {
  const scope = useMemo(() => createGestureScope(source), [source]);
  const bridge = scope.bridge;
  useEffect(() => () => scope.cancel(), [scope]);
  const tune = useParam(bridge, "tune"), amount = useParam(bridge, "pitch_amount"), sweep = useParam(bridge, "pitch_decay"), hold = useParam(bridge, "hold"), decay = useParam(bridge, "decay");
  const values = { tune, pitch_amount: amount, pitch_decay: sweep, hold, decay };
  const set = Object.fromEntries(KICK_FIELDS.map((f) => [f, values[f].gesture ?? values[f].base])) as KickShape;
  const applied = Object.fromEntries(KICK_FIELDS.map((f) => [f, values[f].applied ?? set[f]])) as KickShape;
  const moved = KICK_FIELDS.some((f) => set[f] !== applied[f]);
  const [selected, select] = useState<KickField>("pitch_decay");
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ pointer: number; gesture: ReturnType<typeof createKickGesture> } | undefined>(undefined);
  const { level, live } = useAnalysisFeed(bridge);
  useEffect(() => {
    const cancel = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") { drag.current?.gesture.cancel(); drag.current = undefined; } };
    window.addEventListener("keydown", cancel);
    return () => { window.removeEventListener("keydown", cancel); drag.current?.gesture.cancel(); drag.current = undefined; };
  }, [bridge]);
  const point = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * PLOT.width, y: (e.clientY - r.top) / r.height * PLOT.height };
  };
  const start = (e: PointerEvent<SVGGElement>, field: KickField) => {
    if (drag.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault(); e.currentTarget.focus(); select(field);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, gesture: createKickGesture(bridge, field, set, point(e)) };
  };
  const end = (pointer: number, cancel: boolean) => {
    const d = drag.current;
    if (!d || d.pointer !== pointer) return;
    drag.current = undefined;
    if (cancel) d.gesture.cancel(); else void d.gesture.commit();
  };
  const keys = (e: KeyboardEvent<SVGGElement>, field: KickField) => {
    const d = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 } as Record<string, number>)[e.key];
    if (!d) return;
    e.preventDefault();
    const pitch = field === "pitch_amount" || field === "tune", distance = e.shiftKey ? 1 : 6;
    void nudgeKick(bridge, field, set, pitch ? 0 : d * distance, pitch ? -d * distance : 0);
  };
  const summary = (s: KickShape) => `${formatValue(pitchAt(s, 0), { unit: "Hz" })} to ${format("tune", s.tune)}, ${format("pitch_decay", s.pitch_decay)}`;
  return (
    <div className="pf pf-kick" data-face="kick" data-host={host}>
      <div className="pf-face-head">
        <span className="pf-wordmark">Kick</span><PresetStrip bridge={bridge} {...(history ?? {})} />
      </div>
      <div className="pf-kick-display">
      <Glass tint="#4E4A5E" label="Kick pitch sweep and amp curve" yScale={["5.76 kHz", "Pitch", "30 Hz"]}>
        <div className="pf-kick-glass">
          <div className="pf-kick-key"><span>Amp</span><span>Pitch sweep</span></div>
          <div className="pf-kick-readout"><span className="pf-legend">{LABELS[selected]}</span><Readout set={format(selected, set[selected])} applied={set[selected] !== applied[selected] ? format(selected, applied[selected]) : undefined} large /><Readout set={summary(set)} applied={moved ? summary(applied) : undefined} /></div>
          <svg ref={svg} viewBox={`0 0 ${PLOT.width} ${PLOT.height}`} preserveAspectRatio="none" className="pf-kick-svg" role="group" aria-label="Envelope preview: drag the five handles; arrows adjust, Shift is fine, Escape cancels"
            onPointerMove={(e) => { const d = drag.current; if (d?.pointer === e.pointerId) d.gesture.move(point(e), e.shiftKey); }}
            onPointerUp={(e) => end(e.pointerId, false)} onPointerCancel={(e) => end(e.pointerId, true)} onLostPointerCapture={(e) => end(e.pointerId, true)}>
            {TIMES.map((t) => <line key={t} className="pf-kick-grid" x1={timeX(t)} x2={timeX(t)} y1={PLOT.top} y2={PLOT.bottom} />)}
            {[0, 0.25, 0.5, 0.75, 1].map((n) => <line key={n} className="pf-kick-grid" x1={PLOT.left} x2={PLOT.right} y1={PLOT.bottom - n * (PLOT.bottom - PLOT.top)} y2={PLOT.bottom - n * (PLOT.bottom - PLOT.top)} />)}
            <path className="pf-kick-fill" d={`${curvePath(set, "amp")} L${PLOT.right},${PLOT.bottom} L${PLOT.left},${PLOT.bottom} Z`} />
            <path data-curve="amp" className="pf-kick-curve" d={curvePath(set, "amp")} />
            <path data-curve="pitch" className="pf-kick-curve is-pitch" d={curvePath(set, "pitch")} />
            {moved && <><path className="pf-kick-curve is-applied" d={curvePath(applied, "amp")} /><path className="pf-kick-curve is-pitch is-applied" d={curvePath(applied, "pitch")} /></>}
            {KICK_FIELDS.map((f) => {
              const at = handlePoint(f, set), spec = bridge.spec.params.find((p) => p.name === f)!;
              return <g key={f} className={`pf-kick-handle${selected === f ? " is-selected" : ""}`} data-handle={f} tabIndex={0} role="slider" aria-label={LABELS[f]} aria-valuemin={spec.min} aria-valuemax={spec.max} aria-valuenow={set[f]} aria-valuetext={format(f, set[f])}
                onFocus={() => select(f)} onPointerDown={(e) => start(e, f)} onKeyDown={(e) => keys(e, f)} onDoubleClick={() => { void resetParam(bridge, f); }}>
                <circle className="pf-kick-hit" cx={at.x} cy={at.y} r={16} /><circle className="pf-kick-dot" cx={at.x} cy={at.y} r={6.5} />
              </g>;
            })}
          </svg>
          <div className="pf-kick-meter"><Meter label="Output" level={meterNorm(level?.db ?? -Infinity)} peak={level ? meterNorm(level.peak) : undefined} valueText={live && level ? `${level.db.toFixed(1)} dB` : "No signal"} /></div>
        </div>
      </Glass>
      <div className="pf-kick-time" aria-label="Square-root time axis">{TIMES.map((t) => <span key={t} style={{ left: `${timeX(t) / PLOT.width * 100}%` }}>{t < 1 ? `${t * 1000} ms` : `${t} s`}</span>)}</div>
      </div>
      <div className="pf-deck pf-kick-deck">
        <section className="pf-plate" aria-label="Pitch"><Knob bridge={bridge} param="tune" label="Tune" size="L" item={{ note: "show" }} /><Knob bridge={bridge} param="pitch_amount" label="Sweep" /><Knob bridge={bridge} param="pitch_decay" label="Sweep time" item={{ taper: "log" }} /></section>
        <section className="pf-plate" aria-label="Amp"><Knob bridge={bridge} param="hold" label="Hold" /><Knob bridge={bridge} param="decay" label="Decay" size="L" /></section>
        <section className="pf-plate" aria-label="Click"><Knob bridge={bridge} param="click" label="Click" item={{ percent: true }} /><Knob bridge={bridge} param="click_tone" label="Click tone" /></section>
        <section className="pf-plate" aria-label="Drive"><Knob bridge={bridge} param="drive" label="Drive" item={{ unit: "×" }} /><Knob bridge={bridge} param="clip" label="Clip" item={{ percent: true }} /></section>
        <section className="pf-plate pf-kick-output" aria-label="Output"><Knob bridge={bridge} param="accent_gain" label="Accent" /><Knob bridge={bridge} param="level" label="Level" size="L" /></section>
      </div>
      <KeyStrip bridge={bridge} />
    </div>
  );
}
