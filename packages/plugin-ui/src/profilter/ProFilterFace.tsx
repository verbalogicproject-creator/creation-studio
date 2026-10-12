// The Pro Filter face (PF4, `docs/design/plugin-spec.md` §2): the glass with this filter's own output spectrum (T22), the
// response drawn from the DSP's own equations (left and right when Spread splits them), and one handle: cutoff along,
// resonance up. When a cable moves the cutoff, the set curve is dashed beside the applied one and the readout says both.
// The deck: Character, Slope and Shape as segments, Cutoff and Resonance large; Drive, Spread, Mix and Level.
// Stage B+ adds M/S, Comb polarity and a vowel-pair morph. Stage C controls wait for their DSP.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { ParamBridge } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { TINTS } from "../manifest.ts";
import { Glass, Readout } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { Latch } from "../kit/Latch.tsx";
import { Meter } from "../kit/Meter.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { Segments } from "../kit/Segments.tsx";
import { meterNorm } from "../kit/Spectrum.tsx";
import { paintInsertSpectrum, useAnalysisFeed } from "../kit/feed.ts";
import { formatValue } from "../kit/values.ts";
import { createPointGesture } from "./gesture.ts";
import { CHARACTERS, SLOPES, TYPES, clamp, curve, freqAt, fromParams, typeAllowed, xAt, yOfDb, yOfReso, type FilterState } from "./model.ts";

const SR = 48000;
const VOWELS = ["A", "E", "I", "O", "U"];
const STEREO_MODES = ["Stereo", "Mid", "Side"];
const FREQ_MARKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const DB_MARKS = [12, 0, -12, -24, -36];
const fmtHz = (f: number) => formatValue(f, { unit: "Hz" });
const pct = (r: number) => `${Math.round(r * 100)} %`;

