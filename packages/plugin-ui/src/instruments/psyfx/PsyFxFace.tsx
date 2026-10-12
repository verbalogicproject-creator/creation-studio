import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SEQ_RATES } from "@creation-studio/synth";
import type { FaceProps } from "../../faces.tsx";
import type { ParamBridge } from "../../bridge.ts";
import { Glass, Readout, KeyStrip, Knob, Segments, PresetStrip, Port, Tabs, Rail, rememberedTab, useParam, stateProps, type ForcedState, type TabPanel } from "../../kit/index.ts";
import { ParamMenu } from "../../kit/ParamMenu.tsx";
import { parameterAttributes } from "../../kit/sag.ts";
import { useParameterReveal } from "../../kit/reveal.ts";
import { prefersStill, useViewKeydown } from "../../kit/realm.ts";
import { resetParam, startDrag, stepParam, type Drag } from "../../kit/gestures.ts";
import { formatValue, rangeOf, toNorm } from "../../kit/values.ts";
import { PSYFX_LAYOUT } from "../../layouts/instruments.ts";
import type { Item } from "../../layouts/types.ts";
import { TINTS } from "../../manifest.ts";
import { auditionStep, beginCurveDrag, beginSeqPaint, curveNorm, curvePath, endpoints, CURVES, LANES, readSeq, switchSeqLane, TAB_IDS, valueOf, type CurveId, type Handle, type LaneId } from "./model.ts";

export type PsyFxFaceProps = FaceProps & { state?: ForcedState };
const plate = (id: string) => PSYFX_LAYOUT.plates.find((p) => p.id === id)!;
const items = (...ids: string[]) => ids.flatMap((id) => plate(id).items ?? []);
const params = (...ids: string[]) => items(...ids).map((i) => i.param);
type ChoiceMenu = { label: string; param: string; options: readonly string[]; opener: HTMLButtonElement };

export function Choices({ bridge, param, label, options, values, disabled = false }: { bridge: ParamBridge; param: string; label: string; options: readonly string[]; values: readonly number[]; disabled?: boolean }) {
  const v = useParam(bridge, param), current = v.gesture ?? v.base;
  return <ParamMenu bridge={bridge} param={param}><div className="pf-fx-choices"><Segments label={label} options={options} index={values.findIndex((x) => x === current)} disabled={disabled}
    onSelect={(i) => void bridge.set(param, values[i]!)} compact sag={parameterAttributes(bridge.address, param)} /><Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} /></div></ParamMenu>;
}

function Chip({ bridge, param, label, options, open, disabled }: { bridge: ParamBridge; param: string; label: string; options: readonly string[]; open: (menu: ChoiceMenu) => void; disabled: boolean }) {
  const v = useParam(bridge, param);
  return <ParamMenu bridge={bridge} param={param}><div className="pf-fx-chip-wrap"><button {...parameterAttributes(bridge.address, param)} type="button" className="pf-fx-chip" aria-label={`${label}: ${options[Math.round(v.gesture ?? v.base)]}`} aria-haspopup="listbox" disabled={disabled}
    onClick={(e) => open({ label, param, options, opener: e.currentTarget })}>{options[Math.round(v.gesture ?? v.base)]}</button><Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} /></div></ParamMenu>;
}

