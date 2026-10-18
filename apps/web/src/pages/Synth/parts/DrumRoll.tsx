// The drum roll: the Drums tab's second view. Rows are the drums (the kick, then the Drum Kit's eight pads), columns are steps of the pattern, and a step is off, on or
// accent. It edits the same song as everything else: a step is a Note (the kick row writes the kick channel, a pad row the drums channel at the pad's pitch) and an accent is
// `Note.accent`, every gesture ONE envelope. droll.ts is the model, drollgesture.ts what one finger means, drollui.ts what this view remembers, toolsui.ts the folded tool row.
//
// Phone layout: the row names are a fixed column on the left (tap = hear the pad and choose its row; hold = the pad's menu; M mutes: the pad's saved `padN/mute`, the kick
// channel's mute for the kick row). A page of 16 steps is shown at a time, a pager moves by page, beats are shaded and the playhead runs. The tools are ONE row, folded by a
// "Tools" key. Steps are at least 36 px tall.
import { watchPlayhead } from "./RollView.tsx";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { Command, Note, Song } from "@creation-studio/synth";
import { auditionNote, positionBeat, pressNote, releaseNote, useAudio } from "../audio.ts";
import { stepMenu } from "../contextmenus.ts";
import { ContextSheet } from "../controls/ContextSheet.tsx";
import { createLongPress, type LongPress, useLongPress } from "../controls/longpress.ts";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import {
  backbeat, cellNotes, cellState, channelNotes, clearRow, copyBarOne, drumRows, editCommands, fillEvery, fourOnTheFloor, indexRowNotes, offbeat, rowPitch, setStep, setStepVelocity, shiftRow, stepCount, stepState, type DrumEdit, type DrumRow, type StepState,
} from "../droll.ts";
import { cellAt, createDrollGesture, type DrollContext } from "../drollgesture.ts";
import { DROLL_GRIDS, PAGE_STEPS, pageCount, pageRange, setDroll, useDroll } from "../drollui.ts";
import { mutedPads, padParam } from "../drumkit.ts";
import {
  GRIDS, LENGTH_PRESETS_BARS, barsOf, beatsPerBar, defaultPattern, gridBeats, lengthCommands, makeUniqueCommand, midiPattern, midiPatterns, midiVelocity, newPatternCommands, patternBeatAt, usesOf, type GridId, type Pt,
} from "../roll.ts";
import { setRoll, useRoll } from "../rollui.ts";
import { synthStore, useSynth } from "../store.ts";
import { setToolsOpen, useTools } from "../toolsui.ts";

export const ROW_H = 40;
export const NAME_W = 104;
/** The room the grid gets before it is measured (a 360 px phone with gutters, less the name column). */
const FALLBACK_W = 360 - 16 - NAME_W;

const LENGTHS = LENGTH_PRESETS_BARS.filter((b) => b <= 4);
const gridName = (id: GridId) => GRIDS.find((g) => g.id === id)?.label ?? id;

// ---------- the grid, drawn from props ----------

export type DrumGridProps = {
  rows: DrumRow[];
  /** The notes of a channel (the draft included). */
  notesOf: (channel: string) => Note[];
  stepBeats: number;
  /** The first step shown and how many. */
  from: number;
  count: number;
  stepW: number;
  playhead: number | undefined;
  lengthBeats: number;
  selectedRow: string;
  selection?: readonly string[];
  muted: (row: DrumRow) => boolean;
  handlers: { onPointerDown: (e: RPointerEvent<SVGSVGElement>) => void; onPointerMove: (e: RPointerEvent<SVGSVGElement>) => void; onPointerUp: (e: RPointerEvent<SVGSVGElement>) => void; onPointerCancel: (e: RPointerEvent<SVGSVGElement>) => void };
  svgRef?: React.Ref<SVGSVGElement>;
};

const STATE_WORDS: Record<StepState, string> = { off: "off", on: "on", accent: "accent" };

