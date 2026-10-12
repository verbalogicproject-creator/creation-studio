// The Macros tab: the canvas model (placement, overlap, paging, reflow, stepping, snapping), the XY pad and pad geometry, the control menu, and the tab as markup.
import { applyEnvelope, type Command, type Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addCable } from "./bay.ts";
import { MacrosView } from "./parts/MacrosView.tsx";
import { createSynthStore } from "./store.ts";
import {
  MAX_PAGES, PAGE_ROWS, addControl, addPageCommand, controlValueCommand, deleteControlCommands, firstFree, layoutFor, pageCount, pitchOf, placeControl, placeProblem, snapDelta, stepRect,
} from "./surface.ts";
import { surfaceMenu } from "./surfacemenu.ts";
import { psyTemplate } from "./template.ts";
import { fromPercent, padVelocity, puckAt, xyFromPoint, xyKey } from "./xy.ts";

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `surf-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const t = psyTemplate();
const addOf = (s: Song, type: Parameters<typeof addControl>[1], cols = 4, page = 0) => {
  const r = addControl(s, type, cols, page);
  if (r.commands === undefined) throw new Error(r.problem);
  return apply(s, ...r.commands).song;
};
const tagOf = (markup: string, ctl: string) => {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
};

describe("the canvas model", () => {
  it("adds each control in the first free cell, at its default size, in reading order", () => {
    let s = addOf(t, "slider");
    s = addOf(s, "knob");
    s = addOf(s, "xy");
    s = addOf(s, "pad");
    s = addOf(s, "toggle");
    expect(s.surface.controls.map((c) => [c.type, c.x, c.y, c.w, c.h])).toEqual([["slider", 0, 0, 1, 2], ["knob", 1, 0, 1, 1], ["xy", 2, 0, 2, 2], ["pad", 1, 1, 1, 1], ["toggle", 0, 2, 1, 1]]);
    expect(new Set(s.surface.controls.map((c) => c.id)).size).toBe(5);
  });
  it("8 columns in landscape use the room; a wide control never goes where it does not fit", () => {
    let s = addOf(t, "xy", 8);
    s = addOf(s, "xy", 8);
    s = addOf(s, "xy", 8);
    s = addOf(s, "xy", 8);
    s = addOf(s, "xy", 8);
    expect(s.surface.controls.map((c) => [c.x, c.y])).toEqual([[0, 0], [2, 0], [4, 0], [6, 0], [0, 2]]);
  });
  it("refuses an overlap, a control off the grid, across two pages, and a slider of one cell", () => {
    const s = addOf(t, "knob");
    const c = s.surface.controls;
    expect(placeProblem(c, { x: 0, y: 0, w: 1, h: 1 }, 4, "knob")).toMatch(/on top of Knob 1/);
    expect(placeProblem(c, { x: 3, y: 0, w: 2, h: 1 }, 4, "knob")).toMatch(/4 columns/);
    expect(placeProblem(c, { x: 0, y: 15, w: 1, h: 2 }, 4, "knob")).toMatch(/two pages/);
    expect(placeProblem(c, { x: 1, y: 0, w: 1, h: 1 }, 4, "slider")).toMatch(/at least 2 cells/);
    expect(placeProblem(c, { x: 1, y: 0, w: 5, h: 1 }, 8, "knob")).toMatch(/1 to 4 cells/);
    expect(placeProblem(c, { x: 1, y: 0, w: 1, h: 1 }, 4, "knob")).toBeUndefined();
    expect(placeProblem(c, { x: 0, y: 0, w: 1, h: 1 }, 4, "knob", c[0]!.id)).toBeUndefined();
  });
  it("moves and resizes as ONE command each, judged against what is shown, and says why not", () => {
    let s = addOf(t, "knob");
    s = addOf(s, "knob");
    const [a, b] = s.surface.controls;
    const no = placeControl(s, a!.id, { x: b!.x, y: b!.y, w: 1, h: 1 }, 4);
    expect(no.problem).toMatch(/on top of Knob 2/);
    const yes = placeControl(s, a!.id, { x: 3, y: 4, w: 1, h: 1 }, 4);
    expect(yes.command).toBeDefined();
    const r = apply(s, yes.command!);
    expect(r.changes).toHaveLength(1);
    expect(r.song.surface.controls[0]).toMatchObject({ x: 3, y: 4 });
    expect(apply(r.song, ...r.inverse).song.surface.controls[0]).toMatchObject({ x: 0, y: 0 });
    expect(placeControl(s, "nope", { x: 0, y: 0, w: 1, h: 1 }, 4).problem).toMatch(/not on the surface/);
  });
  it("pages are bands of 16 rows: a full page goes on to the next, the page count follows, and there is a last page", () => {
    expect(PAGE_ROWS).toBe(16);
    let s = t;
    for (let i = 0; i < 4 * 16; i++) s = addOf(s, "knob");
    expect(pageCount(s)).toBe(1);
    s = addOf(s, "knob");
    expect(s.surface.controls.at(-1)).toMatchObject({ x: 0, y: 16 });
    expect(pageCount(s)).toBe(2);
    expect(s.surface.pages).toBe(2);
    expect(addPageCommand(t)).toBeDefined();
    expect(apply(t, addPageCommand(t)!).song.surface.pages).toBe(2);
    let full = t;
    for (let i = 0; i < MAX_PAGES; i++) full = apply(full, addPageCommand(full) ?? { op: "set", field: "loop", value: full.loop }).song;
    expect(pageCount(full)).toBe(MAX_PAGES);
    expect(addPageCommand(full)).toBeUndefined();
    expect(firstFree([{ x: 0, y: 0, w: 4, h: 64 }], { w: 1, h: 1 }, 4)).toBeUndefined();
  });
  it("a layout placed in landscape is shown in portrait by laying out only what does not fit, in the first free cells", () => {
    let s = addOf(t, "xy", 8);
    s = addOf(s, "xy", 8);
    s = addOf(s, "xy", 8);
    const shown = layoutFor(s.surface.controls, 4);
    expect(s.surface.controls.map((c) => c.x)).toEqual([0, 2, 4]);
    expect([...shown.values()].map((r) => [r.x, r.y])).toEqual([[0, 0], [2, 0], [0, 2]]);
    // Moving the reflowed one judges against what is shown.
    expect(placeControl(s, s.surface.controls[2]!.id, { x: 0, y: 2, w: 2, h: 2 }, 4).command).toBeDefined();
    expect(placeControl(s, s.surface.controls[2]!.id, { x: 0, y: 0, w: 2, h: 2 }, 4).problem).toMatch(/on top of/);
  });
  it("the arrow keys step a cell, and carry a control across a page edge", () => {
    const r = { x: 1, y: 14, w: 1, h: 2 };
    expect(stepRect(r, "left")).toEqual({ x: 0, y: 14, w: 1, h: 2 });
    expect(stepRect(r, "right").x).toBe(2);
    expect(stepRect(r, "down")).toEqual({ x: 1, y: 16, w: 1, h: 2 });
    expect(stepRect({ x: 0, y: 16, w: 1, h: 1 }, "up")).toEqual({ x: 0, y: 15, w: 1, h: 1 });
    expect(stepRect({ x: 0, y: 0, w: 1, h: 1 }, "up").y).toBe(0);
    expect(stepRect({ x: 0, y: 5, w: 1, h: 1 }, "down").y).toBe(6);
  });
  it("a drag snaps to whole cells, by the pitch of a cell and its gap; narrow grids shrink the cell", () => {
    expect(snapDelta(100, 0, 96, 96)).toEqual({ dx: 1, dy: 0 });
    expect(snapDelta(40, -150, 96, 96)).toEqual({ dx: 0, dy: -2 });
    expect(snapDelta(-49, 47, 96, 96)).toEqual({ dx: -1, dy: 0 });
    expect(pitchOf(1000, 4)).toBe(96);
    expect(pitchOf(300, 4)).toBeLessThan(96);
  });
  it("a control's value (and an XY pad's second) is ONE command; values are held to 0..1", () => {
    let s = addOf(t, "xy");
    const id = s.surface.controls[0]!.id;
    const r = apply(s, controlValueCommand(id, 0.3, 0.9));
    expect(r.changes).toHaveLength(1);
    expect(r.song.surface.controls[0]).toMatchObject({ value: 0.3, value2: 0.9 });
    s = apply(s, controlValueCommand(id, 7)).song;
    expect(s.surface.controls[0]!.value).toBe(1);
  });
  it("deleting a control takes its cables along, in one envelope, and undo brings both back", () => {
    let s = addOf(t, "slider");
    const id = s.surface.controls[0]!.id;
    const cab = addCable(s, { kind: "control", ref: id }, { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: { name: "cutoff", address: "cutoff", type: "slider", min: 40, max: 8000, default: 300, step: undefined, unit: "Hz", curve: "log" } });
    s = apply(s, ...cab.commands!).song;
    const r = apply(s, ...deleteControlCommands(s, id));
    expect(r.song.surface.controls).toEqual([]);
    expect(r.song.connections).toEqual([]);
    const back = apply(r.song, ...r.inverse).song;
    expect(back.surface.controls).toHaveLength(1);
    expect(back.connections).toHaveLength(1);
  });
});

describe("the XY pad and the pad", () => {
  const box = { left: 100, top: 200, width: 200, height: 100 };
  it("x runs left to right and y bottom to top, held at the edges", () => {
    expect(xyFromPoint(box, 100, 300)).toEqual({ x: 0, y: 0 });
    expect(xyFromPoint(box, 300, 200)).toEqual({ x: 1, y: 1 });
    expect(xyFromPoint(box, 200, 250)).toEqual({ x: 0.5, y: 0.5 });
    expect(xyFromPoint(box, -50, 999)).toEqual({ x: 0, y: 0 });
    expect(xyFromPoint({ ...box, width: 0 }, 5, 5).x).toBe(0);
    expect(puckAt({ x: 0.25, y: 1 })).toEqual({ left: 25, top: 0 });
  });
  it("the keyboard: arrows move x, Shift with arrows moves y, Alt is finer, other keys do nothing", () => {
    expect(xyKey({ x: 0.5, y: 0.5 }, "ArrowRight", false)).toEqual({ x: 0.55, y: 0.5 });
    expect(xyKey({ x: 0.5, y: 0.5 }, "ArrowLeft", false)!.x).toBe(0.45);
    expect(xyKey({ x: 0.5, y: 0.5 }, "ArrowUp", true)).toEqual({ x: 0.5, y: 0.55 });
    expect(xyKey({ x: 0.5, y: 0.5 }, "ArrowDown", true)!.y).toBe(0.45);
    expect(xyKey({ x: 0.5, y: 0.5 }, "ArrowRight", false, true)!.x).toBe(0.505);
    expect(xyKey({ x: 1, y: 0 }, "ArrowRight", false)!.x).toBe(1);
    expect(xyKey({ x: 0, y: 0 }, "a", false)).toBeUndefined();
  });
  it("the two number fields take percent, and refuse words", () => {
    expect(fromPercent("40")).toBe(0.4);
    expect(fromPercent(" 75 % ")).toBe(0.75);
    expect(fromPercent("250")).toBe(1);
    expect(fromPercent("")).toBeUndefined();
    expect(fromPercent("loud")).toBeUndefined();
  });
  it("a pad keeps the height of the hit as a velocity: soft at the foot, full at the top, never silent", () => {
    expect(padVelocity(box, 200)).toBe(1);
    expect(padVelocity(box, 300)).toBe(0.3);
    expect(padVelocity(box, 250)).toBeCloseTo(0.65, 3);
    expect(padVelocity({ ...box, height: 0 }, 5)).toBe(1);
  });
});

describe("a control's menu", () => {
  const fresh = () => {
    const store = createSynthStore(t);
    store.getState().edit("add", [
      { op: "add", coll: "surface/controls", item: { id: "p1", type: "pad", name: "Hit", x: 0, y: 0, w: 1, h: 1, value: 0, latch: false } },
      { op: "add", coll: "surface/controls", item: { id: "s1", type: "slider", name: "", x: 1, y: 0, w: 1, h: 2, value: 0, latch: false } },
    ]);
    return store;
  };
  const asks = () => {
    const log: string[] = [];
    return { log, ask: { rename: () => log.push("rename"), move: () => log.push("move"), resize: () => log.push("resize"), cables: () => log.push("cables"), remove: () => log.push("remove") } };
  };
  it("has Rename, Colour, Move, Resize, Record moves, Connections and Delete; a pad also has Latch", () => {
    const { ask } = asks();
    const store = fresh();
    expect(surfaceMenu({ controlId: "s1", ask, store }).map((i) => i.id)).toEqual(["rename", "colour", "move", "resize", "record", "connections", "delete"]);
    expect(surfaceMenu({ controlId: "p1", ask, store }).map((i) => i.id)).toEqual(["rename", "colour", "move", "resize", "latch", "record", "connections", "delete"]);
    expect(surfaceMenu({ controlId: "nope", ask, store })).toEqual([]);
  });
  it("the sheets open through the asks; Colour, Latch are one command each and undo", () => {
    const { ask, log } = asks();
    const store = fresh();
    const items = surfaceMenu({ controlId: "p1", ask, store });
    for (const id of ["rename", "move", "resize", "connections", "delete"]) items.find((i) => i.id === id)!.onSelect!();
    expect(log).toEqual(["rename", "move", "resize", "cables", "remove"]);
    const before = store.getState().undoStack.length;
    items.find((i) => i.id === "colour")!.children![4]!.onSelect!();
    expect(store.getState().song.surface.controls[0]!.colour).toBe("green");
    items.find((i) => i.id === "latch")!.onSelect!();
    expect(store.getState().song.surface.controls[0]!.latch).toBe(true);
    expect(store.getState().undoStack).toHaveLength(before + 2);
    store.getState().undo();
    expect(store.getState().song.surface.controls[0]!.latch).toBe(false);
    expect(surfaceMenu({ controlId: "p1", ask, store }).find((i) => i.id === "colour")!.hint).toBe("Green");
  });
  it("Delete says how many cables go with it", () => {
    const { ask } = asks();
    const store = fresh();
    const cab = addCable(store.getState().song, { kind: "control", ref: "s1" }, { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: { name: "cutoff", address: "cutoff", type: "slider", min: 40, max: 8000, default: 300, step: undefined, unit: "Hz", curve: "log" } });
    store.getState().edit("cable", cab.commands!);
    expect(surfaceMenu({ controlId: "s1", ask, store }).find((i) => i.id === "delete")).toMatchObject({ danger: true, hint: "Also removes its 1 cable" });
    expect(surfaceMenu({ controlId: "s1", ask, store }).find((i) => i.id === "connections")!.hint).toBe("1 cable");
  });
});

describe("the tab as markup", () => {
  const show = (song: Song, cols = 4) => {
    return renderToStaticMarkup(<MacrosView cols={cols} given={song} />);
  };
  it("an empty surface says so and offers Add, Edit and the page strip", () => {
    const m = show(t);
    expect(m).toContain('data-ctl="macros.empty"');
    expect(tagOf(m, "macros.add")).toContain("Add a control");
    expect(tagOf(m, "macros.edit")).toContain('aria-pressed="false"');
    expect(tagOf(m, "macros.page.1")).toContain('aria-pressed="true"');
    expect(tagOf(m, "macros.grid")).toContain('data-cols="4"');
  });
  it("every control is placed on the grid by its cell and is operable: fader, knob, XY pad, pad, toggle", () => {
    let s = t;
    for (const type of ["slider", "knob", "xy", "pad", "toggle"] as const) s = addOf(s, type);
    const m = show(s);
    const cells = s.surface.controls.map((c) => c.id);
    expect(tagOf(m, `surface.${cells[0]}`)).toContain("grid-column:1 / span 1;grid-row:1 / span 2");
    expect(tagOf(m, `surface.${cells[2]}`)).toContain("grid-column:3 / span 2");
    expect(tagOf(m, `surface.${cells[0]}.fader`)).toContain('role="slider"');
    expect(tagOf(m, `surface.${cells[1]}.knob`)).toContain('role="slider"');
    expect(tagOf(m, `surface.${cells[2]}.xy`)).toContain('role="group"');
    expect(m).toContain("XY pad 1, XY pad");
    expect(tagOf(m, `surface.${cells[3]}.pad`)).toContain('aria-pressed="false"');
    expect(tagOf(m, `surface.${cells[4]}.toggle`)).toContain('aria-pressed="false"');
    expect(m).toContain("Slider 1");
    expect(m).not.toContain('data-ctl="macros.empty"');
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("names are shown, never only colour; a colour is a stripe and a menu word", () => {
    let s = addOf(t, "knob");
    s = apply(s, { op: "update", coll: "surface/controls", id: s.surface.controls[0]!.id, patch: { name: "Wobble", colour: "red" } }).song;
    const m = show(s);
    expect(m).toContain("Wobble");
    expect(tagOf(m, `surface.${s.surface.controls[0]!.id}`)).toContain("--sfc:var(--cs-cap-red)");
  });
  it("a latched pad and a toggle that are on show it in their state, from the song", () => {
    let s = addOf(t, "pad");
    s = addOf(s, "toggle");
    const [p, tg] = s.surface.controls;
    s = apply(s, { op: "update", coll: "surface/controls", id: p!.id, patch: { latch: true, value: 1 } }, { op: "update", coll: "surface/controls", id: tg!.id, patch: { value: 1 } }).song;
    const m = show(s);
    expect(tagOf(m, `surface.${p!.id}.pad`)).toContain('aria-pressed="true"');
    expect(tagOf(m, `surface.${p!.id}.pad`)).toContain("latching");
    expect(tagOf(m, `surface.${tg!.id}.toggle`)).toContain('aria-pressed="true"');
  });
  it("only the current page is drawn, and the strip has a key per page", () => {
    let s = t;
    for (let i = 0; i < 65; i++) s = addOf(s, "knob");
    const m = show(s);
    expect(tagOf(m, "macros.page.2")).toContain("Page 2 of 2");
    expect(m.match(/data-ctl="surface\.ctl\d+"/g)).toHaveLength(64);
    expect(tagOf(m, "macros.page.add")).toContain("Add a page");
  });
});
