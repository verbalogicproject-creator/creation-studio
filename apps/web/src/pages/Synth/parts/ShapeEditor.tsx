// The Shape editor, full screen: a painted movement in layers. Time runs across in beats over a grid, value up. Every layer is one line in its own hue (and always
// has a name tag and a place in the list: never colour alone); a layer may carry a second value z, drawn as the line's thickness and lightness (light and thick
// = high). Everything on screen is read through the engine's reader (shapes.ts), so a line looks exactly like it sounds.
//
// Tools: Draw (the finger, smoothed to points), Points (drag, tap to add, number fields and arrow keys to edit one), Stamp (a waveform over a span), Steps (a
// value per grid step), Record (a control's movement while the transport plays), Paint z (a drag sets the second value; the height stays). Every gesture is ONE
// command: one undo. The page only draws and edits; the engine applies shape cables.
import { PanelVisibility, panelPolling } from "./ModulatorPanel.tsx";
import type { ConnectionSource, Shape, ShapeLayer, ShapePoint } from "@creation-studio/synth";
import { useContext, useEffect, useMemo, useRef, useState, type ComponentType, type PointerEvent, type SelectHTMLAttributes } from "react";
import { positionBeat, shapeValue, useAudio } from "../audio.ts";
import { Key } from "../controls/Key.tsx";
import { ConfirmSheet } from "../controls/ConfirmSheet.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { TextEntry } from "../controls/TextEntry.tsx";
import { createCommitDelay } from "../commitdelay.ts";
import { getLive } from "../live.ts";
import { macrosOf } from "../macros.ts";
import {
  GRID_PRESETS, LAYER_COLOURS, LAYER_COLOUR_LABEL, LENGTH_PRESETS, MAX_STEPS, STAMPS, addLayerCommand, clockBeat, colourVar, createRecorder, curveToSteps, deletePoint, deleteShapeCommands, drawOnto, insertPoint, isSteps, keyPoint, layerCableCount, layerName, layerSegments, lengthLabel,
  loops, movePoint, muteLayerCommand, paintZ, percentText, placeStamp, pointsOf, readAt, recolourLayerCommand, recordOnto, removeLayerCommands, removeProblem, renameLayerCommand, renameShapeCommand, setCurve, setPointsCommand, setSettingsCommand, setStep,
  setTension, shapeName, shapeOf, stepCount, stepLevels, toSteps, valueOf, beatOf, xOf, yOf, zLightness, zThickness, flatZ,
  type Axis, type Plot, type Sample, type StampKind,
} from "../shapes.ts";
import { sourceKey } from "../bay.ts";
import { synthStore, useSynth } from "../store.ts";
import { CableSheet } from "./CableSheet.tsx";

/** A number field that commits ONE command per finished edit: typing waits for a moment of quiet (or Enter, or leaving the field) before it writes. */
function CommitField({ ctl, label, value, step, min, max, onCommit }: { ctl: string; label: string; value: number; step: number; min?: number; max?: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const [focus, setFocus] = useState(false);
  const latest = useRef(onCommit);
  latest.current = onCommit;
  const delay = useMemo(() => createCommitDelay<number>((v) => latest.current(v)), []);
  useEffect(() => {
    if (!focus) setText(String(value));
  }, [value, focus]);
  useEffect(() => () => delay.flush(), [delay]);
  return (
    <label className="cs-field">
      <span className="cs-knob__name">{label}</span>
      <input
        className="cs-conn__select"
        type="number"
        step={step}
        min={min}
        max={max}
        data-ctl={ctl}
        value={text}
        onFocus={() => setFocus(true)}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(v)) delay.push(v);
        }}
        onBlur={() => {
          delay.flush();
          setFocus(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") delay.flush();
        }}
      />
    </label>
  );
}

export type Tool = "draw" | "points" | "stamp" | "steps" | "record" | "paintz";
const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: "draw", label: "Draw", hint: "Draw with a finger over the plot." },
  { id: "points", label: "Points", hint: "Drag a point, tap the plot to add one, or pick one and type its numbers." },
  { id: "stamp", label: "Stamp", hint: "Choose a waveform, then drag a span on the plot (or place it over the whole shape)." },
  { id: "steps", label: "Steps", hint: "One level for each grid step: tap or drag a column." },
  { id: "record", label: "Record", hint: "Arm a control, press Play and move it: the movement is written into the layer." },
  { id: "paintz", label: "Paint z", hint: "Drag over the plot: its height sets z (the thickness and shade) at that beat. The line stays put." },
];

const W = 720, H = 280;
const plotOf = (shape: Shape): Plot => ({ width: W, height: H, length: shape.lengthBeats });
type SelectControl = "select" | ComponentType<SelectHTMLAttributes<HTMLSelectElement>>;

/** The song position in beats, sampled while the transport plays (4 times a second with reduced motion). */
export function useSongBeat(active: boolean): number {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (!active) return;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, timer = 0;
    const tick = () => {
      setBeat(positionBeat());
      if (reduce) timer = window.setTimeout(tick, 250);
      else raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [active]);
  return beat;
}

