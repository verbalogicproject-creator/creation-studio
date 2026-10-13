import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { CANVAS_FEEDBACK_MAX_GAIN, type CanvasMacroTarget, type Command } from "@creation-studio/synth";
import type { ParamBridge } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { TINTS } from "../manifest.ts";
import { Knob } from "../kit/Knob.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { SpectrumGlass } from "../kit/Spectrum.tsx";
import { sagIds } from "../kit/sag.ts";
import { CHAINCANVAS_LAYOUT } from "../layouts/instruments.ts";
import type { CanvasHost } from "./host.ts";
import {
  CANVAS_MACROS, IN, OUT, addEffectCommand, addMenu, audioPorts, branchCommand, bypassCommand, canvasDataCommand, connectCommand,
  defaultTarget, disconnectCommand, fitViewport, isLoop, layoutOf, loopEdgeCommand, loopPath, mappableParams, midpoint, msToSamples, portPoint, readCanvas,
  removeNodeCommands, samplesToMs, withMacroName, withMacroTarget, withMix, withPos, withSolo, withTargetEdit, withoutTarget, wirePath, worldPoint, zoomViewport,
  type CatalogEntry, type End, type Point, type Viewport,
} from "./model.ts";

export type ChainCanvasFaceProps = FaceProps & { canvas?: CanvasHost };

const STAGE = { w: 760, h: 330 };
const BAND_NAMES: Record<string, string> = { out: "low", out2: "mid", out3: "high" };
const portLabel = (module: string, port: string, count: number) => module === "crossover" ? BAND_NAMES[port] ?? port : count > 1 ? port : "";

/** The host a bare bridge gets (a test, or a window with no song behind it): an empty canvas that edits nothing. */
const NO_HOST = (bridge: ParamBridge): CanvasHost => ({
  ref: { owner: { kind: "master" }, patch: "inserts", canvas: "cc" }, module: { id: bridge.spec.id, version: bridge.spec.version }, data: {}, params: {},
  catalog: [], specOf: () => undefined, edit: () => false, openNode: () => undefined,
});

function EffectMenu({ label, entries, onPick, address, action, disabled }: { label: string; entries: readonly CatalogEntry[]; onPick: (entry: CatalogEntry) => void; address: string; action: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return <span className="pf-cc-menu-wrap">
    <button type="button" className="pf-key" data-sag-id={sagIds.face(action, address)} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((v) => !v)}>{label}</button>
    {open && <div className="pf-cc-menu" role="menu" aria-label={label}>{entries.map((e) =>
      <button type="button" role="menuitem" key={e.id} data-sag-id={sagIds.face(`${action}.choose`, address, e.id)} onClick={() => { setOpen(false); onPick(e); }}>{e.name}</button>)}
    </div>}
  </span>;
}

/** A number written on blur or Enter, so a typed value is one edit. */
function NumberEntry({ value, onCommit, label, min, max, step = "any", sag }: { value: number; onCommit: (v: number) => void; label: string; min?: number; max?: number; step?: number | "any"; sag: string }) {
  const [text, setText] = useState(String(Math.round(value * 1000) / 1000));
  useEffect(() => setText(String(Math.round(value * 1000) / 1000)), [value]);
  const commit = () => { const v = Number(text); if (Number.isFinite(v) && v !== value) onCommit(v); else setText(String(Math.round(value * 1000) / 1000)); };
  return <input className="pf-entry pf-cc-number" type="number" aria-label={label} data-sag-id={sag} value={text} {...(min === undefined ? {} : { min })} {...(max === undefined ? {} : { max })} step={step}
    onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setText(String(value)); }} />;
}

/** A slider that previews while it moves and writes once, when it is let go (one undo step per gesture). */
function Slider({ value, min, max, step, label, onCommit, sag, className }: { value: number; min: number; max: number; step: number; label: string; onCommit: (v: number) => void; sag: string; className?: string }) {
  const [draft, setDraft] = useState<number | undefined>(undefined);
  const shown = draft ?? value;
  const done = () => { if (draft !== undefined && draft !== value) onCommit(draft); setDraft(undefined); };
  return <input type="range" className={className} aria-label={label} data-sag-id={sag} min={min} max={max} step={step} value={shown}
    onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={done} onKeyUp={done} onBlur={done} />;
}

