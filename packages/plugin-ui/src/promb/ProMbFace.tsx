// The Pro Multiband face (FX wave, `docs/synth/research/fx-four-research-2026-10-12.md` 5.9): the glass shows this module's
// own output spectrum (the T22 feed, as the Pro EQ's) with two draggable crossover handles and the band spans; under it the
// macro row (the OTT view's controls), the shared and output controls, and three band strips, each with its S/B latches, a live
// gain column (the hidden gr_* meters) and the band's knobs. Pro and OTT are views of one `mode` parameter: the controls
// that the other view does not use are dimmed, never removed (every parameter stays reachable and cablable).
// Not drawn, because the module does not have them: linear phase, oversampling, a sidechain listen.
// Drag a handle for the split (Shift for fine), double-click it to reset, arrow keys move it. One gesture = one undo step.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { ParamBridge } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { paintInsertSpectrum, useAnalysisFeed } from "../kit/feed.ts";
import { Glass, Readout } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { Latch } from "../kit/Latch.tsx";
import { Meter } from "../kit/Meter.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { Segments } from "../kit/Segments.tsx";
import { parameterAttributes } from "../kit/sag.ts";
import { formatValue } from "../kit/values.ts";
import { useParameterReveal } from "../kit/reveal.ts";
import { DRIVE_TYPES, PROMB_LAYOUT } from "../layouts/promb.ts";
import type { Item } from "../layouts/types.ts";
import { TINTS } from "../manifest.ts";
import { BANDS, bandSpans, clamp, fmtGr, grFill, GR_ZERO, meterOf, meterReductionDb, xOfHz, XOVER, xoverAt, type XoverParam } from "./model.ts";

const FREQ_MARKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const SR = 48000;
const itemOf = (param: string): Item => PROMB_LAYOUT.plates.flatMap((p) => p.items ?? []).find((i) => i.param === param) ?? { param, label: param };
const fmtHz = (f: number) => formatValue(f, { unit: "Hz" });

