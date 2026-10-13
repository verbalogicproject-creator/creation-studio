import { useEffect, useId, useRef, useState } from "react";
import type { ParamBridge } from "../../bridge.ts";
import { Segments } from "../../kit/index.ts";
import { sagIds } from "../../kit/sag.ts";
import { useViewKeydown } from "../../kit/realm.ts";
import { setValue } from "./model.ts";
import { commitLfoDrawing, lfoDrawingOf, lfoPreset, lfoPreview, LFO_PRESETS, moveLfoPoint, paintLfoPoint, paintLfoStroke, removeLfoPoint, snapLfoPhase, type LfoGrid, type LfoNumber, type LfoShape, type LfoTableView } from "./lfo-model.ts";

type Position = { phase: number; value: number };
type Stroke = { pointer: number; before: LfoShape; shape: LfoShape; last: Position; index?: number };
const GRIDS = [4, 8, 16, 32] as const;
const EMPTY: LfoShape = { points: [] };
const same = (a: LfoShape, b: LfoShape) => JSON.stringify(a) === JSON.stringify(b);

/** Only pointer-up commits a stroke. All moves are local painted-model previews. */
export function LfoEditor({ bridge, lfo }: { bridge: ParamBridge; lfo: LfoNumber }) {
  const [grid, setGrid] = useState<LfoGrid>(16), [draft, setDraft] = useState<LfoShape>();
  const [selected, setSelected] = useState(0), [presets, setPresets] = useState(false);
  const [busy, setBusy] = useState(false), [fault, setFault] = useState<string>();
  const [, refresh] = useState(0);
  const stroke = useRef<Stroke | undefined>(undefined), writing = useRef(false), mounted = useRef(true);
  const canvas = useRef<SVGSVGElement>(null), presetButton = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const instructions = useId();
  const reader = (bridge.table as LfoTableView | undefined)?.lfoShape;
  const editable = typeof reader === "function";
  const saved = lfoDrawingOf(bridge, lfo) ?? EMPTY, shape = draft ?? saved;
  const savedKey = JSON.stringify(saved);
  const kind = draft ? 5 : Math.round(setValue(bridge, `lfo${lfo}_shape`));
  useEffect(() => bridge.subscribe(() => refresh((n) => n + 1)), [bridge]);
  useEffect(() => bridge.table?.subscribe(() => refresh((n) => n + 1)), [bridge]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stroke.current = undefined; }; }, []);
  useEffect(() => { stroke.current = undefined; setDraft(undefined); setSelected(0); }, [bridge, lfo]);
  useEffect(() => {
    // An external preset/undo cancels a stroke rather than overwriting that
    // new drawing. Our own commits keep the selected point for keyboard edits.
    if (stroke.current) { stroke.current = undefined; setDraft(undefined); }
    setSelected((i) => Math.max(0, Math.min(i, saved.points.length - 1)));
  }, [savedKey]);
  useEffect(() => { if (presets) menu.current?.querySelector<HTMLButtonElement>("button")?.focus(); }, [presets]);
  const id = (action: string) => sagIds.face(`lfo.${action}`, bridge.address, lfo);
  const closePresets = () => { setPresets(false); presetButton.current?.focus(); };
  const save = async (next: LfoShape) => {
    if (!editable || writing.current) return;
    writing.current = true; setBusy(true); setFault(undefined); setDraft(next);
    try { if (!await commitLfoDrawing(bridge, lfo, next) && mounted.current) setFault("The shape could not be saved."); }
    catch (e) { if (mounted.current) setFault(e instanceof Error ? e.message : "The shape could not be saved."); }
    finally { writing.current = false; if (mounted.current) { setBusy(false); setDraft(undefined); } }
  };
  const position = (e: { currentTarget: SVGSVGElement; clientX: number; clientY: number }): Position => {
    const r = e.currentTarget.getBoundingClientRect();
    return { phase: Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))), value: Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / Math.max(1, r.height))) };
  };
  const hit = (at: Position, el: SVGSVGElement): number => {
    const rect = el.getBoundingClientRect(); let best = -1, distance = 11;
    shape.points.forEach((p, i) => { const d = Math.hypot((p.beat - at.phase) * rect.width, (p.value - at.value) * rect.height); if (d < distance) { best = i; distance = d; } });
    return best;
  };
  const cancel = () => { stroke.current = undefined; setDraft(undefined); };
  useViewKeydown(canvas, (e) => { if (e.key === "Escape" && stroke.current) cancel(); });
  const end = (pointer: number) => {
    const s = stroke.current;
    if (!s || s.pointer !== pointer) return;
    stroke.current = undefined;
    if (!same(s.before, s.shape)) void save(s.shape); else setDraft(undefined);
  };
  const remove = (index: number) => { cancel(); if (index >= 0 && index < shape.points.length) { setSelected(Math.max(0, index - 1)); void save(removeLfoPoint(shape, index)); } };
  const add = () => {
    const phase = shape.points.length ? (shape.points[Math.min(selected, shape.points.length - 1)]!.beat + 1 / grid) % 1 : .5;
    const next = paintLfoPoint(shape, phase, .5, grid);
    setSelected(next.points.findIndex((p) => p.beat === snapLfoPhase(phase, grid))); void save(next);
  };
  return <div className="pf-wt-lfo-editor" aria-label={`LFO ${lfo} curve editor`}>
    <div className="pf-wt-lfo-tools">
      <Segments sag={{ "data-sag-id": id("grid") }} label="Snap" options={GRIDS.map(String)} index={GRIDS.indexOf(grid)} onSelect={(i) => setGrid(GRIDS[i]!)} disabled={busy} />
      <button ref={presetButton} data-sag-id={id("presets")} className="pf-key" type="button" aria-haspopup="menu" aria-expanded={presets} disabled={!editable || busy} onClick={() => setPresets((on) => !on)}>Shapes</button>
      <button data-sag-id={id("add")} className="pf-key" type="button" disabled={!editable || busy} onClick={add}>Add point</button>
      <button data-sag-id={id("remove")} className="pf-key" type="button" disabled={!editable || busy || !shape.points.length} onClick={() => remove(selected)}>Remove</button>
    </div>
    <svg ref={canvas} data-sag-id={id("draw")} className="pf-wt-lfo-grid" viewBox="0 0 320 120" preserveAspectRatio="none" role="group" tabIndex={0}
      aria-label={`LFO ${lfo} one-cycle shape`} aria-describedby={instructions} aria-disabled={!editable || busy}
      onPointerDown={(e) => {
        if (!editable || busy || e.button !== 0 || e.detail === 2 || stroke.current) return;
        e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId);
        const at = position(e), index = kind === 5 ? hit(at, e.currentTarget) : -1;
        const next = index < 0 ? paintLfoPoint(shape, at.phase, at.value, grid, e.shiftKey) : shape;
        setSelected(index < 0 ? next.points.findIndex((p) => p.beat === snapLfoPhase(at.phase, grid)) : index);
        stroke.current = { pointer: e.pointerId, before: shape, shape: next, last: at, ...(index >= 0 ? { index } : {}) }; setDraft(next);
      }}
      onPointerMove={(e) => {
        const s = stroke.current; if (!s || s.pointer !== e.pointerId) return;
        const at = position(e);
        s.shape = s.index === undefined ? paintLfoStroke(s.shape, s.last, at, grid, e.shiftKey) : moveLfoPoint(s.shape, s.index, at.phase, at.value, grid, e.shiftKey);
        const index = s.shape.points.findIndex((p) => p.beat === snapLfoPhase(at.phase, grid));
        if (s.index !== undefined) s.index = index;
        s.last = at; setSelected(index); setDraft(s.shape);
      }}
      onPointerUp={(e) => end(e.pointerId)} onPointerCancel={cancel} onLostPointerCapture={() => { if (stroke.current) cancel(); }}
      onContextMenu={(e) => { e.preventDefault(); if (editable && !busy) remove(hit(position(e), e.currentTarget)); }}
      onDoubleClick={(e) => { e.preventDefault(); if (editable && !busy) remove(hit(position(e), e.currentTarget)); }}
      onKeyDown={(e) => {
        if (["Escape", "Enter", "Insert", "Delete", "Backspace", "Home", "End", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "h", "H"].includes(e.key)) e.stopPropagation();
        if (e.key === "Escape") { e.preventDefault(); cancel(); return; }
        if (!editable || busy || stroke.current) return;
        if (e.key === "Enter" || e.key === "Insert") { e.preventDefault(); add(); return; }
        if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(selected); return; }
        const p = shape.points[selected]; if (!p) return;
        if (e.key === "Home" || e.key === "End") { e.preventDefault(); setSelected(e.key === "Home" ? 0 : shape.points.length - 1); return; }
        const horizontal = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0, vertical = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
        if (horizontal && !e.altKey) { e.preventDefault(); setSelected((selected + horizontal + shape.points.length) % shape.points.length); }
        else if (horizontal || vertical) {
          e.preventDefault(); const beat = snapLfoPhase(p.beat + horizontal / grid, grid);
          const next = moveLfoPoint(shape, selected, beat, p.value + vertical / grid, grid, e.shiftKey);
          setSelected(next.points.findIndex((q) => q.beat === beat)); void save(next);
        } else if (e.key.toLowerCase() === "h") {
          e.preventDefault(); void save({ points: shape.points.map((q, i) => i === selected ? { ...q, curve: q.curve === "hold" ? "linear" : "hold" } : q) });
        }
      }}>
      {Array.from({ length: grid + 1 }, (_, i) => <line key={`x${i}`} x1={i / grid * 320} x2={i / grid * 320} y1={0} y2={120} />)}
      {[0, .25, .5, .75, 1].map((v) => <line key={`y${v}`} x1={0} x2={320} y1={v * 120} y2={v * 120} />)}
      <path d={lfoPreview(shape, kind)} />
      {kind === 5 && shape.points.map((p, i) => <circle key={p.beat} cx={p.beat * 320} cy={(1 - p.value) * 120} r={i === selected ? 4 : 3} className={i === selected ? "is-selected" : undefined} />)}
    </svg>
    <div className="pf-wt-lfo-axis"><span>0</span><span>One cycle</span><span>1</span></div>
    <p id={instructions} className="pf-wt-lfo-hint">{editable ? "Pen: drag; Shift: steps; double-click: remove. Keys: arrows, Alt + arrows, Enter, Delete, H." : "Shape editing unavailable in this host."}</p>
    {kind === 4 && <span className="pf-wt-lfo-random">Random steps change during playback.</span>}
    {presets && <div ref={menu} className="pf-wt-lfo-presets" role="menu" aria-label="LFO shape presets" onKeyDown={(e) => {
      const options = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")]; const i = options.indexOf(e.target as HTMLButtonElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePresets(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); options[(i + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length]?.focus(); }
      else if (e.key === "Tab") { e.preventDefault(); closePresets(); }
    }}>{LFO_PRESETS.map((name) => <button key={name} data-sag-id={sagIds.face("lfo.preset", bridge.address, `${lfo}:${name}`)} type="button" role="menuitem" disabled={busy} onClick={() => { closePresets(); setSelected(0); void save(lfoPreset(name)); }}>{name}</button>)}</div>}
    {fault && <span className="pf-wt-lfo-error" role="alert">{fault}</span>}
  </div>;
}
