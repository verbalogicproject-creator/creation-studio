// The Macros tab: the patch bay's playable surface. A free canvas of controls (slider, knob, XY pad, pad, toggle) on a grid of 88 px cells,
// 4 columns in portrait and 8 in landscape, in pages of 16 rows with a page strip. Every control is a source of cables (bay.ts); where it sits and
// what it holds are in the song's `surface` (surface.ts). The song owns the table: this tab and the knobs' rings are views of it.
//
//   Add         opens a sheet (Slider, Knob, XY pad, Pad, Toggle); the control goes in the first free cell
//   long press  a control's menu: Rename, Colour, Move, Resize, Latch (a pad), Connections…, Delete. Edit mode is the tap alternative:
//               every control then answers a tap with its menu instead of being played
//   Move        drag with cell snapping, or the arrow keys (the bar's four keys are the tap alternative)
//   Resize      width and height steppers
import type { ConnectionSource, Song, SurfaceControl } from "@creation-studio/synth";
import { useEffect, useMemo, useRef, useState, type ComponentType, type SelectHTMLAttributes } from "react";
import { setTouched } from "../audio.ts";
import { ConfirmSheet } from "../controls/ConfirmSheet.tsx";
import { ContextSheet } from "../controls/ContextSheet.tsx";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { TextEntry } from "../controls/TextEntry.tsx";
import { driveLive } from "../live.ts";
import { synthStore, useSynth } from "../store.ts";
import { addShapeTile } from "../shapes.ts";
import {
  COLS_LANDSCAPE, COLS_PORTRAIT, CONTROL_TYPES, GAP, CELL, MAX_PAGES, PAGE_ROWS, addControl, addPageCommand, controlValueCommand, deleteControlCommands, layoutFor, nameOf, pageCount, pageOf, pitchOf, placeControl, renameControlCommand, snapDelta, stepRect,
  type ControlType, type Dir, type Rect,
} from "../surface.ts";
import { TYPE_LABEL, connectionsFrom } from "../bay.ts";
import { surfaceMenu } from "../surfacemenu.ts";
import { fromPercent } from "../xy.ts";
import { CableSheet } from "./CableSheet.tsx";
import { ShapeEditor } from "./ShapeEditor.tsx";
import { MarkedSheet, useMarkedEntries } from "./MarkedSheet.tsx";
import { placeShapeCommands, positionText } from "../playlist.ts";
import { useWire } from "../wire.ts";
import { useModRec } from "../modrec.ts";
import { ModulatorStrip } from "./ModulatorPanel.tsx";
import { MOD_KINDS, addModulatorCommands, type ModKind } from "../mods.ts";
import { SurfaceControlView, capOfColour } from "./SurfaceControls.tsx";

const HELP: Record<ControlType, string> = {
  slider: "A fader you move with a finger.",
  shape: "A movement you paint: curves in layers, looping or once.",
  knob: "A small knob.",
  xy: "Two values at once: left to right and bottom to top.",
  pad: "Plays while you hold it. Latch makes it stay on until tapped again.",
  toggle: "On or off.",
};
type SelectControl = "select" | ComponentType<SelectHTMLAttributes<HTMLSelectElement>>;

function currentCols(): number {
  return typeof matchMedia === "function" && matchMedia("(orientation: landscape)").matches ? COLS_LANDSCAPE : COLS_PORTRAIT;
}