/** The steps of every row for the page shown: shaded by beat, a step lit when on, lit with a corner mark when accent, and the playhead. */
export function DrumGrid(p: DrumGridProps) {
  const w = p.count * p.stepW, h = p.rows.length * ROW_H;
  const cells: React.ReactNode[] = [];
  const selectedIds = new Set(p.selection);
  p.rows.forEach((row, r) => {
    const notes = indexRowNotes(row, p.notesOf(row.channel), p.stepBeats);
    for (let i = 0; i < p.count; i++) {
      const step = p.from + i, beat = step * p.stepBeats;
      const hits = notes.get(step) ?? [];
      const st = stepState(hits);
      const noteMuted = hits.length > 0 && hits.every((n) => n.muted);
      const selected = hits.some((n) => selectedIds.has(n.id));
      const onBeat = Math.abs(beat - Math.round(beat)) < 1e-6;
      const shade = Math.floor(beat + 1e-6) % 2 === 1;
      const x = i * p.stepW, y = r * ROW_H;
      cells.push(
        <g key={`${r}-${i}`} className={`cs-droll__cell is-${st}${shade ? " is-shade" : ""}${onBeat ? " is-beat" : ""}${p.muted(row) || noteMuted ? " is-muted" : ""}${selected ? " is-selected" : ""}`} data-ctl={`droll.step.${row.id}.${step + 1}`} data-state={STATE_WORDS[st]}>
          <rect x={x} y={y} width={p.stepW} height={ROW_H} className="cs-droll__bg" />
          {st !== "off" && <rect x={x + 2} y={y + 3} width={Math.max(2, p.stepW - 4)} height={ROW_H - 6} rx={3} className="cs-droll__hit" />}
          {st === "accent" && <path d={`M${x + p.stepW - 11} ${y + 4}h8v8z`} className="cs-droll__acc" />}
        </g>,
      );
    }
  });
  const head = p.playhead === undefined ? undefined : (p.playhead / p.stepBeats - p.from) * p.stepW;
  return (
    <svg ref={p.svgRef} className="cs-droll__grid" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="group" aria-label="Drum steps: tap a step to switch it on, again for accent, again for off; drag along a row to paint" data-ctl="droll.grid" {...p.handlers}>
      {cells}
      {p.rows.map((row, r) => (row.id === p.selectedRow ? <rect key={`sel${row.id}`} x={0} y={r * ROW_H} width={w} height={ROW_H} className="cs-droll__selrow" /> : null))}
      {head !== undefined && head >= 0 && head <= w && <line x1={head} x2={head} y1={0} y2={h} className="cs-droll__playhead" data-ctl="droll.playhead" />}
    </svg>
  );
}

// ---------- a row's name ----------

function RowName({ row, selected, muted, onHear, onRelease, onMenu, onMute, desktop = false }: { desktop?: boolean; row: DrumRow; selected: boolean; muted: boolean; onHear: () => void; onRelease: () => void; onMenu: (() => void) | undefined; onMute: () => void }) {
  const press = useLongPress(onMenu);
  return (
    <div className={`cs-droll__row${selected ? " is-selected" : ""}${muted ? " is-muted" : ""}`} style={{ height: ROW_H }} data-ctl={`droll.row.${row.id}`}>
      <button
        type="button"
        className="cs-droll__name"
        data-ctl={`droll.name.${row.id}`}
        aria-pressed={selected}
        aria-label={`${row.label}: tap to hear it and choose the row${onMenu === undefined ? "" : ", hold for its menu"}`}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          onHear();
          press.handlers.onPointerDown(e);
        }}
        onPointerMove={press.handlers.onPointerMove}
        onPointerUp={() => {
          press.handlers.onPointerUp();
          onRelease();
        }}
        onPointerCancel={() => {
          press.handlers.onPointerCancel();
          onRelease();
        }}
        onPointerLeave={press.handlers.onPointerLeave}
        onContextMenu={press.handlers.onContextMenu}
        onClick={(e) => {
          if (e.detail === 0) onHear(); // the keyboard
        }}
      >
        {row.label}
      </button>
      <button type="button" className={`cs-droll__mute${muted ? " is-on" : ""}`} data-ctl={`droll.mute.${row.id}`} aria-pressed={muted} aria-label={`Mute ${row.label}`} onClick={onMute}>
        {desktop ? "Mute" : "M"}
      </button>
    </div>
  );
}

