// The Macros tab's canvas as plain data: controls on a grid of 88 px cells, 4 columns in portrait and 8 in landscape, in pages of 16
// rows. A control is a source you play (bay.ts); where it sits is `x, y, w, h` in the song's `surface`. Pure: placement, overlap, paging, and
// the commands that add, move, resize, rename, colour, delete and set a control. No DOM.
//
// The grid a control was placed on may be wider than the one showing (placed in landscape, shown in portrait): `layoutFor` keeps every
// control that fits where it is and lays the others out in the first free cells, for showing only. Moving one then writes its new cell.
import type { Command, Song, SurfaceControl } from "@creation-studio/synth";
import { TYPE_LABEL, cablesOfControl, defaultControlName } from "./bay.ts";
import { clamp01 } from "./controls/logic.ts";

export const CELL = 88;
export const GAP = 8;
export const PAGE_ROWS = 16;
export const MAX_PAGES = 4; // the schema's `y` runs to 63
export const COLS_PORTRAIT = 4;
export const COLS_LANDSCAPE = 8;

export type ControlType = SurfaceControl["type"];
export const CONTROL_TYPES: readonly ControlType[] = ["slider", "knob", "xy", "pad", "toggle", "shape"];
export type Rect = { x: number; y: number; w: number; h: number };

export const DEFAULT_SIZE: Record<ControlType, { w: number; h: number }> = { slider: { w: 1, h: 2 }, knob: { w: 1, h: 1 }, xy: { w: 2, h: 2 }, pad: { w: 1, h: 1 }, toggle: { w: 1, h: 1 }, shape: { w: 2, h: 1 } };
export const MAX_SIZE = 4;
/** A slider needs two cells (a fader in one cell would be a stub): 1 x 2 or 2 x 1, or more. */
export const minCells = (type: ControlType): number => (type === "slider" ? 2 : 1);

export const rectOf = (c: Pick<SurfaceControl, "x" | "y" | "w" | "h">): Rect => ({ x: c.x, y: c.y, w: c.w, h: c.h });
export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const pageOf = (y: number): number => Math.floor(y / PAGE_ROWS);

/** How many pages the strip shows: the song's `pages`, and at least up to the last control. */
export function pageCount(song: Pick<Song, "surface">): number {
  const used = song.surface.controls.reduce((n, c) => Math.max(n, pageOf(c.y + c.h - 1) + 1), 1);
  return Math.min(MAX_PAGES, Math.max(song.surface.pages, used));
}

/** The name a person sees: what it was given, else "Slider 2". */
export const nameOf = (controls: readonly SurfaceControl[], c: SurfaceControl): string => (c.name.trim() === "" ? defaultControlName(c, controls) : c.name);

/** Why a control could not sit at `rect` on a grid of `cols` columns, in words; undefined when it can. `ignore` is the control being moved. */
export function placeProblem(controls: readonly SurfaceControl[], rect: Rect, cols: number, type: ControlType, ignore?: string, names?: (c: SurfaceControl) => string): string | undefined {
  if (rect.w < 1 || rect.h < 1 || rect.w > MAX_SIZE || rect.h > MAX_SIZE) return `A control is 1 to ${MAX_SIZE} cells wide and high.`;
  if (rect.w * rect.h < minCells(type)) return `A ${TYPE_LABEL[type].toLowerCase()} needs at least ${minCells(type)} cells.`;
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > cols) return `That does not fit in ${cols} columns.`;
  if (rect.y + rect.h > MAX_PAGES * PAGE_ROWS) return "That is below the last page.";
  if (pageOf(rect.y) !== pageOf(rect.y + rect.h - 1)) return "A control cannot sit across two pages.";
  const other = controls.find((c) => c.id !== ignore && overlaps(rectOf(c), rect));
  return other === undefined ? undefined : `That would sit on top of ${names === undefined ? nameOf(controls, other) : names(other)}.`;
}

/** The first free cells of `size` on a grid of `cols` columns, looking at `fromPage` first, then the next pages; undefined when every page is full. */
export function firstFree(controls: readonly Rect[], size: { w: number; h: number }, cols: number, fromPage = 0): Rect | undefined {
  for (let page = fromPage; page < MAX_PAGES; page++) {
    for (let y = page * PAGE_ROWS; y + size.h <= (page + 1) * PAGE_ROWS; y++) {
      for (let x = 0; x + size.w <= cols; x++) {
        const r = { x, y, ...size };
        if (!controls.some((c) => overlaps(c, r))) return r;
      }
    }
  }
  return undefined;
}

/** Where each control is shown on a grid of `cols` columns: where it is when it fits, else in the first free cells of its page (or the next). */
export function layoutFor(controls: readonly SurfaceControl[], cols: number): Map<string, Rect> {
  const out = new Map<string, Rect>();
  const placed: Rect[] = [];
  const order = [...controls].sort((a, b) => a.y - b.y || a.x - b.x);
  const fits = (r: Rect) => r.x + r.w <= cols && !placed.some((p) => overlaps(p, r));
  for (const c of order) {
    let r = rectOf(c);
    if (!fits(r)) r = firstFree(placed, { w: Math.min(c.w, cols), h: c.h }, cols, pageOf(c.y)) ?? r;
    placed.push(r);
    out.set(c.id, r);
  }
  return out;
}