/** 4 columns in portrait, 8 in landscape; `given` pins it (tests). */
function useCols(given?: number): number {
  const [cols, setCols] = useState(() => given ?? currentCols());
  useEffect(() => {
    if (given !== undefined || typeof matchMedia !== "function") return;
    const mq = matchMedia("(orientation: landscape)");
    const on = () => setCols(mq.matches ? COLS_LANDSCAPE : COLS_PORTRAIT);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [given]);
  return given ?? cols;
}

const DIR_LABEL: Record<Dir, string> = { up: "Up", down: "Down", left: "Left", right: "Right" };
const ARROW: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

export function MacrosView({ cols: pinned, given, Select = "select", onOpenShape, onOpenCableTarget }: { cols?: number; /** Show this song instead of the live one (tests). */ given?: Song; Select?: SelectControl; onOpenShape?: (shapeId: string) => void; onOpenCableTarget?: (target: import("@creation-studio/synth").ConnectionTarget) => void }) {
  const liveSong = useSynth((s) => s.song);
  const song = given ?? liveSong;
  const cols = useCols(pinned);
  const controls = song.surface.controls;
  const layout = useMemo(() => layoutFor(controls, cols), [controls, cols]);
  const pages = pageCount(song);
  const [page, setPage] = useState(0);
  const shownPage = Math.min(page, pages - 1);
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  const [menuFor, setMenuFor] = useState<string | undefined>(undefined);
  const [moving, setMoving] = useState<string | undefined>(undefined);
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [resizing, setResizing] = useState<string | undefined>(undefined);
  const [cabling, setCabling] = useState<string | undefined>(undefined);
  const [deleting, setDeleting] = useState<string | undefined>(undefined);
  const [values, setValues] = useState<string | undefined>(undefined);
  const [editingShape, setEditingShape] = useState<string | undefined>(undefined);
  const [addingMod, setAddingMod] = useState<ModKind | undefined>(undefined);
  // Wiring mode (wire.ts): the marked list, and tap-tap connect (a tile tapped while wiring is on becomes the source).
  const [markedOpen, setMarkedOpen] = useState(false);
  // "Place on the playlist": a shape tile becomes a modulation block; a song-clock shape changes its clock, so that asks first.
  const [placing, setPlacing] = useState<string | undefined>(undefined);
  const [placed, setPlaced] = useState<string | undefined>(undefined);
  const armedControls = useModRec((s) => s.armed);
  const wiring = useWire((s) => s.on);
  const wireSource = useWire((s) => s.source);
  const markedCount = useMarkedEntries().length;
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | undefined>(undefined);
  const gridRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);

  const run = (label: string, commands: Parameters<ReturnType<typeof synthStore.getState>["edit"]>[1]) => {
    setProblem(undefined);
    return synthStore.getState().edit(label, commands);
  };
  const control = (id: string | undefined): SurfaceControl | undefined => (id === undefined ? undefined : controls.find((c) => c.id === id));
  const nameFor = (c: SurfaceControl) => nameOf(controls, c);
  const openShape = (shapeId: string | undefined) => {
    if (shapeId === undefined) return;
    if (onOpenShape === undefined) setEditingShape(shapeId);
    else onOpenShape(shapeId);
  };
  const onPage = controls.filter((c) => pageOf(layout.get(c.id)!.y) === shownPage);
  const rows = moving !== undefined ? PAGE_ROWS : Math.max(2, ...onPage.map((c) => layout.get(c.id)!.y + layout.get(c.id)!.h - shownPage * PAGE_ROWS));

  const moveTo = (id: string, rect: Rect) => {
    const r = placeControl(synthStore.getState().song, id, rect, cols);
    if (r.command === undefined) return setProblem(r.problem);
    const c = control(id);
    run(`Move ${c === undefined ? "control" : nameFor(c)}`, [r.command]);
    setPage(pageOf(rect.y));
  };
  const step = (id: string, dir: Dir) => {
    const at = layout.get(id);
    if (at !== undefined) moveTo(id, stepRect(at, dir));
  };
  const ask = (id: string) => ({
    rename: () => setRenaming(id),
    move: () => {
      setMenuFor(undefined);
      setEdit(false);
      setMoving(id);
    },
    resize: () => setResizing(id),
    cables: () => setCabling(id),
    remove: () => setDeleting(id),
    edit: () => openShape(control(id)?.shape),
    place: () => {
      setMenuFor(undefined);
      const shapeId = control(id)?.shape;
      const r = shapeId === undefined ? undefined : placeShapeCommands(synthStore.getState().song, shapeId);
      if (shapeId === undefined || r === undefined) return setProblem("That tile has no shape to place.");
      if (r.changesClock) setPlacing(shapeId);
      else doPlace(shapeId);
    },
  });
  const doPlace = (shapeId: string) => {
    const r = placeShapeCommands(synthStore.getState().song, shapeId);
    if (r === undefined) return;
    if (run("Place on the playlist", r.commands)) {
      const block = synthStore.getState().song.lanes.find((l) => l.id === r.lane)?.blocks.find((b) => b.id === r.block);
      setPlaced(`Placed on the Modulation lane of the Playlist at ${positionText(synthStore.getState().song, block?.start ?? 0).toLowerCase()}. It plays once the engine reads modulation blocks.`);
    }
  };
  const menuItems = (id: string) => () => surfaceMenu({ controlId: id, ask: ask(id) });

  const add = (type: ControlType) => {
    if (type === "shape") {
      const made = addShapeTile(synthStore.getState().song, cols, shownPage);
      if (made.commands === undefined) return setProblem(made.problem);
      run("Add shape", made.commands);
      const tile = synthStore.getState().song.surface.controls.find((c) => c.id === made.control);
      if (tile !== undefined) setPage(pageOf(tile.y));
      setAdding(false);
      return;
    }
    const r = addControl(synthStore.getState().song, type, cols, shownPage);
    if (r.commands === undefined) return setProblem(r.problem);
    run(`Add ${TYPE_LABEL[type].toLowerCase()}`, r.commands);
    const made = synthStore.getState().song.surface.controls.find((c) => c.id === r.id);
    if (made !== undefined) setPage(pageOf(made.y));
    setAdding(false);
  };

  const cabled = control(cabling);
  const cableSources: ConnectionSource[] = cabled === undefined ? [] : cabled.type === "xy" ? [{ kind: "control", ref: cabled.id }, { kind: "control", ref: cabled.id, axis: "y" }] : [{ kind: "control", ref: cabled.id }];
  const menuControl = control(menuFor);
  const moved = control(moving);
  const resized = control(resizing);
  const deleted = control(deleting);

  return (
    <section className="cs-mt" data-ctl="macros.tab" aria-label="Macros">
      <div className="cs-mt__bar">
        <Key ctl="macros.add" label="Add" ariaLabel="Add a control" onClick={() => setAdding(true)} />
        <Key ctl="macros.edit" toggle on={edit} label="Edit" ariaLabel={edit ? "Edit mode is on. Tap a control for its menu. Tap to leave." : "Edit mode: tap a control for its menu instead of playing it."} onClick={() => { setEdit(!edit); setMoving(undefined); }} />
        {(markedCount > 0 || wiring) && <Key ctl="macros.marked" label={`Marked · ${markedCount}`} ariaLabel={`${markedCount} marked parameters. Open the list.`} onClick={() => setMarkedOpen(true)} />}
        <div className="cs-mt__pages" role="group" aria-label="Pages">
          {Array.from({ length: pages }, (_, i) => (
            <Key key={i} ctl={`macros.page.${i + 1}`} toggle on={i === shownPage} label={`${i + 1}`} ariaLabel={`Page ${i + 1} of ${pages}`} onClick={() => setPage(i)} />
          ))}
          {pages < MAX_PAGES && <Key ctl="macros.page.add" square variant="ghost" label="+" ariaLabel="Add a page" onClick={() => { const c = addPageCommand(synthStore.getState().song); if (c !== undefined) { run("Add page", [c]); setPage(pages); } }} />}
        </div>
      </div>
      {problem !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="macros.problem">
          {problem}
        </div>
      )}
      {moved !== undefined && (
        <div className="cs-mt__move" data-ctl="macros.move" role="group" aria-label={`Moving ${nameFor(moved)}`}>
          <p className="cs-mt__hint">Moving {nameFor(moved)}. Drag it, or use the arrow keys.</p>
          <div className="cs-mt__arrows">
            {(["left", "up", "down", "right"] as const).map((d) => (
              <Key key={d} ctl={`macros.move.${d}`} square label={{ left: "←", up: "↑", down: "↓", right: "→" }[d]} ariaLabel={`Move ${DIR_LABEL[d].toLowerCase()}`} onClick={() => step(moved.id, d)} />
            ))}
          </div>
          <Key ctl="macros.move.done" label="Done" onClick={() => setMoving(undefined)} />
        </div>
      )}
      <ModulatorStrip given={given} Select={Select} onOpenCableTarget={onOpenCableTarget} />
      {controls.length === 0 && (
        <p className="cs-panel__msg" data-ctl="macros.empty">
          No controls yet. Add a slider, a knob, an XY pad, a pad or a toggle, then connect it to anything in the song.
        </p>
      )}
      <div ref={gridRef} className="cs-mt__grid" data-ctl="macros.grid" data-page={shownPage + 1} data-cols={cols} style={{ ["--cols" as string]: cols, gridTemplateRows: `repeat(${rows}, ${CELL}px)` }}>
        {moving !== undefined &&
          Array.from({ length: rows * cols }, (_, i) => <i key={i} className="cs-mt__cell" style={{ gridColumn: (i % cols) + 1, gridRow: Math.floor(i / cols) + 1 }} aria-hidden="true" />)}
        {onPage.map((c) => {
          const r = layout.get(c.id)!;
          const name = nameFor(c);
          const pitchX = gridRef.current === null ? CELL + GAP : pitchOf(gridRef.current.clientWidth, cols);
          const dragging = drag?.id === c.id ? drag : undefined;
          const isMoving = moving === c.id;
          return (
            <div
              key={c.id}
              className={`cs-sfc cs-sfc--${c.type}${isMoving ? " is-moving" : ""}${armedControls.includes(`control:${c.id}`) ? " is-rec" : ""}${wiring && wireSource?.kind === "control" && wireSource.ref === c.id ? " cs-mt__source" : ""}`}
              data-ctl={`surface.${c.id}`}
              data-cell={`${r.x},${r.y},${r.w},${r.h}`}
              style={{
                gridColumn: `${r.x + 1} / span ${r.w}`,
                gridRow: `${r.y - shownPage * PAGE_ROWS + 1} / span ${r.h}`,
                ["--sfc" as string]: c.colour === undefined ? undefined : `var(--cs-cap-${capOfColour(c.colour)})`,
                transform: dragging === undefined ? undefined : `translate(${dragging.dx * pitchX}px, ${dragging.dy * (CELL + GAP)}px)`,
                zIndex: isMoving ? 3 : undefined,
              }}
            >
              <SurfaceControlView control={c} name={name} menu={menuItems(c.id)} openMenu={() => setMenuFor(c.id)} openValues={() => setValues(c.id)} openShape={openShape} shape={c.shape === undefined ? undefined : song.shapes.find((x) => x.id === c.shape)} />
              {wiring && !edit && !isMoving && (
                <button
                  type="button"
                  className="cs-sfc__overlay"
                  data-ctl={`surface.${c.id}.source`}
                  aria-label={`${name}: use as the source for tap-tap connect`}
                  onClick={() => {
                    const cur = useWire.getState().source;
                    const isThis = cur?.kind === "control" && cur.ref === c.id;
                    // An XY pad is two sources: the first tap chooses X, the next one Y, the next X again.
                    const axis = c.type === "xy" && isThis && cur.axis !== "y" ? "y" : undefined;
                    useWire.setState({ source: { kind: "control", ref: c.id, ...(axis === undefined ? {} : { axis }) } });
                  }}
                />
              )}
              {edit && !isMoving && <button type="button" className="cs-sfc__overlay" data-ctl={`surface.${c.id}.edit`} aria-label={`${name}: open its menu`} onClick={() => setMenuFor(c.id)} />}
              {isMoving && (
                <button
                  type="button"
                  className="cs-sfc__overlay"
                  data-ctl={`surface.${c.id}.drag`}
                  aria-label={`Move ${name}. Drag, or use the arrow keys.`}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    start.current = { x: e.clientX, y: e.clientY };
                    setDrag({ id: c.id, dx: 0, dy: 0 });
                  }}
                  onPointerMove={(e) => {
                    if (start.current !== undefined) setDrag({ id: c.id, ...snapDelta(e.clientX - start.current.x, e.clientY - start.current.y, pitchX, CELL + GAP) });
                  }}
                  onPointerUp={() => {
                    const d = drag;
                    start.current = undefined;
                    setDrag(undefined);
                    if (d !== undefined && (d.dx !== 0 || d.dy !== 0)) moveTo(c.id, { ...r, x: r.x + d.dx, y: r.y + d.dy });
                  }}
                  onPointerCancel={() => {
                    start.current = undefined;
                    setDrag(undefined);
                  }}
                  onKeyDown={(e) => {
                    const dir = ARROW[e.key];
                    if (dir === undefined) return;
                    e.preventDefault();
                    step(c.id, dir);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      <p className="cs-mt__hint">{controls.length > 0 ? "Long press a control for its menu, or turn on Edit and tap it." : ""}</p>

      <Sheet open={adding} onClose={() => { setAdding(false); setAddingMod(undefined); }} label="Add a control" ctl="macros.add.sheet" title={<Tape size="m">{addingMod === undefined ? "Add a control" : `Add ${MOD_KINDS.find((k) => k.id === addingMod)!.label}`}</Tape>}>
        {addingMod !== undefined ? (
          <ul className="cs-ctx" aria-label="Tracks" data-ctl="macros.add.mod.tracks">
            <li>
              <Key ctl="macros.add.mod.back" variant="ghost" label="Back" onClick={() => setAddingMod(undefined)} />
            </li>
            <li className="cs-conn__note">Which track does it live on? The modulator becomes part of that track&apos;s instrument.</li>
            {song.channels.filter((c) => c.instrument !== undefined).map((c) => (
              <li key={c.id}>
                <Key
                  ctl={`macros.add.mod.${addingMod}.${c.id}`}
                  className="cs-ctx__key"
                  label={c.name}
                  onClick={() => {
                    const cmds = addModulatorCommands(synthStore.getState().song, c.id, addingMod);
                    if (cmds !== undefined) run(`Add ${MOD_KINDS.find((k) => k.id === addingMod)!.label} to ${c.name}`, cmds);
                    setAddingMod(undefined);
                    setAdding(false);
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
        <ul className="cs-ctx" aria-label="Controls">
          {CONTROL_TYPES.map((t) => (
            <li key={t}>
              <Key
                ctl={`macros.add.${t}`}
                className="cs-ctx__key"
                onClick={() => add(t)}
                label={
                  <span className="cs-ctx__text">
                    <span className="cs-ctx__label">{TYPE_LABEL[t]}</span>
                    <span className="cs-ctx__hint">{HELP[t]}</span>
                  </span>
                }
              />
            </li>
          ))}
          {MOD_KINDS.map((k) => (
            <li key={k.id}>
              <Key ctl={`macros.add.mod.${k.id}`} className="cs-ctx__key" onClick={() => setAddingMod(k.id)} label={<span className="cs-ctx__text"><span className="cs-ctx__label">{k.label}</span><span className="cs-ctx__hint">{k.blurb}</span></span>} />
            </li>
          ))}
        </ul>
        )}
      </Sheet>
      <ContextSheet open={menuControl !== undefined} onClose={() => setMenuFor(undefined)} ctl="surface.menu" title={menuControl === undefined ? "" : nameFor(menuControl)} subtitle={menuControl === undefined ? undefined : TYPE_LABEL[menuControl.type]} items={menuControl === undefined ? [] : surfaceMenu({ controlId: menuControl.id, ask: ask(menuControl.id) })} />
      <TextEntry
        open={renaming !== undefined}
        ctl="macros.rename"
        title={control(renaming) === undefined ? "Control" : nameFor(control(renaming)!)}
        value={control(renaming) === undefined ? "" : nameFor(control(renaming)!)}
        onSet={(name) => {
          if (renaming !== undefined) run("Rename control", [renameControlCommand(renaming, name)]);
          setRenaming(undefined);
        }}
        onClose={() => setRenaming(undefined)}
      />
      <ConfirmSheet
        open={deleted !== undefined}
        ctl="macros.delete"
        title={deleted === undefined ? "Delete" : `Delete ${nameFor(deleted)}`}
        message={deleted === undefined ? "" : `This removes ${nameFor(deleted)}${connectionsCount(song, deleted.id) > 0 ? ` and its ${connectionsCount(song, deleted.id)} ${connectionsCount(song, deleted.id) === 1 ? "cable" : "cables"}` : ""}. Undo brings ${connectionsCount(song, deleted.id) > 0 ? "them" : "it"} back.`}
        action={deleted === undefined ? "Delete" : `Delete ${nameFor(deleted)}`}
        onConfirm={() => {
          if (deleted !== undefined) run(`Delete ${nameFor(deleted)}`, deleteControlCommands(song, deleted.id));
          setDeleting(undefined);
          setMenuFor(undefined);
        }}
        onClose={() => setDeleting(undefined)}
      />
      {resized !== undefined && <ResizeSheet control={resized} layout={layout.get(resized.id)!} cols={cols} name={nameFor(resized)} onClose={() => setResizing(undefined)} />}
      {control(values) !== undefined && <XYValuesSheet control={control(values)!} name={nameFor(control(values)!)} onClose={() => setValues(undefined)} />}
      {editingShape !== undefined && <ShapeEditor open onClose={() => setEditingShape(undefined)} shapeId={editingShape} Select={Select} onOpenCableTarget={onOpenCableTarget} />}
      <MarkedSheet open={markedOpen} onClose={() => setMarkedOpen(false)} cols={cols} page={shownPage} />
      <ConfirmSheet
        open={placing !== undefined}
        ctl="macros.place"
        title="Place on the playlist"
        message="This shape moves with the song (it loops from the start). Placed on the playlist it acts only inside its blocks, so its clock changes to blocks. Undo brings the old clock back."
        action="Place it"
        onConfirm={() => {
          if (placing !== undefined) doPlace(placing);
          setPlacing(undefined);
        }}
        onClose={() => setPlacing(undefined)}
      />
      {placed !== undefined && (
        <div className="cs-banner" role="status" data-ctl="macros.placed">
          {placed}
          <div className="cs-banner__actions">
            <Key ctl="macros.placed.close" variant="ghost" label="Close" onClick={() => setPlaced(undefined)} />
          </div>
        </div>
      )}
      <CableSheet open={cabled !== undefined} onClose={() => setCabling(undefined)} sources={cableSources} Select={Select} onOpenTarget={onOpenCableTarget} />
    </section>
  );
}

const connectionsCount = (song: Parameters<typeof connectionsFrom>[0], id: string) => song.connections.filter((c) => (c.source.kind === "control" && c.source.ref === id) || (c.target.kind === "control" && c.target.ref === id)).length;

/** Width and height steppers (the tap way to resize); a size that does not fit says why. */
function ResizeSheet({ control: c, layout, cols, name, onClose }: { control: SurfaceControl; layout: Rect; cols: number; name: string; onClose: () => void }) {
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const size = (dw: number, dh: number) => {
    const r = placeControl(synthStore.getState().song, c.id, { ...layout, w: layout.w + dw, h: layout.h + dh }, cols);
    if (r.command === undefined) return setProblem(r.problem);
    setProblem(undefined);
    synthStore.getState().edit(`Resize ${name}`, [r.command]);
  };
  return (
    <Sheet open onClose={onClose} label={`Resize ${name}`} ctl="macros.resize" title={<><Tape size="m">{name}</Tape><span className="cs-entry__sub">Size in cells</span></>}>
      <div className="cs-conn">
        {problem !== undefined && (
          <div className="cs-banner cs-banner--error" role="alert" data-ctl="macros.resize.problem">
            {problem}
          </div>
        )}
        {([["w", "Width", layout.w], ["h", "Height", layout.h]] as const).map(([k, label, value]) => (
          <div key={k} className="cs-size">
            <span className="cs-knob__name">{label}</span>
            <Key ctl={`macros.resize.${k}.minus`} square label="−" ariaLabel={`${label} one less`} onClick={() => size(k === "w" ? -1 : 0, k === "h" ? -1 : 0)} />
            <span className="cs-size__val" data-ctl={`macros.resize.${k}.value`} aria-live="polite">
              {value}
            </span>
            <Key ctl={`macros.resize.${k}.plus`} square label="+" ariaLabel={`${label} one more`} onClick={() => size(k === "w" ? 1 : 0, k === "h" ? 1 : 0)} />
          </div>
        ))}
        <Key ctl="macros.resize.done" label="Done" onClick={onClose} />
      </div>
    </Sheet>
  );
}

/** The two number fields of an XY pad (the tap alternative to dragging the puck): percent, 0 to 100. */
function XYValuesSheet({ control: c, name, onClose }: { control: SurfaceControl; name: string; onClose: () => void }) {
  const [x, setX] = useState(`${Math.round(c.value * 100)}`);
  const [y, setY] = useState(`${Math.round((c.value2 ?? 0) * 100)}`);
  const vx = fromPercent(x), vy = fromPercent(y);
  const ok = vx !== undefined && vy !== undefined;
  const set = () => {
    if (vx === undefined || vy === undefined) return;
    driveLive(synthStore.getState().song, [{ source: { kind: "control", ref: c.id }, value: vx }, { source: { kind: "control", ref: c.id, axis: "y" }, value: vy }]);
    setTouched(false);
    synthStore.getState().edit(`${name} value`, [controlValueCommand(c.id, vx, vy)]);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} label={`${name}: type the two values`} ctl="macros.xyvals" title={<><Tape size="m">{name}</Tape><span className="cs-entry__sub">X and Y in percent</span></>}>
      <form className="cs-xyvals" onSubmit={(e) => { e.preventDefault(); set(); }}>
        <label>
          <span className="cs-knob__name">X (left to right), 0 to 100</span>
          <input data-ctl="macros.xyvals.x" inputMode="decimal" value={x} onChange={(e) => setX(e.target.value)} aria-invalid={vx === undefined} />
        </label>
        <label>
          <span className="cs-knob__name">Y (bottom to top), 0 to 100</span>
          <input data-ctl="macros.xyvals.y" inputMode="decimal" value={y} onChange={(e) => setY(e.target.value)} aria-invalid={vy === undefined} />
        </label>
        <div className="cs-entry__actions">
          <Key ctl="macros.xyvals.cancel" variant="ghost" label="Cancel" onClick={onClose} />
          <Key ctl="macros.xyvals.set" label="Set" disabled={!ok} onClick={set} />
        </div>
      </form>
    </Sheet>
  );
}