// ---------- the view ----------

export type DrumRollProps = {
  /** A long press on a pad's name: the pad's own menu (the Drums tab owns it). */
  onPadMenu?: (pad: number) => void;
  /** A pad's name tapped: choose that pad in the Drums tab too. */
  onSelectPad?: (pad: number) => void;
  /** Whether the tool row is shown, instead of what was remembered (for a static render in a test). */
  tools?: boolean;
  visible?: boolean;
  memory?: typeof useDroll;
  rollMemory?: typeof useRoll;
  onSubject?: (pattern: string) => void;
  onNew?: () => void;
  specialTool?: "mute";
  Select?: "select" | React.ComponentType<React.SelectHTMLAttributes<HTMLSelectElement>>;
};

export function DrumRoll({ onPadMenu, onSelectPad, tools, specialTool, visible = true, memory = useDroll, rollMemory = useRoll, onSubject, onNew, Select = "select" }: DrumRollProps) {
  const setDroll = memory.setState;
  const setRoll = rollMemory.setState;
  const separator = memory === useDroll ? " · " : ", ";
  const song = useSynth((s) => s.song);
  const mem = memory((s) => s);
  const rollPattern = rollMemory((s) => s.pattern);
  const rollChannel = rollMemory((s) => s.channel);
  const noteSelection = rollMemory((s) => s.selected);
  const storedTools = useTools((s) => s.open.droll);
  const toolsOpen = tools ?? storedTools;
  const playing = useAudio((s) => s.playing);
  const [width, setWidth] = useState(FALLBACK_W);
  const [draft, setDraft] = useState<DrumEdit[] | undefined>(undefined);
  const [playhead, setPlayhead] = useState<number | undefined>(undefined);
  const [menu, setMenu] = useState<{ row: DrumRow; step: number } | undefined>(undefined);
  const wrap = useRef<HTMLDivElement>(null);

  const patternId = rollPattern !== undefined && midiPattern(song, rollPattern) !== undefined ? rollPattern : rollMemory === useRoll ? defaultPattern(song) : undefined;
  const pattern = midiPattern(song, patternId);
  const rows = useMemo(() => drumRows(rollMemory === useRoll ? song : { ...song, channels: song.channels.filter((c) => c.id === rollChannel) }), [song, rollChannel, rollMemory]);
  const lengthBeats = pattern?.lengthBeats ?? 4;
  const perBar = beatsPerBar(song);
  const stepBeats = gridBeats(mem.grid);
  const steps = stepCount(lengthBeats, stepBeats);
  const { from, count } = pageRange(steps, mem.page);
  const pages = pageCount(steps);
  const stepW = Math.max(14, Math.floor(width / Math.max(1, count)));
  const selected = rows.find((r) => r.id === mem.row) ?? rows[0];

  const notesOf = (channel: string): Note[] => {
    const d = draft?.find((e) => e.channel === channel);
    return d !== undefined ? d.after : patternId === undefined ? [] : channelNotes(song, patternId, channel);
  };

  // the room: the width of the area right of the names
  useEffect(() => {
    const el = wrap.current;
    if (el === null) return;
    const read = () => setWidth(Math.max(120, Math.round(el.clientWidth - NAME_W)));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the playhead, mapped into the pattern; while playing the page follows it
  useEffect(() => {
    if (patternId === undefined) return;
    const read = () => {
      const at = patternBeatAt(synthStore.getState().song, patternId, positionBeat(), rollMemory.getState().block);
      setPlayhead((old) => (old !== undefined && at !== undefined && Math.abs(old - at) < 0.01 ? old : at));
    };
    return watchPlayhead(read, visible, playing);
  }, [patternId, playing, visible, rollMemory]);
  useEffect(() => {
    if (!playing || playhead === undefined) return;
    const step = Math.floor(playhead / stepBeats);
    if (step < from || step >= from + count) setDroll({ page: Math.min(pages - 1, Math.floor(step / PAGE_STEPS)) });
  }, [playhead]); // eslint-disable-line react-hooks/exhaustive-deps

  // a page that no longer exists (a shorter pattern, a coarser grid) is clamped
  useEffect(() => {
    if (mem.page > pages - 1) setDroll({ page: pages - 1 });
  }, [mem.page, pages]);

  // ----- editing: every gesture is one envelope -----
  const commit = (label: string, edits: DrumEdit[]) => {
    if (patternId === undefined) return;
    const commands = editCommands(patternId, edits);
    if (commands.length > 0) synthStore.getState().edit(label, commands);
  };
  const hear = (row: DrumRow, accent = false) => void auditionNote(row.channel, rowPitch(row, patternId === undefined ? [] : channelNotes(song, patternId, row.channel)), 100, 250, accent);
  const ctx: DrollContext = {
    rows,
    stepW,
    rowH: ROW_H,
    scrollX: from * stepW,
    steps: from + count, // the steps on the page: a drag past its edge stops there
    stepBeats,
    lengthBeats,
    notesOf: (ch) => (patternId === undefined ? [] : channelNotes(synthStore.getState().song, patternId, ch)),
  };
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const latest = useRef({ commit, hear });
  latest.current = { commit, hear };
  const gesture = useMemo(
    () =>
      createDrollGesture(() => ctxRef.current, {
        draft: setDraft,
        commit: (label, edits) => latest.current.commit(label, edits),
        sound: (row, accent) => latest.current.hear(row, accent),
        menu: (t) => setMenu(t),
      }),
    [],
  );
  const long = useRef<LongPress | null>(null);
  if (long.current === null) long.current = createLongPress(() => void gesture.longPress());
  const pointers = useRef(new Set<number>());
  const stepAction = useRef<{ pointer: number; command?: Command } | undefined>(undefined);
  const rel = (e: RPointerEvent<SVGSVGElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const handlers = {
    onPointerDown: (e: RPointerEvent<SVGSVGElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      pointers.current.add(e.pointerId);
      if (pointers.current.size > 1) {
        gesture.cancel();
        stepAction.current = undefined;
        long.current!.cancel();
        return;
      }
      const p = rel(e);
      const cell = cellAt(ctx, p), row = cell && rows[cell.row];
      const hits = row && cell ? cellNotes(row, ctx.notesOf(row.channel), cell.step, stepBeats) : [];
      const selecting = memory !== useDroll && (e.shiftKey || e.ctrlKey || e.metaKey);
      if (memory !== useDroll && row && patternId !== undefined) {
        const ids = hits.map((n) => n.id), before = rollMemory.getState();
        const old = before.channel === row.channel ? before.selected : [];
        setRoll({ pattern: patternId, channel: row.channel, selected: selecting ? [...old.filter((id) => !ids.includes(id)), ...ids.filter((id) => !old.includes(id))] : ids });
        setDroll({ row: row.id });
      }
      if (specialTool === "mute" || selecting) {
        stepAction.current = { pointer: e.pointerId, ...(specialTool === "mute" && !selecting && hits[0] && row && patternId !== undefined ? { command: { op: "set_notes_muted", pattern: patternId, channel: row.channel, ids: hits.map((n) => n.id), muted: !hits[0].muted } } : {}) };
        return;
      }
      gesture.down(p);
      long.current!.down(p.x, p.y);
    },
    onPointerMove: (e: RPointerEvent<SVGSVGElement>) => {
      if (!pointers.current.has(e.pointerId) || pointers.current.size > 1) return;
      if (stepAction.current) return;
      const p = rel(e);
      gesture.move(p);
      long.current!.move(p.x, p.y);
    },
    onPointerUp: (e: RPointerEvent<SVGSVGElement>) => {
      const had = pointers.current.has(e.pointerId), single = pointers.current.size === 1;
      pointers.current.delete(e.pointerId);
      long.current!.cancel();
      const action = stepAction.current;
      if (action?.pointer === e.pointerId) {
        stepAction.current = undefined;
        if (had && single && action.command) synthStore.getState().edit("Mute notes", [action.command]);
        return;
      }
      if (had && single) gesture.up(rel(e));
    },
    onPointerCancel: (e: RPointerEvent<SVGSVGElement>) => {
      pointers.current.delete(e.pointerId);
      long.current!.cancel();
      gesture.cancel();
      stepAction.current = undefined;
    },
  };

  // ----- the tools -----
  const channelOf = (row: DrumRow) => (patternId === undefined ? [] : channelNotes(song, patternId, row.channel));
  /** Apply a helper to the selected row's channel: one edit, one envelope. */
  const tool = (label: string, make: (notes: Note[], row: DrumRow) => Note[]) => {
    if (selected === undefined) return;
    const before = channelOf(selected);
    commit(label, [{ channel: selected.channel, before, after: make(before, selected) }]);
  };
  const choosePattern = (id: string) => onSubject ? onSubject(id) : setRoll({ pattern: id, block: undefined, selected: [], view: undefined });
  const newPattern = () => {
    if (onNew) return onNew();
    const { commands, id } = newPatternCommands(song, 1, { channel: rollMemory.getState().channel ?? rows[0]?.channel });
    synthStore.getState().edit("New pattern", commands);
    if (onSubject) onSubject(id);
    else setRoll({ pattern: id, block: undefined, selected: [], view: undefined });
  };
  const unique = () => {
    if (patternId === undefined) return;
    const m = makeUniqueCommand(song, patternId);
    if (m === undefined) return;
    synthStore.getState().edit("Make pattern unique", [m.command]);
    if (onSubject) onSubject(m.id);
    else setRoll({ pattern: m.id, selected: [] });
  };
  const setLength = (bars: number) => {
    if (patternId === undefined) return;
    const c = lengthCommands(song, patternId, bars * perBar);
    if (c !== undefined) synthStore.getState().edit(`Pattern ${bars} ${bars === 1 ? "bar" : "bars"}`, c);
  };
  const muted = (row: DrumRow) => (row.kind === "kick" ? song.channels.find((c) => c.id === row.channel)?.mute === true : mutedPads(song, row.channel).includes(row.pad!));
  const toggleMute = (row: DrumRow) => {
    if (row.kind === "kick") synthStore.getState().setChannelMute(row.channel, !muted(row));
    else synthStore.getState().setInstrumentParam(row.channel, padParam(row.pad!, "mute"), muted(row) ? 0 : 1);
  };

  if (rows.length === 0 || patternId === undefined || pattern === undefined || selected === undefined) {
    return (
      <section className="cs-droll cs-droll--empty" data-ctl="droll" aria-label="Drum roll">
        <p className="cs-fx__none" data-ctl="droll.empty">
          {rows.length === 0 ? "This song has no kick or Drum Kit track to write steps for." : "There is no pattern to edit yet."}
        </p>
        {rows.length > 0 && <Key ctl="droll.new" label="New pattern" onClick={newPattern} />}
      </section>
    );
  }
  const stepOfMenu = menu === undefined ? undefined : cellState(menu.row, channelOf(menu.row), menu.step, stepBeats);
  const menuNotes = menu === undefined ? [] : channelOf(menu.row).filter((n) => cellState(menu.row, [n], menu.step, stepBeats) !== "off");
  const helper = selected.kind === "kick" ? { id: "floor", label: "Four on the floor", make: (n: Note[], r: DrumRow) => fourOnTheFloor(n, r, stepBeats, lengthBeats) } : selected.pad === 3 || selected.pad === 4 ? { id: "offbeat", label: "Offbeat", make: (n: Note[], r: DrumRow) => offbeat(n, r, stepBeats, lengthBeats) } : selected.pad === 1 || selected.pad === 2 ? { id: "backbeat", label: "Backbeat", make: (n: Note[], r: DrumRow) => backbeat(n, r, stepBeats, lengthBeats, perBar) } : undefined;
  const barsLabel = (() => {
    const a = Math.floor((from * stepBeats) / perBar) + 1, b = Math.max(a, Math.ceil(((from + count) * stepBeats) / perBar - 1e-9));
    return a === b ? `Bar ${a}` : `Bars ${a} to ${b}`;
  })();

  return (
    <section className="cs-droll" data-ctl="droll" aria-label="Drum roll">
      <div className="cs-droll__bar">
        <Key ctl="droll.tools" toggle on={toolsOpen} label="Tools" ariaLabel={toolsOpen ? "Fold the tools away" : "Show the tools: pattern, grid, length, row actions"} onClick={() => setToolsOpen("droll")} />
        <span className="cs-droll__sum" data-ctl="droll.summary">
          {pattern.name}{separator}{gridName(mem.grid)}{separator}{barsOf(song, patternId)} {barsOf(song, patternId) === 1 ? "bar" : "bars"}
        </span>
        {pages > 1 && (
          <div className="cs-droll__pager" role="group" aria-label="Page of steps">
            <Key ctl="droll.page.prev" square label="‹" ariaLabel="Earlier steps" disabled={mem.page <= 0} onClick={() => setDroll({ page: mem.page - 1 })} />
            <span className="cs-droll__pagelabel" data-ctl="droll.page.label" role="status">
              {barsLabel}
            </span>
            <Key ctl="droll.page.next" square label="›" ariaLabel="Later steps" disabled={mem.page >= pages - 1} onClick={() => setDroll({ page: mem.page + 1 })} />
          </div>
        )}
      </div>

      {toolsOpen && (
        <div className="cs-droll__tools" role="toolbar" aria-label="Drum roll tools" data-ctl="droll.toolrow">
          <label className="cs-roll__pick">
            <span className="cs-sr">Pattern</span>
            <Select className="cs-conn__select" data-ctl="droll.pattern" aria-label="Pattern" value={patternId} onChange={(e) => choosePattern(e.target.value)}>
              {midiPatterns(song).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </label>
          <Key ctl="droll.new" label="New" ariaLabel="New clip for the selected track" onClick={newPattern} />
          <Key ctl="droll.unique" label="Unique" ariaLabel="Make this pattern unique (its first block gets its own copy)" disabled={usesOf(song, patternId) < 2} title={usesOf(song, patternId) < 2 ? "Only one block plays this pattern" : undefined} onClick={unique} />
          <label className="cs-roll__pick cs-roll__pick--grid">
            <span className="cs-sr">Grid</span>
            <Select className="cs-conn__select" data-ctl="droll.grid.select" aria-label="Step length" value={mem.grid} onChange={(e) => setDroll({ grid: e.target.value as GridId, page: 0 })}>
              {DROLL_GRIDS.map((g) => (
                <option key={g} value={g}>
                  {gridName(g)}
                </option>
              ))}
            </Select>
          </label>
          <div className="cs-seg" role="group" aria-label="Pattern length in bars">
            {LENGTHS.map((b) => (
              <Key key={b} ctl={`droll.length.${b}`} toggle on={barsOf(song, patternId) === b} label={`${b} ${b === 1 ? "bar" : "bars"}`} onClick={() => setLength(b)} />
            ))}
          </div>
          <Key ctl="droll.loadpattern" label="Pattern from a pack" ariaLabel="Load a drum pattern from a pack's MIDI files" disabled title="Waiting for the MIDI drum-pattern reader (the pack's .mid files are listed by the server already)" onClick={() => undefined} />
          <div className="cs-droll__acts" role="group" aria-label={`Actions on the ${selected.label} row`}>
            <span className="cs-droll__rowname" data-ctl="droll.rowname">
              Row: {selected.label}
            </span>
            <Key ctl="droll.clear" label="Clear row" ariaLabel={`Clear the ${selected.label} row`} onClick={() => tool("Clear row", (n, r) => clearRow(n, r))} />
            <Key ctl="droll.copybar" label="Copy bar 1" ariaLabel="Copy the first bar of this row to the other bars" disabled={barsOf(song, patternId) < 2} onClick={() => tool("Copy bar 1", (n, r) => copyBarOne(n, perBar, lengthBeats, [r]))} />
            <Key ctl="droll.shift.left" square label="◀" ariaLabel={`Shift the ${selected.label} row one step earlier`} onClick={() => tool("Shift row left", (n, r) => shiftRow(n, r, -1, stepBeats, lengthBeats))} />
            <Key ctl="droll.shift.right" square label="▶" ariaLabel={`Shift the ${selected.label} row one step later`} onClick={() => tool("Shift row right", (n, r) => shiftRow(n, r, 1, stepBeats, lengthBeats))} />
            {helper !== undefined && <Key ctl={`droll.helper.${helper.id}`} label={helper.label} ariaLabel={`${helper.label} on the ${selected.label} row`} onClick={() => tool(helper.label, helper.make)} />}
          </div>
        </div>
      )}

      <div className="cs-droll__stage" ref={wrap} data-ctl="droll.stage">
        <div className="cs-droll__names" style={{ width: NAME_W }} data-ctl="droll.names">
          {rows.map((row) => (
            <RowName
              desktop={memory !== useDroll}
              key={row.id}
              row={row}
              selected={row.id === selected.id}
              muted={muted(row)}
              onHear={() => {
                setDroll({ row: row.id });
                if (row.pad !== undefined) onSelectPad?.(row.pad);
                void pressNote(row.channel, rowPitch(row, channelOf(row)), 100);
              }}
              onRelease={() => releaseNote(row.channel, rowPitch(row, channelOf(row)))}
              onMenu={row.pad !== undefined && onPadMenu !== undefined ? () => onPadMenu(row.pad!) : undefined}
              onMute={() => toggleMute(row)}
            />
          ))}
        </div>
        <DrumGrid rows={rows} notesOf={notesOf} stepBeats={stepBeats} from={from} count={count} stepW={stepW} playhead={playhead} lengthBeats={lengthBeats} selectedRow={selected.id} selection={memory === useDroll ? undefined : noteSelection} muted={muted} handlers={handlers} />
      </div>
      <p className="cs-fx__none" data-ctl="droll.help">
        {specialTool === "mute" ? "Mute notes: click a filled step to mute or unmute its notes." : "Tap a step to switch it on, tap again for accent, again for off. Drag along a row to paint. Hold a step for its sheet."}
        {memory !== useDroll && " Shift-click steps to select notes without changing them; use Mute or unmute notes in Edit, Notes."}
      </p>

      <ContextSheet
        open={menu !== undefined}
        onClose={() => setMenu(undefined)}
        ctl="droll.step.menu"
        title={<Tape size="m">{menu === undefined ? "Step" : `${menu.row.label}${separator}step ${menu.step + 1}`}</Tape>}
        subtitle={menu === undefined ? undefined : `bar ${Math.floor((menu.step * stepBeats) / perBar) + 1}${separator}beat ${((menu.step * stepBeats) % perBar) + 1}`}
        items={
          menu === undefined || stepOfMenu === undefined
            ? []
            : stepMenu({
                state: stepOfMenu,
                velocity: menuNotes[0] === undefined ? undefined : menuNotes[0].velocity,
                onAccent: (on) => {
                  const before = channelOf(menu.row);
                  commit(on ? "Accent a step" : "Unaccent a step", [{ channel: menu.row.channel, before, after: setStep(before, menu.row, menu.step, stepBeats, on ? "accent" : "on", lengthBeats) }]);
                },
                onVelocity: (v) => {
                  const before = channelOf(menu.row);
                  commit("Step velocity", [{ channel: menu.row.channel, before, after: setStepVelocity(before, menu.row, menu.step, stepBeats, v) }]);
                },
                onFill: (every) => {
                  const before = channelOf(menu.row);
                  commit(`Fill every ${every} steps`, [{ channel: menu.row.channel, before, after: fillEvery(before, menu.row, menu.step, every, stepBeats, lengthBeats, stepOfMenu === "off" ? "on" : stepOfMenu) }]);
                },
                onDelete: () => {
                  const before = channelOf(menu.row);
                  commit("Delete a step", [{ channel: menu.row.channel, before, after: setStep(before, menu.row, menu.step, stepBeats, "off", lengthBeats) }]);
                },
              })
        }
      />
      <span className="cs-sr" data-ctl="droll.velocity.hint">
        {menuNotes[0] === undefined ? "" : `Velocity ${midiVelocity(menuNotes[0].velocity)}`}
      </span>
    </section>
  );
}

