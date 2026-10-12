// The menu of a control on the Macros tab (a long press, a right click, the context-menu key, or a tap in Edit mode): Rename, Colour, Move,
// Resize, Latch (a pad), Connections…, Delete. Plain items whose `onSelect` issues ONE command through the store it is given, or asks the
// tab to open a sheet (rename, resize, cables, confirm delete), so tests run them against a fresh store.
import type { CtxItem } from "./controls/ContextSheet.tsx";
import { colourControlCommand, latchCommand, nameOf } from "./surface.ts";
import { isModArmed, modTarget, toggleModRec } from "./modrec.ts";
import { synthStore, type SynthStore } from "./store.ts";
import { PALETTE } from "./tracks.ts";

export type SurfaceMenuAsk = {
  rename: () => void;
  move: () => void;
  resize: () => void;
  cables: () => void;
  remove: () => void;
  /** A shape tile: open its editor. */
  edit?: () => void;
  /** A shape tile: put its shape on the playlist as a modulation block. */
  place?: () => void;
};

export function surfaceMenu(o: { controlId: string; ask: SurfaceMenuAsk; store?: SynthStore }): CtxItem[] {
  const store = o.store ?? synthStore;
  const song = store.getState().song;
  const c = song.surface.controls.find((x) => x.id === o.controlId);
  if (c === undefined) return [];
  const name = nameOf(song.surface.controls, c);
  const cables = song.connections.filter((x) => (x.source.kind === "control" && x.source.ref === c.id) || (x.target.kind === "control" && x.target.ref === c.id)).length;
  const items: CtxItem[] = [
    ...(c.type === "shape" && o.ask.edit !== undefined ? [{ id: "edit", label: "Edit shape", hint: "Paint its layers, set its length and clock", onSelect: o.ask.edit } as CtxItem] : []),
    ...(c.type === "shape" && o.ask.place !== undefined ? [{ id: "place", label: "Place on the playlist", hint: "A modulation block on the Modulation lane", onSelect: o.ask.place } as CtxItem] : []),
    { id: "rename", label: "Rename", hint: name, onSelect: o.ask.rename },
    {
      id: "colour",
      label: "Colour",
      hint: c.colour === undefined ? "None" : (PALETTE.find((p) => p.id === c.colour)?.label ?? c.colour),
      children: PALETTE.map((p): CtxItem => ({
        id: `colour-${p.id}`,
        label: p.label,
        pressed: c.colour === p.id,
        onSelect: () => store.getState().edit(`${name} colour ${p.label}`, [colourControlCommand(c.id, p.id)]),
      })),
    },
    { id: "move", label: "Move", hint: "Drag it, or use the arrow keys", onSelect: o.ask.move },
    { id: "resize", label: "Resize", hint: `${c.w} wide, ${c.h} high`, onSelect: o.ask.resize },
  ];
  if (c.type === "pad") items.push({ id: "latch", label: "Latch", hint: c.latch ? "Stays on until tapped again" : "Springs back when you let go", pressed: c.latch, onSelect: () => store.getState().edit(`${name} latch`, [latchCommand(c.id, !c.latch)]) });
  if (modTarget(song, { kind: "control", ref: c.id }) !== undefined) {
    const armed = isModArmed({ kind: "control", ref: c.id });
    items.push({ id: "record", label: armed ? "Stop recording moves" : "Record moves", hint: "While playing; one envelope on stop", pressed: armed, onSelect: () => void toggleModRec({ kind: "control", ref: c.id }) });
  }
  if (c.type !== "shape") items.push({ id: "connections", label: "Connections…", hint: `${cables} ${cables === 1 ? "cable" : "cables"}`, onSelect: o.ask.cables });
  items.push({ id: "delete", label: "Delete", hint: cables > 0 ? `Also removes its ${cables} ${cables === 1 ? "cable" : "cables"}` : undefined, danger: true, onSelect: o.ask.remove });
  return items;
}

