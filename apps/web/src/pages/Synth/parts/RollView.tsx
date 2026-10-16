// The Roll: the piano roll for one track of one pattern. Header (which pattern, which track), tool row (Draw, Select, Erase, grid, snap), options (note length,
// scale lock, fold, ghosts, stamps, the pattern sheet), the grid with its keyboard column and time ruler, the lanes under it (velocity, slide, accent), and the
// inspector for the selected notes.
//
// The pieces: roll.ts is the note model (pure), rollgesture.ts is what one finger means in each tool (pure), rollui.ts is what the view remembers, RollGrid.tsx
// draws. This file wires them to pointers, the store (every gesture is ONE envelope through `edit`) and the sound (notes sound as they are placed and
// dragged, through `auditionNote`). Two fingers always scroll and pinch-zoom; one finger never scrolls the grid. Every drag has a tap alternative: the
// inspector's steppers and number fields, the arrow keys on the grid, and a long press to add a note to the selection.
import { freshPointerGesture } from "../../../desk/editors/gesture.ts";
import type { Command, Note } from "@creation-studio/synth";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { auditionNote, positionBeat, useAudio } from "../audio.ts";
import { useArm } from "./LiveLamp.tsx";
import { createCommitDelay } from "../commitdelay.ts";
import { ContextSheet } from "../controls/ContextSheet.tsx";
import { noteMenu } from "../contextmenus.ts";
import { createLongPress, type LongPress } from "../controls/longpress.ts";
import { IconBack } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { capOf } from "../params.ts";
import {
  ARP_PATTERNS, CHORDS, GRIDS, LENGTH_PRESETS_BARS, MAX_INVERSION, TICK, arpNotes, barsOf, beatsPerBar, chordNotes, chordPitches, clampView, copyClip, defaultChannel, defaultPattern, deleteNotes, diffCommands, duplicateNotes, floorTo, ghostNotes,
  gridBeats, initialView, kickMarks, lengthCommands, makeUniqueCommand, mergeCommand, midiPattern, midiPatterns, midiVelocity, moveNotes, newPatternCommands, notesOf, nudgePitch, panView, pasteClip, patternBeatAt, pinchView, pitchName, pruneSelection,
  defaultDrawCells, feelDefault, lengthLabel, quantizeCommand, resizeNotes, rollChannels, rowMap, scaleClasses, scaleVelocities, selectAll, setDurations, setVelocity, splitCommands, stepLength, stepOf, tonicClass, toggleFlag, toggleId, transposeCommand, usesOf, velocityAt, zoomView,
  createNoteMuteGesture, notesInRange, rollRangeFromDrag, rollRangeCommands, xOfBeat, type RollRange, type RollRangeAction, type GridId, type NoteRef, type Pt, type View,
} from "../roll.ts";
import { createGesture, type GestureContext, type Tool } from "../rollgesture.ts";
import { setRoll, useRoll, type Lane } from "../rollui.ts";
import { synthStore, useSynth } from "../store.ts";
import { setToolsOpen, useTools } from "../toolsui.ts";
import { channelCap } from "../tracks.ts";
import { isDeskCommandKey } from "../../../desk/editors/keys.ts";
import { Grid, KEY_COL, Keys, LANE_H, Lanes, RULER_H, Ruler, nearestMark } from "./RollGrid.tsx";

/** Before the grid is measured (and in a static render): a 360 px phone with 8 px gutters, less the keyboard column. */
const FALLBACK = { w: 360 - 16 - KEY_COL, h: 300 };
const TOOLS: { id: Tool; label: string }[] = [
  { id: "draw", label: "Draw" },
  { id: "select", label: "Select" },
  { id: "erase", label: "Erase" },
];
const LANES: { id: Lane; label: string; help: string }[] = [
  { id: "velocity", label: "Velocity", help: "Drag a bar up or down. With several notes selected the bars scale together." },
  { id: "slide", label: "Slide", help: "Slide glides into this note from the previous one (as on the Roland TB-303). Tap a mark to switch it." },
  { id: "accent", label: "Accent", help: "Accent plays this note harder and brighter (as on the Roland TB-303). Tap a mark to switch it." },
];
const TONICS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** How long a note sounds when it is placed or dragged: its length at the song's tempo, between a tenth of a second and just under one. */
const holdMs = (beats: number, bpm: number) => Math.max(110, Math.min(900, (beats * 60000) / bpm));
const channelName = (song: { channels: { id: string; name: string }[] }, id: string | undefined) => song.channels.find((c) => c.id === id)?.name ?? "";

