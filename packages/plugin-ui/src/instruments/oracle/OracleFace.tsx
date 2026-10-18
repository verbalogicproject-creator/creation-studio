import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { FaceProps, ParamBridge } from "@creation-studio/plugin-ui";
import { CompactSlider, KeyStrip, Knob, PresetStrip, Segments } from "@creation-studio/plugin-ui/kit";
import { sagIds } from "../../kit/sag.ts";
import { createGestureScope } from "../kick/gesture-scope.ts";
import {
  EMPTY_GRID, EMPTY_PLAY, fireAction, pressAction, sceneAction, ORACLE_VIEWS, QUANTIZE_LEGENDS, QUANTIZE_VALUES, STEM_LEGENDS, cellAt, cellLabel, cellState, columnsOf, levelParam, neighbour, ringArc, ringRadius, sceneName,
  type OracleActionName, type OracleActionPayload, type OracleCellView, type OracleGridView, type OracleHost, type OraclePlayView, type OracleRowView,
} from "./model.ts";

export type OracleFaceProps = FaceProps & {
  /** The grid and the play state, from the host (the web lane); without it the face shows an empty grid. */
  oracle?: OracleHost;
  /** Legacy callers may pass this; width now decides whether the eye is visible. */
  initialView?: "grid" | "eye";
};

type Fire = <N extends OracleActionName>(name: N, payload: OracleActionPayload[N]) => void;

/** One ring per row, arcs for the bar progress, the iris lit while the GPU generates. */
export function Eye({ rows, play, large }: { rows: readonly OracleRowView[]; play: OraclePlayView; large?: boolean }) {
  const size = 200, c = size / 2;
  const said = rows.map((r) => { const p = play.playing.find((x) => x.row === r.id); return p ? `${r.name} ${Math.round(p.progress * 100)} percent through its loop` : undefined; }).filter(Boolean);
  const label = `Eye monitor: ${said.length ? said.join(", ") : "nothing playing"}${play.generating ? ", the GPU is generating" : ""}`;
  return (
    <svg className={`pf-oracle-eye${large ? " is-large" : ""}`} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} data-generating={play.generating ? "1" : "0"}>
      {rows.map((r, i) => {
        const radius = ringRadius(rows.length - 1 - i, rows.length, 26, 94), p = play.playing.find((x) => x.row === r.id);
        return <g key={r.id} data-ring={r.id} className={p ? "is-playing" : undefined}>
          <circle className="pf-oracle-ring" cx={c} cy={c} r={radius} />
          {p && <path className="pf-oracle-arc" d={ringArc(c, c, radius, p.progress)} />}
        </g>;
      })}
      <circle className={`pf-oracle-iris${play.generating ? " is-lit" : ""}`} cx={c} cy={c} r={16} data-iris={play.generating ? "lit" : "dark"} />
      <circle className="pf-oracle-pupil" cx={c} cy={c} r={6} />
    </svg>
  );
}

function CellButton({ bridge, row, cell, col, state, progress, pending, selected, keys, onSelect, fire, nav }: {
  bridge: ParamBridge; row: OracleRowView; cell: OracleCellView | undefined; col: number; state: ReturnType<typeof cellState>; progress?: number; pending: boolean; selected: boolean; keys: boolean;
  onSelect: (id: string) => void; fire: Fire; nav: (id: string, key: string) => void;
}) {
  if (!cell) return <span className="pf-oracle-cell is-empty" data-state="empty" role="img" aria-label={cellLabel(row, col, undefined, "empty")} />;
  const label = `${cellLabel(row, cell.col, cell, state)}${pending ? ", launch queued for the next boundary" : ""}${keys ? ", keys cell" : ""}`;
  const click = () => { onSelect(cell.id); const a = pressAction(state, cell); if (a) fire(a.name, a.payload as never); };
  const key = (e: KeyboardEvent<HTMLButtonElement>) => { if (e.key.startsWith("Arrow")) { e.preventDefault(); nav(cell.id, e.key); } };
  const sag = sagIds.face("cell", bridge.address, cell.id);
  return (
    <button type="button" data-sag-id={sag} data-cell={cell.id} data-state={state} data-row={row.id} data-col={cell.col}
      className={`pf-oracle-cell is-${state}${selected ? " is-selected" : ""}${pending ? " is-pending" : ""}${keys ? " is-keys" : ""}`}
      aria-label={label} title={label} aria-pressed={state === "playing"}
      aria-disabled={state === "ready" || state === "playing" ? undefined : true} onFocus={() => onSelect(cell.id)} onClick={click} onKeyDown={key}>
      {state === "playing" && <span className="pf-oracle-cell-progress" style={{ width: `${Math.min(1, Math.max(0, Number.isFinite(progress) ? progress! : 0)) * 100}%` }} aria-hidden="true" />}
      <span className="pf-oracle-cell-text" aria-hidden="true">{state === "failed" ? "!" : state === "queued" ? "…" : ""}</span>
      {keys && <span className="pf-oracle-cell-keys" aria-hidden="true">⌨</span>}
      {cell.view !== "full" && <span className="pf-oracle-cell-stem" aria-hidden="true">{["", "Dr", "Bs", "Ot", "Vx", "−Dr"][ORACLE_VIEWS.indexOf(cell.view)]}</span>}
      {pending && <span className="pf-oracle-cell-next" aria-hidden="true" />}
    </button>
  );
}

