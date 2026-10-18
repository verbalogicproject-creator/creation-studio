// The Playlist: the song laid out as blocks on free lanes (a lane holds any kind). A ruler in bars with the loop region, lanes with names, blocks coloured by kind with a
// miniature of what they hold, seams where a block repeats its pattern, the playhead, and at the bottom the strip of patterns Paint puts down.
//
// The pieces: playlist.ts is the model (pure), playlistgesture.ts is what one finger means in each tool (pure), playlistui.ts is what the view remembers, this file wires
// them to pointers and the store (every gesture is ONE envelope through `edit`). Two fingers scroll and pinch-zoom the time; one finger never scrolls the lanes. Every
// drag has a tap alternative: the inspector keys (Open, Duplicate, Make unique, Mute, Delete) and the lane menu.
import { clearRange, selectRange, getSelection, selectClip, selectLane, setSelection, useSelection } from "../../../desk/selection.ts";
import { newClip, openInstrument } from "../../../desk/editors/actions.ts";
import { EDITOR_VERBS, installAudioClipOpen } from "../../../desk/editors/verbs.ts";
import { DESK_VERBS } from "../../../desk/verbs.ts";
import { DRAG_MIME } from "../../../desk/registry.ts";
import { instrumentLabel } from "../params.ts";
import { watchPlayhead } from "./RollView.tsx";
import { freshPointerGesture } from "../../../desk/editors/gesture.ts";
import type { Command } from "@creation-studio/synth";
import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as RPointerEvent } from "react";
import { positionBeat, seek, useAudio } from "../audio.ts";
import { ConfirmSheet } from "../controls/ConfirmSheet.tsx";
import { ContextSheet, type CtxItem } from "../controls/ContextSheet.tsx";
import { createLongPress, type LongPress } from "../controls/longpress.ts";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { TextEntry } from "../controls/TextEntry.tsx";
import {
  HEAD_W, KINDS, audioClipBpm, audioOverlaps, crossfadeCommands, crossfadePoints, clipLevelCommand, clipGainY, fadePoints, clipAppearance, patternChannels, LANE_H, addLaneCommands, barOf, beatAtX, blockEnd, clampPView, deleteBlocks, deleteLaneCommand, diffBlocks, dominantChannel, duplicateBlocks, initialPView, kindOf, laneName, rangeFromDrag, sliceClipCommand, makeUniqueBlock,
  moveLaneCommands, muteBlocks, muteLaneCommand, notesMini, openTarget, panPView, patternName, patternOf, peaksMini, pinchPView, placedOf, positionText, renameLaneCommand, seams, snapStep, snapTo, songLength, stripPatterns, xOfBeat, zoomPView,
  FREE_STEP, GRID_LABEL, SNAPS, gridOf, type OpenTarget, type Placed, type PView,
} from "../playlist.ts";
import {
  addSectionCommands, arrangementEnd, deleteSectionCommand, dragLoopHandle, renameSectionCommand, resetSongEndCommand, setSongEndCommand, resizeSectionCommand, sectionEnd, sectionRange, sectionsInOrder,
} from "../playlistsections.ts";
import { createGesture, hitBlock, type GestureContext, type Tool } from "../playlistgesture.ts";
import { setPlaylist, usePlaylist } from "../playlistui.ts";
import { fetchPeaks } from "../samplesApi.ts";
import { beatsPerBar, newPatternCommands, type Pt } from "../roll.ts";
import { synthStore, useSynth } from "../store.ts";
import { MODE_HINT, MODE_LABEL, modeOf, pitchOf, pitchText, setStretchCommand } from "../stretchmode.ts";
import { uniqueShapeTileCommands } from "../shapes.ts";
import { AutoClip } from "./AutoClip.tsx";
import { ClipPopover } from "./ClipPopover.tsx";
import { ShapeEditor } from "./ShapeEditor.tsx";
import { StemsSheet } from "./StemsSheet.tsx";
import { captureGrooveCommands, grooveBpm, grooveNotes, grooveStartSeconds, GROOVE_LABEL, type GroovePart } from "../groove.ts";
import { placeStemsCommand, stemSource, STEMS_LABEL } from "../stems.ts";

const TOOLS: { id: Tool; label: string }[] = [
  { id: "paint", label: "Paint" },
  { id: "select", label: "Select" },
  { id: "erase", label: "Erase" },
];
/** Before the lanes are measured (and in a static render): a 360 px phone with 8 px gutters, less the lane names. */
const FALLBACK_W = 360 - 16 - HEAD_W;
const RULER_H = 30;
const KIND_LABEL = { notes: "Notes", audio: "Audio", modulation: "Modulation" } as const;

// The audio blocks' miniature is the take's peaks, fetched once per asset (a take that has none, or an id the server does not know, simply has no strip).
type WaveAsset = { peaks: number[]; duration: number };
const peaksCache = new Map<string, Promise<WaveAsset>>();
function usePeaks(assetIds: readonly string[]): Record<string, WaveAsset | undefined> {
  const [data, setData] = useState<Record<string, WaveAsset>>({});
  const key = assetIds.join(",");
  useEffect(() => {
    let alive = true;
    const requests = assetIds.map((id) => {
      let request = peaksCache.get(id);
      if (!request) {
        request = Promise.all([fetchPeaks(id), fetch(`/api/assets/${encodeURIComponent(id)}`).then(async (res) => {
          if (!res.ok) throw new Error("The audio source could not be read.");
          const asset = await res.json() as { duration: number | null };
          if (!(asset.duration && asset.duration > 0)) throw new Error("The audio source has no duration.");
          return asset.duration;
        })]).then(([peaks, duration]) => ({ peaks, duration }));
        peaksCache.set(id, request);
      }
      return request.then((asset) => { if (alive) setData((old) => ({ ...old, [id]: asset })); }, (error: unknown) => {
        peaksCache.delete(id);
        if (alive) synthStore.getState().setNotice(error instanceof Error ? `Waveform unavailable: ${error.message}` : "The waveform could not be loaded.");
      });
    });
    void Promise.all(requests);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return data;
}

function Miniature({ kind, dashes, curve, peaks }: { kind: ReturnType<typeof kindOf>; dashes: ReturnType<typeof notesMini>; curve: number[]; peaks: number[] }) {
  if (kind === "notes") {
    return (
      <svg className="cs-pl__mini" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {dashes.map((d, i) => (
          <rect key={i} x={d.x * 100} y={6 + d.y * 82} width={Math.max(1.2, d.w * 100)} height={8} rx="1.5" />
        ))}
      </svg>
    );
  }
  if (kind === "modulation") {
    return (
      <svg className="cs-pl__mini cs-pl__mini--curve" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={curve.map((v, i) => `${(i / Math.max(1, curve.length - 1)) * 100},${92 - v * 80}`).join(" ")} fill="none" />
      </svg>
    );
  }
  return (
    <svg className="cs-pl__mini cs-pl__mini--peaks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {peaks.map((v, i) => (
        <rect key={i} x={(i / Math.max(1, peaks.length)) * 100} y={50 - v * 40} width={100 / Math.max(1, peaks.length) - 0.6} height={Math.max(0, v * 80)} />
      ))}
    </svg>
  );
}