export function ChainCanvasFace({ bridge, host: faceHost, history, canvas }: ChainCanvasFaceProps) {
  const host = useMemo(() => canvas ?? NO_HOST(bridge), [canvas, bridge]);
  const hostRef = useRef(host); hostRef.current = host;
  const data = useMemo(() => readCanvas(host.data), [host.data]);
  const address = bridge.address;
  const [drag, setDrag] = useState<{ id: string; pos: Point } | undefined>(undefined);
  const layout = useMemo(() => layoutOf(data, host.specOf, drag ? { [drag.id]: drag.pos } : {}), [data, host, drag]);
  const [view, setView] = useState<Viewport>(() => fitViewport(Object.values(layoutOf(data, host.specOf)), STAGE.w, STAGE.h));
  const viewRef = useRef(view); viewRef.current = view;
  const [selected, setSelected] = useState<{ kind: "node" | "edge"; id: string } | undefined>(undefined);
  const [link, setLink] = useState<{ from: End; at: Point } | undefined>(undefined);
  const [armed, setArmed] = useState<End | undefined>(undefined);
  const hoverIn = useRef<End | undefined>(undefined);
  const [mapping, setMapping] = useState<number | undefined>(undefined);
  const [hoverEdge, setHoverEdge] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const stage = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = (label: string, make: () => Command[]) => {
    try { setProblem(undefined); return host.edit(label, make()); }
    catch (error) { setProblem(error instanceof Error ? error.message : "That edit was refused."); return false; }
  };
  const writeData = (label: string, next: Record<string, unknown>) => run(label, () => [canvasDataCommand(host.ref, host.module, host.params, next)]);
  const nameOf = (id: string) => id === IN ? "In" : id === OUT ? "Out" : host.specOf(data.graph.nodes.find((n) => n.id === id)?.module.id ?? "")?.name ?? id;
  const worldAt = (clientX: number, clientY: number): Point => {
    const box = stage.current?.getBoundingClientRect();
    return worldPoint({ x: clientX - (box?.left ?? 0), y: clientY - (box?.top ?? 0) }, viewRef.current);
  };

  // The wheel zooms around the pointer. It needs a listener that may stop the page from scrolling.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      setView((v) => zoomViewport(v, { x: e.clientX - box.left, y: e.clientY - box.top }, e.deltaY));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // At most one hover tap at a time: the spectrum of the cable under the pointer, after a short rest.
  const hoverBridge = useMemo(() => hoverEdge === undefined ? undefined : ({
    analysis: { watch: () => hostRef.current.tap?.(hoverEdge) },
  } as unknown as ParamBridge), [hoverEdge]);
  const enterEdge = (id: string) => { clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => setHoverEdge(id), 160); };
  const leaveEdge = () => { clearTimeout(hoverTimer.current); setHoverEdge(undefined); };
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  // ----- gestures -----

  const startNodeDrag = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input")) return;
    setSelected({ kind: "node", id });
    const rect = layout[id]!, start = { x: e.clientX, y: e.clientY };
    let last = { x: rect.x, y: rect.y }, moved = false;
    const move = (ev: PointerEvent) => {
      const s = viewRef.current.scale;
      last = { x: rect.x + (ev.clientX - start.x) / s, y: rect.y + (ev.clientY - start.y) / s };
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 3) moved = true;
      if (moved) setDrag({ id, pos: last });
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      setDrag(undefined);
      if (moved) writeData(`Move ${nameOf(id)}`, withPos(host.data, id, last));
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const connect = (from: End, to: End) => {
    setArmed(undefined);
    try {
      const { command, loop } = connectCommand(host.ref, data, host.specOf, from, to);
      setProblem(undefined);
      host.edit(loop ? "Add feedback cable" : "Connect", [command]);
    } catch (error) { setProblem(error instanceof Error ? error.message : "Those ports cannot be connected."); }
  };

  const startLink = (e: ReactPointerEvent, from: End) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const start = { x: e.clientX, y: e.clientY };
    let far = false;
    setLink({ from, at: worldAt(e.clientX, e.clientY) });
    const move = (ev: PointerEvent) => { if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 4) far = true; setLink({ from, at: worldAt(ev.clientX, ev.clientY) }); };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      setLink(undefined);
      const target = hoverIn.current;
      if (far && target) connect(from, target);
      else if (!far) setArmed((a) => a && a.node === from.node && a.port === from.port ? undefined : from);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const startPan = (e: ReactPointerEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains("pf-cc-world") && (e.target as Element).tagName !== "svg") return;
    setSelected(undefined); setArmed(undefined);
    const start = { x: e.clientX, y: e.clientY }, from = viewRef.current;
    const move = (ev: PointerEvent) => setView({ ...from, x: from.x + ev.clientX - start.x, y: from.y + ev.clientY - start.y });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const fit = () => setView(fitViewport(Object.values(layout), STAGE.w, STAGE.h));
  const zoom = (delta: number) => setView((v) => zoomViewport(v, { x: STAGE.w / 2, y: STAGE.h / 2 }, delta));

  // ----- node actions -----

  const addEffect = (entry: CatalogEntry, onEdge?: string) => {
    const { command } = addEffectCommand(host.ref, data, entry, onEdge);
    run(`Add ${entry.name}`, () => [command]);
  };
  const blend = host.catalog.find((m) => m.id === "blend");
  const selectedEdge = selected?.kind === "edge" ? data.graph.edges.find((e) => e.id === selected.id) : undefined;
  const selectedNode = selected?.kind === "node" ? data.graph.nodes.find((n) => n.id === selected.id) : undefined;
  const menu = addMenu(host.catalog);
  const mixOf = (id: string) => data.mix[id] ?? 1;
  const macro = (slot: number) => data.macros.find((m) => m.slot === slot);

  const toggleTarget = (nodeId: string, param: string) => {
    if (mapping === undefined) return;
    const node = data.graph.nodes.find((n) => n.id === nodeId), spec = node && host.specOf(node.module.id), p = spec?.params.find((x) => x.name === param);
    if (!node || !p) return;
    const target: CanvasMacroTarget = defaultTarget(nodeId, p, node.state.params[param]);
    writeData(`Map macro ${mapping} to ${spec!.name} ${p.label ?? p.name}`, withMacroTarget(host.data, mapping, target));
  };
  const mapped = (nodeId: string, param: string) => macro(mapping ?? 0)?.targets.some((t) => t.node === nodeId && t.param === param) ?? false;

  const edgeEnds = (e: (typeof data.graph.edges)[number]) => {
    const fromRect = layout[e.from.node], toRect = layout[e.to.node];
    if (!fromRect || !toRect || !("port" in e.to)) return undefined;
    const fromSpec = host.specOf(data.graph.nodes.find((n) => n.id === e.from.node)?.module.id ?? ""), toSpec = host.specOf(data.graph.nodes.find((n) => n.id === e.to.node)?.module.id ?? "");
    return {
      a: portPoint(fromRect, fromSpec?.ports ?? [], e.from.port, "out", e.from.node === IN),
      b: portPoint(toRect, toSpec?.ports ?? [], e.to.port, "in", e.to.node === OUT),
    };
  };

  const tint = TINTS.chaincanvas;
  const tapped = hoverEdge === undefined ? undefined : data.graph.edges.find((e) => e.id === hoverEdge);
  const tappedEnds = tapped ? edgeEnds(tapped) : undefined;

  return <div className="pf pf-chaincanvas" data-face="chaincanvas" data-host={faceHost} style={{ "--pf-tint": tint } as CSSProperties}>
    <div className="pf-face-head"><span className="pf-wordmark">Chain Canvas</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>

    <div className="pf-cc-toolbar" role="toolbar" aria-label="Canvas tools">
      <EffectMenu label="Add effect" entries={menu} address={address} action="cc.add" onPick={(e) => addEffect(e, selectedEdge?.kind === "audio" ? selectedEdge.id : undefined)} />
      <button type="button" className="pf-key" data-sag-id={sagIds.face("cc.fit", address)} onClick={fit}>Fit</button>
      <button type="button" className="pf-key" data-sag-id={sagIds.face("cc.zoom-out", address)} aria-label="Zoom out" onClick={() => zoom(200)}>-</button>
      <button type="button" className="pf-key" data-sag-id={sagIds.face("cc.zoom-in", address)} aria-label="Zoom in" onClick={() => zoom(-200)}>+</button>
      <span className="pf-cc-hint" role="status">{problem ?? (armed ? `Choose an input for ${nameOf(armed.node)}.` : mapping !== undefined ? `Mapping macro ${mapping}: choose the parameters it moves.` : selectedEdge ? "Cable selected: a new effect goes on it." : "Drag from an output to an input. Drag back to an earlier effect for a feedback loop.")}</span>
    </div>

    <div className="pf-cc-stage" ref={stage} data-mapping={mapping} onPointerDown={startPan} aria-label="Chain Canvas graph" role="group">
      <div className="pf-cc-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        <svg className="pf-cc-cables" width="1" height="1" overflow="visible" aria-hidden="false">
          {data.graph.edges.filter((e) => e.kind === "audio").map((e) => {
            const ends = edgeEnds(e);
            if (!ends) return null;
            const loop = isLoop(e), d = loop ? loopPath(ends.a, ends.b) : wirePath(ends.a, ends.b), mid = midpoint(ends.a, ends.b);
            return <g key={e.id} className={`pf-cc-cable${loop ? " is-loop" : ""}${selected?.kind === "edge" && selected.id === e.id ? " is-selected" : ""}`} data-edge={e.id} data-loop={loop}>
              <path className="pf-cc-cable-line" d={d} />
              <path className="pf-cc-cable-hit" d={d} role="button" tabIndex={0} data-sag-id={sagIds.face("cc.cable", address, e.id)} aria-label={`Cable from ${nameOf(e.from.node)} to ${nameOf(e.to.node)}${loop ? ", feedback loop" : ""}`}
                onClick={(ev) => { ev.stopPropagation(); setSelected({ kind: "edge", id: e.id }); }} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") setSelected({ kind: "edge", id: e.id }); if (ev.key === "Delete") run("Delete cable", () => [disconnectCommand(host.ref, e.id)]); }}
                onPointerEnter={() => enterEdge(e.id)} onPointerLeave={leaveEdge} onFocus={() => enterEdge(e.id)} onBlur={leaveEdge} />
              {loop && <text className="pf-cc-loop-label" x={mid.x} y={Math.max(ends.a.y, ends.b.y) + 70}>{`loop ${(e.gain ?? 1).toFixed(2)}`}</text>}
            </g>;
          })}
          {link && (() => { const r = layout[link.from.node]; if (!r) return null; const spec = host.specOf(data.graph.nodes.find((n) => n.id === link.from.node)?.module.id ?? ""); return <path className="pf-cc-link" d={wirePath(portPoint(r, spec?.ports ?? [], link.from.port, "out", link.from.node === IN), link.at)} />; })()}
        </svg>

        {[IN, OUT].map((id) => <div key={id} className={`pf-cc-end is-${id}`} data-end={id} style={{ left: layout[id]!.x, top: layout[id]!.y, width: layout[id]!.w, height: layout[id]!.h }}>
          <span className="pf-cc-end-name">{id === IN ? "In" : "Out"}</span>
          {id === IN
            ? <button type="button" className={`pf-cc-port is-out${armed?.node === IN ? " is-armed" : ""}`} data-cc-port={`${IN}:out`} data-sag-id={sagIds.face("cc.port", address, `${IN}:out`)} aria-label="Canvas input, output port" aria-pressed={armed?.node === IN}
                onPointerDown={(e) => startLink(e, { node: IN, port: "out" })} onClick={(e) => { if (e.detail === 0) setArmed({ node: IN, port: "out" }); }} />
            : <button type="button" className="pf-cc-port is-in" data-cc-port={`${OUT}:in`} data-sag-id={sagIds.face("cc.port", address, `${OUT}:in`)} aria-label="Canvas output, input port"
                onPointerEnter={() => { hoverIn.current = { node: OUT, port: "in" }; }} onPointerLeave={() => { hoverIn.current = undefined; }} onClick={() => armed && connect(armed, { node: OUT, port: "in" })} />}
        </div>)}

        {data.graph.nodes.map((n) => {
          const spec = host.specOf(n.module.id), rect = layout[n.id]!;
          const ins = audioPorts(spec, "in"), outs = audioPorts(spec, "out");
          const isSolo = data.solo === n.id, name = spec?.name ?? n.module.id;
          const picked = selected?.kind === "node" && selected.id === n.id;
          return <div key={n.id} className={`pf-cc-node${picked ? " is-selected" : ""}${n.bypass ? " is-bypassed" : ""}${isSolo ? " is-solo" : ""}`} data-node={n.id} data-module={n.module.id}
            style={{ left: rect.x, top: rect.y, width: rect.w, minHeight: rect.h }} onDoubleClick={() => host.openNode(n.id)}>
            <div className="pf-cc-node-head" onPointerDown={(e) => startNodeDrag(e, n.id)}>
              <button type="button" className="pf-cc-lamp" data-sag-id={sagIds.face("cc.bypass", address, n.id)} aria-label={`Bypass ${name}`} aria-pressed={n.bypass}
                onClick={() => run(`${name} ${n.bypass ? "on" : "bypass"}`, () => [bypassCommand(host.ref, n.id, !n.bypass)])} />
              <span className="pf-cc-name" title={`${name}, double-click to open`}>{name}</span>
              <button type="button" className="pf-cc-solo" data-sag-id={sagIds.face("cc.solo", address, n.id)} aria-label={`Solo ${name}`} aria-pressed={isSolo}
                onClick={() => writeData(isSolo ? "Solo off" : `Solo ${name}`, withSolo(host.data, isSolo ? undefined : n.id))}>Solo</button>
            </div>
            <label className="pf-cc-mix"><span>Mix</span>
              <Slider className="pf-cc-mix-slider" value={mixOf(n.id)} min={0} max={1} step={0.01} label={`Mix of ${name}`} sag={sagIds.face("cc.mix", address, n.id)}
                onCommit={(v) => writeData(`${name} mix`, withMix(host.data, n.id, v))} />
              <span className="pf-cc-mix-value">{Math.round(mixOf(n.id) * 100)} %</span></label>
            {ins.map((p, i) => <button type="button" key={`in-${p.name}`} className="pf-cc-port is-in" style={{ top: 58 + i * 20 - 7 }} data-cc-port={`${n.id}:${p.name}`} data-sag-id={sagIds.face("cc.port", address, `${n.id}:${p.name}`)}
              aria-label={`${name} input ${p.name}`} onPointerEnter={() => { hoverIn.current = { node: n.id, port: p.name }; }} onPointerLeave={() => { hoverIn.current = undefined; }}
              onClick={() => armed && connect(armed, { node: n.id, port: p.name })}><span className="pf-cc-port-label">{portLabel(n.module.id, p.name, ins.length)}</span></button>)}
            {outs.map((p, i) => <button type="button" key={`out-${p.name}`} className={`pf-cc-port is-out${armed?.node === n.id && armed.port === p.name ? " is-armed" : ""}`} style={{ top: 58 + i * 20 - 7 }}
              data-cc-port={`${n.id}:${p.name}`} data-sag-id={sagIds.face("cc.port", address, `${n.id}:${p.name}`)} aria-label={`${name} output ${BAND_NAMES[p.name] && n.module.id === "crossover" ? BAND_NAMES[p.name] : p.name}`}
              aria-pressed={armed?.node === n.id && armed.port === p.name} onPointerDown={(e) => startLink(e, { node: n.id, port: p.name })} onClick={(e) => { if (e.detail === 0) setArmed({ node: n.id, port: p.name }); }}>
              <span className="pf-cc-port-label">{portLabel(n.module.id, p.name, outs.length)}</span></button>)}
            {mapping !== undefined && <div className="pf-cc-params" role="group" aria-label={`${name} parameters`}>
              {mappableParams(spec).map((p) => <button type="button" key={p.name} className="pf-cc-chip" aria-pressed={mapped(n.id, p.name)} data-sag-id={sagIds.face("cc.map", address, `${n.id}:${p.name}`)}
                onClick={() => toggleTarget(n.id, p.name)}>{p.label ?? p.name}</button>)}
            </div>}
          </div>;
        })}

        {data.graph.nodes.length === 0 && <p className="pf-cc-empty" style={{ left: layout[IN]!.x + 120, top: layout[IN]!.y }}>Empty canvas. Add an effect, or wire In straight to Out.</p>}
        {hoverBridge && tappedEnds && <div className="pf-cc-tap" role="img" aria-label="Spectrum at this cable" style={{ left: midpoint(tappedEnds.a, tappedEnds.b).x - 90, top: midpoint(tappedEnds.a, tappedEnds.b).y - 118 }}>
          <div className="pf-cc-tap-glass"><SpectrumGlass key={hoverEdge} bridge={hoverBridge} /></div>
          {!host.tap && <span className="pf-cc-tap-note">The spectrum tap needs the canvas engine.</span>}
        </div>}
      </div>
    </div>

    <div className="pf-cc-inspector" aria-live="polite">
      {selectedEdge && <>
        <span className="pf-cc-inspector-name">{`Cable from ${nameOf(selectedEdge.from.node)} to ${nameOf(selectedEdge.to.node)}`}{isLoop(selectedEdge) ? ", feedback loop" : ""}</span>
        <button type="button" className="pf-key" data-sag-id={sagIds.face("cc.cable.delete", address, selectedEdge.id)} onClick={() => { run("Delete cable", () => [disconnectCommand(host.ref, selectedEdge.id)]); setSelected(undefined); }}>Delete cable</button>
        <EffectMenu label="Effect on cable" entries={menu} address={address} action="cc.cable.insert" onPick={(e) => addEffect(e, selectedEdge.id)} />
        <EffectMenu label="Parallel branch" entries={menu} address={address} action="cc.cable.branch" disabled={!blend}
          onPick={(e) => run(`Branch ${e.name}`, () => [branchCommand(host.ref, data, selectedEdge.id, e, blend!.version)])} />
        {isLoop(selectedEdge) && <>
          <label className="pf-cc-field"><span>Loop gain</span>
            <Slider value={selectedEdge.gain ?? 1} min={0} max={CANVAS_FEEDBACK_MAX_GAIN} step={0.01} label="Loop gain" sag={sagIds.face("cc.loop.gain", address, selectedEdge.id)}
              onCommit={(v) => run("Loop gain", () => [loopEdgeCommand(host.ref, selectedEdge.id, { gain: v })])} />
            <span className="pf-cc-mix-value">{(selectedEdge.gain ?? 1).toFixed(2)}</span></label>
          <label className="pf-cc-field"><span>Loop delay</span>
            <NumberEntry value={Math.round(samplesToMs(selectedEdge.delaySamples) * 1000) / 1000} label="Loop delay in milliseconds" min={0} sag={sagIds.face("cc.loop.delay", address, selectedEdge.id)}
              onCommit={(ms) => run("Loop delay", () => [loopEdgeCommand(host.ref, selectedEdge.id, { delaySamples: msToSamples(ms) })])} />
            <span className="pf-cc-mix-value">{`ms, ${selectedEdge.delaySamples} samples`}</span></label>
        </>}
      </>}
      {selectedNode && <>
        <span className="pf-cc-inspector-name">{nameOf(selectedNode.id)}</span>
        <button type="button" className="pf-key" data-sag-id={sagIds.face("cc.node.open", address, selectedNode.id)} onClick={() => host.openNode(selectedNode.id)}>Open face</button>
        <button type="button" className="pf-key" data-sag-id={sagIds.face("cc.node.remove", address, selectedNode.id)}
          onClick={() => { run(`Remove ${nameOf(selectedNode.id)}`, () => removeNodeCommands(host.ref, host.module, host.params, host.data, selectedNode.id)); setSelected(undefined); }}>Remove</button>
      </>}
      {!selectedEdge && !selectedNode && <span className="pf-cc-inspector-name">Select a cable or an effect. Double-click an effect to open its own face.</span>}
    </div>

    <div className="pf-cc-macros" role="group" aria-label="Macros">
      {Array.from({ length: CANVAS_MACROS }, (_, i) => i + 1).map((slot) => {
        const m = macro(slot);
        return <div key={slot} className={`pf-cc-macro${mapping === slot ? " is-mapping" : ""}`} data-macro={slot}>
          <Knob bridge={bridge} param={`macro${slot}`} label={m?.name || `Macro ${slot}`} item={{ percent: true }} size="S" />
          <input key={m?.name ?? ""} className="pf-entry pf-cc-macro-name" aria-label={`Macro ${slot} name`} data-sag-id={sagIds.face("cc.macro.name", address, slot)} defaultValue={m?.name ?? ""} placeholder={`Macro ${slot}`} maxLength={40}
            onBlur={(e) => { if (e.target.value !== (m?.name ?? "")) writeData(`Name macro ${slot}`, withMacroName(host.data, slot, e.target.value)); }} />
          <button type="button" className="pf-key" data-sag-id={sagIds.face("cc.macro.map", address, slot)} aria-pressed={mapping === slot} onClick={() => setMapping(mapping === slot ? undefined : slot)}>
            {`Map${m?.targets.length ? ` (${m.targets.length})` : ""}`}</button>
        </div>;
      })}
    </div>

    {mapping !== undefined && <div className="pf-cc-targets" role="group" aria-label={`Targets of macro ${mapping}`}>
      {(macro(mapping)?.targets ?? []).length === 0 && <span className="pf-cc-inspector-name">No targets yet. Choose parameters on the effects above.</span>}
      {(macro(mapping)?.targets ?? []).map((t, i) => <div className="pf-cc-target" key={`${t.node}:${t.param}`} data-target={`${t.node}:${t.param}`}>
        <span className="pf-cc-target-name">{`${nameOf(t.node)} ${host.specOf(data.graph.nodes.find((n) => n.id === t.node)?.module.id ?? "")?.params.find((p) => p.name === t.param)?.label ?? t.param}`}</span>
        <label className="pf-cc-field"><span>From</span><NumberEntry value={t.min} label={`Minimum of ${t.node} ${t.param}`} sag={sagIds.face("cc.target.min", address, `${mapping}:${i}`)} onCommit={(v) => writeData("Macro range", withTargetEdit(host.data, mapping, i, { min: v }))} /></label>
        <label className="pf-cc-field"><span>To</span><NumberEntry value={t.max} label={`Maximum of ${t.node} ${t.param}`} sag={sagIds.face("cc.target.max", address, `${mapping}:${i}`)} onCommit={(v) => writeData("Macro range", withTargetEdit(host.data, mapping, i, { max: v }))} /></label>
        <button type="button" className="pf-key" aria-pressed={t.invert} data-sag-id={sagIds.face("cc.target.invert", address, `${mapping}:${i}`)} onClick={() => writeData("Macro invert", withTargetEdit(host.data, mapping, i, { invert: !t.invert }))}>Invert</button>
        <button type="button" className="pf-key" aria-label={`Remove target ${t.node} ${t.param}`} data-sag-id={sagIds.face("cc.target.remove", address, `${mapping}:${i}`)} onClick={() => writeData("Remove macro target", withoutTarget(host.data, mapping, i))}>Remove</button>
      </div>)}
    </div>}

    <div className="pf-deck">{CHAINCANVAS_LAYOUT.plates.filter((p) => p.id === "canvas").map((plate) => <section key={plate.id} className="pf-plate" aria-label={plate.title} data-plate={plate.id}>
      {plate.items!.map((item) => <Knob key={item.param} bridge={bridge} param={item.param} label={item.label} item={item} size="S" />)}
    </section>)}</div>
  </div>;
}
