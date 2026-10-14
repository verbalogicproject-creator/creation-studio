// WT3, "the frame": a table stack you can scan, and the same frame after the oscillator's phase warp.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { FaceProps } from "../../faces.tsx";
import type { ParamBridge } from "../../bridge.ts";
import { useVoiceFeed, Glass, Readout, KeyStrip, EnvelopeGraph, Knob, Segments, PresetStrip, Port, Tabs, Rail, rememberedTab, useParam, stateProps, type ForcedState, type TabPanel } from "../../kit/index.ts";
import { ParamMenu } from "../../kit/ParamMenu.tsx";
import { parameterAttributes, sagIds } from "../../kit/sag.ts";
import { useParameterReveal } from "../../kit/reveal.ts";
import { prefersStill, useViewKeydown } from "../../kit/realm.ts";
import { resetParam, startDrag, stepParam, type Drag } from "../../kit/gestures.ts";
import { rangeOf } from "../../kit/values.ts";
import { WAVETABLE_LAYOUT, WAVETABLE_TARGETS } from "../../layouts/instruments.ts";
import type { Item } from "../../layouts/types.ts";
import { TINTS } from "../../manifest.ts";
import { beginStackDrag, clamp, filterBand, frameAt, liveValue, pickTable, routesOn, setValue, SOURCES, stackTrace, trace, warpedFrame, WARPS } from "./model.ts";
import { ModChip, ModulationContext } from "../../kit/index.ts";
import { CHIP_SOURCES, matrixModulation, matrixSlots, activeRoute, reorderRoutes } from "./matrix-model.ts";
import { MatrixCurve } from "./MatrixCurve.tsx";
import { LfoEditor } from "./LfoEditor.tsx";
import { LFO_DIVISIONS, type LfoNumber } from "./lfo-model.ts";

export type WavetableFaceProps = FaceProps & { onOpenTool?: (tool: "wavetables") => void; state?: ForcedState };
type Menu = { label: string; current?: string; options: { value: string; label: string; detail?: string }[]; choose: (value: string) => Promise<boolean> | boolean; opener: HTMLButtonElement; edit?: () => void };
const MATRIX_ROW_MIME = "application/x-studio-matrix-row";
const TAB_IDS = ["osc", "tone", "env", "lfo", "routes", "voice"];
const plate = (id: string) => WAVETABLE_LAYOUT.plates.find((p) => p.id === id)!;
const ports = (...ids: string[]) => ids.flatMap((id) => plate(id).items!.map((i) => i.param));
const names = (items: readonly Item[]) => items.map((i) => i.param);