function RowHead({ bridge, row, index, playing, pending, fire }: { bridge: ParamBridge; row: OracleRowView; index: number; playing: boolean; pending: boolean; fire: Fire }) {
  return (
    <div className="pf-oracle-rowhead" role="group" aria-label={`${row.name} row`}>
      <span className={`pf-oracle-role is-${row.role}`} aria-hidden="true" /><span className="pf-oracle-rowname" title={row.name}>{row.name}</span>
      <CompactSlider bridge={bridge} param={levelParam(index)} label={`${row.name} level`} defaultPosition={.75} />
      <button type="button" className={`pf-oracle-stop${playing ? " is-playing" : ""}`} data-sag-id={sagIds.face("stop", bridge.address, row.id)} aria-label={`Stop ${row.name}`} disabled={!playing && !pending} onClick={() => fire("oracle-stop", { row: row.id })} title={`Stop ${row.name}`}>■</button>
    </div>
  );
}

export function OracleFace({ bridge: source, host, history, oracle }: OracleFaceProps) {
  const scope = useMemo(() => createGestureScope(source), [source]);
  useEffect(() => () => scope.cancel(), [scope]);
  const bridge = scope.bridge;
  const [grid, setGrid] = useState<OracleGridView>(() => oracle?.grid() ?? EMPTY_GRID), [play, setPlay] = useState<OraclePlayView>(() => oracle?.play() ?? EMPTY_PLAY);
  useEffect(() => {
    const read = () => { setGrid(oracle?.grid() ?? EMPTY_GRID); setPlay(oracle?.play() ?? EMPTY_PLAY); };
    read();
    return oracle?.subscribe(read);
  }, [oracle]);
  const [selected, setSelected] = useState<string>(), [fault, setFault] = useState<string>();
  const face = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false), [quantizeOpen, setQuantizeOpen] = useState(false);
  const quantize = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = face.current, Observer = el?.ownerDocument.defaultView?.ResizeObserver;
    if (!el || !Observer) return;
    const observer = new Observer(([entry]) => setWide(entry.contentRect.width >= 940));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!quantizeOpen) return;
    const el = quantize.current, doc = el?.ownerDocument;
    const outside = (e: PointerEvent) => { if (!el?.contains(e.target as Node)) setQuantizeOpen(false); };
    doc?.addEventListener("pointerdown", outside);
    el?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]')?.focus();
    return () => doc?.removeEventListener("pointerdown", outside);
  }, [quantizeOpen]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const fire: Fire = (name, payload) => {
    setFault(undefined);
    void fireAction(bridge, name, payload).then((problem) => { if (problem && mounted.current) setFault(problem); });
  };
  const cols = wide ? 16 : columnsOf(grid), rows = grid.rows.slice(0, 8);
  const displayPlay = { ...play, generating: play.generating || grid.cells.some((c) => c.status === "generating") };
  const buttons = useRef<HTMLDivElement>(null);
  const nav = (id: string, key: string) => {
    const els = [...(buttons.current?.querySelectorAll<HTMLButtonElement>("button[data-cell]") ?? [])];
    const items = els.map((e) => ({ id: e.dataset.cell!, r: rows.findIndex((r) => r.id === e.dataset.row), c: Number(e.dataset.col) }));
    const to = neighbour(items, id, key);
    if (to) els.find((e) => e.dataset.cell === to)?.focus();
  };
  const pick = grid.cells.find((c) => c.id === selected) ?? grid.cells.find((c) => c.id === grid.keysCell) ?? grid.cells[0];
  const facts = pick?.status === "failed" ? pick.error ?? "This cell failed." : [pick?.bpm === undefined ? undefined : `${pick.bpm} BPM`, pick?.key, pick?.note].filter(Boolean).join(", ");
  const playing = (row: OracleRowView) => play.playing.some((p) => p.row === row.id);
  const cellFor = (row: OracleRowView, col: number) => {
    const cell = cellAt(grid, row.id, col), state = cellState(cell, play);
    return <CellButton key={`${row.id}/${col}`} bridge={bridge} row={row} cell={cell ? cell : undefined} col={col} state={state} progress={play.playing.find((p) => p.cell === cell?.id)?.progress}
      pending={!!cell && play.pending.includes(cell.id)} selected={cell?.id === pick?.id} keys={!!cell && grid.keysCell === cell.id} onSelect={setSelected} fire={fire} nav={nav} />;
  };
  const keysOn = !!pick && grid.keysCell === pick.id;
  return (
    <div ref={face} className="pf pf-oracle" data-face="oracle" data-host={host} data-view="grid">
      <div className="pf-oracle-head" role="group" aria-label="Oracle controls">
        <span className="pf-oracle-wordmark"><span className={`pf-oracle-head-iris${displayPlay.generating ? " is-lit" : ""}`} role="img" aria-label={displayPlay.generating ? "The GPU is generating" : "The GPU is idle"} />Oracle</span>
        {/* Presets stay on the face until the host window has its title menu (the compact design moves them there). */}
        <span className="pf-oracle-presets"><PresetStrip bridge={bridge} {...(history ?? {})} /></span>
        <div ref={quantize} className="pf-oracle-quantize" onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setQuantizeOpen(false); quantize.current?.querySelector<HTMLButtonElement>("button")?.focus(); }
          if (quantizeOpen && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
            e.preventDefault(); e.stopPropagation();
            const items = [...quantize.current!.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')], at = items.indexOf(e.target as HTMLButtonElement);
            items[e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
          }
        }}>
          <button type="button" className="pf-oracle-chip" data-sag-id={sagIds.face("quantize", bridge.address)} aria-label={`Launch on ${QUANTIZE_LEGENDS[QUANTIZE_VALUES.indexOf(grid.quantize)]}`} aria-haspopup="menu" aria-expanded={quantizeOpen} onClick={() => setQuantizeOpen(!quantizeOpen)}>Launch <b>{QUANTIZE_LEGENDS[QUANTIZE_VALUES.indexOf(grid.quantize)]}</b> ▾</button>
          {quantizeOpen && <div role="menu" aria-label="Launch quantise" className="pf-oracle-quantize-menu">{QUANTIZE_VALUES.map((q, i) => <button type="button" role="menuitemradio" aria-checked={grid.quantize === q} key={q} data-sag-id={sagIds.face("quantize", bridge.address, q)} onClick={() => { fire("oracle-quantize", { quantize: q }); setQuantizeOpen(false); quantize.current?.querySelector<HTMLButtonElement>("button")?.focus(); }}>{QUANTIZE_LEGENDS[i]}</button>)}</div>}
        </div>
        <button type="button" className={`pf-oracle-chip pf-oracle-record${play.armed ? " is-on" : ""}`} aria-pressed={play.armed} data-sag-id={sagIds.face("arm", bridge.address)} onClick={() => fire("oracle-arm", { armed: !play.armed })}>Record</button>
        <button type="button" className="pf-oracle-chip" data-sag-id={sagIds.face("warm-up", bridge.address)} disabled={play.warming} onClick={() => fire("oracle-warm-up", {})}>{play.warming ? "Warming up" : "Warm up"}</button>
      </div>
      <div className="pf-oracle-stage">
        <div className="pf-oracle-well">
          <div className="pf-oracle-grid" ref={buttons} data-oracle-grid style={{ "--cols": cols } as React.CSSProperties} role="group" aria-label="Clip grid">
            <span aria-hidden="true" />
            {Array.from({ length: cols }, (_, col) => <button key={col} type="button" className="pf-oracle-scene" data-sag-id={sagIds.face("scene", bridge.address, col)} aria-label={`Launch column ${col + 1}, ${sceneName(grid, col)}`} title={sceneName(grid, col)} onClick={() => fire("oracle-scene", sceneAction(grid, col))}>{grid.scenes.find((s) => s.col === col)?.name || col + 1}</button>)}
            {rows.map((row, i) => [
              <RowHead key={`${row.id}/head`} bridge={bridge} row={row} index={i} playing={playing(row)} pending={play.pending.some((id) => grid.cells.some((c) => c.id === id && c.row === row.id))} fire={fire} />,
              ...Array.from({ length: cols }, (_, col) => cellFor(row, col)),
            ])}
            {rows.length === 0 && <p className="pf-oracle-none">This Oracle has no rows yet.</p>}
          </div>
        </div>
        <div className="pf-oracle-eye-side"><Eye rows={rows} play={displayPlay} /></div>
      </div>
      <div className={`pf-oracle-inspector${pick?.status === "failed" ? " is-failed" : ""}`} role="group" aria-label="Selected cell">
        <span className="pf-oracle-picked" title={pick ? `${grid.rows.find((r) => r.id === pick.row)?.name ?? pick.row}, ${sceneName(grid, pick.col)}` : undefined}>{pick ? `${grid.rows.find((r) => r.id === pick.row)?.name ?? pick.row}, ${grid.scenes.find((s) => s.col === pick.col)?.name || pick.col + 1}` : "Select a cell"}</span>
        <span className="pf-oracle-facts" title={facts} role={pick?.status === "failed" ? "status" : undefined}>{facts || "No measurements"}</span>
        <Segments label="Stem" options={STEM_LEGENDS} icons={["Full", "Dr", "Bs", "Ot", "Vx", "−Dr"]} compact index={pick ? ORACLE_VIEWS.indexOf(pick.view) : 0} disabled={!pick || pick.status !== "ready" || !pick.hasStems}
          onSelect={(i) => { if (pick) fire("oracle-view", { cell: pick.id, view: ORACLE_VIEWS[i]! }); }} sag={{ "data-sag-id": sagIds.face("stem", bridge.address) }} />
        <button type="button" className="pf-oracle-chip" data-sag-id={sagIds.face("keys", bridge.address)} aria-pressed={keysOn} disabled={!pick || (!keysOn && pick.status !== "ready")} onClick={() => { if (pick) fire("oracle-keys", { cell: keysOn ? null : pick.id }); }}>Keys</button>
        <button type="button" className="pf-oracle-chip" data-sag-id={sagIds.face("reroll", bridge.address)} title={play.armed ? "Stop recording before re-rolling a cell" : "Generate this cell again with local ACE (free)"} disabled={play.armed || !pick || pick.status === "queued" || pick.status === "generating"} onClick={() => { if (pick) fire("oracle-reroll", { cell: pick.id }); }}>Re-roll</button>
      </div>
      {fault && <p className="pf-oracle-fault" role="status">{fault}</p>}
      <div className="pf-oracle-deck" role="group" aria-label="Sound">
        <Knob bridge={bridge} param="gain" label="Gain" />
        <Knob bridge={bridge} param="energy" label="Energy" item={{ percent: true }} />
        <Knob bridge={bridge} param="darkness" label="Darkness" item={{ percent: true }} />
        <Knob bridge={bridge} param="density" label="Density" item={{ percent: true }} />
        <Knob bridge={bridge} param="xfade" label="Crossfade" />
        <Knob bridge={bridge} param="chance" label="Refill" item={{ percent: true }} />
      </div>
      {grid.keysCell && <KeyStrip bridge={bridge} from={36} />}
    </div>
  );
}