// ---------- commands ----------

const freeId = (song: Song, prefix: string) => {
  let n = song.surface.controls.length + 1;
  while (song.surface.controls.some((c) => c.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/** The commands that add a control of `type` in the first free cell (from `fromPage` on); `problem` when every page is full. One envelope. */
export function addControl(song: Song, type: ControlType, cols: number, fromPage = 0): { commands: Command[]; id: string; problem?: undefined } | { commands?: undefined; id?: undefined; problem: string } {
  const shown = [...layoutFor(song.surface.controls, cols).values()];
  const r = firstFree(shown, DEFAULT_SIZE[type], cols, fromPage);
  if (r === undefined) return { problem: "The surface is full. Delete a control or make one smaller." };
  const item: SurfaceControl = { id: freeId(song, "ctl"), type, name: "", ...r, value: 0, latch: false };
  const page = pageOf(r.y);
  const commands: Command[] = [];
  if (page + 1 > song.surface.pages) commands.push({ op: "set", field: "surface", value: { ...song.surface, pages: page + 1 } });
  commands.push({ op: "add", coll: "surface/controls", item });
  return { commands, id: item.id };
}

/** One more (empty) page on the strip. */
export const addPageCommand = (song: Song): Command | undefined => (pageCount(song) >= MAX_PAGES ? undefined : { op: "set", field: "surface", value: { ...song.surface, pages: pageCount(song) + 1 } });

const update = (id: string, patch: Record<string, unknown>): Command => ({ op: "update", coll: "surface/controls", id, patch });

/** Move or resize a control: ONE command, or the sentence for why not. `cols` is the grid showing; the others are judged where they are SHOWN. */
export function placeControl(song: Song, id: string, rect: Rect, cols: number): { command: Command; problem?: undefined } | { command?: undefined; problem: string } {
  const c = song.surface.controls.find((x) => x.id === id);
  if (c === undefined) return { problem: "That control is not on the surface." };
  const shown = layoutFor(song.surface.controls, cols);
  const others = song.surface.controls.filter((x) => x.id !== id).map((x): SurfaceControl => ({ ...x, ...shown.get(x.id)! }));
  const problem = placeProblem(others, rect, cols, c.type, undefined, (o) => nameOf(song.surface.controls, o));
  return problem === undefined ? { command: update(id, { x: rect.x, y: rect.y, w: rect.w, h: rect.h }) } : { problem };
}

export const renameControlCommand = (id: string, name: string): Command => update(id, { name: name.trim().slice(0, 40) });
export const colourControlCommand = (id: string, colour: string | undefined): Command => update(id, { colour });
export const latchCommand = (id: string, latch: boolean): Command => update(id, { latch });

/** What a released control commits: its value (and an XY pad's second value). A pad or toggle commits on each change. */
export function controlValueCommand(id: string, value: number, value2?: number): Command {
  return update(id, { value: clamp01(value), ...(value2 === undefined ? {} : { value2: clamp01(value2) }) });
}

/** Delete a control: its cables (as a source or a target) go first, then the control, as ONE envelope. */
export function deleteControlCommands(song: Song, id: string): Command[] {
  return [...cablesOfControl(song, id).map((c): Command => ({ op: "remove", coll: "connections", id: c.id })), { op: "remove", coll: "surface/controls", id }];
}

// ---------- stepping ----------

export type Dir = "up" | "down" | "left" | "right";

/**
 * One step of the arrow keys (the tap alternative to dragging): a cell left or right; up or down one row, and past the edge of a page onto the
 * next (down from the last row of a page lands on the first row of the next; up from the first row lands at the foot of the previous).
 */
export function stepRect(r: Rect, dir: Dir): Rect {
  if (dir === "left") return { ...r, x: r.x - 1 };
  if (dir === "right") return { ...r, x: r.x + 1 };
  if (dir === "down") {
    const y = r.y + 1;
    return pageOf(y + r.h - 1) === pageOf(r.y) ? { ...r, y } : { ...r, y: (pageOf(r.y) + 1) * PAGE_ROWS };
  }
  const y = r.y - 1;
  if (y < 0) return r;
  return pageOf(y) === pageOf(r.y) ? { ...r, y } : { ...r, y: pageOf(r.y) * PAGE_ROWS - r.h };
}

// ---------- drag snapping ----------

/** How many cells a drag of (dx, dy) pixels moves a control, with the grid's pitch (a cell and a gap). */
export function snapDelta(dx: number, dy: number, pitchX: number, pitchY: number): { dx: number; dy: number } {
  return { dx: Math.round(dx / Math.max(1, pitchX)), dy: Math.round(dy / Math.max(1, pitchY)) };
}

/** The cell pitch of a grid `width` px wide with `cols` columns that shrink (never above CELL) to fit. */
export function pitchOf(width: number, cols: number): number {
  const cell = Math.min(CELL, (width - GAP * (cols - 1)) / cols);
  return cell + GAP;
}