function MenuList({ menu, close, fail }: { menu: Menu; close: () => void; fail: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const shown = menu.options.filter((o) => o.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  useEffect(() => { (ref.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? ref.current?.querySelector('input'))?.focus(); }, [menu]);
  const choose = async (value: string) => {
    setBusy(true);
    try { if (await menu.choose(value)) close(); else fail("That choice could not be applied. Try again."); }
    catch (e) { fail(e instanceof Error ? e.message : "That choice could not be applied."); }
    finally { setBusy(false); }
  };
  return <div className="pf-wt-menu-shade" onPointerDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
    <div ref={ref} className="pf-wt-menu" role="dialog" aria-label={menu.label} onKeyDown={(e) => {
      if (e.key === "Escape" && !busy) { e.preventDefault(); e.stopPropagation(); close(); }
      if (e.key === "Tab") {
        const stops = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input')];
        const i = stops.indexOf(e.target as HTMLElement), next = (i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
        e.preventDefault(); stops[next]?.focus(); return;
      }
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      const options = [...ref.current!.querySelectorAll<HTMLButtonElement>('[role="option"]')];
      const i = options.indexOf(e.target as HTMLButtonElement);
      const j = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : undefined;
      if (j !== undefined && options.length) { e.preventDefault(); options[(j + options.length) % options.length]?.focus(); }
    }}>
      <label>Search {menu.label.toLowerCase()}<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <div className="pf-wt-options" role="listbox" aria-label={menu.label}>{shown.map((o) => <button key={o.value} type="button" role="option" aria-selected={menu.current === o.value} disabled={busy}
        onClick={() => void choose(o.value)}><span>{o.label}</span>{o.detail && <small>{o.detail}</small>}</button>)}</div>
      {shown.length === 0 && <p>No matching choices</p>}
      <div className="pf-wt-menu-foot">{menu.edit && <button type="button" className="pf-key" onClick={() => { close(); menu.edit!(); }}>Edit tables</button>}<button type="button" className="pf-key" disabled={busy} onClick={close}>Close</button></div>
    </div>
  </div>;
}

function RouteChoice({ bridge, param, label, options, open, disabled = false }: { bridge: ParamBridge; param: string; label: string; options: string[]; open: (menu: Menu) => void; disabled?: boolean }) {
  const v = useParam(bridge, param), p = bridge.spec.params.find((p) => p.name === param)!;
  const current = Math.round(v.gesture ?? v.base);
  return <ParamMenu bridge={bridge} param={param}><div className="pf-wt-choice">
    <button {...parameterAttributes(bridge.address, param)} type="button" className="pf-wt-chip" disabled={disabled} aria-label={`${label}: ${options[current]}`} aria-haspopup="listbox"
      onClick={(e) => open({ label, current: String(current), opener: e.currentTarget, options: options.map((label, i) => ({ value: String(i), label })), choose: (value) => bridge.set(param, clamp(Number(value), p.min, p.max)) })}>{options[current]}</button>
    <Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} />
  </div></ParamMenu>;
}

function Depth({ bridge, slot }: { bridge: ParamBridge; slot: number }) {
  const param = `mod${slot}_depth`, p = bridge.spec.params.find((p) => p.name === param)!, v = useParam(bridge, param), value = v.gesture ?? v.base;
  const drag = useRef<Drag | undefined>(undefined), lastX = useRef(0), el = useRef<HTMLDivElement>(null);
  useViewKeydown(el, (e) => { if (e.key === "Escape") { drag.current?.cancel(); drag.current = undefined; } });
  useEffect(() => () => drag.current?.cancel(), [bridge]);
  return <ParamMenu bridge={bridge} param={param}><div className="pf-wt-depth-wrap">
    <span className="pf-legend">{Math.round(value * 100)} %<Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} /></span>
    <div ref={el} {...parameterAttributes(bridge.address, param)} className="pf-wt-depth" role="slider" tabIndex={0} aria-label={`Route ${slot} depth`} aria-valuemin={-1} aria-valuemax={1} aria-valuenow={value} aria-valuetext={`${Math.round(value * 100)} %`}
      onPointerDown={(e) => { if (e.button !== 0 || drag.current) return; e.currentTarget.setPointerCapture(e.pointerId); lastX.current = e.clientX; drag.current = startDrag(bridge, param, rangeOf(p)); }}
      onPointerMove={(e) => { if (!drag.current) return; drag.current.move((e.clientX - lastX.current) / (e.currentTarget.getBoundingClientRect().height / 22 || 1), e.shiftKey); lastX.current = e.clientX; }}
      onPointerUp={() => { const d = drag.current; drag.current = undefined; void d?.end(); }}
      onPointerCancel={() => { drag.current?.cancel(); drag.current = undefined; }} onLostPointerCapture={() => { const d = drag.current; drag.current = undefined; void d?.end(); }}
      onDoubleClick={() => void resetParam(bridge, param)}
      onKeyDown={(e) => { const direction = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0; if (direction) { e.preventDefault(); void stepParam(bridge, param, rangeOf(p), direction, e.shiftKey); } }}>
      <i style={{ left: `${50 + Math.min(0, value) * 50}%`, width: `${Math.abs(value) * 50}%` }} />
    </div>
  </div></ParamMenu>;
}

export function WavetableFace({ bridge, host, history, onOpenTool, state }: WavetableFaceProps) {
  const root = useRef<HTMLDivElement>(null), stack = useRef<HTMLDivElement>(null);
  const voice = useVoiceFeed(bridge);
  const [osc, setOsc] = useState<1 | 2>(1);
  const [selectedSource, selectSource] = useState<number>();
  const [rowOrder, setRowOrder] = useState(() => matrixSlots(bridge));
  const [extraSlots, setExtraSlots] = useState(8);
  const [sourceFilter, setSourceFilter] = useState(0);
  const [sortDestination, setSortDestination] = useState(false);
  const [lfo, setLfo] = useState<LfoNumber>(1);
  const [tab, setTab] = useState(() => rememberedTab("wavetable", TAB_IDS));
  const [, refresh] = useState(0);
  useEffect(() => bridge.subscribe(() => refresh((n) => n + 1)), [bridge]);
  useEffect(() => bridge.table?.subscribe(() => refresh((n) => n + 1)), [bridge]);
  const [menu, setMenu] = useState<Menu>();
  const [fault, setFault] = useState<string>();
  const open = (m: Menu) => { setFault(undefined); setMenu(m); };
  const close = () => { menu?.opener.focus(); setMenu(undefined); };
  const drag = useRef<Drag | undefined>(undefined), lastY = useRef(0);
  useViewKeydown(stack, (e) => { if (e.key === "Escape") { drag.current?.cancel(); drag.current = undefined; } });
  useEffect(() => () => { drag.current?.cancel(); drag.current = undefined; }, [bridge, osc]);
  const posName = `osc${osc}_pos`, warpName = `osc${osc}_warp_amt`;
  useEffect(() => {
    const el = stack.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); void stepParam(bridge, warpName, rangeOf(bridge.spec.params.find((p) => p.name === warpName)!), e.deltaY < 0 ? 1 : -1, e.shiftKey); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [bridge, warpName]);
  const position = setValue(bridge, posName), posState = bridge.get(posName), applied = posState.applied;
  const kind = Math.round(liveValue(bridge, `osc${osc}_warp`)), amount = liveValue(bridge, warpName);
  const frames = bridge.table?.frames(osc), tableName = bridge.table?.name(osc) ?? "Table unavailable";
  const range = posState.modulation?.range;
  const still = prefersStill(root.current);
  const liveOsc = voice?.kind === "wavetable" && voice.active ? voice.oscillators[osc - 1] : undefined;
  const shownPos = still ? position : liveOsc?.position ?? applied ?? position;
  const raw = frames?.length ? frameAt(frames, shownPos) : undefined;
  const warped = liveOsc?.cycle ?? (frames?.length && kind !== 5 && kind !== 10 && kind !== 11 ? warpedFrame(frames, shownPos, kind, amount, liveValue(bridge, `osc${osc}_phase`)) : undefined);
  const routeTargets = WAVETABLE_TARGETS.map((target) => {
    if (target === "off") return "Off";
    const label = bridge.spec.params.find((p) => p.name === target)?.label ?? target;
    const osc = /^osc([12])_/.exec(target)?.[1];
    return osc ? `Oscillator ${osc} ${label.toLowerCase()}` : target.startsWith("amp_") ? `Amp ${label.toLowerCase()}` : target.startsWith("mod_") ? `Mod ${label.toLowerCase()}` : /^env[34]_/.test(target) ? `Envelope ${target[3]} ${label.toLowerCase()}` : /^lfo[1-4]_/.test(target) ? `LFO ${target[3]} ${label.toLowerCase()}` : label;
  });
  const control = (item: Item, label = item.label): ReactNode => {
    const options = item.param.endsWith("_warp") ? WARPS : item.param === "filter_mode" ? ["Low pass", "High pass", "Band pass", "Notch", "Ladder 24"] : item.param === "filter2_mode" ? ["Bypass", "Low pass", "High pass", "Band pass", "Notch", "Ladder 24"] : item.param.endsWith("_shape") && item.param.startsWith("lfo") ? ["Sine", "Triangle", "Saw", "Square", "Random steps", "Drawn"] : item.choices;
    const disabled = item.param.endsWith("_rate") && item.param.startsWith("lfo") ? setValue(bridge, `${item.param.slice(0, 4)}_sync`) > 0 : item.param.endsWith("_beats") && item.param.startsWith("lfo") ? setValue(bridge, `${item.param.slice(0, 4)}_sync`) !== 1 : false;
    return item.param.endsWith("_warp") ? <RouteChoice key={item.param} bridge={bridge} param={item.param} label={label} options={WARPS} open={open} /> : options ? <Segments key={item.param} bridge={bridge} param={item.param} label={label} options={options} disabled={disabled} glyphs={item.param.startsWith("lfo") && item.param.endsWith("_shape") ? ["sine", "triangle", "saw", "square", "square"] : item.param === "sub_shape" ? ["sine", "square"] : undefined} compact={item.param.endsWith("_unison") || item.param === "voices" || item.param.endsWith("_shape")} /> :
      <Knob key={item.param} bridge={bridge} param={item.param} label={label} size={item.param.endsWith("_pos") || item.param === "filter_cutoff" || item.param === "filter_resonance" ? "L" : "S"} item={{ ...item, percent: bridge.spec.params.find((p) => p.name === item.param)?.unit === undefined && !item.param.endsWith("_octave") && !item.param.endsWith("_semi") }} disabled={disabled} />;
  };
  const controls = (id: string) => {
    const items = plate(id).items!;
    const ordered = id.startsWith("lfo-") ? [...items.filter((i) => i.choices), ...items.filter((i) => !i.choices)] : items;
    return ordered.map((i) => control(i));
  };
  const section = (id: string, content: ReactNode) => <section key={id} className="pf-plate" aria-label={plate(id).title} data-plate={id}>{content}</section>;
  const envelopes = ["amp", "mod", "env3", "env4"].map((prefix) => {
    const def = plate(`${prefix}-envelope`);
    const label = prefix === "amp" ? "Amp" : prefix === "mod" ? "Mod" : `Envelope ${prefix[3]}`;
    return section(def.id, <><EnvelopeGraph bridge={bridge} params={{ attack: `${prefix}_attack`, decay: `${prefix}_decay`, sustain: `${prefix}_sustain`, release: `${prefix}_release` }} width={320} height={124} title={def.title} /><div className="pf-wt-env-controls">{def.items!.map((i) => control(i, `${label} ${i.label.toLowerCase()}`))}</div></>);
  });
  const cutoff = setValue(bridge, "filter_cutoff"), cutoffBand = filterBand(cutoff, liveValue(bridge, "filter_cutoff"));
  const railItems = [...plate("macros").items!.filter((i) => i.param !== "mod_wheel"), plate("macros").items!.find((i) => i.param === "mod_wheel")!, plate("output").items!.find((i) => i.param === "level")!];
  const voiceItems = plate("output").items!.filter((i) => i.param !== "level");
  const lfoPanel = <div className="pf-deck pf-wt-lfos">
    <div className="pf-wt-lfo-choice"><Segments sag={{ "data-sag-id": sagIds.face("lfo.choose", bridge.address) }} label="Edit LFO" options={["1", "2", "3", "4"]} index={lfo - 1} onSelect={(i) => setLfo((i + 1) as LfoNumber)} /></div>
    {([1, 2, 3, 4] as const).map((n) => {
      const prefix = `lfo${n}_`, items = plate(`lfo-${n}`).items!;
      const choices = items.filter((i) => i.choices), knobs = items.filter((i) => !i.choices);
      const beats = setValue(bridge, prefix + "beats");
      return <section key={n} className="pf-plate pf-wt-lfo-panel" aria-label={`LFO ${n}`} data-plate={`lfo-${n}`} hidden={lfo !== n}>
        <LfoEditor bridge={bridge} lfo={n} />
        <div className="pf-wt-lfo-controls">
          <div className="pf-wt-lfo-modes">{choices.map((i) => <div key={i.param} className="pf-wt-lfo-choice-control"><span className="pf-legend">{i.label}</span><RouteChoice bridge={bridge} param={i.param} label={`LFO ${n} ${i.label.toLowerCase()}`} options={[...i.choices!]} open={open} disabled={i.param.endsWith("_bars") ? setValue(bridge, prefix + "sync") !== 2 : i.param.endsWith("_anchor") ? setValue(bridge, prefix + "sync") === 0 || setValue(bridge, prefix + "mode") === 2 : false} /></div>)}</div>
          <div className="pf-wt-lfo-knobs">{knobs.map((i) => control(i, i.label))}</div>
          <button data-sag-id={sagIds.face("lfo.division", bridge.address, n)} type="button" className="pf-key pf-wt-lfo-division" disabled={setValue(bridge, prefix + "sync") !== 1} aria-haspopup="listbox"
            onClick={(e) => open({ label: `LFO ${n} note division`, opener: e.currentTarget, current: String(beats), options: LFO_DIVISIONS.map((d) => ({ value: String(d.beats), label: d.name })), choose: (value) => bridge.set(prefix + "beats", Number(value)) })}>Note division: {LFO_DIVISIONS.find((d) => Math.abs(d.beats - beats) < 1e-8)?.name ?? `${beats.toFixed(2)} beats`}</button>
        </div>
      </section>;
    })}
  </div>;
  const visibleRows = rowOrder.filter((i) => (i <= extraSlots || activeRoute(bridge, i)) && (!sourceFilter || setValue(bridge, `mod${i}_source`) === sourceFilter));
  const moveRow = (slot: number, direction: -1 | 1) => {
    const next = visibleRows[visibleRows.indexOf(slot) + direction];
    if (next !== undefined) { setSortDestination(false); setRowOrder((order) => reorderRoutes(order, slot, next)); }
  };
  const panels: TabPanel[] = [
    { id: "osc", label: "Oscillator", params: ports("oscillator-1", "oscillator-2"), content: <div className="pf-deck">{([1, 2] as const).map((n) => <section key={n} className="pf-plate" aria-label={`Oscillator ${n}`} data-plate={`oscillator-${n}`} hidden={osc !== n}><div className="pf-wt-osc-controls">{controls(`oscillator-${n}`)}</div></section>)}</div> },
    { id: "tone", label: "Sub and filter", params: ports("sub-noise", "filter", "filter-2", "filter-routing"), content: <div className="pf-deck pf-wt-tone">{section("sub-noise", controls("sub-noise"))}{section("filter", <><div className="pf-wt-filter-response" aria-label="Filter response; the pale band is the modulated cutoff"><svg viewBox="0 0 320 52" aria-hidden="true"><path d="M0 12 H320 M0 38 H320" /><line x1={cutoffBand.base} x2={cutoffBand.base} y1="4" y2="48" /><rect x={Math.min(cutoffBand.base, cutoffBand.live)} y="6" width={Math.max(2, Math.abs(cutoffBand.live - cutoffBand.base))} height="40" /><line className="is-live" x1={cutoffBand.live} x2={cutoffBand.live} y1="4" y2="48" /></svg></div>{controls("filter")}</>)}{section("filter-2", controls("filter-2"))}{section("filter-routing", controls("filter-routing"))}</div> },
    { id: "env", label: "Envelopes", params: ports("amp-envelope", "mod-envelope", "env3-envelope", "env4-envelope"), content: <div className="pf-deck pf-wt-envelopes">{envelopes}</div> },
    { id: "lfo", label: "LFOs", params: ports("lfo-1", "lfo-2", "lfo-3", "lfo-4"), content: lfoPanel },
    // Keep the persisted tab id so an older host's remembered Routes tab opens Matrix.
    { id: "routes", label: "Matrix", params: ports(...Array.from({ length: 16 }, (_, i) => `matrix-${i + 1}`)), count: routesOn(bridge), content: <div className="pf-deck"><section className="pf-plate pf-wt-routes" aria-label="Modulation matrix">
      <div className="pf-wt-matrix-tools">
        <button type="button" className="pf-key" data-sag-id={sagIds.face("matrix.add", bridge.address)} disabled={extraSlots >= 16} onClick={() => setExtraSlots((n) => Math.min(16, n + 1))}>Add row</button>
        <button type="button" className="pf-key" data-sag-id={sagIds.face("matrix.sort", bridge.address)} aria-pressed={sortDestination} onClick={() => setSortDestination((v) => !v)}>Sort by destination</button>
        <button type="button" className="pf-key" data-sag-id={sagIds.face("matrix.filter", bridge.address)} aria-haspopup="listbox" onClick={(e) => open({ label: "Filter routes by source", opener: e.currentTarget, current: String(sourceFilter), options: SOURCES.map((label, value) => ({ value: String(value), label: value === 0 ? "All sources" : label })), choose: (v) => { setSourceFilter(Number(v)); return true; } })}>{sourceFilter ? SOURCES[sourceFilter] : "All sources"}</button>
      </div>
      <table className="pf-wt-matrix-table"><thead><tr>{["Route", "Source", "Amount", "Destination", "Aux source", "Aux amount", "Curve", "Bipolar", "Bypass", "Live"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead><tbody>
        {[...rowOrder].sort((a, b) => sortDestination ? setValue(bridge, `mod${a}_target`) - setValue(bridge, `mod${b}_target`) || rowOrder.indexOf(a) - rowOrder.indexOf(b) : rowOrder.indexOf(a) - rowOrder.indexOf(b)).map((i) => {
          const dest = WAVETABLE_TARGETS[setValue(bridge, `mod${i}_target`)], applied = dest && dest !== "off" ? bridge.get(dest).applied : undefined;
          return <tr key={i} hidden={(i > extraSlots && !activeRoute(bridge, i)) || (sourceFilter > 0 && setValue(bridge, `mod${i}_source`) !== sourceFilter)} aria-label={`Route ${i}`}
            onDragOver={(e) => { if (e.dataTransfer.types.includes(MATRIX_ROW_MIME)) e.preventDefault(); }}
            onDrop={(e) => {
              if (!e.dataTransfer.types.includes(MATRIX_ROW_MIME)) return;
              e.preventDefault();
              try { const data = JSON.parse(e.dataTransfer.getData(MATRIX_ROW_MIME)); if (data.address === bridge.address) { setSortDestination(false); setRowOrder((order) => reorderRoutes(order, data.slot, i)); } } catch { /* unrelated drop */ }
            }}>
            <th scope="row"><button type="button" className="pf-key" draggable data-sag-id={sagIds.face("matrix.move", bridge.address, i)} aria-label={`Move route ${i}`} title="Drag to reorder; Alt + Up/Down moves this row"
              onDragStart={(e) => { e.dataTransfer.setData(MATRIX_ROW_MIME, JSON.stringify({ address: bridge.address, slot: i })); e.dataTransfer.effectAllowed = "move"; }}
              onKeyDown={(e) => { if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); moveRow(i, e.key === "ArrowUp" ? -1 : 1); } }}>{i}</button></th><td><RouteChoice bridge={bridge} param={`mod${i}_source`} label={`Route ${i} source`} options={SOURCES} open={open} /></td>
            <td><Depth bridge={bridge} slot={i} /></td>
            <td><RouteChoice bridge={bridge} param={`mod${i}_target`} label={`Route ${i} target`} options={routeTargets} open={open} /></td>
            <td><RouteChoice bridge={bridge} param={`mod${i}_aux_source`} label={`Route ${i} aux source`} options={SOURCES} open={open} /></td>
            <td><Knob bridge={bridge} param={`mod${i}_aux_depth`} label={`Route ${i} aux amount`} /></td>
            <td><MatrixCurve bridge={bridge} slot={i} /></td>
            <td><RouteChoice bridge={bridge} param={`mod${i}_bipolar`} label={`Route ${i} polarity`} options={["Unipolar", "Bipolar"]} open={open} /></td>
            <td><RouteChoice bridge={bridge} param={`mod${i}_bypass`} label={`Route ${i} bypass`} options={["On", "Bypassed"]} open={open} /></td>
            <td><output aria-label={`Route ${i} live destination`}>{applied === undefined ? "—" : applied.toFixed(3)}</output></td>
          </tr>;
        })}
      </tbody></table>
    </section></div> },
    { id: "voice", label: "Voice", params: names(voiceItems), content: <div className="pf-deck">{section("output", voiceItems.map((i) => control(i)))}</div> },
  ];
  useParameterReveal(bridge.address, (param) => {
    if (param.startsWith("osc1_") || param.startsWith("osc2_")) { setOsc(param.startsWith("osc2_") ? 2 : 1); setTab("osc"); }
    else { const selectedLfo = /^lfo([1-4])_/.exec(param); if (selectedLfo) setLfo(Number(selectedLfo[1]) as LfoNumber); const found = panels.find((p) => p.params.includes(param)); if (found) setTab(found.id); }
  });
  const end = () => { const d = drag.current; drag.current = undefined; void d?.end(); };
  return <ModulationContext.Provider value={matrixModulation(bridge, selectSource, selectedSource)}><div ref={root} {...stateProps("pf pf-wavetable", state, false, (posState.modulation?.cables ?? 0) > 0)} data-face="wavetable" data-host={host} style={{ "--pf-tint": TINTS.instrument } as CSSProperties}>
    <div className="pf-face-head"><span className="pf-wordmark">Wavetable</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <Glass tint={TINTS.instrument} label="Wavetable frames and warp" state={state}>
      <div className="pf-wt-glass">
        <div className="pf-wt-stack-area">
          <div className="pf-wt-glass-top"><Segments label="Oscillator on the glass" options={["Oscillator 1", "Oscillator 2"]} index={osc - 1} onSelect={(i) => { drag.current?.cancel(); drag.current = undefined; setOsc(i === 1 ? 2 : 1); }} />
            <button type="button" className="pf-key pf-wt-table" aria-label={`Choose table for oscillator ${osc}: ${tableName}`} aria-haspopup="listbox" disabled={!bridge.table}
              onClick={(e) => open({ label: "Tables", opener: e.currentTarget, current: bridge.table!.list().find((t) => t.name === tableName)?.ref, options: bridge.table!.list().map((t) => ({ value: t.ref, label: t.name, detail: `${t.frames} frames` })), choose: (ref) => pickTable(bridge, osc, ref), ...(onOpenTool ? { edit: () => onOpenTool("wavetables") } : {}) })}>{tableName}<small>{frames ? `${frames.length} frames` : ""}</small></button>
          </div>
          <ParamMenu bridge={bridge} param={posName}><div ref={stack} {...parameterAttributes(bridge.address, posName)} className="pf-wt-stack" role="slider" tabIndex={0} aria-label={`Oscillator ${osc} table position`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={position} aria-valuetext={`${Math.round(position * 100)} %`} title="Drag up or down for Position; wheel for Warp amount; double-click to reset Position"
            onPointerDown={(e) => { if (e.button !== 0 || drag.current) return; e.currentTarget.setPointerCapture(e.pointerId); lastY.current = e.clientY; drag.current = beginStackDrag(bridge, osc); }}
            onPointerMove={(e) => { if (!drag.current) return; drag.current.move((lastY.current - e.clientY) / (e.currentTarget.getBoundingClientRect().height / 300 || 1), e.shiftKey); lastY.current = e.clientY; }} onPointerUp={end} onLostPointerCapture={end}
            onPointerCancel={() => { drag.current?.cancel(); drag.current = undefined; }} onDoubleClick={() => void resetParam(bridge, posName)}
            onKeyDown={(e) => { const direction = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0; if (direction) { e.preventDefault(); void stepParam(bridge, posName, rangeOf(bridge.spec.params.find((p) => p.name === posName)!), direction, e.shiftKey); } }}>
            <svg viewBox="0 0 620 300" preserveAspectRatio="none" aria-hidden="true"><path className="pf-wt-floor" d="M28 270 L426 270 L556 155 L158 155 Z" />
              {frames?.length && Array.from({ length: Math.min(16, frames.length) }, (_, i) => i / Math.max(1, Math.min(16, frames.length) - 1)).reverse().map((p) => <path key={p} className={`pf-wt-frame${range && p >= Math.min(...range) && p <= Math.max(...range) ? " is-mod" : ""}`} d={stackTrace(frameAt(frames, p, 128), p)} />)}
              {raw && <path className="pf-wt-current" d={stackTrace(frameAt(frames!, position, 128), position)} />}
              {raw && applied !== undefined && !still && <path className="pf-wt-live" d={stackTrace(raw, clamp(applied))} />}
            </svg>
          </div></ParamMenu>
          <div className="pf-wt-stack-read"><Readout set={`${Math.round(position * 100)} %`} {...(applied !== undefined && applied !== position ? { applied: `${Math.round(applied * 100)} %` } : {})} />{frames && <span>Frame {Math.round(shownPos * (frames.length - 1)) + 1} of {frames.length}</span>}{range && <span className="pf-applied">Range {Math.round(Math.min(...range) * 100)} to {Math.round(Math.max(...range) * 100)} %</span>}{!frames && <span>Frames unavailable</span>}</div>
        </div>
        <div className="pf-wt-hear"><span className="pf-wt-hear-title">What you hear: the frame, after the warp</span><svg viewBox="0 0 300 300" aria-hidden="true">{[100, 150, 200].map((y) => <line key={y} className="pf-wt-grid" x1={14} x2={286} y1={y} y2={y} />)}{raw && <path className="pf-wt-raw" d={trace(raw, 14, 150, 272, 78)} />}{warped && <path className="pf-wt-wave" d={trace(warped, 14, 150, 272, 78)} />}</svg><div className="pf-wt-hear-read"><b>{kind ? `${WARPS[kind]} ${Math.round(amount * 100)} %` : "No warp"}</b><span>{liveOsc?.cycle ? `Played note ${voice!.note}: after warp and FM. Dashed: the raw frame` : [5, 10, 11].includes(kind) ? "Modulated waveform needs the other oscillator and a played note" : "Dashed: the frame before the warp"}</span></div></div>
      </div>
    </Glass>
    <Tabs bridge={bridge} face="wavetable" panels={panels} value={tab} onChange={setTab} state={state} rail={<Rail label="Macros and output" state={state}>{railItems.map((i) => control(i))}</Rail>} />
    <div className="pf-wt-source-strip" role="group" aria-label="Modulation sources">{CHIP_SOURCES.map((source) => <ModChip key={source.id} bridge={bridge} source={source} />)}</div>
    <p className="pf-wt-mod-hint">Drag a source to a knob, or select it and press Enter on a knob. Alt + arrows edit amount; Shift + Alt + arrows toggle polarity. Shift + F10 opens the menu.</p>
    <KeyStrip bridge={bridge} />
    {menu && <MenuList menu={menu} close={close} fail={setFault} />}
    {fault && <div className="pf-wt-fault" role="alert">{fault}<button className="pf-key" type="button" onClick={() => setFault(undefined)}>Close</button></div>}
  </div></ModulationContext.Provider>;
}