function useFilter(bridge: ParamBridge) {
  const names = useMemo(() => bridge.spec.params.map((p) => p.name), [bridge]);
  const defaults = useMemo(() => Object.fromEntries(bridge.spec.params.map((p) => [p.name, p.default])), [bridge]);
  const read = () => {
    const set: Record<string, number> = {}, applied: Record<string, number> = {};
    for (const n of names) { const v = bridge.get(n); set[n] = v.gesture ?? v.base; applied[n] = v.applied ?? v.gesture ?? v.base; }
    return { set: fromParams(set, defaults), applied: fromParams(applied, defaults), cabled: (bridge.get("cutoff").modulation?.cables ?? 0) + (bridge.get("reso").modulation?.cables ?? 0) > 0 };
  };
  const [state, setState] = useState(read);
  useEffect(() => { setState(read()); return bridge.subscribe(() => setState(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, defaults };
}

export function ProFilterFace({ bridge, host, history }: FaceProps) {
  const { set, applied, cabled, defaults } = useFilter(bridge);
  const [size, setSize] = useState({ width: 880, height: 280 });
  const [fine, setFine] = useState(false);
  const glass = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const open = useRef<ReturnType<ParamBridge["begin"]> | undefined>(undefined);
  const { level } = useAnalysisFeed(bridge, (bands, input) => paintInsertSpectrum(canvas.current, bands, input, (hz) => xAt(hz, 1)), canvas, true);

  useEffect(() => {
    const el = glass.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setSize({ width: Math.round(r.width), height: Math.round(r.height) }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const gesture = useMemo(() => createPointGesture(size, {
    preview: (p) => { open.current?.set("cutoff", p.cutoff); open.current?.set("reso", p.reso); },
    commit: () => { void open.current?.commit(); open.current = undefined; },
    restore: () => { open.current?.cancel(); open.current = undefined; },
  }), [size]);
  useEffect(() => () => { gesture.cancel(); }, [gesture]);

  // The wheel over the glass sets resonance (React's wheel listener is passive, so this one is native).
  const latest = useRef(set); latest.current = set;
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = e.shiftKey ? 0.005 : 0.03;
      void bridge.set("reso", clamp(latest.current.reso + (e.deltaY < 0 ? step : -step), 0, 1));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [bridge]);

  const point = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * size.width, y: (e.clientY - r.top) / r.height * size.height };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    if (!gesture.active) open.current = bridge.begin(["cutoff", "reso"]);
    gesture.down(e.pointerId, point(e), { cutoff: set.cutoff, reso: set.reso });
  };
  const finish = (e: PointerEvent<SVGSVGElement>, cancel: boolean) => {
    if (cancel) gesture.cancel(); else gesture.up(e.pointerId);
    // A press that never moved commits nothing: close the gesture it opened.
    if (!gesture.active && open.current) { open.current.cancel(); open.current = undefined; }
  };
  const reset = () => {
    const g = bridge.begin(["cutoff", "reso"]);
    g.set("cutoff", defaults.cutoff ?? 1000); g.set("reso", defaults.reso ?? 0.2);
    void g.commit();
  };
  const choose = (field: "character" | "type" | "slope", i: number) => {
    const values: Record<string, number> = { [field]: i };
    // Ladder has no Notch or Peak: the shape follows to Low-pass in the same step.
    if (field === "character" && i === 1 && !typeAllowed(1, set.type)) values.type = 0;
    const g = bridge.begin(Object.keys(values));
    for (const [k, v] of Object.entries(values)) g.set(k, v);
    void g.commit();
  };

  const W = size.width, H = size.height;
  const path = (s: FilterState, ch: number) => curve(s, SR, ch, 241).map((p, i) => `${i ? "L" : "M"}${(p.x * W).toFixed(1)},${clamp(yOfDb(p.db, H), -40, H + 40).toFixed(1)}`).join(" ");
  const curves = useMemo(() => [path(applied, applied.stereo_mode === 2 ? 1 : 0), ...(applied.stereo_mode === 0 && applied.spread !== 0 ? [path(applied, 1)] : [])], [applied, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  const setCurve = useMemo(() => (cabled ? path(set, set.stereo_mode === 2 ? 1 : 0) : undefined), [set, cabled, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  const dotX = clamp(xAt(applied.cutoff, W), 12, W - 12), dotY = clamp(yOfReso(applied.reso, H), 12, H - 12);
  const moved = cabled && (Math.abs(applied.cutoff - set.cutoff) > 0.5 || Math.abs(applied.reso - set.reso) > 0.005);
  const range = bridge.get("cutoff").modulation?.range;

  const tint = TINTS.profilter;
  return (
    <div className="pf pf-profilter" data-face="profilter" data-host={host} style={{ "--pf-tint": tint } as CSSProperties}>
      <div className="pf-face-head">
        <span className="pf-wordmark">Pro Filter</span>
        <PresetStrip bridge={bridge} {...(history ?? {})} />
      </div>
      <div className="pf-eq-display">
        <div className="pf-eq-lip-y" aria-hidden="true">{DB_MARKS.map((g) => <span key={g} style={{ top: `${yOfDb(g, 100)}%` }}>{g > 0 ? `+${g}` : g}</span>)}</div>
        <Glass tint={tint} label="Pro Filter response">
          <div ref={glass} className="pf-eq-glass pf-pf-glass">
            <canvas ref={canvas} className="pf-eq-spectrum" aria-hidden="true" />
            {range && <div className="pf-pf-range" style={{ left: `${xAt(range[0], 100)}%`, width: `${Math.max(0.5, xAt(range[1], 100) - xAt(range[0], 100))}%` }} aria-hidden="true" />}
            <svg ref={svg} className="pf-eq-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group"
              aria-label="Pro Filter response: drag the handle for cutoff along and resonance up; the wheel sets resonance; double-click resets them"
              onPointerDown={down} onPointerMove={(e) => gesture.move(e.pointerId, point(e), fine || e.shiftKey)}
              onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}
              onLostPointerCapture={(e) => { if (gesture.hasPointer(e.pointerId)) finish(e, true); }}
              onDoubleClick={reset}>
              {FREQ_MARKS.map((f) => <line key={f} className="pf-eq-grid" x1={xAt(f, W)} x2={xAt(f, W)} y1={0} y2={H} />)}
              {DB_MARKS.map((g) => <line key={g} className={`pf-eq-grid${g === 0 ? " is-zero" : ""}`} x1={0} x2={W} y1={yOfDb(g, H)} y2={yOfDb(g, H)} />)}
              {setCurve && <path className="pf-eq-curve is-set" d={setCurve} />}
              {curves.map((d, i) => <path key={i} className={`pf-eq-curve${i === 1 ? " is-side" : ""}`} d={d} />)}
              <g className="pf-eq-handle is-selected" style={{ color: "var(--pf-trace)" }} role="img" aria-label={`Cutoff ${fmtHz(applied.cutoff)}, resonance ${pct(applied.reso)}`}>
                <circle className="pf-eq-hit" cx={dotX} cy={dotY} r={22} />
                <circle className="pf-eq-dot" cx={dotX} cy={dotY} r={11} />
              </g>
            </svg>
            <div className="pf-eq-readout">
              <span className="pf-eq-readout-band">{set.type < 5 ? `${CHARACTERS[set.character]}, ${TYPES[set.type]}, ${SLOPES[set.slope]}` : TYPES[set.type]}, {STEREO_MODES[set.stereo_mode]}</span>
              <Readout large set={`${fmtHz(set.cutoff)}, ${pct(set.reso)}`} {...(moved ? { applied: `${fmtHz(applied.cutoff)}, ${pct(applied.reso)}` } : {})} />
            </div>
            <div className="pf-eq-meter"><Meter label="Output" level={meterNorm(level?.db ?? -Infinity)} peak={level ? meterNorm(level.peak) : undefined} valueText={level && Number.isFinite(level.db) ? `${level.db.toFixed(1)} dB` : "No signal"} /></div>
          </div>
        </Glass>
        <div className="pf-eq-lip-x" aria-hidden="true">{FREQ_MARKS.map((f) => <span key={f} style={{ left: `${xAt(f, 100)}%` }}>{f >= 1000 ? `${f / 1000}k` : f}</span>)}</div>
      </div>
      <div className="pf-deck">
        <section className="pf-plate" aria-label="Filter">
          <Segments label="Character" options={CHARACTERS} disabled={set.type >= 5} index={set.character} onSelect={(i) => choose("character", i)} />
          <Segments label="Slope" options={SLOPES} disabled={set.type >= 5} index={set.slope} onSelect={(i) => choose("slope", i)} />
          <Segments label="Shape" options={TYPES.map((t, i) => (typeAllowed(set.character, i) ? t : `${t} (Clean)`))} index={set.type}
            onSelect={(i) => { if (typeAllowed(set.character, i)) choose("type", i); }} />
        </section>
        <section className="pf-plate" aria-label="Cutoff">
          <Knob bridge={bridge} param="cutoff" label="Cutoff" size="L" />
          <Knob bridge={bridge} param="reso" label="Resonance" size="L" item={{ percent: true }} />
          <Latch label="Fine" on={fine} onToggle={setFine} />
        </section>
        <section className="pf-plate" aria-label="Routing">
          <Segments bridge={bridge} param="stereo_mode" label="Stereo mode" options={STEREO_MODES} />
          {set.type === 5 && <Segments bridge={bridge} param="comb_polarity" label="Comb feedback" options={["Positive", "Negative"]} />}
        </section>
        <section className="pf-plate" aria-label="Colour and output">
          <Knob bridge={bridge} param="drive" label="Drive" size="S" />
          <Knob bridge={bridge} param="spread" label="Spread" size="S" />
          <Knob bridge={bridge} param="mix" label="Mix" size="S" item={{ percent: true }} />
          <Knob bridge={bridge} param="level" label="Level" size="S" />
        </section>
      </div>
      {set.type === 6 && <section className="pf-plate pf-pf-formant" aria-label="Formant morph">
        <Segments bridge={bridge} param="vowel" label="Vowel" options={VOWELS} />
        <Segments bridge={bridge} param="vowel_a" label="Vowel A" options={[...VOWELS, "Selected"]} />
        <Segments bridge={bridge} param="vowel_b" label="Vowel B" options={VOWELS} />
        <Knob bridge={bridge} param="morph" label="Morph A to B" size="S" item={{ percent: true }} />
      </section>}
    </div>
  );
}