/** Set values (a gesture's value while one is open) and what the engine applies now (the meters and any cable). */
function useValues(bridge: ParamBridge) {
  const names = useMemo(() => bridge.spec.params.map((p) => p.name), [bridge]);
  const read = () => {
    const base: Record<string, number> = {}, live: Record<string, number> = {};
    for (const n of names) { const v = bridge.get(n); base[n] = v.gesture ?? v.base; live[n] = v.applied ?? v.gesture ?? v.base; }
    return { base, live, metersAvailable: ["reduction", "gr_low", "gr_mid", "gr_high"].every((m) => bridge.get(m).applied !== undefined) };
  };
  const [state, setState] = useState(read);
  useEffect(() => { setState(read()); return bridge.subscribe(() => setState(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** A band's live gain column: zero line near the top third, a cut fills down from it, a boost fills up. */
function GainColumn({ band, grDb }: { band: string; grDb: number }) {
  const f = grFill(grDb);
  return (
    <div className="pf-pmb-gr" role="meter" aria-label={`${band} band gain change`} aria-valuemin={-24} aria-valuemax={18} aria-valuenow={clamp(-grDb, -24, 18)} aria-valuetext={fmtGr(grDb)}>
      <div className="pf-pmb-gr-track">
        <i className={`pf-pmb-gr-fill${grDb < -0.05 ? " is-boost" : ""}`} style={{ top: `${f.top * 100}%`, height: `${f.height * 100}%` }} />
        <i className="pf-pmb-gr-zero" style={{ top: `${GR_ZERO * 100}%` }} />
      </div>
      <span className="pf-legend">{fmtGr(grDb)}</span>
    </div>
  );
}

export function ProMbFace({ bridge, host, history }: FaceProps) {
  const { base, live, metersAvailable } = useValues(bridge);
  const ott = (base.mode ?? 0) >= 0.5;
  const [size, setSize] = useState({ width: 880, height: 240 });
  const glass = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const open = useRef<{ param: XoverParam; gesture: ReturnType<ParamBridge["begin"]>; pointer: number } | undefined>(undefined);
  const [dragging, setDragging] = useState<XoverParam | undefined>(undefined);
  const [selected, setSelected] = useState<1 | 2 | 3>(1);
  useParameterReveal(bridge.address, (param) => { const m = /^b([1-3])_/.exec(param); if (m) setSelected(Number(m[1]) as 1 | 2 | 3); });

  useEffect(() => {
    const el = glass.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setSize({ width: Math.round(r.width), height: Math.round(r.height) }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => { open.current?.gesture.cancel(); open.current = undefined; }, [bridge]);

  // The backdrop: this module's output spectrum (input dim behind it), from one feed and one frame loop.
  useAnalysisFeed(bridge, (bands, input) => paintInsertSpectrum(canvas.current, bands, input, xOfHz), canvas, true);

  const W = size.width, H = size.height;
  const x1 = base.xover1 ?? XOVER.xover1.def, x2 = base.xover2 ?? XOVER.xover2.def;
  const a1 = live.xover1 ?? x1, a2 = live.xover2 ?? x2;
  const spans = bandSpans(a1, a2);
  const gr = [live.gr_low ?? 0, live.gr_mid ?? 0, live.gr_high ?? 0].map((v) => (metersAvailable ? v : 0));

  const px = (e: { clientX: number }) => { const r = svg.current!.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const nearest = (frac: number): XoverParam | undefined => {
    const d1 = Math.abs(frac - xOfHz(x1)) * W, d2 = Math.abs(frac - xOfHz(x2)) * W;
    const best: XoverParam = d1 <= d2 ? "xover1" : "xover2";
    return Math.min(d1, d2) <= 16 ? best : undefined;
  };
  const last = useRef(0);
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const frac = px(e), param = (e.target as Element).closest?.("[data-xover]")?.getAttribute("data-xover") as XoverParam | null ?? nearest(frac);
    if (!param || open.current) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    open.current = { param, gesture: bridge.begin([param]), pointer: e.pointerId };
    last.current = frac; setDragging(param);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const o = open.current;
    if (!o || o.pointer !== e.pointerId) return;
    const frac = px(e), cur = o.param === "xover1" ? x1 : x2;
    // Shift is fine: a tenth of the pointer's travel.
    const x = e.shiftKey ? xOfHz(cur) + (frac - last.current) * 0.1 : frac;
    last.current = frac;
    o.gesture.set(o.param, xoverAt(o.param, x));
  };
  const finish = (e: PointerEvent<SVGSVGElement>, cancel: boolean) => {
    const o = open.current;
    if (!o || o.pointer !== e.pointerId) return;
    open.current = undefined; setDragging(undefined);
    if (cancel) o.gesture.cancel(); else void o.gesture.commit();
  };
  const nudge = (param: XoverParam, e: KeyboardEvent) => {
    const cur = param === "xover1" ? x1 : x2, step = e.shiftKey ? 1.01 : 1.06;
    const dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (e.key === "Home" || e.key === "Delete" || e.key === "Backspace") { void bridge.set(param, XOVER[param].def); }
    else if (dir) { const next = Math.round(clamp(dir > 0 ? cur * step : cur / step, XOVER[param].min, XOVER[param].max)); void bridge.set(param, dir > 0 ? Math.max(next, Math.min(XOVER[param].max, cur + 1)) : Math.min(next, Math.max(XOVER[param].min, cur - 1))); }
    else return;
    e.preventDefault(); e.stopPropagation();
  };

  const tint = TINTS.squash;
  const inMeter = metersAvailable ? live.input_level ?? 0 : 0, outMeter = metersAvailable ? live.output_level ?? 0 : 0;
  const reduction = metersAvailable ? meterReductionDb(live.reduction ?? 0) : 0;
  const handle = (param: XoverParam, hz: number, applied: number) => {
    const x = clamp(xOfHz(applied) * W, 8, W - 8);
    return <g key={param} data-xover={param} className={`pf-pmb-handle${dragging === param ? " is-dragging" : ""}`} tabIndex={0} role="slider"
      aria-label={param === "xover1" ? "Low split" : "High split"} aria-valuemin={XOVER[param].min} aria-valuemax={XOVER[param].max} aria-valuenow={hz} aria-valuetext={fmtHz(hz)}
      {...parameterAttributes(bridge.address, param)} onKeyDown={(e) => nudge(param, e)}
      onDoubleClick={() => { void bridge.set(param, XOVER[param].def); }}>
      <rect className="pf-pmb-hit" x={x - 10} y={0} width={20} height={H} />
      <line className="pf-pmb-split" x1={x} x2={x} y1={0} y2={H} />
      <rect className="pf-pmb-grip" x={x - 7} y={H / 2 - 14} width={14} height={28} rx={3} />
      <text className="pf-pmb-hz" x={x} y={H - 8} textAnchor="middle">{fmtHz(hz)}</text>
    </g>;
  };

  return (
    <div className="pf pf-promb" data-face="promb" data-host={host} data-view={ott ? "ott" : "pro"} style={{ "--pf-tint": tint } as CSSProperties}>
      <div className="pf-face-head">
        <span className="pf-wordmark">Pro Multiband</span>
        <PresetStrip bridge={bridge} {...(history ?? {})} />
        <span className="pf-pmb-head-mode"><Segments bridge={bridge} param="mode" label="View" options={["Pro", "OTT"]} /></span>
      </div>
      <div className="pf-pmb-display">
        <Glass tint={tint} label="Pro Multiband bands and spectrum">
          <div ref={glass} className="pf-pmb-glass">
            <canvas ref={canvas} className="pf-pmb-spectrum" aria-hidden="true" />
            <svg ref={svg} className="pf-pmb-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-label="Crossover handles: drag for the band splits, double-click to reset"
              onPointerDown={down} onPointerMove={move} onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}
              onLostPointerCapture={(e) => finish(e, true)}>
              {FREQ_MARKS.map((f) => <line key={f} className="pf-pmb-grid" x1={xOfHz(f) * W} x2={xOfHz(f) * W} y1={0} y2={H} />)}
              {BANDS.map((b, i) => {
                const [from, to] = spans[i]!, g = grFill(gr[i]!);
                return <g key={b.n} className={`pf-pmb-span${selected === b.n ? " is-selected" : ""}`} style={{ color: b.color }}>
                  <rect className="pf-pmb-wash" x={from * W} y={0} width={Math.max(0, (to - from) * W)} height={H} onPointerDown={() => setSelected(b.n)} />
                  <rect className={`pf-pmb-cap${gr[i]! < -0.05 ? " is-boost" : ""}`} x={from * W} y={g.top * H * 0.45} width={Math.max(0, (to - from) * W)} height={g.height * H * 0.45} />
                  <text className="pf-pmb-name" x={(from + to) / 2 * W} y={18} textAnchor="middle">{b.name}</text>
                </g>;
              })}
              {handle("xover1", x1, a1)}
              {handle("xover2", x2, a2)}
            </svg>
            <div className="pf-pmb-readout"><Readout large set={metersAvailable ? `${reduction.toFixed(1)} dB` : "Start the audio"} /><span className="pf-legend">{metersAvailable ? "most reduced band" : ""}</span></div>
          </div>
        </Glass>
        <div className="pf-pmb-lip" aria-hidden="true">{FREQ_MARKS.map((f) => <span key={f} style={{ left: `${xOfHz(f) * 100}%` }}>{f >= 1000 ? `${f / 1000}k` : f}</span>)}</div>
      </div>
      <div className="pf-deck pf-pmb-top">
        <section className="pf-plate" aria-label="Bands" data-plate="bands">
          <Knob bridge={bridge} param="xover1" label="Low split" size="S" item={itemOf("xover1")} />
          <Knob bridge={bridge} param="xover2" label="High split" size="S" item={itemOf("xover2")} />
        </section>
        <section className="pf-plate" aria-label="OTT macros" data-plate="macros">
          {["depth", "time", "upward", "downward", "drive_mids"].map((p) => <Knob key={p} bridge={bridge} param={p} label={itemOf(p).label} size="S" item={itemOf(p)} disabled={!ott} />)}
        </section>
        <section className="pf-plate" aria-label="Shared" data-plate="dynamics">
          <Knob bridge={bridge} param="knee" label="Knee" size="S" item={itemOf("knee")} />
          <Knob bridge={bridge} param="link" label="Stereo link" size="S" item={itemOf("link")} />
        </section>
        <section className="pf-plate" aria-label="Output" data-plate="output">
          <Knob bridge={bridge} param="in_gain" label="Input" size="S" item={itemOf("in_gain")} />
          <Knob bridge={bridge} param="out_gain" label="Output" size="S" item={itemOf("out_gain")} />
          <Knob bridge={bridge} param="mix" label="Mix" size="S" item={itemOf("mix")} />
        </section>
      </div>
      <div className="pf-pmb-strips">
        {BANDS.map((b, i) => (
          <section key={b.n} className={`pf-plate pf-pmb-strip${selected === b.n ? " is-selected" : ""}`} aria-label={`${b.name} band`} data-plate={`band${b.n}`} data-band={b.n} style={{ "--pf-band": b.color } as CSSProperties} onPointerDown={() => setSelected(b.n)}>
            <header className="pf-pmb-strip-head"><span className="pf-pmb-strip-name">{b.name}</span>
              <span className="pf-legend">{i === 0 ? `under ${fmtHz(x1)}` : i === 1 ? `${fmtHz(x1)} to ${fmtHz(x2)}` : `over ${fmtHz(x2)}`}</span>
              <Latch bridge={bridge} param={`b${b.n}_solo`} label="Solo" />
              <Latch bridge={bridge} param={`b${b.n}_bypass`} label="Bypass" />
            </header>
            <div className="pf-pmb-strip-body">
              <GainColumn band={b.name} grDb={gr[i]!} />
              <div className="pf-pmb-knobs">
                {["thr", "ratio", "up_thr", "up_ratio", "attack", "release"].map((s) => <Knob key={s} bridge={bridge} param={`b${b.n}_${s}`} label={itemOf(`b${b.n}_${s}`).label} size="S" item={itemOf(`b${b.n}_${s}`)} disabled={ott} />)}
                <Knob bridge={bridge} param={`b${b.n}_gain`} label="Gain" size="S" item={itemOf(`b${b.n}_gain`)} />
              </div>
            </div>
            <div className="pf-pmb-drive" data-row="drive">
              <Knob bridge={bridge} param={`b${b.n}_drive`} label="Drive" size="S" item={itemOf(`b${b.n}_drive`)} disabled={ott && b.n > 1} />
              <Segments bridge={bridge} param={`b${b.n}_drive_type`} label="Drive type" options={DRIVE_TYPES} compact />
              <Knob bridge={bridge} param={`b${b.n}_drive_mix`} label="Drive mix" size="S" item={itemOf(`b${b.n}_drive_mix`)} />
              {b.n === 1 && <span className={`pf-legend pf-pmb-drive-hint${(base.b1_drive ?? 0) > 0 ? " is-on" : ""}`}>Keep the sub clean: drive is off here by default</span>}
            </div>
          </section>
        ))}
      </div>
      <div className="pf-pmb-meters">
        <Meter label="Input" level={meterOf(inMeter)} valueText={Number.isFinite(inMeter) && inMeter > 0 ? `${(20 * Math.log10(inMeter)).toFixed(1)} dB` : "Silence"} />
        <Meter label="Reduction" level={clamp(reduction / 36, 0, 1)} valueText={`${reduction.toFixed(1)} dB reduction`} />
        <Meter label="Output" level={meterOf(outMeter)} valueText={outMeter > 0 ? `${(20 * Math.log10(outMeter)).toFixed(1)} dB` : "Silence"} />
      </div>
    </div>
  );
}
