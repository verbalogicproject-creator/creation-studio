import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { FaceProps, ParamBridge } from "@creation-studio/plugin-ui";
import { Glass, KeyStrip, Knob, Latch, PresetStrip, Segments } from "@creation-studio/plugin-ui/kit";
import { sagIds } from "../../kit/sag.ts";
import { createGestureScope } from "../kick/gesture-scope.ts";
import {
  EMPTY_GRID, EMPTY_PLAY, fireAction, pressAction, sceneAction, ORACLE_VIEWS, QUANTIZE_LEGENDS, QUANTIZE_VALUES, STEM_LEGENDS, cellAt, cellLabel, cellState, columnsOf, levelParam, neighbour, ringArc, ringRadius, sceneName,
  type OracleActionName, type OracleActionPayload, type OracleCellView, type OracleGridView, type OracleHost, type OraclePlayView, type OracleRowView,
} from "./model.ts";

export type OracleFaceProps = FaceProps & {
  /** The grid and the play state, from the host (the web lane); without it the face shows an empty grid. */
  oracle?: OracleHost;
  /** Which view opens first: the grid with the eye monitor, or the eye in the centre. */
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

function CellButton({ bridge, row, cell, state, progress, pending, selected, keys, onSelect, fire, nav }: {
  bridge: ParamBridge; row: OracleRowView; cell: OracleCellView | undefined; col: number; state: ReturnType<typeof cellState>; progress?: number; pending: boolean; selected: boolean; keys: boolean;
  onSelect: (id: string) => void; fire: Fire; nav: (id: string, key: string) => void;
}) {
  const col = cell?.col ?? 0;
  if (!cell) return <span className="pf-oracle-cell is-empty" data-state="empty" role="img" aria-label={cellLabel(row, col, undefined, "empty")} />;
  const label = cellLabel(row, cell.col, cell, state);
  const click = () => { onSelect(cell.id); const a = pressAction(state, cell); if (a) fire(a.name, a.payload as never); };
  const key = (e: KeyboardEvent<HTMLButtonElement>) => { if (e.key.startsWith("Arrow")) { e.preventDefault(); nav(cell.id, e.key); } };
  const sag = sagIds.face("cell", bridge.address, cell.id);
  return (
    <button type="button" data-sag-id={sag} data-cell={cell.id} data-state={state} data-row={row.id} data-col={cell.col}
      className={`pf-oracle-cell is-${state}${selected ? " is-selected" : ""}${pending ? " is-pending" : ""}${keys ? " is-keys" : ""}`}
      aria-label={label} title={state === "failed" ? cell.error ?? "This cell failed." : label} aria-pressed={state === "playing"}
      aria-disabled={state === "ready" || state === "playing" ? undefined : true} onFocus={() => onSelect(cell.id)} onClick={click} onKeyDown={key}>
      {state === "playing" && <svg className="pf-oracle-cell-arc" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" className="pf-oracle-cell-track" /><path className="pf-oracle-arc" d={ringArc(14, 14, 11, progress ?? 0)} /></svg>}
      <span className="pf-oracle-cell-text">{state === "failed" ? "Failed" : state === "queued" ? "Waiting" : state === "generating" ? "Generating" : cell.view === "full" ? "" : STEM_LEGENDS[ORACLE_VIEWS.indexOf(cell.view)]}</span>
      {pending && <span className="pf-oracle-cell-next" aria-hidden="true" />}
    </button>
  );
}

function RowHead({ bridge, row, index, playing, fire }: { bridge: ParamBridge; row: OracleRowView; index: number; playing: boolean; fire: Fire }) {
  return (
    <div className="pf-oracle-rowhead" role="group" aria-label={`${row.name} row`}>
      <span className="pf-oracle-rowname" title={row.name}>{row.name}</span>
      <Knob bridge={bridge} param={levelParam(index)} label={`${row.name} level`} size="S" />
      <button type="button" className="pf-key pf-oracle-stop" data-sag-id={sagIds.face("stop", bridge.address, row.id)} aria-label={`Stop ${row.name}`} disabled={!playing} onClick={() => fire("oracle-stop", { row: row.id })}>Stop</button>
    </div>
  );
}

export function OracleFace({ bridge: source, host, history, oracle, initialView = "grid" }: OracleFaceProps) {
  const scope = useMemo(() => createGestureScope(source), [source]);
  useEffect(() => () => scope.cancel(), [scope]);
  const bridge = scope.bridge;
  const [grid, setGrid] = useState<OracleGridView>(() => oracle?.grid() ?? EMPTY_GRID), [play, setPlay] = useState<OraclePlayView>(() => oracle?.play() ?? EMPTY_PLAY);
  useEffect(() => {
    const read = () => { setGrid(oracle?.grid() ?? EMPTY_GRID); setPlay(oracle?.play() ?? EMPTY_PLAY); };
    read();
    return oracle?.subscribe(read);
  }, [oracle]);
  const [view, setView] = useState<"grid" | "eye">(initialView), [selected, setSelected] = useState<string>(), [fault, setFault] = useState<string>();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const fire: Fire = (name, payload) => {
    setFault(undefined);
    void fireAction(bridge, name, payload).then((problem) => { if (problem && mounted.current) setFault(problem); });
  };
  const cols = columnsOf(grid), rows = grid.rows.slice(0, 8);
  const buttons = useRef<HTMLDivElement>(null);
  const nav = (id: string, key: string) => {
    const els = [...(buttons.current?.querySelectorAll<HTMLButtonElement>("button[data-cell]") ?? [])];
    const items = els.map((e) => ({ id: e.dataset.cell!, r: rows.findIndex((r) => r.id === e.dataset.row), c: Number(e.dataset.col) }));
    const to = neighbour(items, id, key);
    if (to) els.find((e) => e.dataset.cell === to)?.focus();
  };
  const pick = grid.cells.find((c) => c.id === selected);
  const playing = (row: OracleRowView) => play.playing.some((p) => p.row === row.id);
  const cellFor = (row: OracleRowView, col: number) => {
    const cell = cellAt(grid, row.id, col), state = cellState(cell, play);
    return <CellButton key={`${row.id}/${col}`} bridge={bridge} row={row} cell={cell ? cell : undefined} col={col} state={state} progress={play.playing.find((p) => p.cell === cell?.id)?.progress}
      pending={!!cell && play.pending.includes(cell.id)} selected={cell?.id === selected} keys={!!cell && grid.keysCell === cell.id} onSelect={setSelected} fire={fire} nav={nav} />;
  };
  const keysOn = !!pick && grid.keysCell === pick.id;
  return (
    <div className={`pf pf-oracle is-${view}`} data-face="oracle" data-host={host} data-view={view}>
      <div className="pf-face-head"><span className="pf-wordmark">Oracle</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
      <div className="pf-oracle-toolbar" role="group" aria-label="Oracle controls">
        <Segments label="View" options={["Grid", "Eye"]} compact index={view === "grid" ? 0 : 1} onSelect={(i) => setView(i === 0 ? "grid" : "eye")} sag={{ "data-sag-id": sagIds.face("view", bridge.address) }} />
        <Segments label="Launch on" options={QUANTIZE_LEGENDS} compact index={QUANTIZE_VALUES.indexOf(grid.quantize)} onSelect={(i) => fire("oracle-quantize", { quantize: QUANTIZE_VALUES[i]! })} sag={{ "data-sag-id": sagIds.face("quantize", bridge.address) }} />
        <span data-sag-id={sagIds.face("arm", bridge.address)} className="pf-oracle-arm"><Latch label="Record" on={play.armed} onToggle={(armed) => fire("oracle-arm", { armed })} /></span>
        <button type="button" className="pf-key pf-oracle-warm" data-sag-id={sagIds.face("warm-up", bridge.address)} disabled={play.warming} onClick={() => fire("oracle-warm-up", {})}>{play.warming ? "Warming up" : "Warm up"}</button>
      </div>
      <Glass tint="#4E4A5E" label={view === "grid" ? "Clip grid with the eye monitor" : "The eye with every row's cells"}>
        {view === "grid" ? (
          <div className="pf-oracle-stage">
            <div className="pf-oracle-grid" ref={buttons} data-oracle-grid style={{ "--cols": cols } as React.CSSProperties} role="group" aria-label="Clip grid">
              <span className="pf-oracle-corner" aria-hidden="true" />
              {Array.from({ length: cols }, (_, col) => (
                <button key={col} type="button" className="pf-key pf-oracle-scene" data-sag-id={sagIds.face("scene", bridge.address, col)} aria-label={`Launch column ${col + 1}, ${sceneName(grid, col)}`}
                  onClick={() => fire("oracle-scene", sceneAction(grid, col))}>{sceneName(grid, col)}</button>
              ))}
              {rows.map((row, i) => [
                <RowHead key={`${row.id}/head`} bridge={bridge} row={row} index={i} playing={playing(row)} fire={fire} />,
                ...Array.from({ length: cols }, (_, col) => cellFor(row, col)),
              ])}
              {rows.length === 0 && <p className="pf-oracle-none">This Oracle has no rows yet.</p>}
            </div>
            <Eye rows={rows} play={play} />
          </div>
        ) : (
          <div className="pf-oracle-stage is-eye">
            <Eye rows={rows} play={play} large />
            <div className="pf-oracle-strips" ref={buttons} data-oracle-grid style={{ "--cols": cols } as React.CSSProperties} role="group" aria-label="Rows">
              {rows.map((row, i) => <div key={row.id} className="pf-oracle-strip">
                <RowHead bridge={bridge} row={row} index={i} playing={playing(row)} fire={fire} />
                <div className="pf-oracle-chips">{Array.from({ length: cols }, (_, col) => cellFor(row, col))}</div>
              </div>)}
              <div className="pf-oracle-scenes" role="group" aria-label="Scenes">{Array.from({ length: cols }, (_, col) => (
                <button key={col} type="button" className="pf-key pf-oracle-scene" data-sag-id={sagIds.face("scene", bridge.address, col)} aria-label={`Launch column ${col + 1}, ${sceneName(grid, col)}`}
                  onClick={() => fire("oracle-scene", sceneAction(grid, col))}>{sceneName(grid, col)}</button>
              ))}</div>
            </div>
          </div>
        )}
      </Glass>
      <div className="pf-oracle-inspector" role="group" aria-label="Selected cell">
        <span className="pf-oracle-picked">{pick ? `${grid.rows.find((r) => r.id === pick.row)?.name ?? pick.row}, column ${pick.col + 1}` : "No cell selected"}</span>
        <Segments label="Stem" options={STEM_LEGENDS} compact index={pick ? ORACLE_VIEWS.indexOf(pick.view) : 0} disabled={!pick || pick.status !== "ready" || !pick.hasStems}
          onSelect={(i) => { if (pick) fire("oracle-view", { cell: pick.id, view: ORACLE_VIEWS[i]! }); }} sag={{ "data-sag-id": sagIds.face("stem", bridge.address) }} />
        <span data-sag-id={sagIds.face("keys", bridge.address)}><Latch label="Keys" on={keysOn} disabled={!pick || pick.status !== "ready"} onToggle={(on) => { if (pick) fire("oracle-keys", { cell: on ? pick.id : null }); }} /></span>
        {pick?.status === "failed" && pick.error && <span className="pf-oracle-error" role="status">{pick.error}</span>}
      </div>
      {fault && <p className="pf-oracle-fault" role="status">{fault}</p>}
      <div className="pf-deck pf-oracle-deck">
        <section className="pf-plate" aria-label="Output"><Knob bridge={bridge} param="gain" label="Gain" size="L" /></section>
        <section className="pf-plate" aria-label="Prompt knobs"><Knob bridge={bridge} param="energy" label="Energy" item={{ percent: true }} /><Knob bridge={bridge} param="darkness" label="Darkness" item={{ percent: true }} /><Knob bridge={bridge} param="density" label="Density" item={{ percent: true }} /></section>
        <section className="pf-plate" aria-label="Launch"><Knob bridge={bridge} param="xfade" label="Crossfade" /><Knob bridge={bridge} param="chance" label="Refill chance" item={{ percent: true }} /></section>
      </div>
      <KeyStrip bridge={bridge} from={36} />
    </div>
  );
}