/** The value a control or macro has now: the live value while it is being moved, else what the song holds. */
export function currentValue(song: ReturnType<typeof synthStore.getState>["song"], source: ConnectionSource): number {
  const live = getLive(source);
  if (live !== undefined) return live;
  if (source.kind === "control") {
    const c = song.surface.controls.find((x) => x.id === source.ref);
    return source.axis === "y" ? (c?.value2 ?? 0) : (c?.value ?? 0);
  }
  if (source.kind === "macro") return macrosOf(song, source.channel).find((m) => m.id === source.ref)?.value ?? 0;
  return 0;
}

/** The sources a layer can record from: every control on the surface (an XY pad's two axes) and every macro. */
export function recordSources(song: ReturnType<typeof synthStore.getState>["song"]): { key: string; label: string; source: ConnectionSource }[] {
  const out: { key: string; label: string; source: ConnectionSource }[] = [];
  for (const c of song.surface.controls) {
    if (c.type === "shape") continue;
    const name = c.name.trim() === "" ? c.id : c.name;
    if (c.type === "xy") out.push({ key: `c:${c.id}`, label: `${name} X`, source: { kind: "control", ref: c.id } }, { key: `c:${c.id}/y`, label: `${name} Y`, source: { kind: "control", ref: c.id, axis: "y" } });
    else out.push({ key: `c:${c.id}`, label: name, source: { kind: "control", ref: c.id } });
  }
  for (const ch of song.channels) if (ch.instrument !== undefined) for (const m of macrosOf(song, ch.id)) out.push({ key: `m:${ch.id}/${m.id}`, label: `${ch.name} ${m.name}`, source: { kind: "macro", channel: ch.id, ref: m.id } });
  return out;
}

const edit = (label: string, cmd: Parameters<ReturnType<typeof synthStore.getState>["edit"]>[1][number] | undefined): boolean => (cmd === undefined ? false : synthStore.getState().edit(label, [cmd]));

/** The plot of one layer: the line as segments (z as thickness and lightness), its points when it is being edited. */
function LayerLine({ shape, layer, index, selected, plot, axis, showPoints, selectedPoint, draft }: { shape: Shape; layer: ShapeLayer; index: number; selected: boolean; plot: Plot; axis: Axis; showPoints: boolean; selectedPoint: number | undefined; draft?: ShapePoint[] }) {
  const shown: ShapeLayer = draft === undefined ? layer : axis === "z" ? { ...layer, z: draft } : { ...layer, points: draft };
  const segs = useMemo(() => layerSegments(shape, shown, plot), [shape, shown, plot]);
  const colour = colourVar(layer.colour);
  const dim = layer.muted ? 0.3 : selected ? 1 : 0.6;
  const first = segs[0];
  return (
    <g data-ctl={`shape.layer.${layer.id}.line`} opacity={dim} strokeDasharray={layer.muted ? "6 4" : undefined}>
      {segs.map((s, i) => (
        <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={colour} strokeLinecap="round" strokeWidth={s.z === undefined ? 2.5 : zThickness(s.z)} strokeOpacity={s.z === undefined ? 1 : zLightness(s.z)} vectorEffect="non-scaling-stroke" />
      ))}
      {first !== undefined && (
        <text x={Math.min(plot.width - 60, first.x1 + 6)} y={Math.max(14, first.y1 - 8)} fill={colour} fontSize="13" fontWeight="800">
          {`${index + 1} ${layerName(layer, index)}`}
        </text>
      )}
      {showPoints &&
        pointsOf(shown, axis).map((p, i) => (
          <circle key={i} data-ctl={`shape.point.${i}`} cx={xOf(plot, p.beat)} cy={yOf(plot, p.value)} r={i === selectedPoint ? 11 : 7} fill="var(--cs-slate)" stroke={colour} strokeWidth={i === selectedPoint ? 4 : 2.5} />
        ))}
    </g>
  );
}