function Amount({ bridge, slot, disabled }: { bridge: ParamBridge; slot: number; disabled: boolean }) {
  const param = `mod${slot}_amount`, p = bridge.spec.params.find((p) => p.name === param)!, v = useParam(bridge, param), value = v.gesture ?? v.base;
  const drag = useRef<Drag | undefined>(undefined), lastX = useRef(0), ref = useRef<HTMLDivElement>(null);
  const cancel = () => { drag.current?.cancel(); drag.current = undefined; };
  const end = () => { const d = drag.current; drag.current = undefined; void d?.end(); };
  useViewKeydown(ref, (e) => { if (e.key === "Escape") cancel(); });
  useEffect(() => cancel, [bridge]);
  return <ParamMenu bridge={bridge} param={param}><div className="pf-fx-amount-wrap"><span className="pf-legend">{value === 0 ? "Off" : `${Math.round(value * 100)} %`}<Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} /></span>
    <div ref={ref} {...parameterAttributes(bridge.address, param)} className="pf-fx-amount" role="slider" tabIndex={disabled ? -1 : 0} aria-disabled={disabled || undefined} aria-label={`Route ${slot} amount`} aria-valuemin={-1} aria-valuemax={1} aria-valuenow={value}
      onPointerDown={(e) => { if (disabled || e.button !== 0 || drag.current) return; e.currentTarget.setPointerCapture(e.pointerId); lastX.current = e.clientX; drag.current = startDrag(bridge, param, rangeOf(p)); }}
      onPointerMove={(e) => { drag.current?.move((e.clientX - lastX.current) * 200 / (e.currentTarget.getBoundingClientRect().width || 1), e.shiftKey); lastX.current = e.clientX; }}
      onPointerUp={end} onLostPointerCapture={end} onPointerCancel={cancel} onDoubleClick={() => { if (!disabled) void resetParam(bridge, param); }}
      onKeyDown={(e) => { const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0; if (d && !disabled) { e.preventDefault(); void stepParam(bridge, param, rangeOf(p), d, e.shiftKey); } }}>
      <i style={{ left: `${50 + Math.min(0, value) * 50}%`, width: `${Math.abs(value) * 50}%` }} /></div></div></ParamMenu>;
}

function CurveHandle({ bridge, id, handle, selected, disabled }: { bridge: ParamBridge; id: CurveId; handle: Handle; selected: boolean; disabled: boolean }) {
  const param = `${id}_${handle}`, p = bridge.spec.params.find((p) => p.name === param)!, v = useParam(bridge, param), value = v.gesture ?? v.base;
  const r = rangeOf(p, id === "cutoff" && handle !== "bend" ? "log" : "lin");
  const ref = useRef<HTMLButtonElement>(null), drag = useRef<Drag | undefined>(undefined), lastY = useRef(0);
  const cancel = () => { drag.current?.cancel(); drag.current = undefined; };
  const end = () => { const d = drag.current; drag.current = undefined; void d?.end(); };
  useEffect(() => cancel, [bridge, selected]);
  useViewKeydown(ref, (e) => { if (e.key === "Escape") cancel(); });
  const [a, b] = endpoints(bridge, id), storedA = valueOf(bridge, `${id}_start`);
  const reversed = a !== storedA;
  const texture = valueOf(bridge, "mode") === 4;
  const t = handle === "bend" ? (texture ? 0.25 : 0.5) : (handle === "start" ? reversed : !reversed) ? (texture ? 0.5 : 1) : 0;
  const norm = handle === "bend" ? curveNorm(bridge, id, t) : toNorm(rangeOf(bridge.spec.params.find((p) => p.name === `${id}_start`)!, id === "cutoff" ? "log" : "lin"), value);
  return <div className="pf-fx-handle-place" hidden={!selected} style={{ left: `${(30 + t * 880) / 940 * 100}%`, top: `${(246 - norm * 150) / 300 * 100}%` }}>
    <ParamMenu bridge={bridge} param={param}><button ref={ref} {...parameterAttributes(bridge.address, param)} type="button" className="pf-fx-handle" role="slider" disabled={disabled} aria-label={`${CURVES.find((c) => c.id === id)!.label} ${handle}`} aria-valuemin={p.min} aria-valuemax={p.max} aria-valuenow={value} aria-valuetext={formatValue(value, { unit: p.unit })}
      onPointerDown={(e) => { if (e.button !== 0 || drag.current) return; e.currentTarget.setPointerCapture(e.pointerId); lastY.current = e.clientY; drag.current = beginCurveDrag(bridge, id, handle); }}
      onPointerMove={(e) => { const height = e.currentTarget.closest(".pf-fx-glass")!.getBoundingClientRect().height; drag.current?.move((lastY.current - e.clientY) * 200 / (height * 0.5 || 1) * (handle === "bend" ? Math.sign(b - a || 1) : 1), e.shiftKey); lastY.current = e.clientY; }}
      onPointerUp={end} onLostPointerCapture={end} onPointerCancel={cancel} onDoubleClick={() => void resetParam(bridge, param)}
      onKeyDown={(e) => { const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); void stepParam(bridge, param, r, d, e.shiftKey); } }}><Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} /></button></ParamMenu>
  </div>;
}