export function PlaylistView({ onOpen, onPatternDrop, onDragOver, specialTool, onToolChange, desktop = false, visible = true }: {
  onOpen: (t: Extract<OpenTarget, { kind: "roll" | "drums" }>) => void;
  onPatternDrop?: (event: DragEvent<HTMLDivElement>, beat: number, lane: string | undefined) => void;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  specialTool?: "slice" | "mute";
  onToolChange?: () => void;
  desktop?: boolean;
  visible?: boolean;
}) {
  const headWidth = desktop ? 180 : HEAD_W;
  const separator = desktop ? ", " : " · ";
  const song = useSynth((s) => s.song);
  const selectedPattern = useSelection((s) => s.pattern);
  const range = useSelection((s) => s.range);
  const selectedLane = useSelection((s) => s.lane);
  const mem = usePlaylist((s) => s);
  const playing = useAudio((s) => s.playing);
  const [size, setSize] = useState({ w: FALLBACK_W });
  const [draft, setDraft] = useState<Placed[] | undefined>(undefined);
  const [box, setBox] = useState<{ a: Pt; b: Pt } | undefined>(undefined);
  const [playhead, setPlayhead] = useState<number | undefined>(undefined);
  const [endDraft, setEndDraft] = useState<number | undefined>(undefined);
  const [loopDraft, setLoopDraft] = useState<{ start: number; end: number } | undefined>(undefined);
  const [menu, setMenu] = useState<{ id: string; lane: string; ids: string[]; at?: number } | undefined>(undefined);
  const [laneMenu, setLaneMenu] = useState<string | undefined>(undefined);
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [deletingLane, setDeletingLane] = useState<string | undefined>(undefined);
  const [dragLane, setDragLane] = useState<string | undefined>(undefined);
  const [dropAt, setDropAt] = useState<number | undefined>(undefined);
  const [autoSteps, setAutoSteps] = useState(false);
  const [shapeFor, setShapeFor] = useState<string | undefined>(undefined);
  const [stemsFor, setStemsFor] = useState<{ lane: string; block: string; asset: string; title: string; two?: "vocals" } | undefined>(undefined);
  const [takeFor, setTakeFor] = useState<{ lane: string; block: string } | undefined>(undefined);
  const [secSel, setSecSel] = useState<string | undefined>(undefined);
  const [secDraft, setSecDraft] = useState<{ id: string; start: number; end: number } | undefined>(undefined);
  const [renamingSec, setRenamingSec] = useState<string | undefined>(undefined);
  const wrap = useRef<HTMLDivElement>(null);

  const bpb = beatsPerBar(song);
  const lanes = song.lanes;
  const laneIds = useMemo(() => lanes.map((l) => l.id), [lanes]);
  const placed = useMemo(() => placedOf(song), [song]);
  const shown = draft ?? placed;
  const overlaps = useMemo(() => audioOverlaps(song, shown), [song, shown]);
  const length = songLength(song);
  const fit = (v: PView): PView => clampPView(v, { width: size.w, lengthBeats: length });
  const view = fit(mem.view ?? initialPView(song, size.w));
  const grid = gridOf(mem.snap, view.ppb);
  const gridStep = snapStep(song, mem.snap, view.ppb);
  // Alt held while dragging switches the snap off (read from the pointer event, so it can change mid-drag).
  const altRef = useRef(false);
  const step = altRef.current ? FREE_STEP : gridStep;
  const viewRef = useRef(view);
  viewRef.current = view;
  const setView = (v: PView) => setPlaylist({ view: fit(v) });
  const selection = useMemo(() => mem.selected.filter((id) => placed.some((p) => p.block.id === id)), [mem.selected, placed]);
  const paintId = desktop ? selectedPattern : mem.paint;
  const paintPattern = paintId === undefined ? undefined : patternOf(song, paintId);
  const edit = (label: string, commands: Command[]) => {
    if (commands.length > 0) synthStore.getState().edit(label, commands);
  };

  // A selection that no longer exists (undo, delete elsewhere) goes away.
  useEffect(() => {
    if (selection.length !== mem.selected.length) setPlaylist({ selected: selection });
  }, [selection, mem.selected.length]);
  // A painted pattern that no longer exists (undo) is let go.
  useEffect(() => {
    if (mem.paint !== undefined && patternOf(song, mem.paint) === undefined) setPlaylist({ paint: undefined });
  }, [song, mem.paint]);

  // Measure the lanes' room.
  useEffect(() => {
    const el = wrap.current;
    if (el === null) return;
    const read = () => setSize((s) => {
      const w = Math.max(160, Math.round(el.clientWidth - headWidth));
      return s.w === w ? s : { w };
    });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The playhead: the song position, read on a timer while the engine runs.
  useEffect(() => {
    const read = () => setPlayhead((old) => {
      const at = positionBeat();
      return old !== undefined && Math.abs(old - at) < 0.02 ? old : at;
    });
    return watchPlayhead(read, visible, playing);
  }, [playing, visible]);

  const peaks = usePeaks(useMemo(() => [...new Set(song.patterns.flatMap((p) => (p.kind === "audio" ? [p.asset.id] : [])))], [song.patterns]));

  // ----- the one-finger machine -----
  const ctx: GestureContext = { tool: mem.tool, song, blocks: placed, lanes: laneIds, selection, view, step, paint: paintPattern === undefined ? undefined : { id: paintPattern.id, length: paintPattern.lengthBeats } };
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const latest = useRef({ edit });
  latest.current = { edit };
  const gesture = useMemo(() => {
    const make = () => createGesture(
        () => ctxRef.current,
        {
          draft: setDraft,
          select: (ids) => {
            setPlaylist({ selected: ids });
            if (desktop && ids.length) {
              const song = synthStore.getState().song;
              const lane = song.lanes.find((l) => l.blocks.some((b) => b.id === ids.at(-1)));
              if (lane) selectClip(lane.id, ids.at(-1)!, song);
            }
          },
          box: setBox,
          menu: (t) => setMenu({ id: t.id, lane: t.lane, ids: t.ids }),
          commit: (label, before, after) => {
            latest.current.edit(label, diffBlocks(before, after));
            if (desktop) {
              const selected = usePlaylist.getState().selected;
              const clip = after.find((p) => selected.includes(p.block.id));
              if (clip) selectClip(clip.lane, clip.block.id);
            }
          },
        },
      );
    return desktop ? freshPointerGesture(make) : make();
  }, []);

  // ----- the lanes' pointers: one finger edits, two fingers scroll and zoom -----
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ start: PView; a0: Pt; b0: Pt; ids: [number, number]; scroll: number } | undefined>(undefined);
  const long = useRef<LongPress | null>(null);
  if (long.current === null) long.current = createLongPress(() => void gesture.longPress());
  const rel = (e: RPointerEvent<HTMLElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const scroller = () => desktop ? wrap.current?.closest<HTMLElement>(".desk-editor-content") ?? null : document.getElementById("synth-view");
  const sync = (e: { altKey: boolean }) => {
    altRef.current = e.altKey;
    ctxRef.current = { ...ctxRef.current, step: e.altKey ? FREE_STEP : gridStep };
  };
  const lanesPointer = {
    onPointerDown: (e: RPointerEvent<HTMLDivElement>) => {
      sync(e);
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const p = rel(e);
      if (specialTool) {
        const lane = lanes[Math.floor(p.y / LANE_H)];
        const beat = beatAtX(viewRef.current, p.x);
        const block = lane?.blocks.findLast((b) => beat >= b.start && beat < b.start + b.length);
        if (lane && block) {
          if (specialTool === "mute") void EDITOR_VERBS["clip.mute"]!({ kind: "clip", lane: lane.id, block: block.id });
          else {
            const command = sliceClipCommand(lane.id, block, snapTo(beat, e.altKey ? FREE_STEP : gridStep), `range-${crypto.randomUUID()}`);
            if (command) edit("Slice clip", [command]);
          }
        }
        return;
      }
      pointers.current.set(e.pointerId, p);
      if (pointers.current.size === 2) {
        gesture.cancel();
        long.current!.cancel();
        const ids = [...pointers.current.keys()] as [number, number];
        pinch.current = { start: viewRef.current, a0: pointers.current.get(ids[0])!, b0: pointers.current.get(ids[1])!, ids, scroll: scroller()?.scrollTop ?? 0 };
        return;
      }
      if (pointers.current.size > 2 || pinch.current !== undefined) return;
      gesture.down(p, { toggle: e.shiftKey || e.ctrlKey || e.metaKey });
      long.current!.down(p.x, p.y);
    },
    onPointerMove: (e: RPointerEvent<HTMLDivElement>) => {
      if (!pointers.current.has(e.pointerId)) return;
      sync(e);
      const p = rel(e);
      pointers.current.set(e.pointerId, p);
      const pn = pinch.current;
      if (pn !== undefined) {
        const a = pointers.current.get(pn.ids[0]), b = pointers.current.get(pn.ids[1]);
        if (a !== undefined && b !== undefined) {
          setView(pinchPView(pn.start, pn.a0.x, pn.b0.x, a.x, b.x));
          const el = scroller();
          if (el !== null) el.scrollTop = pn.scroll - ((a.y + b.y) / 2 - (pn.a0.y + pn.b0.y) / 2);
        }
        return;
      }
      if (pointers.current.size === 1) {
        gesture.move(p);
        long.current!.move(p.x, p.y);
      }
    },
    onPointerUp: (e: RPointerEvent<HTMLDivElement>) => {
      sync(e);
      const had = pointers.current.has(e.pointerId);
      const p = rel(e);
      pointers.current.delete(e.pointerId);
      long.current!.cancel();
      if (pinch.current !== undefined) {
        // the pinch lasts until every finger is up, so a finger left on the glass does not start painting
        if (pointers.current.size === 0) pinch.current = undefined;
        return;
      }
      if (had) gesture.up(p);
    },
    onPointerCancel: (e: RPointerEvent<HTMLDivElement>) => {
      pointers.current.delete(e.pointerId);
      long.current!.cancel();
      gesture.cancel();
      if (pointers.current.size === 0) pinch.current = undefined;
    },
  };

  // Wheel and trackpad: scroll the time, zoom with Ctrl. A native listener, because React's wheel handler cannot stop the page from scrolling.
  const lanesEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = lanesEl.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) return; // a plain vertical wheel scrolls the page
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) setPlaylist({ view: clampPView(zoomPView(v, Math.exp(-e.deltaY * 0.01), e.clientX - r.left), { width: size.w, lengthBeats: length }) });
      else setPlaylist({ view: clampPView(panPView(v, e.shiftKey ? e.deltaY : e.deltaX), { width: size.w, lengthBeats: length }) });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [size.w, length]);

  // ----- the ruler: tap to seek; drag to select time and loop, without undo -----
  const rulerDrag = useRef<{ id: number; beat: number; x: number; moved: boolean } | undefined>(undefined);
  const rulerPointer = {
    onPointerDown: (e: RPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const r = e.currentTarget.getBoundingClientRect();
      rulerDrag.current = { id: e.pointerId, beat: beatAtX(viewRef.current, e.clientX - r.left), x: e.clientX, moved: false };
    },
    onPointerMove: (e: RPointerEvent<HTMLDivElement>) => {
      const d = rulerDrag.current;
      if (!d || d.id !== e.pointerId) return;
      d.moved ||= Math.abs(e.clientX - d.x) > 3;
      if (!d.moved) return;
      const r = e.currentTarget.getBoundingClientRect();
      setLoopDraft(rangeFromDrag(d.beat, beatAtX(viewRef.current, e.clientX - r.left), e.altKey ? FREE_STEP : gridStep));
    },
    onPointerUp: (e: RPointerEvent<HTMLDivElement>) => {
      const d = rulerDrag.current;
      if (!d || d.id !== e.pointerId) return;
      rulerDrag.current = undefined;
      setLoopDraft(undefined);
      const r = e.currentTarget.getBoundingClientRect();
      const at = beatAtX(viewRef.current, e.clientX - r.left), st = e.altKey ? FREE_STEP : gridStep;
      if (d.moved || Math.abs(e.clientX - d.x) > 3) {
        const selected = rangeFromDrag(d.beat, at, st);
        if (selected) selectRange(selected);
      } else seek(snapTo(at, st));
    },
    onPointerCancel: () => { rulerDrag.current = undefined; setLoopDraft(undefined); },
  };
  const loop = loopDraft ?? { start: song.loop.start, end: song.loop.end };
  const handleDrag = useRef<{ which: "start" | "end"; id: number } | undefined>(undefined);
  const handlePointer = (which: "start" | "end") => ({
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      handleDrag.current = { which, id: e.pointerId };
      setLoopDraft({ start: song.loop.start, end: song.loop.end });
    },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => {
      const h = handleDrag.current;
      if (h === undefined || h.id !== e.pointerId) return;
      const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
      const beat = beatAtX(viewRef.current, e.clientX - r.left);
      const free = e.altKey;
      // The handles use the same snap as a ruler range; Alt frees it.
      const st = free ? FREE_STEP : gridStep;
      setLoopDraft((d) => dragLoopHandle(d ?? { start: song.loop.start, end: song.loop.end }, h.which, beat, st, st));
    },
    onPointerUp: (e: RPointerEvent<HTMLElement>) => {
      const h = handleDrag.current;
      if (h === undefined || h.id !== e.pointerId) return;
      handleDrag.current = undefined;
      const d = loopDraft;
      setLoopDraft(undefined);
      if (d !== undefined) selectRange(d);
    },
    onPointerCancel: () => {
      handleDrag.current = undefined;
      setLoopDraft(undefined);
    },
  });

  // The song's end handle on the ruler: drag snaps to bars (Alt frees it, the adaptive grid otherwise), the arrows move it a bar, a double-click or Delete follows the last
  // block again. One drag is one undo step: the song changes only on release.
  const endDrag = useRef<number | undefined>(undefined);
  const endHandle = {
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      endDrag.current = e.pointerId;
      setEndDraft(arrangementEnd(song));
    },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => {
      if (endDrag.current !== e.pointerId) return;
      const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
      const beat = beatAtX(viewRef.current, e.clientX - r.left);
      const st = e.altKey ? FREE_STEP : gridStep;
      setEndDraft(Math.max(bpb, snapTo(beat, st)));
    },
    onPointerUp: (e: RPointerEvent<HTMLElement>) => {
      if (endDrag.current !== e.pointerId) return;
      endDrag.current = undefined;
      const d = endDraft;
      setEndDraft(undefined);
      const cmd = d === undefined ? undefined : setSongEndCommand(song, d, FREE_STEP);
      if (cmd !== undefined) edit("Song end", [cmd]);
    },
    onPointerCancel: () => {
      endDrag.current = undefined;
      setEndDraft(undefined);
    },
    onDoubleClick: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      const cmd = resetSongEndCommand(song);
      if (cmd !== undefined) edit("Song end follows the last block", [cmd]);
    },
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      const at = arrangementEnd(song);
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        const cmd = resetSongEndCommand(song);
        if (cmd !== undefined) edit("Song end follows the last block", [cmd]);
        return;
      }
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || at === undefined) return;
      e.preventDefault();
      const cmd = setSongEndCommand(song, at + (e.key === "ArrowRight" ? bpb : -bpb), bpb);
      if (cmd !== undefined) edit("Song end", [cmd]);
    },
  };

  // The loop's handles from the keyboard: the arrows move one bar.
  const loopKey = (e: { key: string; preventDefault: () => void }, which: "start" | "end") => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const cur = { start: song.loop.start, end: song.loop.end };
    const next = dragLoopHandle(cur, which, cur[which] + (e.key === "ArrowRight" ? bpb : -bpb), bpb, bpb);
    if (next.start !== cur.start || next.end !== cur.end) selectRange(next);
  };

  // ----- block actions (the inspector and the long-press menu) -----
  const blockOf = (id: string) => placed.find((p) => p.block.id === id);
  const open = (laneId: string, blockId: string) => {
    const t = openTarget(song, laneId, blockId);
    if (t === undefined) return;
    if (t.kind === "shape") setShapeFor(t.shape);
    else if (t.kind === "audio") setTakeFor({ lane: laneId, block: blockId });
    else onOpen(t);
  };
  useEffect(() => desktop ? installAudioClipOpen((lane, block) => setTakeFor({ lane, block })) : undefined, [desktop]);
  const duplicate = (ids: string[]) => {
    const d = duplicateBlocks(song, placed, ids);
    edit(ids.length === 1 ? "Duplicate block" : "Duplicate blocks", diffBlocks(placed, d.blocks));
    setPlaylist({ selected: d.ids });
  };
  const unique = (laneId: string, blockId: string) => {
    const u = makeUniqueBlock(song, laneId, blockId);
    if (u !== undefined) {
      const { commands, notice } = uniqueShapeTileCommands(song, u.command);
      edit("Make unique", commands);
      if (notice) synthStore.getState().setNotice(notice);
    }
  };
  const startStems = (laneId: string, blockId: string, two?: "vocals") => {
    const src = stemSource(song, laneId, blockId);
    if (src === undefined) return;
    setStemsFor({ lane: laneId, block: blockId, asset: src.asset, title: patternName(song, blockOf(blockId)?.block.pattern ?? ""), ...(two === undefined ? {} : { two }) });
  };
  const finishStems = (stems: Parameters<typeof placeStemsCommand>[3]) => {
    const f = stemsFor;
    setStemsFor(undefined);
    if (f === undefined) return;
    const now = synthStore.getState().song;
    if (stemSource(now, f.lane, f.block) === undefined) { synthStore.getState().setNotice("The block changed while it was being split. Nothing was placed."); return; }
    synthStore.getState().edit(STEMS_LABEL, [placeStemsCommand(now, f.lane, f.block, stems)]);
  };
  const captureGroove = async (laneId: string, blockId: string, part: GroovePart) => {
    const b = blockOf(blockId)?.block, src = stemSource(song, laneId, blockId);
    if (b === undefined || src === undefined) return;
    const store = synthStore.getState();
    store.setNotice(part === "drums" ? "Listening for the drums…" : "Listening for the bass line…");
    try {
      const found = await grooveNotes(src.asset, part, grooveBpm(song, b.start), grooveStartSeconds(song, b.offset, b.start));
      const now = synthStore.getState().song;
      const plan = captureGrooveCommands(now, laneId, blockId, part, found);
      if (plan === undefined) { synthStore.getState().setNotice(found.length === 0 ? "No notes were found in this block." : "The block changed, or none of the notes fit. Nothing was added."); return; }
      synthStore.getState().edit(GROOVE_LABEL, plan.commands);
      synthStore.getState().setNotice(`${plan.notes} notes added${plan.addedTrack ? " on a new track" : ""}.`);
    } catch (e) {
      synthStore.getState().setNotice(e instanceof Error ? e.message : "The groove capture failed.");
    }
  };
  const toggleMute = (ids: string[]) => {
    const mine = placed.filter((p) => ids.includes(p.block.id));
    const to = !mine.every((p) => p.block.muted);
    edit(to ? "Mute blocks" : "Unmute blocks", diffBlocks(placed, muteBlocks(placed, ids, to)));
  };
  const remove = (ids: string[]) => {
    edit(ids.length === 1 ? "Delete block" : "Delete blocks", diffBlocks(placed, deleteBlocks(placed, ids)));
    setPlaylist({ selected: selection.filter((id) => !ids.includes(id)) });
  };
  const menuItems = (m: { id: string; lane: string; ids: string[]; at?: number }): CtxItem[] => {
    const mine = placed.filter((p) => m.ids.includes(p.block.id));
    const many = mine.length > 1;
    const muted = mine.length > 0 && mine.every((p) => p.block.muted);
    const take = many ? undefined : (() => { const pat = patternOf(song, mine[0]?.block.pattern ?? ""); return pat?.kind === "audio" ? pat : undefined; })();
    const playsAs = (mode: "tape" | "stretch"): CtxItem => ({ id: mode, label: MODE_LABEL[mode], hint: MODE_HINT[mode], pressed: take !== undefined && modeOf(take) === mode, onSelect: () => { if (take !== undefined) edit(`Play the take as ${mode}`, [setStretchCommand(song, take, { mode })]); } });
    const automation = !many && patternOf(song, mine[0]?.block.pattern ?? "")?.kind === "automation";
    const overlap = overlaps.find((o) => o.left.lane === m.lane && (o.left.block.id === m.id || o.right.block.id === m.id) && m.at !== undefined && m.at >= o.start && m.at < o.end);
    return [
      ...(overlap ? [{ id: "crossfade", label: "Crossfade", hint: "Equal power across the overlap", disabled: overlap.end - overlap.start > 4096, reason: overlap.end - overlap.start > 4096 ? "The overlap exceeds the 4096-beat fade limit." : undefined, onSelect: () => edit("Crossfade clips", crossfadeCommands(overlap)) } as CtxItem] : []),
      ...(take ? DESK_VERBS.filter((v) => v.id === "clip.properties" || v.id === "clip.fades-reset").map((v): CtxItem => ({ id: v.id, label: v.label, onSelect: () => { if (desktop) void EDITOR_VERBS[v.id]!({ kind: "clip", lane: m.lane, block: m.id }); else if (v.id === "clip.properties") open(m.lane, m.id); else edit("Reset clip gain and fades", [clipLevelCommand(m.lane, m.id, { gainDb: null, fadeIn: null, fadeOut: null })]); } })) : []),
      ...(automation ? [{ id: "automation-steps", label: "Step mode", hint: "Paint hold points on the playlist grid", pressed: autoSteps, onSelect: () => setAutoSteps((on) => !on) } as CtxItem] : []),
      ...(take === undefined ? [] : [playsAs("tape"), playsAs("stretch"), { id: "pitch", label: `Pitch ${pitchText(pitchOf(take))}`, hint: "Shift the take in semitones", onSelect: () => open(m.lane, m.id) } as CtxItem]),
      ...(take === undefined ? [] : [
        { id: "stems", label: "Split into stems", hint: "Drums, bass, other and vocals on their own tracks", onSelect: () => startStems(m.lane, m.id) } as CtxItem,
        { id: "vocals", label: "Vocals only", hint: "Vocals and the rest on two tracks", onSelect: () => startStems(m.lane, m.id, "vocals") } as CtxItem,
        { id: "grooveDrums", label: "Drums to Drum Kit", hint: "The drum hits as a pattern on a Drum Kit track", onSelect: () => { void captureGroove(m.lane, m.id, "drums"); } } as CtxItem,
        { id: "grooveBass", label: "Bass line to Psy Bass", hint: "The bass notes as a pattern on a Psy Bass track", onSelect: () => { void captureGroove(m.lane, m.id, "bass"); } } as CtxItem,
      ]),
      ...(many ? [] : [{ id: "open", label: "Open", hint: "The editor for this block", onSelect: () => open(m.lane, m.id) } as CtxItem]),
      ...(!many && mine[0] && patternChannels(song, patternOf(song, mine[0].block.pattern)!).length > 1 ? [{ id: "split-by-channel", label: "Split by track", onSelect: () => EDITOR_VERBS["clip.split-by-channel"]!({ kind: "clip", lane: m.lane, block: m.id }) } as CtxItem] : []),
      ...(many ? [] : [{ id: "unique", label: "Make unique", hint: "Its own copy of the pattern", onSelect: () => unique(m.lane, m.id) } as CtxItem]),
      { id: "mute", label: muted ? "Unmute" : "Mute", hint: "The block stays, silent", pressed: muted, onSelect: () => toggleMute(m.ids) },
      { id: "duplicate", label: "Duplicate", hint: "A copy to the right", onSelect: () => duplicate(m.ids) },
      { id: "delete", label: many ? `Delete ${mine.length} blocks` : "Delete", danger: true, hint: "Undo brings it back", onSelect: () => remove(m.ids) },
    ];
  };
  const moveLane = (laneId: string, to: number) => {
    const commands = moveLaneCommands(song, laneId, to);
    if (commands !== undefined) edit("Move lane", commands);
  };
  const toggleLaneMute = (laneId: string) => {
    const cmd = muteLaneCommand(song, laneId);
    if (cmd !== undefined) edit(song.lanes.find((l) => l.id === laneId)?.muted ? "Unmute lane" : "Mute lane", [cmd]);
  };
  const laneMenuItems = (laneId: string): CtxItem[] => {
    const i = lanes.findIndex((l) => l.id === laneId);
    const muted = !!lanes[i]?.muted;
    return [
      { id: "mute", label: muted ? "Unmute lane" : "Mute lane", hint: "Its blocks stay, silent", pressed: muted, onSelect: () => toggleLaneMute(laneId) },
      ...(i > 0 ? [{ id: "up", label: "Move up", hint: "Alt+Up on the lane name", onSelect: () => moveLane(laneId, i - 1) } as CtxItem] : []),
      ...(i < lanes.length - 1 ? [{ id: "down", label: "Move down", hint: "Alt+Down on the lane name", onSelect: () => moveLane(laneId, i + 1) } as CtxItem] : []),
      { id: "rename", label: "Rename", hint: laneName(song, laneId), onSelect: () => setRenaming(laneId) },
      { id: "above", label: "Add a lane above", onSelect: () => edit("Add lane", addLaneCommands(song, i).commands) },
      { id: "below", label: "Add a lane below", onSelect: () => edit("Add lane", addLaneCommands(song, i + 1).commands) },
      { id: "delete", label: "Delete lane", danger: true, hint: "Its blocks go too; the patterns stay", onSelect: () => setDeletingLane(laneId) },
    ];
  };
  const longLane = useRef(new Map<string, LongPress>());
  const laneLong = (laneId: string) => {
    let p = longLane.current.get(laneId);
    if (p === undefined) {
      p = createLongPress(() => setLaneMenu(laneId));
      longLane.current.set(laneId, p);
    }
    return p;
  };

  // ----- the pattern strip -----
  const patterns = stripPatterns(song, mem.kind, mem.query);
  const newPattern = () => {
    if (desktop) { newClip(); return; }
    if (!song.channels.some((c) => c.kind === "instrument")) { synthStore.getState().setNotice("Select an instrument track before making a clip."); return; }
    const r = newPatternCommands(song, 1, { channel: getSelection().channel, lane: getSelection().lane });
    if (synthStore.getState().edit("New clip", r.commands)) {
      setPlaylist({ paint: r.id, tool: "paint", selected: [r.block] });
      const target = openTarget(synthStore.getState().song, r.lane, r.block);
      if (target?.kind === "roll" || target?.kind === "drums") onOpen(target);
    }
  };

  const selectedBlocks = selection.map(blockOf).filter((p): p is Placed => p !== undefined);
  const one = selectedBlocks.length === 1 ? selectedBlocks[0]! : undefined;
  const width = size.w;
  const barPx = bpb * view.ppb;
  const labelEvery = [1, 2, 4, 8, 16, 32, 64].find((n) => n * barPx >= 44) ?? 64;
  const firstBar = Math.max(0, Math.floor(view.x / bpb)), lastBar = Math.min(Math.ceil((view.x + width / view.ppb) / bpb), firstBar + 400);
  // sub-ticks for the current grid on the ruler (none while the grid is a bar)
  const subStep = gridStep < bpb ? gridStep : 0;
  const subs = subStep === 0 ? [] : Array.from({ length: Math.min(600, Math.ceil(width / (subStep * view.ppb)) + 1) }, (_, i) => (Math.floor(view.x / subStep) + i) * subStep).filter((b) => Math.abs(b / bpb - Math.round(b / bpb)) > 1e-6);
  const endAt = endDraft ?? arrangementEnd(song);
  const secs = sectionsInOrder(song).map((x) => (secDraft?.id === x.id ? { ...x, start: secDraft.start, length: secDraft.end - secDraft.start } : x));
  const secDrag = useRef<{ id: string; which: "start" | "end"; pid: number } | undefined>(undefined);
  const secHandle = (id: string, which: "start" | "end") => ({
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      secDrag.current = { id, which, pid: e.pointerId };
      setSecSel(id);
      const x = song.sections.find((v) => v.id === id);
      if (x !== undefined) setSecDraft({ id, start: x.start, end: sectionEnd(x) });
    },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => {
      const d = secDrag.current;
      if (d === undefined || d.pid !== e.pointerId) return;
      const r = (e.currentTarget.closest(".cs-pl__sections") as HTMLElement).getBoundingClientRect();
      const st = e.altKey ? FREE_STEP : gridStep;
      const beat = snapTo(beatAtX(viewRef.current, e.clientX - r.left), st);
      setSecDraft((c) => {
        if (c === undefined) return c;
        return d.which === "start" ? { ...c, start: Math.min(beat, c.end - st) } : { ...c, end: Math.max(beat, c.start + st) };
      });
    },
    onPointerUp: (e: RPointerEvent<HTMLElement>) => {
      const d = secDrag.current;
      if (d === undefined || d.pid !== e.pointerId) return;
      secDrag.current = undefined;
      const c = secDraft;
      setSecDraft(undefined);
      const cmd = c === undefined ? undefined : resizeSectionCommand(song, c.id, c.start, c.end, FREE_STEP);
      if (cmd !== undefined) edit("Resize section", [cmd]);
    },
    onPointerCancel: () => {
      secDrag.current = undefined;
      setSecDraft(undefined);
    },
  });
  const addSection = () => {
    const r = addSectionCommands(song, { step: bpb });
    edit("Add section", r.commands);
    setSecSel(r.id);
  };
  const removeSection = (id: string) => {
    const cmd = deleteSectionCommand(song, id);
    if (cmd !== undefined) edit("Delete section", [cmd]);
    setSecSel(undefined);
  };
  const nudgeSection = (id: string, e: { key: string; shiftKey: boolean; altKey: boolean }): boolean => {
    const x = song.sections.find((v) => v.id === id);
    if (x === undefined) return false;
    if (e.key === "Delete" || e.key === "Backspace") { removeSection(id); return true; }
    if (e.key === "Enter") { setRenamingSec(id); return true; }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return false;
    const d = (e.key === "ArrowRight" ? 1 : -1) * (e.altKey ? FREE_STEP * 24 : bpb);
    // Arrow moves the end by a bar, Shift moves the start
    const cmd = e.shiftKey ? resizeSectionCommand(song, id, x.start + d, sectionEnd(x), bpb) : resizeSectionCommand(song, id, x.start, sectionEnd(x) + d, bpb);
    if (cmd !== undefined) edit("Resize section", [cmd]);
    return true;
  };
  const bars = Array.from({ length: Math.max(0, lastBar - firstBar + 1) }, (_, i) => firstBar + i);
  const heightPx = Math.max(1, lanes.length) * LANE_H;

  return (
    <section className="cs-pl" data-ctl="playlist" aria-label="Playlist" tabIndex={0} onKeyDown={(e) => {
      if (!(e.target as Element).closest("input, textarea, select, [contenteditable]") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tool = ({ p: "paint", e: "select", d: "erase" } as const)[e.key.toLowerCase() as "p" | "e" | "d"];
        if (tool) { e.preventDefault(); onToolChange?.(); setPlaylist({ tool }); return; }
      }
      if (e.key !== "Escape" || (e.target as Element).closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault(); e.stopPropagation();
      rulerDrag.current = undefined; handleDrag.current = undefined; setLoopDraft(undefined); clearRange();
    }}>
      <div className="cs-pl__bar">
        <Key ctl="playlist.tools" toggle on={mem.tools} label="Tools" ariaLabel={mem.tools ? "Fold the tool row away" : "Show the tool row"} onClick={() => setPlaylist({ tools: !mem.tools })} />
        {mem.tools && (
          <>
            <div className="cs-seg" role="group" aria-label="Tool">
              {TOOLS.map((t) => (
                <Key key={t.id} ctl={`playlist.tool.${t.id}`} toggle on={specialTool === undefined && mem.tool === t.id} label={t.label} onClick={() => { onToolChange?.(); setPlaylist({ tool: t.id }); }} />
              ))}
            </div>
            <div className="cs-seg" role="group" aria-label="Snap">
              {SNAPS.map((s) => (
                <Key key={s.id} ctl={`playlist.snap.${s.id}`} toggle on={mem.snap === s.id} label={s.label} onClick={() => setPlaylist({ snap: s.id })} />
              ))}
            </div>
            <Key ctl="playlist.automation.steps" toggle on={autoSteps} label="Auto steps" ariaLabel="Automation step mode: paint hold points on the playlist grid" onClick={() => setAutoSteps((on) => !on)} />
            <span className="cs-pl__grid" data-ctl="playlist.grid" aria-live="polite">{`Grid: ${GRID_LABEL[grid]}${mem.snap === "auto" ? " (auto)" : ""}`}</span>
            <div className="cs-seg" role="group" aria-label="Zoom">
              <Key ctl="playlist.zoom.out" square label="−" ariaLabel="Zoom out" onClick={() => setView(zoomPView(view, 0.7, width / 2))} />
              <Key ctl="playlist.zoom.in" square label="+" ariaLabel="Zoom in" onClick={() => setView(zoomPView(view, 1.4, width / 2))} />
            </div>
            <Key ctl="playlist.loop" toggle on={song.loop.enabled} label="Loop" ariaLabel={song.loop.enabled ? "Loop on" : "Loop off"} onClick={() => song.loop.enabled ? clearRange() : selectRange({ start: song.loop.start, end: song.loop.end })} />
          </>
        )}
      </div>
      <p className="cs-pl__hint" data-ctl="playlist.hint">
        {mem.tool === "paint"
          ? paintPattern === undefined
            ? "Paint: choose a pattern below, then tap or drag on a lane."
            : `Paint ${paintPattern.name || paintPattern.id}: tap a lane to place it, drag to repeat it. Occupied spans are skipped.`
          : mem.tool === "erase"
            ? "Erase: tap or swipe over blocks."
            : desktop ? "Select: edit automation points in the clip body; drag its title to move, its edge to resize. Double-click opens its editor." : "Select: tap a block, drag to move it, drag its right end to change the length, double tap to delete, hold for its menu."}
      </p>

      <div ref={wrap} className="cs-pl__frame">
        <div className="cs-pl__rulerrow" style={{ height: RULER_H }}>
          <div className="cs-pl__corner" style={{ width: headWidth }}>
            <Tape size="s" ctl="playlist.position">{playhead === undefined ? "" : positionText(song, playhead)}</Tape>
          </div>
          <div
            className="cs-pl__ruler"
            data-ctl="playlist.ruler"
            tabIndex={0}
            aria-label="Time ruler: drag to select a range and loop it"
            {...rulerPointer}
          >
            {bars.map((b) => (
              <i key={b} className={`cs-pl__tick${b % labelEvery === 0 ? " is-label" : ""}`} style={{ left: xOfBeat(view, b * bpb) }}>
                {b % labelEvery === 0 ? <span>{b + 1}</span> : null}
              </i>
            ))}
            {subs.map((b) => (
              <i key={`g${b}`} className="cs-pl__tick is-sub" style={{ left: xOfBeat(view, b) }} aria-hidden="true" />
            ))}
            {endAt !== undefined && (
              <span
                className={`cs-pl__end${song.lengthBeats !== undefined || endDraft !== undefined ? " is-set" : ""}`}
                data-ctl="playlist.end"
                role="slider"
                tabIndex={0}
                aria-label={`Song end, bar ${barOf(song, endAt)}${song.lengthBeats === undefined ? ", following the last block" : ""}: drag or use the arrows to move it a bar, double-click or Delete to follow the last block`}
                aria-valuenow={barOf(song, endAt)}
                style={{ left: xOfBeat(view, endAt) }}
                {...endHandle}
              >
                <b>End</b>
              </span>
            )}
            <div className={`cs-pl__loop${song.loop.enabled ? " is-on" : ""}`} data-ctl="playlist.loop.region" style={{ left: xOfBeat(view, loop.start), width: Math.max(2, (loop.end - loop.start) * view.ppb) }}>
              <span className="cs-pl__handle cs-pl__handle--start" data-ctl="playlist.loop.start" role="slider" aria-label={`Loop start, bar ${barOf(song, loop.start)}`} aria-valuenow={barOf(song, loop.start)} tabIndex={0} onKeyDown={(e) => loopKey(e, "start")} {...handlePointer("start")} />
              <span className="cs-pl__handle cs-pl__handle--end" data-ctl="playlist.loop.end" role="slider" aria-label={`Loop end, bar ${barOf(song, loop.end)}`} aria-valuenow={barOf(song, loop.end)} tabIndex={0} onKeyDown={(e) => loopKey(e, "end")} {...handlePointer("end")} />
            </div>
          </div>
        </div>

        <div className="cs-pl__secrow" data-ctl="playlist.sectionsrow">
          <div className="cs-pl__corner" style={{ width: headWidth }}>
            <Key ctl="playlist.section.add" label="+ Section" ariaLabel="Add a section after the last one" onClick={addSection} />
          </div>
          <div className="cs-pl__sections" data-ctl="playlist.sections" role="group" aria-label="Sections">
            {secs.map((x) => {
              const left = xOfBeat(view, x.start), w = Math.max(10, x.length * view.ppb);
              if (left + w < -4 || left > width + 4) return null;
              return (
                <div key={x.id} className={`cs-pl__sec${secSel === x.id ? " is-sel" : ""}`} data-ctl={`playlist.section.${x.id}`} data-role={x.role} style={{ left, width: w }}>
                  <button
                    type="button"
                    className="cs-pl__secname"
                    aria-pressed={secSel === x.id}
                    aria-label={`${x.name}, bars ${barOf(song, x.start)} to ${barOf(song, sectionEnd(x) - 0.001)}: arrows change the end by a bar, Shift plus arrows the start, Enter renames, Delete removes`}
                    onClick={() => { setSecSel(x.id); const selected = sectionRange(x, gridStep); if (selected) selectRange(selected); }}
                    onDoubleClick={() => setRenamingSec(x.id)}
                    onKeyDown={(e) => { if (nudgeSection(x.id, e)) e.preventDefault(); }}
                  >
                    {x.name}
                  </button>
                  <span className="cs-pl__sechandle cs-pl__sechandle--start" data-ctl={`playlist.section.${x.id}.start`} aria-hidden="true" {...secHandle(x.id, "start")} />
                  <span className="cs-pl__sechandle cs-pl__sechandle--end" data-ctl={`playlist.section.${x.id}.end`} aria-hidden="true" {...secHandle(x.id, "end")} />
                </div>
              );
            })}
            {secs.length === 0 && <p className="cs-pl__none" data-ctl="playlist.sections.empty">No sections yet. Add Intro, Build, Drop…</p>}
          </div>
        </div>
        {secSel !== undefined && song.sections.some((x) => x.id === secSel) && (
          <div className="cs-pl__secbar" data-ctl="playlist.sectionbar">
            <span className="cs-pl__who">{song.sections.find((x) => x.id === secSel)!.name}</span>
            <Key ctl="playlist.section.rename" label="Rename" onClick={() => setRenamingSec(secSel)} />
            <Key ctl="playlist.section.delete" label="Delete" variant="danger" onClick={() => removeSection(secSel)} />
          </div>
        )}

        <div className="cs-pl__body">
          <div className="cs-pl__heads" style={{ width: headWidth }}>
            {lanes.map((l, i) => (
              <div
                key={l.id}
                className={`cs-pl__headrow${l.muted ? " is-muted" : ""}${dragLane === l.id ? " is-dragging" : ""}${dragLane !== undefined && dropAt === i && dragLane !== l.id ? " is-drop" : ""}`}
                style={{ height: LANE_H }}
                draggable
                data-ctl={`playlist.lane.${i + 1}.row`}
                data-lane={l.id}
                onDragStart={(e) => { setDragLane(l.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("application/x-cs-lane", l.id); }}
                onDragOver={(e) => { if (dragLane === undefined) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDropAt(i); }}
                onDrop={(e) => { if (dragLane === undefined) return; e.preventDefault(); moveLane(dragLane, i); setDragLane(undefined); setDropAt(undefined); }}
                onDragEnd={() => { setDragLane(undefined); setDropAt(undefined); }}
              >
                <button
                  type="button"
                  className="cs-pl__head"
                  data-ctl={`playlist.lane.${i + 1}`}
                  aria-label={`${laneName(song, l.id)}${l.muted ? ", muted" : ""}: click to select, double-click to rename, hold for the lane menu, Alt plus Up or Down arrow to move`}
                  onClick={() => selectLane(l.id)}
                  onDoubleClick={() => setRenaming(l.id)}
                  aria-pressed={selectedLane === l.id}
                  style={{ ...(selectedLane === l.id ? { outline: "2px solid var(--cs-cap-blue)", outlineOffset: -2 } : {}), borderLeft: `4px solid var(--cs-cap-${song.channels.find((c) => c.id === l.channel)?.colour ?? "white"})` }}
                  onKeyDown={(e) => {
                    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                    e.preventDefault();
                    moveLane(l.id, i + (e.key === "ArrowUp" ? -1 : 1));
                  }}
                  onPointerDown={(e) => laneLong(l.id).down(e.clientX, e.clientY)}
                  onPointerMove={(e) => laneLong(l.id).move(e.clientX, e.clientY)}
                  onPointerUp={() => laneLong(l.id).cancel()}
                  onPointerCancel={() => laneLong(l.id).cancel()}
                  onPointerLeave={() => laneLong(l.id).cancel()}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (desktop) selectLane(l.id); else setLaneMenu(l.id);
                  }}
                >
                  <span className="cs-pl__laneno" title={song.channels.find((c) => c.id === l.channel) ? instrumentLabel(song.channels.find((c) => c.id === l.channel)!) : "No home track"}>{l.channel ? "♫" : i + 1}</span>
                  <span className="cs-pl__lanename">{l.name || `Lane ${i + 1}`}</span>
                </button>
                {l.channel && <button type="button" className="cs-pl__lanemute" data-ctl={`playlist.lane.${i + 1}.instrument`} aria-label={`Open ${song.channels.find((c) => c.id === l.channel)?.name ?? "home track"} instrument`} onClick={() => openInstrument(l.channel!)}>◉</button>}
                <button type="button" className="cs-pl__lanemute" data-ctl={`playlist.lane.${i + 1}.mute`} aria-pressed={!!l.muted} aria-label={`Mute ${laneName(song, l.id)}`} onClick={() => toggleLaneMute(l.id)}>M</button>
              </div>
            ))}
            <Key ctl="playlist.lane.add" label="+ Lane" ariaLabel="Add a lane at the bottom" onClick={() => edit("Add lane", addLaneCommands(song, lanes.length).commands)} />
          </div>

          <div ref={lanesEl}
            onDoubleClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
              const hit = hitBlock(ctxRef.current, p);
              const clip = hit && blockOf(hit.id);
              // Pointer capture can retarget dblclick to the lanes, so resolve the audio control geometrically too.
              if (clip && patternOf(song, clip.block.pattern)?.kind === "audio") {
                e.preventDefault(); e.stopPropagation();
                if (hit?.part === "gain") edit("Reset clip gain", [clipLevelCommand(clip.lane, clip.block.id, { gainDb: null })]);
                else open(clip.lane, clip.block.id);
                return;
              }
              if (!desktop || (e.target as Element).closest(".cs-pl__blk")) return;
              const lane = lanes[Math.floor(p.y / LANE_H)];
              if (lane) newClip({ lane: lane.id, start: beatAtX(viewRef.current, p.x) });
            }}
            onDragOver={onDragOver}
            onDrop={onPatternDrop === undefined ? undefined : (e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              onPatternDrop(e, beatAtX(viewRef.current, e.clientX - rect.left), lanes[Math.floor((e.clientY - rect.top) / LANE_H)]?.id);
            }} className="cs-pl__lanes" data-ctl="playlist.lanes" role="application" aria-label="Lanes" style={{ height: heightPx, touchAction: "none" }} {...lanesPointer}>
            {lanes.map((l, i) => (
              <i key={l.id} className="cs-pl__laneband" style={{ top: i * LANE_H, height: LANE_H }} aria-hidden="true" />
            ))}
            {bars.map((b) => (
              <i key={b} className="cs-pl__barline" style={{ left: xOfBeat(view, b * bpb) }} aria-hidden="true" />
            ))}
            {shown.map((p) => {
              const pattern = patternOf(song, p.block.pattern);
              if (pattern === undefined) return null;
              const k = kindOf(pattern);
              const idx = laneIds.indexOf(p.lane);
              const appearance = clipAppearance(song, pattern);
              const cap = appearance.colour;
              const x = xOfBeat(view, p.block.start), w = Math.max(6, p.block.length * view.ppb);
              if (x + w < -4 || x > width + 4) return null;
              return (
                <div
                  key={p.block.id}
                  className={`cs-pl__blk cs-pl__blk--${k}${selection.includes(p.block.id) ? " is-sel" : ""}${p.block.muted || lanes[idx]?.muted ? " is-muted" : ""}${endAt !== undefined && (song.lengthBeats !== undefined || endDraft !== undefined) && p.block.start >= endAt - 1e-6 ? " is-past-end" : ""}`}
                  data-ctl={`playlist.block.${p.block.id}`}
                  data-param-port={pattern.kind === "automation" ? "automation" : pattern.kind === "audio" ? "clip" : undefined}
                  onDoubleClick={desktop || pattern.kind === "automation" || pattern.kind === "audio" ? (e) => { e.preventDefault(); e.stopPropagation(); open(p.lane, p.block.id); } : undefined}
                  onContextMenu={desktop || pattern.kind === "automation" || pattern.kind === "audio" ? (e) => {
                    selectClip(p.lane, p.block.id);
                    const rect = lanesEl.current?.getBoundingClientRect();
                    const at = rect ? beatAtX(view, e.clientX - rect.left) : undefined;
                    const overlap = overlaps.some((o) => o.left.lane === p.lane && at !== undefined && at >= o.start && at < o.end);
                    if (!desktop || pattern.kind === "automation" || overlap) {
                      e.preventDefault(); e.stopPropagation(); setMenu({ id: p.block.id, lane: p.lane, ids: [p.block.id], at });
                    }
                  } : undefined}
                  onClick={desktop ? (e) => { if (e.detail === 0) { selectClip(p.lane, p.block.id); setPlaylist({ selected: [p.block.id] }); } } : undefined}
                  data-kind={k}
                  data-selected={selection.includes(p.block.id) ? "true" : undefined}
                  style={{ left: x, width: w, top: idx * LANE_H + 3, height: LANE_H - 6, ...(cap === undefined ? {} : { ["--blk" as string]: `var(--cs-cap-${cap})` }) }}
                  aria-label={`${appearance.name}, ${KIND_LABEL[k]}, ${positionText(song, p.block.start)}, ${(p.block.length / bpb).toFixed(2)} bars${p.block.muted ? ", muted" : ""}`}
                >
                  <span className="cs-pl__blkname" data-ctl={`playlist.block.${p.block.id}.title`}>{appearance.name}</span>
                  {appearance.stripes.length > 0 && <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", height: 4 }}>{appearance.stripes.map((colour, i) => <i key={i} style={{ flex: 1, background: `var(--cs-cap-${colour})` }} />)}</span>}
                  {pattern.kind === "automation" ? (() => {
                    const shape = song.shapes.find((s) => s.id === pattern.shape);
                    return shape ? <AutoClip viewport={{ left: Math.max(0, -x), right: Math.max(Math.max(0, -x), Math.min(w, width - x)) }} shape={shape} block={p.block.id} clock={{ offset: p.block.offset, length: p.block.length, patternLength: pattern.lengthBeats, ppb: view.ppb }} height={LANE_H - 24}
                      enabled={specialTool === undefined} tool={mem.tool} grid={gridStep} steps={autoSteps} toggleSteps={() => setAutoSteps((on) => !on)}
                      select={() => selectClip(p.lane, p.block.id)} open={() => open(p.lane, p.block.id)} menu={() => setMenu({ id: p.block.id, lane: p.lane, ids: [p.block.id] })} commit={edit} /> : null;
                  })() : <Miniature kind={k} dashes={k === "notes" ? notesMini(song, pattern.id) : []} curve={[]} peaks={pattern.kind === "audio" ? peaksMini(peaks[pattern.asset.id]?.peaks, 96, { block: p.block, pattern, duration: peaks[pattern.asset.id]?.duration ?? 0, bpm: audioClipBpm(song, p.block) }) : []} />}
                  {pattern.kind === "audio" && <>
                    <svg className="cs-pl__fades" width={w} height={LANE_H - 6} aria-hidden="true">
                      {(["fadeIn", "fadeOut"] as const).map((side) => {
                        const fade = p.block[side];
                        if (!fade) return null;
                        const fw = fade.beats * view.ppb;
                        return <g key={side} transform={`translate(${side === "fadeOut" ? w - fw : 0}, 16)`}><polygon points={`0,40 ${fadePoints(fade, side, fw)} ${fw},40`} /><polyline points={fadePoints(fade, side, fw)} fill="none" /></g>;
                      })}
                    </svg>
                    <i className="cs-pl__fadehandle" data-ctl={`playlist.block.${p.block.id}.fadeIn`} title="Fade in: drag, Alt for free timing" style={{ left: Math.max(7, (p.block.fadeIn?.beats ?? 0) * view.ppb) - 6 }} />
                    <i className="cs-pl__fadehandle" data-ctl={`playlist.block.${p.block.id}.fadeOut`} title="Fade out: drag, Alt for free timing" style={{ left: w - Math.max(7, (p.block.fadeOut?.beats ?? 0) * view.ppb) - 6 }} />
                    <i className="cs-pl__gain" data-ctl={`playlist.block.${p.block.id}.gain`} title={`Gain ${p.block.gainDb ?? 0} dB; double-click to reset`}
                      style={{ top: clipGainY(p.block.gainDb) - 8 }} onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); edit("Reset clip gain", [clipLevelCommand(p.lane, p.block.id, { gainDb: null })]); }} />
                    {draft && <span className="cs-pl__gainvalue">{(p.block.gainDb ?? 0).toFixed(1)} dB</span>}
                  </>}
                  {(pattern.kind === "audio" && !pattern.loop ? [] : seams(p.block, pattern.lengthBeats)).map((s) => (
                    <i key={s} className="cs-pl__seam" style={{ left: (s - p.block.start) * view.ppb }} aria-hidden="true" />
                  ))}
                  {pattern.kind === "audio" && modeOf(pattern) === "stretch" && <i className="cs-pl__mark" data-ctl={`playlist.block.${p.block.id}.stretch`} title="Stretch: follows the tempo, keeps the pitch" aria-hidden="true">S</i>}
                  {w >= 44 && <i className="cs-pl__grip" aria-hidden="true" />}
                </div>
              );
            })}
            {overlaps.filter((o) => o.left.block.fadeOut && o.right.block.fadeIn && o.end - o.left.block.fadeOut.beats <= o.start + 1e-6 && o.start + o.right.block.fadeIn.beats >= o.end - 1e-6).map((o) => {
              const w = (o.end - o.start) * view.ppb;
              return <svg key={`${o.left.block.id}/${o.right.block.id}`} className="cs-pl__crossfade" data-ctl={`playlist.crossfade.${o.left.block.id}.${o.right.block.id}`} aria-hidden="true"
                style={{ left: xOfBeat(view, o.start), top: laneIds.indexOf(o.left.lane) * LANE_H + 19, width: w, height: 40 }}>
                <polyline points={crossfadePoints(o, "left", w)} /><polyline points={crossfadePoints(o, "right", w)} />
              </svg>;
            })}
            {(loopDraft ?? range) && (() => {
              const selected = (loopDraft ?? range)!;
              return <div data-ctl="playlist.range" data-range-start={selected.start} data-range-end={selected.end} aria-label="Selected time range" onDoubleClick={(e) => {
                e.stopPropagation();
                const rect = lanesEl.current?.getBoundingClientRect();
                if (!rect) return;
                const lane = lanes[Math.floor((e.clientY - rect.top) / LANE_H)];
                const beat = beatAtX(viewRef.current, e.clientX - rect.left);
                const block = lane?.blocks.findLast((b) => beat >= b.start && beat < blockEnd(b));
                if (lane && block) open(lane.id, block.id);
              }} style={{ position: "absolute", top: 0, bottom: 0, left: xOfBeat(view, selected.start), width: (selected.end - selected.start) * view.ppb, pointerEvents: "none", background: "rgba(242, 179, 61, 0.16)", borderInline: "1px solid var(--cs-amber)", zIndex: 3 }} />;
            })()}
            {box !== undefined && <i className="cs-pl__box" style={{ left: Math.min(box.a.x, box.b.x), top: Math.min(box.a.y, box.b.y), width: Math.abs(box.a.x - box.b.x), height: Math.abs(box.a.y - box.b.y) }} aria-hidden="true" />}
            {playhead !== undefined && <i className="cs-pl__playhead" data-ctl="playlist.playhead" style={{ left: xOfBeat(view, playhead) }} aria-hidden="true" />}
            {lanes.length === 0 && <p className="cs-pl__empty">No lanes yet. Add one with + Lane.</p>}
          </div>
        </div>
      </div>

      {range && <div className="cs-pl__inspector" data-ctl="playlist.range.actions" role="group" aria-label="Time range">
        <span>{positionText(song, range.start)} – {positionText(song, range.end)}</span>
        {DESK_VERBS.filter((verb) => verb.id.startsWith("range.")).map((verb) => <Key key={verb.id} ctl={`playlist.${verb.id}`} label={verb.label} onClick={() => EDITOR_VERBS[verb.id]!({ kind: "range", range })} />)}
      </div>}

      {one !== undefined || selectedBlocks.length > 1 ? (
        <div className="cs-pl__inspector" data-ctl="playlist.inspector">
          <span className="cs-pl__who" data-ctl="playlist.inspector.name">
            {one !== undefined ? `${patternName(song, one.block.pattern)}${separator}${(one.block.length / bpb).toFixed(2)} bars` : `${selectedBlocks.length} blocks`}
          </span>
          {one !== undefined && <Key ctl="playlist.open" label="Open" onClick={() => open(one.lane, one.block.id)} />}
          <Key ctl="playlist.duplicate" label="Duplicate" onClick={() => duplicate(selection)} />
          {one !== undefined && patternChannels(song, patternOf(song, one.block.pattern)!).length > 1 && <Key ctl="playlist.split" label="Split by track" onClick={() => EDITOR_VERBS["clip.split-by-channel"]!({ kind: "clip", lane: one.lane, block: one.block.id })} />}
          {one !== undefined && <Key ctl="playlist.unique" label="Unique" onClick={() => unique(one.lane, one.block.id)} />}
          <Key ctl="playlist.mute" toggle on={selectedBlocks.every((p) => p.block.muted)} label="Mute" onClick={() => toggleMute(selection)} />
          <Key ctl="playlist.delete" label="Delete" variant="danger" onClick={() => remove(selection)} />
        </div>
      ) : null}

      {specialTool && <span role="status" data-ctl="playlist.tool.active">{specialTool === "slice" ? "Slice clips" : "Mute clips"}</span>}
      <div className="cs-pl__strip" data-ctl="playlist.strip" role="group" aria-label="Patterns">
        <div className="cs-pl__stripbar">
          <div className="cs-seg cs-seg--wrap" role="group" aria-label="Kind">
            {KINDS.map((k) => (
              <Key key={k.id} ctl={`playlist.strip.kind.${k.id}`} toggle on={mem.kind === k.id} label={k.label} onClick={() => setPlaylist({ kind: k.id })} />
            ))}
          </div>
          <Key ctl="playlist.strip.new" label="New" ariaLabel="A new one-bar notes pattern" onClick={newPattern} />
        </div>
        <div className="cs-pl__search">
          <input
            type="search"
            className="cs-pl__searchbox"
            data-ctl="playlist.strip.search"
            aria-label="Search patterns by name or kind"
            placeholder="Search patterns"
            value={mem.query}
            onChange={(e) => setPlaylist({ query: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Escape" && mem.query !== "") { e.preventDefault(); setPlaylist({ query: "" }); } }}
          />
          <span className="cs-pl__count" data-ctl="playlist.strip.count" role="status">{patterns.length} of {song.patterns.length} {song.patterns.length === 1 ? "pattern" : "patterns"}</span>
        </div>
        <div className="cs-pl__chips">
          {patterns.length === 0 && <p className="cs-pl__none" data-ctl="playlist.strip.empty">{mem.query.trim() !== "" ? "No pattern matches the search." : `No ${mem.kind === "all" ? "" : `${KIND_LABEL[mem.kind].toLowerCase()} `}patterns yet.`}</p>}
          {patterns.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`cs-pl__chip cs-pl__chip--${kindOf(p)}${paintId === p.id ? " is-on" : ""}`}
              data-ctl={`playlist.strip.pattern.${p.id}`}
              aria-pressed={paintId === p.id}
              draggable={desktop}
              onDragStart={(e) => { e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "pattern", pattern: p.id })); e.dataTransfer.effectAllowed = "copy"; }}
              onClick={() => { if (!desktop) { setPlaylist({ paint: mem.paint === p.id ? undefined : p.id, tool: mem.paint === p.id ? mem.tool : "paint" }); return; } setPlaylist({ paint: p.id, tool: "paint" }); if (desktop) { const lane = song.lanes.find((l) => l.id === selectedLane); setSelection({ ...getSelection(), pattern: p.id, channel: dominantChannel(song, p) ?? lane?.channel ?? undefined }); } }}
            >
              <b>{p.name || p.id}</b>
              <span>{KIND_LABEL[kindOf(p)]}{separator}{(p.lengthBeats / bpb).toFixed(p.lengthBeats % bpb === 0 ? 0 : 2)} {p.lengthBeats / bpb === 1 ? "bar" : "bars"}</span>
            </button>
          ))}
        </div>
      </div>

      <ContextSheet open={menu !== undefined} onClose={() => setMenu(undefined)} ctl="playlist.menu" title={menu === undefined ? "" : menu.ids.length > 1 ? `${menu.ids.length} blocks` : patternName(song, blockOf(menu.id)?.block.pattern ?? "")} subtitle="Block" items={menu === undefined ? [] : menuItems(menu)} />
      <ContextSheet open={laneMenu !== undefined} onClose={() => setLaneMenu(undefined)} ctl="playlist.lane.menu" title={laneMenu === undefined ? "" : laneName(song, laneMenu)} subtitle="Lane" items={laneMenu === undefined ? [] : laneMenuItems(laneMenu)} />
      <TextEntry
        open={renaming !== undefined}
        ctl="playlist.lane.rename"
        title={renaming === undefined ? "Lane" : laneName(song, renaming)}
        value={renaming === undefined ? "" : (lanes.find((l) => l.id === renaming)?.name ?? "")}
        onSet={(name) => {
          const cmd = renaming === undefined ? undefined : renameLaneCommand(song, renaming, name);
          if (cmd !== undefined) edit("Rename lane", [cmd]);
          setRenaming(undefined);
        }}
        onClose={() => setRenaming(undefined)}
      />
      <TextEntry
        open={renamingSec !== undefined}
        ctl="playlist.section.rename.entry"
        title={renamingSec === undefined ? "Section" : (song.sections.find((x) => x.id === renamingSec)?.name ?? "Section")}
        value={renamingSec === undefined ? "" : (song.sections.find((x) => x.id === renamingSec)?.name ?? "")}
        onSet={(name) => {
          const cmd = renamingSec === undefined ? undefined : renameSectionCommand(song, renamingSec, name);
          if (cmd !== undefined) edit("Rename section", [cmd]);
          setRenamingSec(undefined);
        }}
        onClose={() => setRenamingSec(undefined)}
      />
      <ConfirmSheet
        open={deletingLane !== undefined}
        ctl="playlist.lane.delete"
        title={deletingLane === undefined ? "Delete" : `Delete ${laneName(song, deletingLane)}`}
        message={deletingLane === undefined ? "" : `This removes the lane and its ${lanes.find((l) => l.id === deletingLane)?.blocks.length ?? 0} blocks. The patterns stay. Undo brings it back.`}
        action="Delete lane"
        onConfirm={() => {
          const cmd = deletingLane === undefined ? undefined : deleteLaneCommand(song, deletingLane);
          if (cmd !== undefined) edit("Delete lane", [cmd]);
          setDeletingLane(undefined);
        }}
        onClose={() => setDeletingLane(undefined)}
      />
      {shapeFor !== undefined && <ShapeEditor open onClose={() => setShapeFor(undefined)} shapeId={shapeFor} />}
      {stemsFor !== undefined && <StemsSheet asset={stemsFor.asset} two={stemsFor.two} title={stemsFor.title} onDone={finishStems} onClose={() => setStemsFor(undefined)} />}
      {takeFor && <ClipPopover key={`${song.id}/${takeFor.lane}/${takeFor.block}`} song={song} lane={takeFor.lane} block={takeFor.block}
        anchor={Array.from(wrap.current?.querySelectorAll<HTMLElement>(".cs-pl__blk") ?? []).find((el) => el.dataset.ctl === `playlist.block.${takeFor.block}`)}
        edit={edit} onClose={() => setTakeFor(undefined)} onBake={() => { void EDITOR_VERBS["clip.bake-tempo"]!({ kind: "clip", lane: takeFor.lane, block: takeFor.block }); }} />}

    </section>
  );
}