/** The editor's content. `shapeId` is the shape being edited. */
export function ShapeContent({ shapeId, onClose, given, startTool = "points", Select = "select", onOpenCableTarget }: { shapeId: string; onClose?: () => void; given?: ReturnType<typeof synthStore.getState>["song"]; /** The tool the editor opens on (tests). */ startTool?: Tool; Select?: SelectControl; onOpenCableTarget?: (target: import("@creation-studio/synth").ConnectionTarget) => void }) {
  const liveSong = useSynth((s) => s.song);
  const song = given ?? liveSong;
  const shape = shapeOf(song, shapeId);
  const playing = useAudio((s) => s.playing);
  const visible = useContext(PanelVisibility);
  const songBeat = useSongBeat(panelPolling(visible, playing));
  const [layerId, setLayerId] = useState<string | undefined>(undefined);
  const [axis, setAxis] = useState<Axis>("y");
  const [tool, setTool] = useState<Tool>(startTool);
  const [sel, setSel] = useState<number | undefined>(undefined);
  const [fine, setFine] = useState(false);
  const [stampKind, setStampKind] = useState<StampKind>("sine");
  const [cycles, setCycles] = useState(2);
  const [low, setLow] = useState(0);
  const [high, setHigh] = useState(1);
  const [draft, setDraft] = useState<ShapePoint[] | undefined>(undefined);
  const [stroke, setStroke] = useState<Sample[] | undefined>(undefined);
  const [span, setSpan] = useState<[number, number] | undefined>(undefined);
  const [levels, setLevels] = useState<number[] | undefined>(undefined);
  const [readout, setReadout] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [renaming, setRenaming] = useState<"shape" | "layer" | undefined>(undefined);
  const [cabling, setCabling] = useState(false);
  const [askDelete, setAskDelete] = useState<"shape" | "layer" | undefined>(undefined);
  const [recSource, setRecSource] = useState<string | undefined>(undefined);
  const [armed, setArmed] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const recorder = useRef<ReturnType<typeof createRecorder> | undefined>(undefined);
  const drag = useRef<{ kind: "point" | "stroke" | "span" | "steps"; index?: number } | undefined>(undefined);

  const layers = shape?.layers ?? [];
  const layer = layers.find((l) => l.id === layerId) ?? layers[0];
  const layerIndex = layer === undefined ? 0 : layers.findIndex((l) => l.id === layer.id);
  const plot = useMemo(() => (shape === undefined ? { width: W, height: H, length: 4 } : plotOf(shape)), [shape]);
  const sources = useMemo(() => recordSources(song), [song]);
  const effAxis: Axis = tool === "paintz" ? "z" : axis;
  const line: ShapePoint[] = layer === undefined ? [] : effAxis === "z" ? (layer.z ?? []) : layer.points;
  const opts = shape === undefined ? { grid: 0.25, length: 4, fine } : { grid: shape.grid, length: shape.lengthBeats, fine };

  // Recording: while armed and the transport plays, sample the source by song position.
  useEffect(() => {
    if (!armed || !playing || shape === undefined || recSource === undefined) return;
    const src = sources.find((x) => x.key === recSource)?.source;
    if (src === undefined) return;
    recorder.current ??= createRecorder(shape);
    let raf = 0;
    const tick = () => {
      recorder.current?.sample(positionBeat(), currentValue(synthStore.getState().song, src));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [armed, playing, recSource]); // eslint-disable-line react-hooks/exhaustive-deps

  if (shape === undefined || layer === undefined) {
    return (
      <p className="cs-panel__msg" data-ctl="shape.missing">
        That shape is not in the song any more.
      </p>
    );
  }

  const commit = (label: string, points: readonly ShapePoint[], ax: Axis = effAxis) => {
    setProblem(undefined);
    edit(label, setPointsCommand(synthStore.getState().song, shape.id, layer.id, ax, points));
  };
  /** The pointer in plot units. */
  const at = (e: PointerEvent<SVGSVGElement>) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / Math.max(1, r.width)) * W, y: ((e.clientY - r.top) / Math.max(1, r.height)) * H, scale: W / Math.max(1, r.width) };
  };
  const loop = loops(shape);
  const beatNow = shape.clock.kind === "note" ? undefined : clockBeat(shape, songBeat);

  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    const p = at(e);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const beat = beatOf(plot, p.x), value = valueOf(plot, p.y);
    if (tool === "draw" || tool === "paintz") {
      drag.current = { kind: "stroke" };
      setStroke([{ beat, value }]);
    } else if (tool === "points") {
      const pts = line;
      let best = -1, bestD = 22 * p.scale;
      pts.forEach((q, i) => {
        const d = Math.hypot(xOf(plot, q.beat) - p.x, yOf(plot, q.value) - p.y);
        if (d < bestD) (bestD = d), (best = i);
      });
      if (best >= 0) {
        setSel(best);
        setDraft(pts.map((q) => ({ ...q })));
        drag.current = { kind: "point", index: best };
      } else {
        const r = insertPoint(pts.length === 0 ? [{ beat: 0, value: 0.5, curve: "linear", tension: 0 }] : pts, beat, value, (b) => readAt(shape, pts, b), opts);
        commit("Add a point", r.points);
        setSel(r.index);
      }
    } else if (tool === "stamp") {
      drag.current = { kind: "span" };
      setSpan([beat, beat]);
    } else if (tool === "steps") {
      /* the lane below takes the pointer */
    }
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (d === undefined) return;
    const p = at(e);
    const beat = beatOf(plot, p.x), value = valueOf(plot, p.y);
    if (d.kind === "stroke") {
      setStroke((s) => (s === undefined ? s : [...s, { beat, value }]));
      setReadout(`${tool === "paintz" ? "z" : "height"} ${percentText(value)} at beat ${(Math.round(beat * 100) / 100).toString()}`);
    } else if (d.kind === "point" && d.index !== undefined) setDraft((pts) => (pts === undefined ? pts : movePoint(pts, d.index!, beat, value, { ...opts, fine: fine || e.shiftKey })));
    else if (d.kind === "span") setSpan((s) => (s === undefined ? s : [s[0], beat]));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = undefined;
    if (d === undefined) return;
    if (d.kind === "stroke" && stroke !== undefined) {
      if (stroke.length >= 2) {
        if (tool === "paintz") commit("Paint z", paintZ(layer, stroke, { lengthBeats: shape.lengthBeats, loop }), "z");
        else commit(effAxis === "z" ? "Draw z" : "Draw", drawOnto(effAxis === "z" ? (layer.z ?? flatZ(shape.lengthBeats)) : layer.points, stroke, { lengthBeats: shape.lengthBeats, loop }));
      }
      setStroke(undefined);
    } else if (d.kind === "point" && draft !== undefined) {
      commit("Move a point", draft);
      setDraft(undefined);
    } else if (d.kind === "span" && span !== undefined) {
      const a = Math.min(span[0], span[1]), b = Math.max(span[0], span[1]);
      const start = Math.floor(a / shape.grid) * shape.grid, end = Math.max(start + shape.grid, Math.ceil(b / shape.grid) * shape.grid);
      const whole = b - a < shape.grid / 2;
      place(whole ? 0 : start, whole ? shape.lengthBeats : Math.min(shape.lengthBeats, end));
      setSpan(undefined);
    }
    setReadout(undefined);
  };
  const place = (start: number, end: number) => {
    const base = effAxis === "z" ? (layer.z ?? flatZ(shape.lengthBeats)) : layer.points;
    commit(`Stamp ${STAMPS.find((s) => s.id === stampKind)!.label}`, placeStamp(base, stampKind, { start, length: end - start, low, high, cycles, shapeLength: shape.lengthBeats, loop }));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (tool !== "points" || sel === undefined) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      commit("Delete a point", deletePoint(line, sel));
      setSel(undefined);
      return;
    }
    const next = keyPoint(line, sel, e.key, e.shiftKey, opts);
    if (next !== undefined) {
      e.preventDefault();
      commit("Move a point", next);
    }
  };

  const shownDraft = draft !== undefined && tool === "points" ? draft : undefined;
  const strokePoints = stroke !== undefined && stroke.length >= 2 ? drawOnto(tool === "paintz" ? (layer.z ?? flatZ(shape.lengthBeats)) : effAxis === "z" ? (layer.z ?? flatZ(shape.lengthBeats)) : layer.points, stroke, { lengthBeats: shape.lengthBeats, loop }) : undefined;
  const selected = sel === undefined ? undefined : line[sel];
  const stepsOn = isSteps(shape, line);
  const levelsNow = tool === "steps" ? (levels ?? stepLevels(shape, line)) : undefined;
  const nSteps = stepCount(shape.lengthBeats, shape.grid);
  const rec = sources.find((x) => x.key === recSource);
  const stopRecording = () => {
    setArmed(false);
    const r = recorder.current?.finish();
    recorder.current = undefined;
    if (r === undefined) return setProblem("Nothing was recorded. Arm the layer, press Play and move the control.");
    commit(`Record ${effAxis === "z" ? "z" : "height"}`, recordOnto(effAxis === "z" ? (layer.z ?? flatZ(shape.lengthBeats)) : layer.points, r, { length: shape.lengthBeats, loop }));
  };

  const yLayer: ConnectionSource = { kind: "shape", ref: shape.id, layer: layer.id, axis: "y" };
  const zLayer: ConnectionSource = { kind: "shape", ref: shape.id, layer: layer.id, axis: "z" };
  const grid = Array.from({ length: Math.min(512, Math.floor(shape.lengthBeats / shape.grid)) + 1 }, (_, i) => i * shape.grid);

  return (
    <div className="cs-conn cs-shape" data-ctl="shape.editor" data-shape={shape.id}>
      <div className="cs-conn__head">
        {onClose !== undefined && <Key ctl="shape.close" variant="ghost" label="Close" onClick={onClose} />}
        <Tape size="s" ctl="shape.name" onClick={() => setRenaming("shape")} ariaLabel={`${shapeName(shape)}. Tap to rename.`}>
          {shapeName(shape)}
        </Tape>
        <Key ctl="shape.undo" variant="ghost" label="Undo" onClick={() => synthStore.getState().undo()} />
      </div>

      <div className="cs-fx__sec" data-ctl="shape.layers">
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Layers">
          {layers.map((l, i) => (
            <Key key={l.id} ctl={`shape.layer.${l.id}`} toggle on={l.id === layer.id} label={`${i + 1} ${layerName(l, i)}${l.muted ? " (muted)" : ""}${l.z !== undefined ? " · z" : ""}`} onClick={() => { setLayerId(l.id); setSel(undefined); }} />
          ))}
          <Key ctl="shape.layer.add" variant="ghost" label="+ Layer" disabled={layers.length >= 8} onClick={() => edit("Add a layer", addLayerCommand(synthStore.getState().song, shape.id))} />
        </div>
        <div className="cs-conn__mode">
          <Key ctl="shape.mute" toggle on={layer.muted} label="Mute" onClick={() => edit(layer.muted ? "Unmute layer" : "Mute layer", muteLayerCommand(synthStore.getState().song, shape.id, layer.id, !layer.muted))} />
          <Key ctl="shape.rename" variant="ghost" label="Rename" onClick={() => setRenaming("layer")} />
          <Key ctl="shape.cables" label={`Cables… · ${layerCableCount(song, shape.id, layer.id)}`} ariaLabel="Cables from this layer" onClick={() => setCabling(true)} />
          <Key ctl="shape.layer.remove" variant="danger" label="Remove layer" disabled={layers.length <= 1} onClick={() => setAskDelete("layer")} />
        </div>
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Hue">
          {LAYER_COLOURS.map((c) => (
            <Key key={c} ctl={`shape.colour.${c}`} toggle on={layer.colour === c} label={LAYER_COLOUR_LABEL[c]!} onClick={() => edit(`Layer ${LAYER_COLOUR_LABEL[c]}`, recolourLayerCommand(synthStore.getState().song, shape.id, layer.id, c))} />
          ))}
        </div>
      </div>

      <div className="cs-seg cs-seg--wrap" role="group" aria-label="Tools">
        {TOOLS.map((t) => (
          <Key key={t.id} ctl={`shape.tool.${t.id}`} toggle on={tool === t.id} label={t.label} ariaLabel={`${t.label}: ${t.hint}`} onClick={() => { setTool(t.id); setSel(undefined); setDraft(undefined); }} />
        ))}
      </div>
      <p className="cs-conn__note" data-ctl="shape.hint">
        {TOOLS.find((t) => t.id === tool)!.hint}
      </p>
      {tool !== "paintz" && (
        <div className="cs-seg" role="group" aria-label="Axis">
          <Key ctl="shape.axis.y" toggle on={axis === "y"} label="Height (y)" onClick={() => setAxis("y")} />
          <Key ctl="shape.axis.z" toggle on={axis === "z"} label="Shade (z)" ariaLabel="Edit the second value: shade and thickness" onClick={() => setAxis("z")} />
        </div>
      )}
      {problem !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="shape.problem">
          {problem}
        </div>
      )}

      <svg
        ref={svg}
        className="cs-shape__plot"
        data-ctl="shape.plot"
        viewBox={`0 0 ${W} ${H}`}
        role="application"
        tabIndex={0}
        aria-label={`${shapeName(shape)}, ${lengthLabel(shape.lengthBeats)}. ${TOOLS.find((t) => t.id === tool)!.label} tool.`}
        style={{ width: "100%", aspectRatio: `${W} / ${H}`, touchAction: "none", background: "var(--cs-well)", borderRadius: "var(--cs-radius-key)" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        {grid.map((b, i) => (
          <line key={i} x1={xOf(plot, b)} y1={0} x2={xOf(plot, b)} y2={H} stroke="var(--cs-seam)" strokeWidth={Math.abs(b % 4) < 1e-9 ? 2 : Math.abs(b % 1) < 1e-9 ? 1.2 : 0.5} vectorEffect="non-scaling-stroke" />
        ))}
        {[0.25, 0.5, 0.75].map((v) => (
          <line key={v} x1={0} y1={yOf(plot, v)} x2={W} y2={yOf(plot, v)} stroke="var(--cs-seam)" strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
        ))}
        {span !== undefined && <rect x={xOf(plot, Math.min(...span))} y={0} width={Math.abs(xOf(plot, span[1]) - xOf(plot, span[0]))} height={H} fill="var(--cs-amber)" opacity={0.2} />}
        {layers.map((l, i) => (l.id === layer.id ? null : <LayerLine key={l.id} shape={shape} layer={l} index={i} selected={false} plot={plot} axis="y" showPoints={false} selectedPoint={undefined} />))}
        <LayerLine shape={shape} layer={layer} index={layerIndex} selected plot={plot} axis={effAxis} showPoints={tool === "points"} selectedPoint={sel} draft={shownDraft ?? strokePoints} />
        {beatNow !== undefined && playing && <line data-ctl="shape.playhead" x1={xOf(plot, beatNow)} y1={0} x2={xOf(plot, beatNow)} y2={H} stroke="var(--cs-text)" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      </svg>
      {playing && (
        <p className="cs-conn__note" data-ctl="shape.live" role="status">
          {`Now: height ${percentText(shapeValue(shape.id, layer.id, "y") ?? readAt(shape, layer.points, beatNow ?? 0))}${layer.z === undefined ? "" : ` · z ${percentText(shapeValue(shape.id, layer.id, "z") ?? readAt(shape, layer.z, beatNow ?? 0))}`}`}
        </p>
      )}
      <p className="cs-conn__note" data-ctl="shape.readout" role="status">
        {readout ?? `${lengthLabel(shape.lengthBeats)} · grid ${GRID_PRESETS.find((g) => g.beats === shape.grid)?.label ?? `${shape.grid} beat`} · ${shape.clock.kind === "note" ? `restarts on the notes of ${shape.clock.channel}` : shape.clock.kind === "blocks" ? "plays where its blocks are on the playlist" : shape.clock.mode === "loop" ? "loops with the song" : `plays once from beat ${shape.clock.start}`}${shape.clock.kind !== "song" ? " (no playhead)" : ""}`}
      </p>

      {tool === "points" && (
        <div className="cs-fx__sec" data-ctl="shape.point">
          {selected === undefined || sel === undefined ? (
            <p className="cs-conn__note">Pick a point to type its numbers, or tap the plot to add one. Arrow keys move the picked point; Delete removes it.</p>
          ) : (
            <>
              <div className="cs-conn__mode">
                <CommitField ctl="shape.point.beat" label="Beat" value={selected.beat} step={0.01} onCommit={(v) => commit("Move a point", movePoint(line, sel, v, selected.value, { ...opts, fine: true }))} />
                <CommitField ctl="shape.point.value" label="Value %" value={Math.round(selected.value * 100)} step={1} min={0} max={100} onCommit={(v) => commit("Move a point", movePoint(line, sel, selected.beat, v / 100, { ...opts, fine: true }))} />
                <CommitField ctl="shape.point.tension" label="Bend" value={selected.tension} step={0.1} min={-1} max={1} onCommit={(v) => commit("Bend a segment", setTension(line, sel, v))} />
              </div>
              <div className="cs-seg cs-seg--wrap" role="group" aria-label="Curve">
                {(["linear", "exponential", "logarithmic", "equal-power", "gain", "hold"] as const).map((c) => (
                  <Key key={c} ctl={`shape.point.curve.${c}`} toggle on={selected.curve === c} label={c === "equal-power" ? "Equal power" : c[0]!.toUpperCase() + c.slice(1)} onClick={() => commit("Set the curve", setCurve(line, sel, c))} />
                ))}
              </div>
              <div className="cs-conn__mode">
                <Key ctl="shape.point.delete" variant="danger" label="Delete point" disabled={line.length <= 1} onClick={() => { commit("Delete a point", deletePoint(line, sel)); setSel(undefined); }} />
                <Key ctl="shape.fine" toggle on={fine} label="Fine (no snap)" onClick={() => setFine(!fine)} />
              </div>
            </>
          )}
          {selected === undefined && <Key ctl="shape.fine" toggle on={fine} label="Fine (no snap)" onClick={() => setFine(!fine)} />}
        </div>
      )}

      {tool === "stamp" && (
        <div className="cs-fx__sec" data-ctl="shape.stamp">
          <div className="cs-seg cs-seg--wrap" role="group" aria-label="Stamps">
            {STAMPS.map((s) => (
              <Key key={s.id} ctl={`shape.stamp.${s.id}`} toggle on={stampKind === s.id} label={s.label} ariaLabel={`${s.label}: ${s.hint}`} onClick={() => setStampKind(s.id)} />
            ))}
          </div>
          <div className="cs-conn__mode">
            <label className="cs-field">
              <span className="cs-knob__name">Cycles</span>
              <input className="cs-conn__select" type="number" min={1} max={32} step={1} data-ctl="shape.stamp.cycles" value={cycles} onChange={(e) => setCycles(Math.max(1, Math.min(32, Number(e.target.value) || 1)))} />
            </label>
            <label className="cs-field">
              <span className="cs-knob__name">Low %</span>
              <input className="cs-conn__select" type="number" min={0} max={100} data-ctl="shape.stamp.low" value={Math.round(low * 100)} onChange={(e) => setLow(Math.max(0, Math.min(1, Number(e.target.value) / 100)))} />
            </label>
            <label className="cs-field">
              <span className="cs-knob__name">High %</span>
              <input className="cs-conn__select" type="number" min={0} max={100} data-ctl="shape.stamp.high" value={Math.round(high * 100)} onChange={(e) => setHigh(Math.max(0, Math.min(1, Number(e.target.value) / 100)))} />
            </label>
          </div>
          <Key ctl="shape.stamp.place" label="Place over the whole shape" onClick={() => place(0, shape.lengthBeats)} />
        </div>
      )}

      {tool === "steps" && levelsNow !== undefined && (
        <div className="cs-fx__sec" data-ctl="shape.steps">
          {!stepsOn && (
            <Key ctl="shape.steps.convert" label="Convert to steps" disabled={nSteps > MAX_STEPS} onClick={() => { const s = curveToSteps(shape, line); if (s === undefined) setProblem(`That would be ${nSteps} steps; the most is ${MAX_STEPS}. Make the grid coarser or the shape shorter.`); else commit("Convert to steps", s); }} />
          )}
          {nSteps > MAX_STEPS ? (
            <p className="cs-conn__note" data-ctl="shape.steps.toomany">{`${nSteps} steps is too many to edit as a lane (the most is ${MAX_STEPS}). Make the grid coarser or the shape shorter.`}</p>
          ) : (
            <div
              className="cs-shape__lane"
              role="group"
              aria-label="Step lane"
              style={{ display: "flex", gap: 2, height: 120, touchAction: "none" }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                drag.current = { kind: "steps" };
                setStepFrom(e, levelsNow);
              }}
              onPointerMove={(e) => drag.current?.kind === "steps" && setStepFrom(e, levels ?? levelsNow)}
              onPointerUp={() => {
                drag.current = undefined;
                if (levels !== undefined) {
                  const s = toSteps(shape, levels);
                  if (s !== undefined) commit("Set steps", s);
                  setLevels(undefined);
                }
              }}
            >
              {levelsNow.map((v, k) => (
                <div key={k} data-ctl={`shape.step.${k + 1}`} role="slider" aria-label={`Step ${k + 1}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} tabIndex={0} style={{ flex: 1, display: "flex", alignItems: "flex-end", background: "var(--cs-well)", minWidth: 4 }}
                  onKeyDown={(e) => {
                    const d = e.key === "ArrowUp" ? 0.05 : e.key === "ArrowDown" ? -0.05 : 0;
                    if (d === 0) return;
                    e.preventDefault();
                    const s = stepsOn ? setStep(shape, line, k, v + d) : undefined;
                    if (s !== undefined) commit("Set a step", s);
                  }}>
                  <i style={{ display: "block", width: "100%", height: `${Math.max(2, v * 100)}%`, background: colourVar(layer.colour), opacity: zLightness(v) }} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tool === "record" && (
        <div className="cs-fx__sec" data-ctl="shape.record">
          <label className="cs-field">
            <span className="cs-knob__name">Record from</span>
            <Select className="cs-conn__select" data-ctl="shape.record.source" aria-label="The control to record" value={recSource ?? ""} onChange={(e) => setRecSource(e.target.value === "" ? undefined : e.target.value)}>
              <option value="">Choose a control or a macro</option>
              {sources.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </Select>
          </label>
          <div className="cs-conn__mode">
            <Key ctl="shape.record.arm" toggle on={armed} lamp="tally" label={armed ? "Armed" : "Arm"} disabled={rec === undefined} title={rec === undefined ? "Choose a control first" : undefined} onClick={() => { if (armed) stopRecording(); else { recorder.current = undefined; setArmed(true); } }} />
            {armed && <Key ctl="shape.record.stop" label="Stop and keep" onClick={stopRecording} />}
          </div>
          <p className="cs-conn__note" data-ctl="shape.record.status" role="status">
            {armed ? (playing ? `Recording ${rec?.label ?? ""} into the ${effAxis === "z" ? "shade (z)" : "height"}. Move it now.` : "Armed. Press Play, then move the control.") : `Recording replaces the layer's ${effAxis === "z" ? "shade (z)" : "height"}; it writes only the span you played.`}
          </p>
        </div>
      )}

      <div className="cs-fx__sec" data-ctl="shape.settings">
        <span className="cs-knob__name">Length</span>
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Length">
          {LENGTH_PRESETS.map((p) => (
            <Key key={p.beats} ctl={`shape.length.${p.beats}`} toggle on={shape.lengthBeats === p.beats} label={p.label} onClick={() => edit("Shape length", setSettingsCommand(synthStore.getState().song, shape.id, { lengthBeats: p.beats }))} />
          ))}
        </div>
        <CommitField ctl="shape.length.input" label="Length in beats" value={shape.lengthBeats} step={0.25} min={0.25} max={1024} onCommit={(v) => { if (v > 0) edit("Shape length", setSettingsCommand(synthStore.getState().song, shape.id, { lengthBeats: v })); }} />
        <span className="cs-knob__name">Clock</span>
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Clock">
          <Key ctl="shape.clock.loop" toggle on={shape.clock.kind === "song" && shape.clock.mode === "loop"} label="Song loop" onClick={() => edit("Shape clock", setSettingsCommand(synthStore.getState().song, shape.id, { clock: { kind: "song", mode: "loop", start: shape.clock.kind === "song" ? shape.clock.start : 0 } }))} />
          <Key ctl="shape.clock.once" toggle on={shape.clock.kind === "song" && shape.clock.mode === "once"} label="Song once" onClick={() => edit("Shape clock", setSettingsCommand(synthStore.getState().song, shape.id, { clock: { kind: "song", mode: "once", start: shape.clock.kind === "song" ? shape.clock.start : 0 } }))} />
          <Key ctl="shape.clock.note" toggle on={shape.clock.kind === "note"} label="Note" disabled={song.channels.length === 0} onClick={() => edit("Shape clock", setSettingsCommand(synthStore.getState().song, shape.id, { clock: { kind: "note", channel: song.channels.find((c) => c.instrument !== undefined)?.id ?? song.channels[0]!.id } }))} />
        </div>
        {shape.clock.kind === "song" && (
          <CommitField ctl="shape.clock.start" label="Starts at beat" value={shape.clock.start} step={1} min={0} onCommit={(v) => edit("Shape clock", setSettingsCommand(synthStore.getState().song, shape.id, { clock: { kind: "song", mode: shape.clock.kind === "song" ? shape.clock.mode : "loop", start: Math.max(0, v) } }))} />
        )}
        {shape.clock.kind === "note" && (
          <label className="cs-field">
            <span className="cs-knob__name">Restarts on the notes of</span>
            <Select className="cs-conn__select" data-ctl="shape.clock.channel" value={shape.clock.channel} onChange={(e) => edit("Shape clock", setSettingsCommand(synthStore.getState().song, shape.id, { clock: { kind: "note", channel: e.target.value } }))}>
              {song.channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
        )}
        <span className="cs-knob__name">Grid</span>
        <div className="cs-seg" role="group" aria-label="Grid">
          {GRID_PRESETS.map((g) => (
            <Key key={g.beats} ctl={`shape.grid.${g.label.replace("/", "-")}`} toggle on={shape.grid === g.beats} label={g.label} onClick={() => edit("Shape grid", setSettingsCommand(synthStore.getState().song, shape.id, { grid: g.beats }))} />
          ))}
        </div>
        <Key ctl="shape.delete" variant="danger" label="Delete shape" onClick={() => setAskDelete("shape")} />
      </div>

      <TextEntry
        open={renaming !== undefined}
        ctl="shape.rename"
        title={renaming === "shape" ? "Shape name" : "Layer name"}
        value={renaming === "shape" ? shape.name : layer.name}
        onSet={(name) => {
          edit("Rename", renaming === "shape" ? renameShapeCommand(synthStore.getState().song, shape.id, name) : renameLayerCommand(synthStore.getState().song, shape.id, layer.id, name));
          setRenaming(undefined);
        }}
        onClose={() => setRenaming(undefined)}
      />
      <CableSheet open={cabling} onClose={() => setCabling(false)} sources={[yLayer, zLayer]} Select={Select} onOpenTarget={onOpenCableTarget} />
      <ConfirmSheet
        open={askDelete !== undefined}
        ctl="shape.confirm"
        title={askDelete === "shape" ? "Delete this shape?" : "Remove this layer?"}
        message={(askDelete === "shape" ? removeProblem(song, shape.id) : removeProblem(song, shape.id, layer.id)) ?? (askDelete === "shape" ? "The shape and its tiles are removed. Undo brings them back." : "The layer is removed. Undo brings it back.")}
        action={askDelete === "shape" ? "Delete the shape" : "Remove the layer"}
        onConfirm={() => {
          const s = synthStore.getState().song;
          if (askDelete === "shape") {
            const cmds = deleteShapeCommands(s, shape.id, { withCables: true });
            if (cmds !== undefined && synthStore.getState().edit("Delete shape", cmds)) onClose?.();
          } else {
            const cmds = removeLayerCommands(s, shape.id, layer.id, { withCables: true });
            if (cmds !== undefined) synthStore.getState().edit("Remove layer", cmds);
          }
          setAskDelete(undefined);
        }}
        onClose={() => setAskDelete(undefined)}
      />
    </div>
  );

  function setStepFrom(e: PointerEvent<HTMLDivElement>, base: number[]) {
    const r = e.currentTarget.getBoundingClientRect();
    const k = Math.min(base.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * base.length)));
    const v = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / Math.max(1, r.height)));
    const next = [...base];
    next[k] = Math.round(v * 100) / 100;
    setLevels(next);
  }
}

/** The editor as a full-height sheet. */
export function ShapeEditor({ open, onClose, shapeId, Select = "select", onOpenCableTarget }: { open: boolean; onClose: () => void; shapeId: string; Select?: SelectControl; onOpenCableTarget?: (target: import("@creation-studio/synth").ConnectionTarget) => void }) {
  const song = useSynth((s) => s.song);
  const name = useMemo(() => {
    const i = song.shapes.findIndex((s) => s.id === shapeId);
    return i < 0 ? "Shape" : shapeName(song.shapes[i]!, i);
  }, [song.shapes, shapeId]);
  return (
    <Sheet open={open} onClose={onClose} label={`Shape editor: ${name}`} ctl="shape.sheet" tall title={<><Tape size="m">{name}</Tape><span className="cs-entry__sub">Shape</span></>}>
      <ShapeContent shapeId={shapeId} onClose={onClose} Select={Select} onOpenCableTarget={onOpenCableTarget} />
    </Sheet>
  );
}

void sourceKey;