export function Sequencer({ bridge, step, disabled, fault, initialLane = "pitch" }: { bridge: ParamBridge; step?: number; disabled: boolean; initialLane?: LaneId; fault: (text: string) => void }) {
  const [lane, setLane] = useState<LaneId>(initialLane), [, refresh] = useState(0);
  const painter = useRef<ReturnType<typeof beginSeqPaint> | undefined>(undefined), grid = useRef<HTMLDivElement>(null);
  useEffect(() => bridge.subscribe(() => refresh((n) => n + 1)), [bridge]);
  useEffect(() => bridge.context?.subscribe(() => refresh((n) => n + 1)), [bridge]);
  const cancel = () => { painter.current?.cancel(); painter.current = undefined; refresh((n) => n + 1); };
  useEffect(() => () => { painter.current?.cancel(); }, [bridge]);
  useViewKeydown(grid, (e) => { if (e.key === "Escape") cancel(); });
  const pattern = painter.current?.draft ?? readSeq(bridge), def = LANES.find((l) => l.id === lane)!;
  const available = !!bridge.context?.seq && !disabled;
  const paint = (e: { clientX: number; clientY: number }) => { const r = grid.current!.getBoundingClientRect(); painter.current?.move((e.clientX - r.left) / r.width * pattern.steps, 1 - (e.clientY - r.top) / r.height); refresh((n) => n + 1); };
  const end = () => { const p = painter.current; painter.current = undefined; if (p) void p.end().then((ok) => { refresh((n) => n + 1); if (!ok && p.changed) fault("The sequence edit could not be applied. Keep the current pattern and try again."); }).catch(() => { refresh((n) => n + 1); fault("The sequence edit could not be applied. Try again."); }); };
  return <section className="pf-plate pf-fx-seq" aria-label="Step sequencer">
    <div className="pf-fx-seq-top"><Segments bridge={bridge} param="seq_on" label="Sequencer" options={["Off", "On"]} disabled={disabled} />
      <Choices bridge={bridge} param="seq_steps" label="Steps" options={["16", "32", "64"]} values={[16, 32, 64]} disabled={disabled} />
      <Segments bridge={bridge} param="seq_rate" label="Step length" options={SEQ_RATES} disabled={disabled} />
      <Knob bridge={bridge} param="seq_swing" label="Swing" item={{ percent: true }} size="S" disabled={disabled} />
      <Segments label="Lane" options={LANES.map((l) => l.label)} index={LANES.findIndex((l) => l.id === lane)} onSelect={(i) => { const next = switchSeqLane(i, painter.current); painter.current = undefined; setLane(next); }} disabled={disabled} />
    </div>
    <div ref={grid} className={`pf-fx-grid${available ? "" : " is-disabled"}`} role="group" aria-label={`${def.label} steps: drag across to draw`} aria-disabled={!available || undefined} style={{ gridTemplateColumns: `repeat(${pattern.steps}, 1fr)` }}
      onPointerDown={(e) => { if (!available || e.button !== 0 || painter.current) return; e.currentTarget.setPointerCapture(e.pointerId); painter.current = beginSeqPaint(bridge, lane); paint(e); }}
      onPointerMove={(e) => { if (painter.current) paint(e); }} onPointerUp={end} onLostPointerCapture={end} onPointerCancel={cancel}>
      {def.min < 0 && <i className="pf-fx-mid" />}
      {Array.from({ length: pattern.steps }, (_, i) => {
        const value = pattern.lanes[lane][i] ?? (lane === "prob" ? 1 : 0), f = (value - def.min) / (def.max - def.min), z = def.min < 0 ? 0.5 : 0;
        return <div key={i} className={`pf-fx-cell${pattern.lanes.gate[i] === 0 ? " is-rest" : ""}${step === i ? " is-playing" : ""}`} role="slider" tabIndex={available ? 0 : -1} aria-label={`${def.label} step ${i + 1}`} aria-valuemin={def.min} aria-valuemax={def.max} aria-valuenow={value} aria-disabled={!available || undefined}
          onKeyDown={(e) => { const d = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0; if (d && available) { e.preventDefault(); const p = beginSeqPaint(bridge, lane); p.move(i, f + d * (lane === "pitch" ? 1 / 48 : e.shiftKey ? 0.01 : 0.05)); void p.end(); } }}>
          <i style={{ bottom: `${Math.min(f, z) * 100}%`, height: `${Math.max(2, Math.abs(f - z) * 100)}%`, opacity: lane === "prob" ? 0.35 + 0.65 * value : undefined }} />
        </div>;
      })}
    </div>
    <div className="pf-fx-seq-read"><span>{def.label}: drag across the steps</span><span>{available ? valueOf(bridge, "seq_on") ? `${pattern.steps} steps of ${pattern.rate}, swing ${Math.round(pattern.swing * 100)} %` : "Off: the note plays its sweep only" : "Pattern editing is unavailable in this host"}</span></div>
    <p className="pf-fx-note">Gate and Chance silence rests. Route the Pitch, Filter and FX depth lanes in Modulation.</p>
  </section>;
}