/** A number field that commits ONE edit per finished entry (Enter, leaving the field, or a moment of quiet). */
function Field({ ctl, label, value, step, min, max, mixed, onCommit }: { ctl: string; label: string; value: number | undefined; step: number; min?: number; max?: number; mixed?: boolean; onCommit: (v: number) => void }) {
  const text0 = value === undefined ? "" : String(Math.round(value * 1000) / 1000);
  const [text, setText] = useState(text0);
  const [focus, setFocus] = useState(false);
  const latest = useRef(onCommit);
  latest.current = onCommit;
  const delay = useMemo(() => createCommitDelay<number>((v) => latest.current(v)), []);
  useEffect(() => {
    if (!focus) setText(text0);
  }, [text0, focus]);
  useEffect(() => () => delay.flush(), [delay]);
  return (
    <label className="cs-field cs-roll__field">
      <span className="cs-knob__name">{label}</span>
      <input
        className="cs-conn__select"
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        data-ctl={ctl}
        value={text}
        placeholder={mixed === true ? "mixed" : ""}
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

/** A stepper made of two keys around a field: the tap alternative to dragging a note's pitch, start, length or velocity. */
function Nudge({ ctl, label, onMinus, onPlus, disabled, children }: { ctl: string; label: string; onMinus: () => void; onPlus: () => void; disabled: boolean; children: React.ReactNode }) {
  return (
    <div className="cs-roll__nudge" role="group" aria-label={label} data-ctl={ctl}>
      <Key ctl={`${ctl}.minus`} square label="−" ariaLabel={`${label} down`} disabled={disabled} onClick={onMinus} />
      {children}
      <Key ctl={`${ctl}.plus`} square label="+" ariaLabel={`${label} up`} disabled={disabled} onClick={onPlus} />
    </div>
  );
}

/** Hidden editors have no timer; stopped visible editors only sample seeks at the slow period. */
export const playheadPeriod = (visible: boolean, playing: boolean): number | undefined => visible ? (playing ? 90 : 400) : undefined;

export function watchPlayhead(read: () => void, visible: boolean, playing: boolean): (() => void) | undefined {
  const period = playheadPeriod(visible, playing);
  if (period === undefined) return;
  read();
  const timer = setInterval(read, period);
  return () => clearInterval(timer);
}

export type RollViewProps = {
  /** The landscape back key: leave the Roll (the nav is hidden there). */
  onLeave?: () => void;
  /** Whether the tool rows are shown, instead of what was remembered (for a static render in a test). */
  tools?: boolean;
  /** A desk window keeps its own selection, view and clipboard. Omitted on the phone. */
  memory?: typeof useRoll;
  active?: boolean;
  visible?: boolean;
  onSubject?: (pattern: string, channel?: string) => void;
  onNew?: () => void;
  specialTool?: "slice" | "mute";
  onToolChange?: () => void;
  Select?: "select" | React.ComponentType<React.SelectHTMLAttributes<HTMLSelectElement>>;
};

export function RollView({ onLeave, tools, onNew, specialTool, onToolChange, memory = useRoll, active = true, visible = true, onSubject, Select = "select" }: RollViewProps) {
  const setRoll = memory.setState;
  const storedTools = useTools((s) => s.open.roll);
  const toolsOpen = tools ?? storedTools;
  const song = useSynth((s) => s.song);
  const mem = memory((s) => s);
  const playing = useAudio((s) => s.playing);
  const [size, setSize] = useState(FALLBACK);
  const [draft, setDraft] = useState<Note[] | undefined>(undefined);
  const [box, setBox] = useState<{ a: Pt; b: Pt } | undefined>(undefined);
  const [rangeSelection, setRangeSelection] = useState<{ pattern: string; channel: string; range: RollRange } | undefined>(undefined);
  const rangeDrag = useRef<{ id: number; beat: number } | undefined>(undefined);
  const [sheet, setSheet] = useState<"pattern" | "stamp" | undefined>(undefined);
  const [playhead, setPlayhead] = useState<number | undefined>(undefined);
  const wrap = useRef<HTMLDivElement>(null);
  const gridEl = useRef<SVGSVGElement>(null);

  // ----- what is being edited -----
  const patterns = useMemo(() => midiPatterns(song), [song]);
  const patternId = mem.pattern !== undefined && midiPattern(song, mem.pattern) !== undefined ? mem.pattern : memory === useRoll ? defaultPattern(song) : undefined;
  const channels = useMemo(() => rollChannels(song), [song]);
  const channelId = mem.channel !== undefined && channels.some((c) => c.id === mem.channel) ? mem.channel : memory === useRoll ? defaultChannel(song, patternId) : undefined;
  const pattern = midiPattern(song, patternId);
  const ref: NoteRef | undefined = patternId !== undefined && channelId !== undefined ? { pattern: patternId, channel: channelId } : undefined;
  const notes = useMemo(() => (ref === undefined ? [] : notesOf(song, ref)), [song, ref?.pattern, ref?.channel]); // eslint-disable-line react-hooks/exhaustive-deps
  const range = rangeSelection && rangeSelection.pattern === patternId && rangeSelection.channel === channelId ? rangeSelection.range : undefined;
  const lengthBeats = pattern?.lengthBeats ?? 4;
  const perBar = beatsPerBar(song);
  const channelIndex = channels.findIndex((c) => c.id === channelId);
  const cap = channelId === undefined || channelIndex < 0 ? "yellow" : channelCap(channels[channelIndex]!, song.channels.findIndex((c) => c.id === channelId));
  const classes = useMemo(() => scaleClasses(song.key), [song.key]);
  const grid = gridBeats(mem.grid);
  const snap = { snap: mem.snap, fine: mem.fine };
  const bpm = song.tempo[0]?.bpm ?? 145;
  const map = useMemo(() => rowMap(classes, mem.fold, notes.map((n) => n.pitch)), [classes, mem.fold, notes]);
  const view = useMemo<View>(() => mem.view ?? initialView(notes, map, size.w, size.h), [mem.view, notes, map, size.w, size.h]);
  const shown = draft ?? notes;
  const selection = useMemo(() => pruneSelection(mem.selected, notes), [mem.selected, notes]);
  const ghosts = useMemo(() => (!mem.ghosts || ref === undefined ? [] : ghostNotes(song, ref.pattern, ref.channel)), [song, mem.ghosts, ref?.pattern, ref?.channel]); // eslint-disable-line react-hooks/exhaustive-deps
  const kicks = useMemo(() => (patternId === undefined ? [] : kickMarks(song, patternId)), [song, patternId]);
  const selectedNotes = notes.filter((n) => selection.includes(n.id));
  const first = selectedNotes[0];
  const same = <K extends keyof Note>(k: K) => (first !== undefined && selectedNotes.every((n) => n[k] === first[k]) ? first[k] : undefined);

  // The sound: this track is the one played by hand while the Roll is on screen, so the engine answers within one audio block; leaving lets go.
  useArm(active ? channelId : undefined);

  // A selection that no longer exists (undo, delete elsewhere) goes away.
  useEffect(() => {
    if (selection.length !== mem.selected.length) setRoll({ selected: selection });
  }, [selection, mem.selected.length]);

  // Measure the grid's room.
  useEffect(() => {
    const el = wrap.current;
    if (el === null) return;
    const read = () => setSize((s) => {
      const w = Math.max(160, Math.round(el.clientWidth - KEY_COL)), h = Math.max(160, Math.round(el.clientHeight - RULER_H));
      return s.w === w && s.h === h ? s : { w, h };
    });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The view is kept inside the pattern.
  const fit = (v: View): View => clampView(v, { width: size.w, height: size.h, lengthBeats, rows: map.pitches.length });
  const viewRef = useRef(view);
  viewRef.current = view;
  const setView = (v: View) => setRoll({ view: fit(v) });

  // The playhead: the song position mapped into this pattern, read on a timer while the engine runs.
  useEffect(() => {
    if (patternId === undefined) return;
    const read = () => {
      const at = patternBeatAt(synthStore.getState().song, patternId, positionBeat(), memory.getState().block);
      setPlayhead((old) => (old !== undefined && at !== undefined && Math.abs(old - at) < 0.01 ? old : at));
    };
    return watchPlayhead(read, visible, playing);
  }, [patternId, playing, visible, memory]);

  // ----- editing -----
  const edit = (label: string, commands: Command[]) => {
    if (commands.length > 0) synthStore.getState().edit(label, commands);
  };
  const commitNotes = (label: string, before: Note[], after: Note[]) => {
    if (ref !== undefined) edit(label, diffCommands(ref, before, after));
  };
  /** How long a note a tap places: the last note touched on this track sets it, else Short when the pattern holds notes that short, else two cells. */
  const drawCells = (channelId === undefined ? undefined : mem.lengthBy[channelId]) ?? defaultDrawCells(notes, grid);
  const setDrawCells = (cells: number) => channelId !== undefined && setRoll({ lengthBy: { ...mem.lengthBy, [channelId]: cells } });
  const hear = (pitch: number, velocity: number, beats: number, accent = false) => {
    if (channelId !== undefined) void auditionNote(channelId, pitch, midiVelocity(velocity), holdMs(beats, bpm), accent);
  };

  const stampFn = (): GestureContext["stamp"] => {
    if (mem.tool !== "draw" || mem.stamp === "off") return undefined;
    const length = drawCells * grid;
    if (mem.stamp === "chord") return (start, pitch) => chordNotes(chordPitches(pitch, mem.chord, mem.inversion), start, length);
    const rate = gridBeats(mem.arpRate);
    return (start, pitch) => arpNotes(chordPitches(pitch, mem.chord, mem.inversion), mem.arp, rate, mem.arpCells * rate, start);
  };
  const feelOn = channelId !== undefined && (mem.feel[channelId] ?? feelDefault(song, channelId));
  const [noteTarget, setNoteTarget] = useState<{ id: string; ids: string[]; selection: string[] } | undefined>(undefined);
  const ctx: GestureContext = { tool: mem.tool, notes, selection, view, map, lengthBeats, grid, snap, newLength: drawCells * grid, lock: mem.lock ? classes : undefined, stamp: stampFn(), velocity: 0.8, feel303: feelOn };
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const latest = useRef({ commitNotes, hear, setDrawCells, grid });
  latest.current = { commitNotes, hear, setDrawCells, grid };

  const gesture = useMemo(() => {
    const make = () => createGesture(
        () => ctxRef.current,
        {
          draft: setDraft,
          select: (ids) => setRoll({ selected: ids }),
          box: setBox,
          menu: (t) => setNoteTarget(t),
          touched: (n) => latest.current.setDrawCells(n.duration / latest.current.grid),
          commit: (label, before, after) => latest.current.commitNotes(label, before, after),
          sound: (pitch, velocity, beats, accent) => latest.current.hear(pitch, velocity, beats, accent),
        },
      );
    return memory !== useRoll ? freshPointerGesture(make) : make();
  }, []);
  const muteContext = useRef({ ref, notes, selection, view, map, grid });
  muteContext.current = { ref, notes, selection, view, map, grid };
  const muteGesture = useMemo(() => createNoteMuteGesture(() => muteContext.current, {
    draft: setDraft,
    box: setBox,
    commit: (command) => synthStore.getState().edit("Mute notes", [command]),
  }), []);

  // ----- the grid's pointers: one finger edits, two fingers scroll and zoom -----
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ start: View; a0: Pt; b0: Pt; ids: [number, number] } | undefined>(undefined);
  const long = useRef<LongPress | null>(null);
  if (long.current === null) long.current = createLongPress(() => void gesture.longPress());
  const rel = (e: RPointerEvent<SVGSVGElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const gridPointer = {
    onDoubleClick: memory === useRoll ? undefined : (e: React.MouseEvent<SVGSVGElement>) => {
      const id = (e.target as Element).closest("[data-ctl^='roll.note.']")?.getAttribute("data-ctl")?.slice("roll.note.".length);
      if (id === undefined) return;
      e.preventDefault(); e.stopPropagation();
      setNoteTarget({ id, ids: selection.includes(id) ? selection : [id], selection });
    },
    onPointerDown: (e: RPointerEvent<SVGSVGElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      e.currentTarget.focus?.({ preventScroll: true });
      const p = rel(e);
      if (specialTool === "slice" && ref) {
        const at = floorTo(view.x + p.x / view.ppb, grid, snap);
        edit("Slice notes", splitCommands(notes, ref, at, selection.length ? selection : undefined));
        return;
      }
      pointers.current.set(e.pointerId, p);
      if (pointers.current.size === 2) {
        gesture.cancel();
        muteGesture.cancel();
        long.current!.cancel();
        const ids = [...pointers.current.keys()] as [number, number];
        pinch.current = { start: viewRef.current, a0: pointers.current.get(ids[0])!, b0: pointers.current.get(ids[1])!, ids };
        return;
      }
      if (pointers.current.size > 2 || pinch.current !== undefined) return;
      if (specialTool === "mute") { muteGesture.down(p); return; }
      gesture.down(p, { toggle: e.shiftKey || e.ctrlKey || e.metaKey });
      long.current!.down(p.x, p.y);
    },
    onPointerMove: (e: RPointerEvent<SVGSVGElement>) => {
      if (!pointers.current.has(e.pointerId)) return;
      const p = rel(e);
      pointers.current.set(e.pointerId, p);
      const pn = pinch.current;
      if (pn !== undefined) {
        const a = pointers.current.get(pn.ids[0]), b = pointers.current.get(pn.ids[1]);
        if (a !== undefined && b !== undefined) setView(pinchView(pn.start, pn.a0, pn.b0, a, b));
        return;
      }
      if (pointers.current.size === 1) {
        if (muteGesture.active) muteGesture.move(p);
        else gesture.move(p);
        long.current!.move(p.x, p.y);
      }
    },
    onPointerUp: (e: RPointerEvent<SVGSVGElement>) => {
      const had = pointers.current.has(e.pointerId);
      const p = rel(e);
      pointers.current.delete(e.pointerId);
      long.current!.cancel();
      if (pinch.current !== undefined) {
        // the pinch lasts until every finger is up, so a finger left on the glass does not start drawing
        if (pointers.current.size === 0) pinch.current = undefined;
        return;
      }
      if (had) {
        if (muteGesture.active) muteGesture.up(p);
        else gesture.up(p);
      }
    },
    onPointerCancel: (e: RPointerEvent<SVGSVGElement>) => {
      pointers.current.delete(e.pointerId);
      long.current!.cancel();
      gesture.cancel();
      muteGesture.cancel();
      if (pointers.current.size === 0) pinch.current = undefined;
    },
    onKeyDown: (e: React.KeyboardEvent<SVGSVGElement>) => onKey(e),
  };

  // Wheel and trackpad: scroll, and zoom with Ctrl. A native listener, because React's wheel handler cannot stop the page from scrolling.
  useEffect(() => {
    const el = gridEl.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const f = Math.exp(-e.deltaY * 0.01);
        setRoll({ view: clampView(zoomView(v, f, e.shiftKey ? 1 : f, at), { width: size.w, height: size.h, lengthBeats, rows: map.pitches.length }) });
      } else {
        const dx = e.shiftKey ? e.deltaY : e.deltaX, dy = e.shiftKey ? 0 : e.deltaY;
        setRoll({ view: clampView(panView(v, dx, dy), { width: size.w, height: size.h, lengthBeats, rows: map.pitches.length }) });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [size.w, size.h, lengthBeats, map.pitches.length, patternId]);

  // ----- keyboard on the grid -----
  const sel = selection;
  const step = stepOf(grid, snap);
  const minLength = Math.max(step, 1 / 64);
  function onKey(e: React.KeyboardEvent) {
    if (memory !== useRoll && isDeskCommandKey(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const handled = () => { e.preventDefault(); if (memory !== useRoll) e.stopPropagation(); };
    const fineStep = e.shiftKey ? stepOf(grid, { snap: true, fine: true }) : step;
    if (mod && e.key.toLowerCase() === "a") return handled(), setRoll({ selected: selectAll(notes) });
    if (mod && e.key.toLowerCase() === "c") return handled(), copy();
    if (mod && e.key.toLowerCase() === "v") return handled(), paste();
    if (mod && ["d", "b"].includes(e.key.toLowerCase())) return handled(), duplicate();
    if (e.key === "Escape") { handled(); rangeDrag.current = undefined; setRangeSelection(undefined); setRoll({ selected: [] }); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && (range || sel.length > 0)) return handled(), remove();
    if (e.key === "+" || e.key === "=") return handled(), zoom(1.25);
    if (e.key === "-") return handled(), zoom(0.8);
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const a = arrows[e.key];
    if (a === undefined) return;
    handled();
    if (range && a[0] !== 0 && !e.altKey) return rangeAction("shift", a[0] * fineStep);
    if (sel.length === 0) return setView(panView(viewRef.current, a[0] * 88, a[1] * 44));
    if (e.altKey && a[0] !== 0) return commitNotes("Resize notes", notes, resizeNotes(notes, sel, a[0] * fineStep, minLength, lengthBeats));
    if (a[1] !== 0) return moveBy(0, -a[1]);
    moveBy(a[0] * fineStep, 0);
  }

  // ----- the actions (inspector, sheets, keys); each one is one envelope -----
  const moveBy = (dBeat: number, dPitch: number, label = "Move notes") => {
    if (sel.length === 0) return;
    let dp = dPitch;
    if (mem.lock && classes !== undefined && dPitch !== 0 && first !== undefined) {
      // with the lock a step in pitch is a step in the scale
      let p = first.pitch;
      for (let i = 0; i < 12; i++) {
        p += Math.sign(dPitch);
        if (p < 0 || p > 127 || classes.includes(((p % 12) + 12) % 12)) break;
      }
      dp = p - first.pitch;
    }
    const moved = moveNotes(notes, sel, dBeat, dp, lengthBeats);
    commitNotes(label, notes, moved.notes);
    if (dp !== 0 && first !== undefined) hear(first.pitch + moved.dPitch, first.velocity, first.duration, first.accent);
  };
  const remove = () => {
    if (range) return rangeAction("clear");
    commitNotes(sel.length === 1 ? "Delete a note" : "Delete notes", notes, deleteNotes(notes, sel));
    setRoll({ selected: [] });
  };
  const duplicate = () => {
    if (range) return rangeAction("duplicate");
    if (sel.length === 0) return;
    const r = duplicateNotes(notes, sel, lengthBeats, grid);
    if (r.ids.length === 0) return;
    commitNotes("Duplicate notes", notes, r.notes);
    setRoll({ selected: r.ids });
  };
  const rangeAction = (action: RollRangeAction, shift = 0) => {
    if (!ref || !range) return;
    const commands = rollRangeCommands(ref, notes, range, action, lengthBeats, shift);
    if (!commands.length) {
      synthStore.getState().setNotice(action === "duplicate" ? "No notes fit after this range inside the clip. Increase the pattern length to make room." : "No notes can change in this range.");
      return;
    }
    edit(action === "duplicate" ? "Duplicate note range" : action === "clear" ? "Clear note range" : "Shift note range", commands);
    if (action === "shift") {
      const update = commands.find((c) => c.op === "update");
      if (update?.op === "update") {
        const before = notes.find((n) => n.id === update.id)!;
        const delta = Number(update.patch.start) - before.start;
        const moved = rollRangeFromDrag(range.start + delta, range.end + delta, TICK, lengthBeats);
        if (moved) setRangeSelection({ pattern: ref.pattern, channel: ref.channel, range: moved });
      }
    }
    setRoll({ selected: [] });
  };
  const rulerPointer = {
    onPointerDown: (e: RPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || !ref) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const r = e.currentTarget.getBoundingClientRect();
      rangeDrag.current = { id: e.pointerId, beat: viewRef.current.x + (e.clientX - r.left) / viewRef.current.ppb };
    },
    onPointerMove: (e: RPointerEvent<HTMLDivElement>) => {
      const d = rangeDrag.current;
      if (!d || d.id !== e.pointerId || !ref) return;
      const r = e.currentTarget.getBoundingClientRect();
      const selected = rollRangeFromDrag(d.beat, viewRef.current.x + (e.clientX - r.left) / viewRef.current.ppb, e.altKey ? TICK : step, lengthBeats);
      setRangeSelection(selected ? { pattern: ref.pattern, channel: ref.channel, range: selected } : undefined);
      setRoll({ selected: selected ? notesInRange(notes, selected) : [] });
    },
    onPointerUp: (e: RPointerEvent<HTMLDivElement>) => { rulerPointer.onPointerMove(e); rangeDrag.current = undefined; },
    onPointerCancel: () => { rangeDrag.current = undefined; setRangeSelection(undefined); setRoll({ selected: [] }); },
  };
  const copy = () => {
    const clip = copyClip(notes, sel);
    if (clip !== undefined) setRoll({ clip });
  };
  const paste = () => {
    if (mem.clip === undefined) return;
    const at = sel.length > 0 ? Math.max(...selectedNotes.map((n) => n.start + n.duration)) : playhead ?? 0;
    const r = pasteClip(notes, mem.clip, floorTo(at, grid, snap), lengthBeats);
    if (r.ids.length === 0) return;
    commitNotes("Paste notes", notes, r.notes);
    setRoll({ selected: r.ids });
  };
  const zoom = (f: number) => setView(zoomView(viewRef.current, f, f, { x: size.w / 2, y: size.h / 2 }));
  const flag = (f: "slide" | "accent") => commitNotes(f === "slide" ? "Slide" : "Accent", notes, toggleFlag(notes, sel, f));
  const split = () => {
    if (ref === undefined || playhead === undefined) return;
    edit("Split notes", splitCommands(notes, ref, playhead, sel));
  };
  const merge = () => {
    const c = ref === undefined ? undefined : mergeCommand(ref, sel);
    if (c !== undefined) edit("Merge notes", [c]);
  };
  const bump = (delta: number) => {
    if (selectedNotes.length === 0) return;
    commitNotes("Velocity", notes, notes.map((n) => (sel.includes(n.id) ? { ...n, velocity: Math.min(1, Math.max(0.01, n.velocity + delta / 127)) } : n)));
  };

  // ----- the lanes' pointers -----
  const laneEl = useRef<SVGSVGElement>(null);
  const laneDrag = useRef<{ id: string; ids: string[]; startVel: number; before: Note[] } | undefined>(undefined);
  const laneRel = (e: RPointerEvent<SVGSVGElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const lanePointer = {
    onPointerDown: (e: RPointerEvent<SVGSVGElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const p = laneRel(e);
      const n = nearestMark(notes, view, p.x);
      if (n === undefined) return;
      if (mem.lane === "velocity") {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const ids = sel.includes(n.id) ? sel : [n.id];
        laneDrag.current = { id: n.id, ids, startVel: n.velocity, before: notes };
        const v = velocityAt(p.y, LANE_H);
        setDraft(sel.includes(n.id) && sel.length > 1 ? scaleVelocities(notes, ids, v / Math.max(0.01, n.velocity)) : setVelocity(notes, ids, v));
        if (!sel.includes(n.id)) setRoll({ selected: [n.id] });
      } else {
        const ids = sel.includes(n.id) ? sel : [n.id];
        commitNotes(mem.lane === "slide" ? "Slide" : "Accent", notes, toggleFlag(notes, ids, mem.lane));
        if (!sel.includes(n.id)) setRoll({ selected: [n.id] });
      }
    },
    onPointerMove: (e: RPointerEvent<SVGSVGElement>) => {
      const d = laneDrag.current;
      if (d === undefined) return;
      const v = velocityAt(laneRel(e).y, LANE_H);
      setDraft(d.ids.length > 1 ? scaleVelocities(d.before, d.ids, v / Math.max(0.01, d.startVel)) : setVelocity(d.before, d.ids, v));
    },
    onPointerUp: (e: RPointerEvent<SVGSVGElement>) => {
      const d = laneDrag.current;
      laneDrag.current = undefined;
      if (d === undefined) return;
      const v = velocityAt(laneRel(e).y, LANE_H);
      const after = d.ids.length > 1 ? scaleVelocities(d.before, d.ids, v / Math.max(0.01, d.startVel)) : setVelocity(d.before, d.ids, v);
      setDraft(undefined);
      commitNotes("Velocity", d.before, after);
    },
    onPointerCancel: () => {
      laneDrag.current = undefined;
      setDraft(undefined);
    },
  };

  // ----- header actions -----
  const choosePattern = (id: string) => onSubject ? onSubject(id) : setRoll({ pattern: id, block: undefined, channel: defaultChannel(song, id), selected: [], view: undefined });
  const chooseChannel = (id: string) => onSubject && patternId ? onSubject(patternId, id) : setRoll({ channel: id, selected: [], view: undefined });
  const newPattern = () => {
    if (onNew) return onNew();
    if (!channelId) { synthStore.getState().setNotice("Select an instrument track before making a clip."); return; }
    const { commands, id } = newPatternCommands(song, 1, { channel: channelId });
    edit("New pattern", commands);
    if (onSubject) onSubject(id, channelId);
    else setRoll({ pattern: id, block: undefined, channel: channelId, selected: [], view: undefined });
  };
  const unique = () => {
    if (patternId === undefined) return;
    const m = makeUniqueCommand(song, patternId);
    if (m === undefined) return;
    edit("Make pattern unique", [m.command]);
    if (onSubject) onSubject(m.id, channelId);
    else setRoll({ pattern: m.id, selected: [] });
  };
  const ghostCap = (channel: string) => {
    const i = song.channels.findIndex((c) => c.id === channel);
    return { cap: i < 0 ? capOf(0) : channelCap(song.channels[i]!, i), label: String(i + 1) };
  };

  // ----- render -----
  if (patternId === undefined || ref === undefined || pattern === undefined) {
    return (
      <section className="cs-roll cs-roll--empty" data-ctl="roll" aria-label="Piano roll">
        <Tape size="l">Piano roll</Tape>
        <p className="cs-fx__none" data-ctl="roll.empty">There is no clip to edit yet. Select a track and make a new clip.</p>
        <Key ctl="roll.new" label="New pattern" onClick={newPattern} />
        {onLeave !== undefined && <Key ctl="roll.back" variant="ghost" icon={<IconBack />} label="Back" className="cs-roll__back" onClick={onLeave} />}
      </section>
    );
  }
  const laneHelp = LANES.find((l) => l.id === mem.lane)!.help;
  const keyLabel = song.key === undefined ? "No key" : `${song.key.tonic}${song.key.mode === "minor" ? "min" : "maj"}`;
  const stampLabel = mem.stamp === "off" ? undefined : mem.stamp === "chord" ? `Chord ${CHORDS.find((c) => c.id === mem.chord)?.label ?? ""}` : `Arp ${ARP_PATTERNS.find((a) => a.id === mem.arp)?.label ?? ""}`;
  const gridLabel = GRIDS.find((g) => g.id === mem.grid)?.label ?? mem.grid;

  return (
    <section className="cs-roll" data-ctl="roll" aria-label="Piano roll" tabIndex={0} onKeyDown={(e) => {
      if (e.defaultPrevented || (e.target as Element).closest("input, textarea, select, [contenteditable], [role=dialog], [role=listbox]")) return;
      onKey(e);
    }}>
      <div className="cs-roll__bar" role="toolbar" aria-label="Tools">
        {onLeave !== undefined && <Key ctl="roll.back" variant="ghost" square icon={<IconBack />} ariaLabel="Leave the Roll" className="cs-roll__back" onClick={onLeave} />}
        <Key ctl="roll.tools" toggle on={toolsOpen} label="Tools" ariaLabel={toolsOpen ? "Fold the tool rows away" : "Show the tool rows: pattern, track, grid, note length, options"} onClick={() => setToolsOpen("roll")} />
        <div className="cs-seg" role="group" aria-label="Tool">
          {TOOLS.map((t) => (
            <Key key={t.id} ctl={`roll.tool.${t.id}`} toggle on={specialTool === undefined && mem.tool === t.id} label={t.label} ariaLabel={t.id === "erase" ? "Erase tool: tap or swipe over notes to remove them" : memory === useRoll ? `${t.label} tool (double tap a note to delete it)` : `${t.label} tool (double-click a note for actions)`} onClick={() => { onToolChange?.(); setRoll({ tool: t.id }); }} />
          ))}
        </div>
      </div>
      {specialTool && <span role="status" data-ctl="roll.tool.active">{specialTool === "mute" ? "Mute notes" : "Slice notes"}</span>}
      {toolsOpen && (
      <>
      <div className="cs-roll__head">
        <label className="cs-roll__pick">
          <span className="cs-sr">Pattern</span>
          <Select className="cs-conn__select" data-ctl="roll.pattern" aria-label="Pattern" value={patternId} onChange={(e) => choosePattern(e.target.value)}>
            {patterns.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="cs-roll__pick">
          <span className="cs-sr">Track</span>
          <Select className="cs-conn__select" data-ctl="roll.track" aria-label="Track" value={channelId} onChange={(e) => chooseChannel(e.target.value)}>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
        <Key ctl="roll.new" label="New" ariaLabel="New clip for the selected track" onClick={newPattern} />
        <Key ctl="roll.unique" label="Unique" ariaLabel="Make this pattern unique (its first block gets its own copy)" disabled={usesOf(song, patternId) < 2} title={usesOf(song, patternId) < 2 ? "Only one block plays this pattern" : undefined} onClick={unique} />
      </div>

      <div className="cs-roll__tools" role="toolbar" aria-label="Grid">
        <label className="cs-roll__pick cs-roll__pick--grid">
          <span className="cs-sr">Grid</span>
          <Select className="cs-conn__select" data-ctl="roll.grid.select" aria-label="Grid" value={mem.grid} onChange={(e) => setRoll({ grid: e.target.value as GridId })}>
            {GRIDS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </Select>
        </label>
        <Key ctl="roll.snap" toggle on={mem.snap} label="Snap" ariaLabel="Snap to the grid" onClick={() => setRoll({ snap: !mem.snap })} />
        <Key ctl="roll.fine" toggle on={mem.fine} label="Fine" ariaLabel="Fine: a quarter of the grid step" disabled={!mem.snap} onClick={() => setRoll({ fine: !mem.fine })} />
      </div>

      <div className="cs-roll__opts" role="toolbar" aria-label="Options">
        <Nudge ctl="roll.length" label="Note length" disabled={false} onMinus={() => setDrawCells(stepLength(drawCells, -1))} onPlus={() => setDrawCells(stepLength(drawCells, 1))}>
          <span className="cs-roll__readout" data-ctl="roll.length.value" role="status" title={feelOn ? "The 303 feel is on: drawn notes get its short gate (unless tied) whatever this says" : "The last note you touch sets this"}>
            {lengthLabel(drawCells, gridLabel, grid)}
          </span>
        </Nudge>
        <Key ctl="roll.lock" toggle on={mem.lock} label="Lock" ariaLabel="Lock taps to the scale" disabled={classes === undefined} title={classes === undefined ? "Set the song's key in Pattern first" : undefined} onClick={() => setRoll({ lock: !mem.lock })} />
        <Key ctl="roll.fold" toggle on={mem.fold} label="Fold" ariaLabel="Fold the rows to the scale" disabled={classes === undefined} onClick={() => setRoll({ fold: !mem.fold, view: undefined })} />
        <Key ctl="roll.ghosts" toggle on={mem.ghosts} label="Ghost" ariaLabel="Show the other tracks' notes faintly" onClick={() => setRoll({ ghosts: !mem.ghosts })} />
        <Key ctl="roll.stamp" toggle on={mem.stamp !== "off"} label="Stamp" ariaLabel="Chord and arp stamps" onClick={() => setSheet("stamp")} />
        <Key ctl="roll.pattern.open" label="Pattern" ariaLabel="Pattern length, key, quantise, transpose" onClick={() => setSheet("pattern")} />
        <Key ctl="roll.zoom.out" square label="−" ariaLabel="Zoom out" onClick={() => zoom(0.8)} />
        <Key ctl="roll.zoom.in" square label="+" ariaLabel="Zoom in" onClick={() => zoom(1.25)} />
      </div>
      </>
      )}
      {stampLabel !== undefined && (
        <p className="cs-fx__none" role="status" data-ctl="roll.stamp.state">
          {stampLabel} stamp is on: a tap with Draw places it.
        </p>
      )}

      <div className="cs-roll__stage" ref={wrap} data-ctl="roll.stage">
        <div className="cs-roll__corner" style={{ width: KEY_COL }} data-ctl="roll.corner" aria-label={`Key: ${keyLabel}`}>
          {keyLabel}
        </div>
        <div tabIndex={0} aria-label="Time ruler: drag to select notes in a range" style={{ position: "relative", overflow: "hidden", touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }} {...rulerPointer}>
          <Ruler width={size.w} view={view} lengthBeats={lengthBeats} beatsPerBar={perBar} kicks={kicks} playhead={playhead} />
          {range && <i aria-hidden="true" style={{ position: "absolute", insetBlock: 0, left: xOfBeat(view, range.start), width: (range.end - range.start) * view.ppb, background: "rgba(242, 179, 61, 0.24)", pointerEvents: "none" }} />}
        </div>
        <Keys height={size.h} view={view} map={map} classes={classes} songKey={song.key} channelName={channelName(song, channelId)} onKey={(p) => hear(p, 0.8, 1)} />
        <Grid
          svgRef={gridEl}
          width={size.w}
          height={size.h}
          view={view}
          map={map}
          classes={classes}
          songKey={song.key}
          notes={shown}
          selection={selection}
          ghosts={ghosts}
          ghostCap={ghostCap}
          cap={cap}
          lengthBeats={lengthBeats}
          grid={grid}
          beatsPerBar={perBar}
          playhead={playhead}
          box={box}
          tool={mem.tool}
          pointer={gridPointer}
        />
        {range && <i data-ctl="roll.range" aria-hidden="true" style={{ position: "absolute", top: RULER_H, bottom: 0, left: KEY_COL + Math.max(0, xOfBeat(view, range.start)), width: Math.max(0, xOfBeat(view, range.end) - Math.max(0, xOfBeat(view, range.start))), background: "rgba(242, 179, 61, 0.14)", pointerEvents: "none" }} />}
      </div>
      {range && <div className="cs-roll__bar" data-ctl="roll.range.actions" role="group" aria-label="Note time range">
        <span>Bars {1 + range.start / perBar}–{1 + range.end / perBar}</span>
        <Key ctl="roll.range.duplicate" label="Duplicate range" onClick={() => rangeAction("duplicate")} />
        <Key ctl="roll.range.clear" label="Clear range" onClick={() => rangeAction("clear")} />
        <Key ctl="roll.range.left" label="Shift left" ariaLabel="Shift notes in the range one grid step left" onClick={() => rangeAction("shift", -step)} />
        <Key ctl="roll.range.right" label="Shift right" ariaLabel="Shift notes in the range one grid step right" onClick={() => rangeAction("shift", step)} />
      </div>}

      <div className="cs-roll__lanes">
        <div className="cs-seg cs-roll__lanetabs" role="group" aria-label="Lane">
          {LANES.map((l) => (
            <Key key={l.id} ctl={`roll.lane.tab.${l.id}`} toggle on={mem.lane === l.id} label={l.label} ariaLabel={`${l.label} lane`} onClick={() => setRoll({ lane: l.id })} />
          ))}
        </div>
        <div className="cs-roll__lanerow">
          <div className="cs-roll__lanelabel" style={{ width: KEY_COL }} aria-hidden="true">
            {mem.lane === "velocity" ? "VEL" : mem.lane === "slide" ? "SLIDE" : "ACC"}
          </div>
          <Lanes svgRef={laneEl} width={size.w} view={view} lane={mem.lane} notes={shown} selection={selection} cap={cap} lengthBeats={lengthBeats} pointer={lanePointer} />
        </div>
        <p className="cs-fx__none cs-roll__help" data-ctl="roll.lane.help">
          {laneHelp}
        </p>
      </div>

      <Inspector
        separator={memory === useRoll ? " · " : ", "}
        notes={notes}
        selected={selectedNotes}
        bar={perBar}
        step={step}
        grid={grid}
        playhead={playhead}
        hasClip={mem.clip !== undefined}
        onPitch={(d) => commitNotes("Pitch", notes, nudgePitch(notes, sel, d))}
        onPitchTo={(v) => first !== undefined && commitNotes("Pitch", notes, nudgePitch(notes, sel, v - first.pitch))}
        onStart={(d) => moveBy(d, 0, "Move notes")}
        onStartTo={(v) => selectedNotes.length > 0 && commitNotes("Move notes", notes, moveNotes(notes, sel, v - Math.min(...selectedNotes.map((n) => n.start)), 0, lengthBeats).notes)}
        onLength={(d) => commitNotes("Resize notes", notes, resizeNotes(notes, sel, d, minLength, lengthBeats))}
        onLengthTo={(v) => commitNotes("Resize notes", notes, setDurations(notes, sel, Math.max(TICK, v), lengthBeats))}
        onVelocity={bump}
        onVelocityTo={(v) => commitNotes("Velocity", notes, setVelocity(notes, sel, v / 127))}
        onFlag={flag}
        onDuplicate={duplicate}
        onCopy={copy}
        onPaste={paste}
        onDelete={remove}
        onSplit={split}
        onMerge={merge}
        onAll={() => setRoll({ selected: selectAll(notes) })}
        same={same}
      />

      <PatternSheet
        Select={Select}
        open={sheet === "pattern"}
        onClose={() => setSheet(undefined)}
        song={song}
        patternId={patternId}
        notes={notes}
        selection={selection}
        grid={grid}
        strength={mem.strength}
        onStrength={(s) => setRoll({ strength: s })}
        onLength={(bars) => {
          const c = lengthCommands(song, patternId, bars * perBar);
          if (c !== undefined) edit(`Pattern ${bars} ${bars === 1 ? "bar" : "bars"}`, c);
        }}
        onKey={(tonic, mode) => edit("Song key", [{ op: "set", field: "key", value: tonic === undefined || mode === undefined ? undefined : { tonic, mode, origin: "user", uncertainty: 0 } }])}
        onQuantise={() => edit("Quantise", [quantizeCommand(ref, grid, mem.strength, selection)])}
        feel={feelOn}
        onFeel={(on) => channelId !== undefined && setRoll({ feel: { ...mem.feel, [channelId]: on } })}
        onTranspose={(s) => {
          const c = transposeCommand(notes, ref, s, selection);
          if (c !== undefined) edit(`Transpose ${s > 0 ? "+" : ""}${s}`, [c]);
        }}
      />
      <StampSheet memory={memory} Select={Select} open={sheet === "stamp"} onClose={() => setSheet(undefined)} />
      <ContextSheet
        open={noteTarget !== undefined}
        onClose={() => setNoteTarget(undefined)}
        ctl="roll.note.menu"
        title={<Tape size="m">{noteTarget !== undefined && noteTarget.ids.length > 1 ? `${noteTarget.ids.length} notes` : "Note"}</Tape>}
        subtitle={noteTarget === undefined ? undefined : notes.find((n) => n.id === noteTarget.id) === undefined ? undefined : pitchName(notes.find((n) => n.id === noteTarget.id)!.pitch)}
        items={
          noteTarget === undefined
            ? []
            : noteMenu({
                notes,
                ids: noteTarget.ids,
                id: noteTarget.id,
                selection: noteTarget.selection,
                onFlag: (f) => commitNotes(f === "slide" ? "Slide" : "Accent", notes, toggleFlag(notes, noteTarget.ids, f)),
                onDelete: () => {
                  commitNotes(noteTarget.ids.length > 1 ? "Delete notes" : "Delete note", notes, deleteNotes(notes, noteTarget.ids));
                  setRoll({ selected: noteTarget.selection.filter((id) => !noteTarget.ids.includes(id)) });
                },
                onToggleSelect: () => setRoll({ selected: toggleId(noteTarget.selection, noteTarget.id) }),
              })
        }
      />
    </section>
  );
}

// ---------- the inspector ----------

type InspectorProps = {
  separator?: string;
  notes: Note[];
  selected: Note[];
  bar: number;
  step: number;
  grid: number;
  playhead: number | undefined;
  hasClip: boolean;
  onPitch: (d: number) => void;
  onPitchTo: (v: number) => void;
  onStart: (d: number) => void;
  onStartTo: (v: number) => void;
  onLength: (d: number) => void;
  onLengthTo: (v: number) => void;
  onVelocity: (d: number) => void;
  onVelocityTo: (v: number) => void;
  onFlag: (f: "slide" | "accent") => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDelete: () => void;
  onSplit: () => void;
  onMerge: () => void;
  onAll: () => void;
  same: <K extends keyof Note>(k: K) => Note[K] | undefined;
};

/** The selected notes in words and numbers, with a tap for everything a drag does. */
export function Inspector(p: InspectorProps) {
  const n = p.selected.length;
  const one = p.selected[0];
  const pitch = p.same("pitch"), start = n > 0 ? Math.min(...p.selected.map((x) => x.start)) : undefined, length = p.same("duration"), velocity = p.same("velocity");
  const separator = p.separator ?? " · ";
  const summary =
    n === 0
      ? undefined
      : n === 1 && one !== undefined
        ? `${pitchName(one.pitch)}${separator}bar ${Math.floor(one.start / p.bar) + 1} beat ${(one.start % p.bar) + 1}${separator}length ${Math.round(one.duration * 1000) / 1000}${separator}vel ${midiVelocity(one.velocity)}`
        : `${n} notes selected`;
  const slides = p.selected.filter((x) => x.slide).length, accents = p.selected.filter((x) => x.accent).length;
  return (
    <section className="cs-roll__insp" aria-label="Selected notes" data-ctl="roll.inspector">
      {summary === undefined ? (
        <p className="cs-fx__none" data-ctl="roll.hint">
          Tap the grid to place a note, drag to set its length; double tap a note to delete it. Drag a note to move it, up or down for pitch. Two fingers scroll and zoom. Hold a note for its menu.
        </p>
      ) : (
        <p className="cs-roll__summary" role="status" data-ctl="roll.summary">
          {summary}
        </p>
      )}
      <div className="cs-roll__insprow">
        <Nudge ctl="roll.pitch" label="Pitch" disabled={n === 0} onMinus={() => p.onPitch(-1)} onPlus={() => p.onPitch(1)}>
          <Field ctl="roll.pitch.field" label={pitch === undefined ? "Pitch" : `Pitch ${pitchName(pitch)}`} value={pitch} step={1} min={0} max={127} mixed={n > 1 && pitch === undefined} onCommit={(v) => p.onPitchTo(Math.round(v))} />
        </Nudge>
        <Nudge ctl="roll.start" label="Start" disabled={n === 0} onMinus={() => p.onStart(-p.step)} onPlus={() => p.onStart(p.step)}>
          <Field ctl="roll.start.field" label="Start (beats)" value={start} step={p.step} min={0} onCommit={p.onStartTo} />
        </Nudge>
        <Nudge ctl="roll.len" label="Length" disabled={n === 0} onMinus={() => p.onLength(-p.step)} onPlus={() => p.onLength(p.step)}>
          <Field ctl="roll.len.field" label="Length (beats)" value={length} step={p.step} min={TICK} mixed={n > 1 && length === undefined} onCommit={p.onLengthTo} />
        </Nudge>
        <Nudge ctl="roll.vel" label="Velocity" disabled={n === 0} onMinus={() => p.onVelocity(-4)} onPlus={() => p.onVelocity(4)}>
          <Field ctl="roll.vel.field" label="Velocity" value={velocity === undefined ? undefined : midiVelocity(velocity)} step={1} min={1} max={127} mixed={n > 1 && velocity === undefined} onCommit={(v) => p.onVelocityTo(Math.round(v))} />
        </Nudge>
      </div>
      <div className="cs-roll__insprow cs-roll__acts">
        <Key ctl="roll.flag.slide" toggle on={n > 0 && slides === n} label="Slide" ariaLabel="Slide: glide into the selected notes from the previous one" disabled={n === 0} onClick={() => p.onFlag("slide")} />
        <Key ctl="roll.flag.accent" toggle on={n > 0 && accents === n} label="Accent" ariaLabel="Accent: the selected notes play harder and brighter" disabled={n === 0} onClick={() => p.onFlag("accent")} />
        <Key ctl="roll.dup" label="Duplicate" disabled={n === 0} onClick={p.onDuplicate} />
        <Key ctl="roll.copy" label="Copy" disabled={n === 0} onClick={p.onCopy} />
        <Key ctl="roll.paste" label="Paste" disabled={!p.hasClip} onClick={p.onPaste} />
        <Key ctl="roll.split" label="Split" ariaLabel="Split the selected notes at the playhead" disabled={n === 0 || p.playhead === undefined} onClick={p.onSplit} />
        <Key ctl="roll.merge" label="Merge" disabled={n < 2} onClick={p.onMerge} />
        <Key ctl="roll.all" label="All" ariaLabel="Select all notes" onClick={p.onAll} />
        <Key ctl="roll.delete" variant="danger" label="Delete" disabled={n === 0} onClick={p.onDelete} />
      </div>
    </section>
  );
}

// ---------- sheets ----------

type PatternProps = {
  Select?: "select" | React.ComponentType<React.SelectHTMLAttributes<HTMLSelectElement>>;
  open: boolean;
  onClose: () => void;
  song: Parameters<typeof barsOf>[0];
  patternId: string;
  notes: Note[];
  selection: string[];
  grid: number;
  strength: number;
  onStrength: (s: number) => void;
  onLength: (bars: number) => void;
  onKey: (tonic: string | undefined, mode: "major" | "minor" | undefined) => void;
  onQuantise: () => void;
  onTranspose: (semitones: number) => void;
  /** The 303 feel for this track, and the switch for it. */
  feel: boolean;
  onFeel: (on: boolean) => void;
};

export function PatternSheet(p: PatternProps) {
  return (
    <Sheet open={p.open} onClose={p.onClose} label="Pattern" ctl="roll.pattern.sheet" title={<Tape size="m">Pattern</Tape>}>
      <PatternContent {...p} />
    </Sheet>
  );
}

/** The Pattern sheet's content (a plain function of its props, so it renders in a test). */
export function PatternContent({ Select = "select", song, patternId, notes, selection, grid, strength, onStrength, onLength, onKey, onQuantise, onTranspose, feel, onFeel }: PatternProps) {
  const bars = barsOf(song, patternId);
  const tonic = song.key === undefined ? undefined : TONICS[tonicClass(song.key.tonic) ?? -1];
  const mode = song.key?.mode;
  return (
    <>
      <div className="cs-roll__sheet">
        <h3 className="cs-fx__h">Length</h3>
        <div className="cs-seg" role="group" aria-label="Pattern length in bars">
          {LENGTH_PRESETS_BARS.map((b) => (
            <Key key={b} ctl={`roll.length.${b}`} toggle on={bars === b} label={`${b} ${b === 1 ? "bar" : "bars"}`} onClick={() => onLength(b)} />
          ))}
        </div>
        <p className="cs-fx__none">Notes past the end stay in the pattern, dimmed and silent, and come back when it is longer. A block that played the pattern once follows the new length.</p>

        <h3 className="cs-fx__h">Key</h3>
        <div className="cs-roll__keyrow">
          <Select className="cs-conn__select" data-ctl="roll.key.tonic" aria-label="Key note" value={tonic ?? ""} onChange={(e) => onKey(e.target.value === "" ? undefined : e.target.value, mode ?? "minor")}>
            <option value="">No key</option>
            {TONICS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <Select className="cs-conn__select" data-ctl="roll.key.mode" aria-label="Key mode" value={mode ?? "minor"} disabled={tonic === undefined} onChange={(e) => tonic !== undefined && onKey(tonic, e.target.value as "major" | "minor")}>
            <option value="minor">Minor</option>
            <option value="major">Major</option>
          </Select>
        </div>
        <p className="cs-fx__none">The key lights its notes in the roll, and the Lock and Fold keys use it.</p>

        <h3 className="cs-fx__h">Quantise</h3>
        <div className="cs-seg" role="group" aria-label="Quantise strength">
          {[0.25, 0.5, 0.75, 1].map((s) => (
            <Key key={s} ctl={`roll.strength.${Math.round(s * 100)}`} toggle on={Math.abs(strength - s) < 1e-6} label={`${Math.round(s * 100)} %`} onClick={() => onStrength(s)} />
          ))}
        </div>
        <Key ctl="roll.quantise" label={selection.length > 0 ? `Quantise ${selection.length} ${selection.length === 1 ? "note" : "notes"}` : "Quantise all notes"} disabled={notes.length === 0} ariaLabel={`Move ${selection.length > 0 ? "the selected" : "all"} notes toward the ${grid} beat grid by ${Math.round(strength * 100)} percent`} onClick={onQuantise} />

        <h3 className="cs-fx__h">303 feel</h3>
        <Key ctl="roll.feel303" toggle on={feel} label="303 feel" ariaLabel="303 feel for this track: drawn notes get a short fixed gate" onClick={() => onFeel(!feel)} />
        <p className="cs-fx__none" data-ctl="roll.feel303.help">
          A drawn note is 58 % of a step long, like the 303&apos;s fixed gate, unless it reaches into the next note (tied): it overrides the note length key. With it off, a drawn note has the length the key shows (or that of the last note you touched). It starts on for an Acid track. Notes already in the pattern are not changed. For this track only, and not saved with the song.
        </p>

        <h3 className="cs-fx__h">Transpose</h3>
        <div className="cs-roll__transpose">
          {[-12, -1, 1, 12].map((s) => (
            <Key key={s} ctl={`roll.transpose.${s}`} label={s > 0 ? `+${s}` : `−${-s}`} ariaLabel={`Transpose ${selection.length > 0 ? "the selected" : "all"} notes by ${s} semitones`} disabled={notes.length === 0 || transposeCommand(notes, { pattern: "x", channel: "x" }, s, selection) === undefined} onClick={() => onTranspose(s)} />
          ))}
        </div>
      </div>
    </>
  );
}

export function StampSheet({ open, onClose, memory, Select }: { open: boolean; onClose: () => void; memory?: typeof useRoll; Select?: "select" | React.ComponentType<React.SelectHTMLAttributes<HTMLSelectElement>> }) {
  return (
    <Sheet open={open} onClose={onClose} label="Stamps" ctl="roll.stamp.sheet" title={<Tape size="m">Stamps</Tape>}>
      <StampContent memory={memory} Select={Select} />
    </Sheet>
  );
}

/** The Stamp sheet's content (a plain function, so it renders in a test). */
export function StampContent({ memory = useRoll, Select = "select" }: { memory?: typeof useRoll; Select?: "select" | React.ComponentType<React.SelectHTMLAttributes<HTMLSelectElement>> } = {}) {
  const mem = memory((s) => s);
  const setRoll = memory.setState;
  return (
    <>
      <div className="cs-roll__sheet">
        <div className="cs-seg" role="group" aria-label="Stamp">
          {(["off", "chord", "arp"] as const).map((k) => (
            <Key key={k} ctl={`roll.stamp.${k}`} toggle on={mem.stamp === k} label={k === "off" ? "Off" : k === "chord" ? "Chord" : "Arp"} onClick={() => setRoll({ stamp: k, tool: k === "off" ? mem.tool : "draw" })} />
          ))}
        </div>
        <label className="cs-field cs-roll__wide">
          <span className="cs-knob__name">Chord</span>
          <Select className="cs-conn__select" data-ctl="roll.stamp.chord" aria-label="Chord quality" value={mem.chord} onChange={(e) => setRoll({ chord: e.target.value })}>
            {CHORDS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </label>
        <Nudge ctl="roll.stamp.inversion" label="Inversion" disabled={false} onMinus={() => setRoll({ inversion: Math.max(0, mem.inversion - 1) })} onPlus={() => setRoll({ inversion: Math.min(MAX_INVERSION, mem.inversion + 1) })}>
          <span className="cs-roll__readout" role="status" data-ctl="roll.stamp.inversion.value">
            {mem.inversion === 0 ? "Root position" : `Inversion ${mem.inversion}`}
          </span>
        </Nudge>
        <div className="cs-seg" role="group" aria-label="Arp order">
          {ARP_PATTERNS.map((a) => (
            <Key key={a.id} ctl={`roll.stamp.arp.${a.id}`} toggle on={mem.arp === a.id} label={a.label} onClick={() => setRoll({ arp: a.id })} />
          ))}
        </div>
        <label className="cs-field cs-roll__wide">
          <span className="cs-knob__name">Arp rate</span>
          <Select className="cs-conn__select" data-ctl="roll.stamp.rate" aria-label="Arp rate" value={mem.arpRate} onChange={(e) => setRoll({ arpRate: e.target.value as GridId })}>
            {GRIDS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </Select>
        </label>
        <Nudge ctl="roll.stamp.steps" label="Arp steps" disabled={false} onMinus={() => setRoll({ arpCells: Math.max(2, mem.arpCells - 2) })} onPlus={() => setRoll({ arpCells: Math.min(64, mem.arpCells + 2) })}>
          <span className="cs-roll__readout" role="status" data-ctl="roll.stamp.steps.value">
            {mem.arpCells} steps
          </span>
        </Nudge>
        <p className="cs-fx__none">With a stamp on, a tap with Draw places the chord (all its notes, as long as the note length) or the arp (the chord spread over the steps) with the tapped note as its root. One tap, one undo step.</p>
      </div>
    </>
  );
}