export function PsyFxFace({ bridge, host, history, state }: PsyFxFaceProps) {
  const root = useRef<HTMLDivElement>(null), [curve, setCurve] = useState<CurveId>("pitch"), [tab, setTab] = useState(() => rememberedTab("psyfx", TAB_IDS));
  const [, refresh] = useState(0), [menu, setMenu] = useState<ChoiceMenu>(), [fault, setFault] = useState<string>();
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => bridge.subscribe(() => refresh((n) => n + 1)), [bridge]);
  useEffect(() => { menuRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(); }, [menu]);
  const disabled = state === "disabled", mode = Math.round(valueOf(bridge, "mode")), bars = mode < 2 || mode === 4;
  const held = useRef(new Set<number>()), onset = useRef(0), [elapsed, setElapsed] = useState<number>();
  const keyBridge = useMemo<ParamBridge>(() => ({ ...bridge, capabilities: { ...bridge.capabilities, audition: bridge.capabilities.audition && !disabled }, ...(bridge.audition ? { audition: {
    noteOn(note, velocity, accent) { onset.current = root.current?.ownerDocument.defaultView?.performance.now() ?? performance.now(); held.current.add(note); setElapsed(0); bridge.audition!.noteOn(note, velocity, accent); },
    noteOff(note) { held.current.delete(note); if (!held.current.size) setElapsed(undefined); bridge.audition!.noteOff(note); },
  } } : {}) }), [bridge, disabled]);
  useEffect(() => {
    const view = root.current?.ownerDocument.defaultView;
    if (!view || prefersStill(root.current) || elapsed === undefined) return;
    let frame: number;
    const tick = (now: number) => { if (!held.current.size) return; setElapsed((now - onset.current) / 1000); frame = view.requestAnimationFrame(tick); };
    frame = view.requestAnimationFrame(tick); return () => view.cancelAnimationFrame(frame);
  }, [bridge, elapsed === undefined]);
  const control = (item: Item, label = item.label) => {
    const p = item.param, options = p === "tone_shape" ? ["Sine", "Triangle", "Saw"] : p === "filter_mode" ? ["Low pass", "High pass", "Band pass", "Notch", "Peak", "Ladder", "Comb", "Vox", "Phaser"] : p.endsWith("_shape") ? ["Sine", "Triangle", "Saw", "Square", "Random steps"] : item.choices;
    const off = disabled || p === "zap_ms" && bars || /^(lfo[12]|fx)_rate$/.test(p) && valueOf(bridge, p.replace("_rate", "_sync")) > 0 || p === "ring_hz" && valueOf(bridge, "ring_mode") === 0 || p === "ring_ratio" && valueOf(bridge, "ring_mode") === 1 || p === "comb_hz" && valueOf(bridge, "tail_mode") === 1 || /vox_(mouth|bite)/.test(p) && valueOf(bridge, "tail_mode") === 0 && valueOf(bridge, "filter_mode") !== 7;
    if (p === "tone_shape") return <Choices key={p} bridge={bridge} param={p} label="Shape" options={options!} values={[0, 1, 2]} disabled={off} />;
    if (p.endsWith("_sync")) return <div key={p} className="pf-fx-sync"><span className="pf-legend">Sync</span><Chip bridge={bridge} param={p} label={label} options={options!} open={setMenu} disabled={off} /></div>;
    return options ? <Segments key={p} bridge={bridge} param={p} label={label} options={options} disabled={off} glyphs={p.endsWith("_shape") ? ["sine", "triangle", "saw", "square", "square"] : undefined} compact={p.endsWith("_shape")} /> :
      <Knob key={p} bridge={bridge} param={p} label={label} size={p === "reso" ? "L" : "S"} item={item} disabled={off} />;
  };
  const sourceGroups = [["Noise", ["white", "pink", "crackle", "noise_density"]], ["Tone", ["tone", "tone_shape"]], ["Ring", ["ring", "ring_ratio", "ring_hz", "ring_mode"]], ["Sub", ["sub", "sub_drop", "sub_decay"]]] as const;
  const stages = [["phaser", "Phaser", ["phaser", "fx_rate", "feedback", "fx_sync"]], ["flanger", "Flanger", ["flanger"]], ["chorus", "Chorus", ["chorus"]], ["shifter", "Shifter", ["shifter", "shift_hz"]], ["comb_vox", "", ["comb_vox", "comb_hz", "vox_mouth", "vox_bite"]]] as const;
  const byName = (name: string) => items("sources", "fx", "time", "output").find((i) => i.param === name)!;
  const pattern = readSeq(bridge), bpm = bridge.context?.tempo?.() ?? valueOf(bridge, "bpm");
  const step = elapsed !== undefined && valueOf(bridge, "seq_on") ? auditionStep(pattern, elapsed, bpm) : undefined;
  const routes = [1, 2, 3, 4].filter((n) => valueOf(bridge, `mod${n}_amount`) !== 0).length;
  const panels: TabPanel[] = [
    { id: "sources", label: "Sources", params: params("sources"), content: <div className="pf-deck"><section className="pf-plate pf-fx-sources" aria-label="Sources">{sourceGroups.map(([label, names]) => <div key={label} className="pf-fx-source"><b>{label}</b><div>{names.map((p) => control(byName(p)))}</div></div>)}</section></div> },
    { id: "filter", label: "Filter", params: params("filter"), content: <div className="pf-deck"><section className="pf-plate pf-fx-filter" aria-label="Filter"><p className="pf-fx-note">Its cutoff follows the Filter curve</p>{items("filter").map((i) => control(i, i.param === "filter_mode" ? "Filter" : i.label))}</section></div> },
    { id: "effects", label: "Effects", params: params("fx"), content: <div className="pf-deck"><section className="pf-plate pf-fx-effects" aria-label="Effects in signal order"><p className="pf-fx-note">Each amount follows the FX depth curve; at 0 a stage passes the sound through</p><div className="pf-fx-chain">{stages.map(([id, title, names]) => <div key={id} className={`pf-fx-stage${valueOf(bridge, id) === 0 ? " is-off" : ""}`} data-stage={id}>{title ? <b>{title}</b> : control(byName("tail_mode"), "Last stage")}{names.map((p) => control(byName(p), p === id ? "Amount" : byName(p).label))}</div>)}</div></section></div> },
    { id: "seq", label: "Sequencer", params: params("seq"), content: <div className="pf-deck"><Sequencer bridge={bridge} step={step} disabled={disabled} fault={setFault} /></div> },
    { id: "mod", label: "Modulation", params: params("lfo1", "lfo2", "mod1", "mod2", "mod3", "mod4"), count: routes, content: <div className="pf-deck pf-fx-mod"><section className="pf-plate pf-fx-lfos" aria-label="LFOs">{[1, 2].map((n) => <div className="pf-fx-lfo" key={n}><b>LFO {n}</b>{items(`lfo${n}`).map((i) => control(i, `LFO ${n} ${i.label.toLowerCase()}`))}</div>)}</section><section className="pf-plate pf-fx-routes" aria-label="Modulation routes">{[1, 2, 3, 4].map((n) => <div className="pf-fx-route" key={n} role="group" aria-label={`Route ${n}`}><span>{n}</span><Chip bridge={bridge} param={`mod${n}_source`} label={`Route ${n} source`} options={["LFO 1", "LFO 2", "Velocity", "Sweep progress", "Random per note", "Step sequencer pitch", "Step sequencer filter", "Step sequencer FX depth"]} open={setMenu} disabled={disabled} /><span>to</span><Chip bridge={bridge} param={`mod${n}_dest`} label={`Route ${n} destination`} options={items(`mod${n}`)[1]!.choices!} open={setMenu} disabled={disabled} /><Amount bridge={bridge} slot={n} disabled={disabled} /></div>)}</section></div> },
  ];
  useParameterReveal(bridge.address, (p) => { const c = CURVES.find((c) => p.startsWith(`${c.id}_`)); if (c) setCurve(c.id); else { const found = panels.find((t) => t.params.includes(p)); if (found) setTab(found.id); } });
  const [a, b] = endpoints(bridge, curve), [aa, bb] = endpoints(bridge, curve, true), bend = valueOf(bridge, `${curve}_bend`), label = CURVES.find((c) => c.id === curve)!.label;
  const fmt = (v: number) => curve === "pan" ? v === 0 ? "centre" : `${Math.round(Math.abs(v) * 100)} % ${v < 0 ? "left" : "right"}` : formatValue(v, { unit: bridge.spec.params.find((p) => p.name === `${curve}_start`)!.unit, percent: curve === "amp" || curve === "fx_depth" });
  const timeText = bars ? `${valueOf(bridge, "length")} ${valueOf(bridge, "length") === 1 ? "bar" : "bars"}` : `${valueOf(bridge, "zap_ms")} ms`;
  const duration = bars ? valueOf(bridge, "length") * 240 / bpm : valueOf(bridge, "zap_ms") / 1000;
  const phase = elapsed === undefined ? undefined : mode === 4 ? elapsed / duration % 1 : Math.min(1, elapsed / duration);
  const closeMenu = () => { menu?.opener.focus(); setMenu(undefined); };
  return <div ref={root} {...stateProps("pf pf-psyfx", state, disabled, CURVES.some((c) => ["start", "end", "bend"].some((h) => (bridge.get(`${c.id}_${h}`).modulation?.cables ?? 0) > 0)))} data-face="psyfx" data-host={host} style={{ "--pf-tint": TINTS.instrument } as CSSProperties}>
    <div className="pf-face-head"><span className="pf-wordmark">Psy FX</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <Glass tint={TINTS.instrument} label="The note's sweeps" state={state}><div className="pf-fx-glass">
      <div className="pf-fx-glass-top"><Segments bridge={bridge} param="mode" label="Mode" options={plate("time").items![0]!.choices!} disabled={disabled} /><div hidden={!bars}><Choices bridge={bridge} param="length" label="Length" options={["1/16 bar", "1/4 bar", "1 bar", "2 bars", "4 bars", "8 bars", "16 bars"]} values={[0.0625, 0.25, 1, 2, 4, 8, 16]} disabled={disabled} /></div></div>
      <svg viewBox="0 0 940 300" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => <g key={i}><line className="pf-fx-gridline" x1={30 + i * 110} x2={30 + i * 110} y1={88} y2={246} /><text x={30 + i * 110} y={267} textAnchor={i === 8 ? "end" : "start"}>{bars ? `${+(valueOf(bridge, "length") * 4 * i / 8).toFixed(2)} beats` : `${Math.round(valueOf(bridge, "zap_ms") * i / 8)} ms`}</text></g>)}
        {[0, 0.5, 1].map((y) => <line key={y} className="pf-fx-gridline" x1={30} x2={910} y1={246 - y * 150} y2={246 - y * 150} />)}
        {[...CURVES.filter((c) => c.id !== curve), CURVES.find((c) => c.id === curve)!].map((c) => <g key={c.id}><path className={`pf-fx-curve c-${c.id}${c.id === curve ? " is-on" : ""}`} d={curvePath(bridge, c.id)} /><path className="pf-fx-curve-hit" d={curvePath(bridge, c.id)} onClick={() => setCurve(c.id)} />{!prefersStill(root.current) && ["start", "end", "bend"].some((h) => bridge.get(`${c.id}_${h}`).applied !== undefined) && <path className="pf-fx-applied" d={curvePath(bridge, c.id, true)} />}</g>)}
        {phase !== undefined && <line className="pf-fx-head" x1={30 + phase * 880} x2={30 + phase * 880} y1={88} y2={246} />}
      </svg>
      {CURVES.flatMap((c) => (["start", "end", "bend"] as const).map((h) => <CurveHandle key={`${c.id}_${h}`} bridge={bridge} id={c.id} handle={h} selected={curve === c.id} disabled={disabled} />))}
      <div className="pf-fx-readout"><span>{plate("time").items![0]!.choices![mode]}, {timeText}</span><Readout large set={`${label} ${fmt(a)} to ${fmt(b)}`} {...(a !== aa || b !== bb ? { applied: `${fmt(aa)} to ${fmt(bb)}` } : {})} /><span>{bend === 0 ? "A straight line" : `Bent ${bend > 0 ? "early" : "late"} (${Math.abs(Math.round(bend * 100))} %)`}{mode === 4 ? ", loops while the note is held" : ""}</span></div>
      <div className="pf-fx-curve-keys" role="group" aria-label="Sweep curves">{CURVES.map((c) => <button key={c.id} type="button" className={`c-${c.id}`} aria-pressed={curve === c.id} disabled={disabled} onClick={() => setCurve(c.id)}><i />{c.label}</button>)}</div>
    </div></Glass>
    <Tabs bridge={bridge} face="psyfx" panels={panels} height={350} value={tab} onChange={setTab} state={state} disabled={disabled} rail={<Rail label="Time and output" state={state}>{["zap_ms", "release", "width", "level"].map((p) => control(byName(p), p === "zap_ms" ? "Zap length" : byName(p).label))}</Rail>} />
    <KeyStrip bridge={keyBridge} from={48} state={state} />
    {menu && <div className="pf-fx-menu-shade" onPointerDown={(e) => { if (e.target === e.currentTarget) closeMenu(); }}><div ref={menuRef} className="pf-fx-menu" role="dialog" aria-label={menu.label} onKeyDown={(e) => {
      const options = [...menuRef.current!.querySelectorAll<HTMLButtonElement>("button")], i = options.indexOf(e.target as HTMLButtonElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); }
      else if (["Tab", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) { e.preventDefault(); options[(e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : i + (e.key === "ArrowUp" || e.shiftKey ? -1 : 1) + options.length) % options.length]?.focus(); }
    }}><div role="listbox" aria-label={menu.label}>{menu.options.map((label, i) => <button type="button" key={label} role="option" aria-selected={Math.round(valueOf(bridge, menu.param)) === i} onClick={() => { void Promise.resolve(bridge.set(menu.param, i)).then((ok) => { if (!ok) setFault("That choice could not be applied. Try again."); }); closeMenu(); }}>{label}</button>)}</div><button type="button" className="pf-key" onClick={closeMenu}>Close</button></div></div>}
    {fault && <div className="pf-fx-fault" role="alert">{fault}<button type="button" className="pf-key" onClick={() => setFault(undefined)}>Close</button></div>}
  </div>;
}
