// One finger on the roll's grid: what a tap and a drag mean in Draw, Select and Erase, driven with plain coordinates (no DOM). Every gesture ends in ONE commit,
// and the commits go through the real store so undo is checked too.
import type { Note } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { FEEL_GATE_SHARE, chordNotes, chordPitches, diffCommands, feelDuration, gridBeats, hitNote, notesOf, rowMap, scaleClasses, xOfBeat, yOfRow, type NoteRef, type View } from "./roll.ts";
import { createGesture, type GestureContext, type Tool } from "./rollgesture.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const map = rowMap(undefined, false);
const view: View = { x: 0, y: map.indexOf(66), ppb: 100, rowPx: 40 };
const px = (beat: number, pitch: number) => ({ x: xOfBeat(view, beat), y: yOfRow(view, map.indexOf(pitch)) + 20 });
const note = (id: string, over: Partial<Note> = {}): Note => ({ id, pitch: 60, start: 1, duration: 1, velocity: 0.8, slide: false, accent: false, ...over });

type Rig = ReturnType<typeof rig>;
function rig(notes: Note[], over: Partial<GestureContext> = {}) {
  const ctx: GestureContext = { tool: "select", notes, selection: [], view, map, lengthBeats: 8, grid: gridBeats("1/16"), snap: { snap: true, fine: false }, newLength: 0.5, lock: undefined, ...over };
  const log = { drafts: [] as (Note[] | undefined)[], selections: [] as string[][], boxes: [] as unknown[], commits: [] as { label: string; before: Note[]; after: Note[] }[], sounds: [] as number[][], menus: [] as { id: string; ids: string[]; selection: string[] }[], touched: [] as Note[] };
  const clock = { t: 0 };
  const g = createGesture(
    () => ctx,
    {
      draft: (n) => void log.drafts.push(n),
      select: (ids) => {
        log.selections.push(ids);
        ctx.selection = ids;
      },
      box: (b) => void log.boxes.push(b),
      commit: (label, before, after) => {
        log.commits.push({ label, before, after });
        ctx.notes = after; // the store takes the change: the next tap sees the new notes
      },
      sound: (pitch, velocity, beats) => void log.sounds.push([pitch, velocity, beats]),
      menu: (t) => void log.menus.push(t),
      touched: (n) => void log.touched.push(n),
    },
    6,
    () => clock.t,
  );
  return { ctx, log, g, clock, tool: (t: Tool) => void (ctx.tool = t) };
}
const last = <T,>(a: T[]): T => a[a.length - 1]!;
/** A whole gesture. Each one starts a second after the one before, so separate taps in a test are not a double tap (those set the clock themselves). */
const run = (r: Rig, from: { x: number; y: number }, ...to: { x: number; y: number }[]) => {
  r.clock.t += 1000;
  r.g.down(from);
  for (const p of to) r.g.move(p);
  r.g.up(to.length > 0 ? to[to.length - 1]! : from);
};

describe("Draw", () => {
  it("a tap places a note of the current length at the start of the cell, and selects and sounds it", () => {
    const r = rig([], { tool: "draw" });
    run(r, px(2.3, 64));
    expect(r.log.commits).toHaveLength(1);
    const added = last(r.log.commits).after[0]!;
    expect([added.start, added.pitch, added.duration]).toEqual([2.25, 64, 0.5]);
    expect(last(r.log.selections)).toEqual([added.id]);
    expect(r.log.sounds[0]!.slice(0, 1)).toEqual([64]);
    expect(last(r.log.drafts)).toBeUndefined(); // the draft is cleared when the gesture ends
  });
  it("a drag sets the length, to the grid, never shorter than one cell", () => {
    const r = rig([], { tool: "draw" });
    run(r, px(2, 64), px(2.9, 64), px(3.1, 64));
    expect(last(r.log.commits).after[0]!.duration).toBe(1.25 - 0.25 + 0.0); // end snaps to 3.1 -> 3.0 (grid 1/16): 3 - 2
    const short = rig([], { tool: "draw" });
    run(short, px(2, 64), px(2.01, 64).x === px(2, 64).x ? px(2.0, 64) : { x: px(2, 64).x + 20, y: px(2, 64).y }, { x: px(2, 64).x + 7, y: px(2, 64).y });
    expect(last(short.log.commits).after[0]!.duration).toBeGreaterThanOrEqual(0.25);
  });
  it("a tiny movement is still a tap (the slop), so a nervous finger does not stretch the note", () => {
    const r = rig([], { tool: "draw" });
    run(r, px(2, 64), { x: px(2, 64).x + 3, y: px(2, 64).y + 2 });
    expect(last(r.log.commits).after[0]!.duration).toBe(0.5);
  });
  it("the lock puts the note on the scale, and without a lock a black key stays", () => {
    const f = scaleClasses({ tonic: "F", mode: "minor", origin: "user", uncertainty: 0 });
    const locked = rig([], { tool: "draw", lock: f });
    run(locked, px(1, 54)); // F# is not in F minor
    expect([53, 55]).toContain(last(locked.log.commits).after[0]!.pitch);
    const free = rig([], { tool: "draw" });
    run(free, px(1, 54));
    expect(last(free.log.commits).after[0]!.pitch).toBe(54);
  });
  it("snap off places a note at the tick, a fine grid at a quarter step", () => {
    const off = rig([], { tool: "draw", snap: { snap: false, fine: false } });
    run(off, { x: px(1.2345, 64).x, y: px(1, 64).y });
    expect(Math.abs(last(off.log.commits).after[0]!.start - 1.2345)).toBeLessThan(1 / 960);
    const fine = rig([], { tool: "draw", snap: { snap: true, fine: true } });
    run(fine, px(1.07, 64));
    expect(last(fine.log.commits).after[0]!.start).toBeCloseTo(1.0625, 6);
  });
  it("a tap past the end of the pattern places nothing", () => {
    const r = rig([], { tool: "draw", lengthBeats: 2 });
    run(r, px(2.5, 64));
    expect(r.log.commits).toEqual([]);
  });
  it("a stamp places all its notes in ONE commit (a chord), selecting them, with the first one sounding", () => {
    const r = rig([], { tool: "draw", stamp: (start, pitch) => chordNotes(chordPitches(pitch, "maj", 0), start, 1) });
    run(r, px(2, 60));
    const c = last(r.log.commits);
    expect(c.after.map((n) => n.pitch)).toEqual([60, 64, 67]);
    expect(c.label).toBe("Stamp notes");
    expect(last(r.log.selections)).toHaveLength(3);
    expect(r.log.sounds).toHaveLength(1);
  });
  it("on an existing note, Draw works like Select (a drag moves it)", () => {
    const r = rig([note("a")], { tool: "draw" });
    run(r, px(1.5, 60), px(2.5, 60));
    expect(last(r.log.commits).label).toBe("Move notes");
  });
});

describe("the 303 feel", () => {
  it("a drawn note gets a gate of 58 % of a step, whatever length is set, when nothing follows it closely", () => {
    const r = rig([], { tool: "draw", feel303: true, newLength: 2 });
    run(r, px(2, 64));
    expect(last(r.log.commits).after[0]!.duration).toBeCloseTo(0.25 * FEEL_GATE_SHARE, 3); // 58 % of a 1/16 step
    const bigger = rig([], { tool: "draw", feel303: true, grid: gridBeats("1/8") });
    run(bigger, px(2, 64));
    expect(last(bigger.log.commits).after[0]!.duration).toBeCloseTo(0.5 * FEEL_GATE_SHARE, 3);
  });
  it("a drag keeps the 58 % gate too, unless it reaches into the next note: then the note is tied and keeps the length drawn", () => {
    const solo = rig([], { tool: "draw", feel303: true });
    run(solo, px(2, 64), px(3, 64));
    expect(last(solo.log.commits).after[0]!.duration).toBeCloseTo(0.25 * FEEL_GATE_SHARE, 3);
    const tied = rig([note("n", { start: 3, pitch: 60 })], { tool: "draw", feel303: true });
    run(tied, px(2, 64), px(3.3, 64));
    expect(last(tied.log.commits).after.find((n) => n.id !== "n")!.duration).toBeCloseTo(1.25, 6); // 2 to 3.25: past the next note's start
  });
  it("existing notes are not changed, and a stamp is placed as it is", () => {
    const existing = note("a", { start: 1, duration: 1 });
    const r = rig([existing], { tool: "draw", feel303: true });
    run(r, px(4, 64));
    expect(last(r.log.commits).after.find((n) => n.id === "a")).toEqual(existing);
    const stamp = rig([], { tool: "draw", feel303: true, stamp: (start, pitch) => chordNotes(chordPitches(pitch, "maj", 0), start, 1) });
    run(stamp, px(2, 60));
    expect(last(stamp.log.commits).after.every((n) => n.duration === 1)).toBe(true);
  });
  it("is off by default: a drawn note keeps the length set", () => {
    const r = rig([], { tool: "draw", newLength: 0.5 });
    run(r, px(2, 64));
    expect(last(r.log.commits).after[0]!.duration).toBe(0.5);
  });
  it("feelDuration: 58 % of a step, the drawn length when tied, the drawn length for a slide, and a note behind it does not tie", () => {
    expect(feelDuration([], 1, 1, 0.25)).toBeCloseTo(0.25 * FEEL_GATE_SHARE, 3);
    expect(feelDuration([{ start: 1.5 }], 1, 1, 0.25)).toBe(1);
    expect(feelDuration([{ start: 2.5 }], 1, 1, 0.25)).toBeCloseTo(0.25 * FEEL_GATE_SHARE, 3);
    expect(feelDuration([{ start: 0.5 }], 1, 1, 0.25)).toBeCloseTo(0.25 * FEEL_GATE_SHARE, 3);
    expect(feelDuration([], 1, 1, 0.25, true)).toBe(1);
  });
});

describe("Select", () => {
  it("a tap selects, a second tap on the only selected note lets go, and a tap on empty space clears", () => {
    const r = rig([note("a"), note("b", { start: 3 })]);
    run(r, px(1.5, 60));
    expect(r.ctx.selection).toEqual(["a"]);
    run(r, px(1.5, 60));
    expect(r.ctx.selection).toEqual([]);
    run(r, px(1.5, 60));
    run(r, px(5, 70));
    expect(r.ctx.selection).toEqual([]);
    expect(r.log.commits).toEqual([]); // selecting writes nothing
  });
  it("in a group, a tap on one member selects only it", () => {
    const r = rig([note("a"), note("b", { start: 3 })], { selection: ["a", "b"] });
    run(r, px(1.5, 60));
    expect(r.ctx.selection).toEqual(["a"]);
  });
  it("a drag on the body moves the note in time and pitch, on the grid, as ONE commit", () => {
    const r = rig([note("a")]);
    run(r, px(1.5, 60), px(2.0, 62), px(2.5, 63), px(3.5, 64));
    expect(r.log.commits).toHaveLength(1);
    const a = last(r.log.commits).after[0]!;
    expect([a.start, a.pitch]).toEqual([3, 64]);
    expect(r.log.sounds.map((s) => s[0])).toEqual([60, 62, 63, 64]); // heard on grab and at every new pitch
  });
  it("moves a selection together, keeping the notes' places against each other, and stops at the wall as a group", () => {
    const r = rig([note("a", { start: 1 }), note("b", { start: 3, pitch: 64 })], { selection: ["a", "b"] });
    run(r, px(1.5, 60), px(0.5, 60), px(-3, 60));
    const [a, b] = last(r.log.commits).after;
    expect([a!.start, b!.start]).toEqual([0, 2]);
    expect(b!.pitch - a!.pitch).toBe(4);
  });
  it("the lock keeps a dragged note on the scale", () => {
    const f = scaleClasses({ tonic: "F", mode: "minor", origin: "user", uncertainty: 0 })!;
    const r = rig([note("a", { pitch: 53 })], { lock: f });
    run(r, px(1.5, 53), px(1.5, 54));
    expect(f).toContain(last(r.log.commits).after[0]!.pitch % 12);
  });
  it("the end grip resizes (all selected together), the start grip trims from the left", () => {
    const r = rig([note("a"), note("b", { start: 4 })], { selection: ["a", "b"] });
    run(r, px(1.97, 60), px(2.47, 60));
    const [a, b] = last(r.log.commits).after;
    expect([a!.duration, b!.duration]).toEqual([1.5, 1.5]);
    const t = rig([note("a")]);
    run(t, px(1.03, 60), px(1.5, 60));
    const n = last(t.log.commits).after[0]!;
    expect([n.start, n.duration]).toEqual([1.5, 0.5]);
  });
  it("a drag on empty space draws a selection box that selects what it touches", () => {
    const r = rig([note("a"), note("b", { start: 3, pitch: 70 }), note("c", { start: 5 })]);
    run(r, px(0.5, 62), px(1.6, 58));
    expect(r.ctx.selection).toEqual(["a"]);
    expect(r.log.boxes.some((b) => b !== undefined)).toBe(true);
    expect(last(r.log.boxes)).toBeUndefined(); // the box goes away at the end
    expect(r.log.commits).toEqual([]);
  });
  it("shift or ctrl (toggle) adds a note to the selection and takes it out", () => {
    const r = rig([note("a"), note("b", { start: 3 })], { selection: ["a"] });
    r.g.down(px(3.5, 60), { toggle: true });
    r.g.up(px(3.5, 60));
    expect(r.ctx.selection).toEqual(["a", "b"]);
    r.g.down(px(1.5, 60), { toggle: true });
    r.g.up(px(1.5, 60));
    expect(r.ctx.selection).toEqual(["b"]);
  });
  it("a long press on a note opens its menu on that note, and the finger lifting then does nothing", () => {
    const r = rig([note("a"), note("b", { start: 3 })], { selection: ["a"] });
    r.g.down(px(3.5, 60));
    expect(r.g.pendingOnNote).toBe(true);
    expect(r.g.longPress()).toBe(true);
    r.g.up(px(3.5, 60));
    expect(r.log.menus).toEqual([{ id: "b", ids: ["b"], selection: ["a"] }]);
    expect(r.log.commits).toEqual([]);
    expect(r.g.longPress()).toBe(false); // nothing pending any more
  });
  it("on a note that is in the selection, the menu acts on the whole selection", () => {
    const r = rig([note("a"), note("b", { start: 3 })], { selection: ["a", "b"] });
    r.g.down(px(3.5, 60));
    r.g.longPress();
    expect(r.log.menus).toEqual([{ id: "b", ids: ["a", "b"], selection: ["a", "b"] }]);
  });
  it("a long press that became a drag does not fire", () => {
    const r = rig([note("a")]);
    r.g.down(px(1.5, 60));
    r.g.move(px(2.5, 60));
    expect(r.g.longPress()).toBe(false);
    r.g.up(px(2.5, 60));
  });
});

describe("easy dragging for pitch", () => {
  it("a note narrower than 44 px has no grips: a drag from its right edge or its left edge moves it and never resizes it", () => {
    const narrow = note("a", { start: 1, duration: 0.2 }); // 20 px at 100 px a beat
    for (const edge of [1.19, 1.01]) {
      const r = rig([narrow]);
      run(r, px(edge, 60), px(edge + 0.5, 61));
      const c = last(r.log.commits);
      expect(c.label).toBe("Move notes");
      expect(c.after[0]!.duration).toBeCloseTo(0.2, 6);
      expect(c.after[0]!.pitch).toBe(61);
    }
  });
  it("a wide note keeps its grips: a sideways drag from the end resizes", () => {
    const r = rig([note("a", { start: 1, duration: 1 })]);
    run(r, px(1.97, 60), px(2.47, 60));
    expect(last(r.log.commits).label).toBe("Resize notes");
  });
  it("a clearly vertical drag from a grip of a wide note moves pitch instead of resizing, in Draw and Select alike", () => {
    for (const tool of ["select", "draw"] as const) {
      const r = rig([note("a", { start: 1, duration: 1 })], { tool });
      run(r, px(1.97, 60), px(1.99, 62), px(2.0, 63));
      const c = last(r.log.commits);
      expect(c.label, tool).toBe("Move notes");
      expect(c.after[0]!.pitch).toBe(63);
      expect(c.after[0]!.duration).toBe(1);
    }
    const start = rig([note("a", { start: 1, duration: 1 })]);
    run(start, px(1.03, 60), px(1.02, 58));
    expect(last(start.log.commits).label).toBe("Move notes"); // from the start grip too
  });
  it("a drag that only changes pitch keeps the start: time is locked until the finger has gone more than half a grid step sideways", () => {
    const r = rig([note("a", { start: 1, duration: 0.2 })]);
    run(r, px(1.1, 60), { x: px(1.1, 60).x + 8, y: px(1.1, 61).y }, { x: px(1.1, 60).x + 11, y: px(1.1, 62).y });
    const a = last(r.log.commits).after[0]!;
    expect(a.start).toBe(1); // 11 px is under half of a 1/16 step (12.5 px): the start did not move a grid step
    expect(a.pitch).toBe(62);
  });
  it("once the finger has gone further sideways the time moves, and stays free for the rest of the drag", () => {
    const r = rig([note("a", { start: 1, duration: 0.2 })]);
    r.clock.t += 1000;
    r.g.down(px(1.1, 60));
    r.g.move(px(1.4, 61)); // 30 px: free
    r.g.move({ x: px(1.1, 60).x + 8, y: px(1.1, 61).y }); // back near the start: it is free now, so the start follows the finger (snapped)
    r.g.up({ x: px(1.1, 60).x + 8, y: px(1.1, 61).y });
    expect(last(r.log.commits).after[0]!.start).toBeCloseTo(1.0, 6);
    const far = rig([note("a", { start: 1, duration: 0.2 })]);
    run(far, px(1.1, 60), px(1.6, 61));
    expect(last(far.log.commits).after[0]!.start).toBeCloseTo(1.5, 6);
  });
  it("the note sounds at each new pitch of such a drag", () => {
    const r = rig([note("a", { start: 1, duration: 0.2 })]);
    run(r, px(1.1, 60), px(1.1, 61), px(1.1, 62));
    expect(r.log.sounds.map((s) => s[0])).toEqual([60, 61, 62]);
  });
});

describe("a double tap in the empty part of a cell", () => {
  const tap = (r: Rig, at: number, p: { x: number; y: number }) => {
    r.clock.t = at;
    r.g.down(p);
    r.g.up(p);
  };
  // a 1/16 cell is 25 px; the Short note (0.15 beat) fills 15 px of it; 90 % of the cell is 22.5 px in
  const cell = gridBeats("1/16");
  const at90 = (start: number, pitch: number) => px(start + 0.9 * cell, pitch);
  it("leaves exactly one note wherever in the cell the second tap lands (here 90 % across)", () => {
    const r = rig([], { tool: "draw", newLength: 0.15, feel303: false });
    tap(r, 1000, px(2.26, 64));
    tap(r, 1120, at90(2.25, 64));
    expect(r.ctx.notes).toHaveLength(1);
    expect(r.log.commits.map((c) => c.label)).toEqual(["Add a note"]);
  });
  it("draw never places a note where one of the same pitch already starts at the same snapped start: the tap is a tap on that note", () => {
    const r = rig([note("a", { start: 2.25, pitch: 64, duration: 0.15 })], { tool: "draw" });
    run(r, at90(2.25, 64)); // an older note, the empty 40 % of its cell
    expect(r.ctx.notes).toHaveLength(1);
    expect(r.log.commits).toEqual([]);
    expect(r.ctx.selection).toEqual(["a"]);
  });
  it("for a tap the note's hit area is its whole cell, and never narrower than 24 px", () => {
    const view2 = { ...view, ppb: 40 }; // a 1/16 cell is 10 px wide here, a Short note 6 px
    const n = note("a", { start: 2.25, pitch: 64, duration: 0.15 });
    const probe = (x: number) => hitNote([n], view2, map, { x, y: yOfRow(view2, map.indexOf(64)) + 20 }, 22, cell);
    expect(probe(xOfBeat(view2, 2.25) + 3)).toEqual({ id: "a", part: "body" });
    expect(probe(xOfBeat(view2, 2.25) + 22)).toEqual({ id: "a", part: "body" }); // 24 px minimum
    expect(probe(xOfBeat(view2, 2.25) + 26)).toBeUndefined();
    expect(probe(xOfBeat(view2, 2.25) - 2)).toBeUndefined();
    const wide = { ...view, ppb: 200 }; // a cell is 50 px
    expect(hitNote([n], wide, map, { x: xOfBeat(wide, 2.25) + 45, y: yOfRow(wide, map.indexOf(64)) + 20 }, 22, cell)).toEqual({ id: "a", part: "body" });
  });
  it("a note's own body still wins where two notes meet, and a drag from the empty part of the cell moves the note", () => {
    const r = rig([note("a", { start: 2.25, pitch: 64, duration: 0.15 })]);
    run(r, at90(2.25, 64), px(2.9, 65));
    expect(last(r.log.commits).label).toBe("Move notes");
  });
});

describe("double tap deletes", () => {
  const tap = (r: Rig, at: number, p: { x: number; y: number }) => {
    r.clock.t = at;
    r.g.down(p);
    r.g.up(p);
  };
  for (const tool of ["select", "draw"] as const) {
    it(`${tool}: a second tap on the same note within 300 ms deletes it, as one undoable change, and clears it from the selection`, () => {
      const r = rig([note("a"), note("b", { start: 3 })], { tool });
      tap(r, 1000, px(1.5, 60));
      expect(r.ctx.selection).toEqual(["a"]);
      expect(r.log.commits).toEqual([]);
      tap(r, 1200, px(1.5, 60));
      expect(r.log.commits).toHaveLength(1);
      const c = last(r.log.commits);
      expect(c.label).toBe("Delete note");
      expect(c.after.map((n) => n.id)).toEqual(["b"]);
      expect(r.ctx.selection).toEqual([]);
    });
  }
  it("a second tap after 300 ms is just another tap, a tap on another note is not the second tap, and one far away is not either", () => {
    const slow = rig([note("a")]);
    tap(slow, 1000, px(1.5, 60));
    tap(slow, 1400, px(1.5, 60));
    expect(slow.log.commits).toEqual([]);
    const other = rig([note("a"), note("b", { start: 3 })]);
    tap(other, 1000, px(1.5, 60));
    tap(other, 1100, px(3.5, 60));
    expect(other.log.commits).toEqual([]);
    const wide = rig([note("a", { duration: 1 })]);
    tap(wide, 1000, px(1.2, 60));
    tap(wide, 1100, px(1.8, 60)); // 60 px away: a different press
    expect(wide.log.commits).toEqual([]);
  });
  it("a drag in between is not a tap: the first tap's time does not count after a move", () => {
    const r = rig([note("a")]);
    tap(r, 1000, px(1.5, 60));
    r.clock.t = 1100;
    r.g.down(px(1.5, 60));
    r.g.move(px(2.5, 60));
    r.g.up(px(2.5, 60));
    expect(last(r.log.commits).label).toBe("Move notes");
  });
  it("a double tap on EMPTY space in Draw leaves exactly one note: the second tap meets the note the first placed and is ignored", () => {
    const r = rig([], { tool: "draw" });
    tap(r, 1000, px(2.3, 64));
    expect(r.log.commits.map((c) => c.label)).toEqual(["Add a note"]);
    tap(r, 1150, px(2.3, 64));
    expect(r.log.commits).toHaveLength(1);
    expect(r.ctx.notes).toHaveLength(1);
    expect(r.ctx.selection).toHaveLength(1); // still selected, not deselected by the ignored tap
  });
  it("after 300 ms the note placed is an ordinary note: a tap selects it, and the double tap after that deletes it", () => {
    const r = rig([], { tool: "draw" });
    tap(r, 1000, px(2.3, 64));
    tap(r, 1500, px(2.3, 64)); // an ordinary first tap (the note was selected: it lets go)
    tap(r, 1600, px(2.3, 64)); // the second: delete
    expect(r.log.commits.map((c) => c.label)).toEqual(["Add a note", "Delete note"]);
    expect(r.ctx.notes).toEqual([]);
  });
  it("Erase is unchanged: a tap removes the note at once, as before", () => {
    const r = rig([note("a")], { tool: "erase" });
    tap(r, 1000, px(1.5, 60));
    expect(last(r.log.commits).label).toBe("Erase a note");
  });
});

describe("touching a note", () => {
  it("pressing a note reports it, so its length can become the length of the next drawn notes", () => {
    const r = rig([note("a", { duration: 0.15 })]);
    run(r, px(1.05, 60));
    expect(r.log.touched.map((n) => n.duration)).toEqual([0.15]);
  });
  it("tapping a short note and then tapping empty space places another one just like it", () => {
    const grid = gridBeats("1/16");
    const r = rig([note("a", { start: 1, duration: 0.15 })], { tool: "draw", newLength: 2 * grid });
    run(r, px(1.05, 60)); // touch the short note: the page turns its length into cells of the grid...
    r.ctx.newLength = (last(r.log.touched).duration / grid) * grid; // ...and the next drawn note is that long
    run(r, px(3.0, 64));
    const added = last(r.log.commits).after.find((n) => n.id !== "a")!;
    expect(added.duration).toBeCloseTo(0.15, 6);
  });
  it("a resize reports the NEW length", () => {
    const r = rig([note("a", { duration: 1 })]);
    run(r, px(1.97, 60), px(2.47, 60));
    expect(last(r.log.touched).duration).toBeCloseTo(1.5, 6);
  });
});

describe("Erase", () => {
  it("a tap removes the note, a swipe removes every note it crosses, all as ONE commit", () => {
    const r = rig([note("a"), note("b", { start: 3 }), note("c", { start: 5, pitch: 70 })], { tool: "erase" });
    run(r, px(1.5, 60), px(2.2, 60), px(3.5, 60), px(4.5, 60));
    expect(r.log.commits).toHaveLength(1);
    expect(last(r.log.commits).after.map((n) => n.id)).toEqual(["c"]);
    const tap = rig([note("a")], { tool: "erase" });
    run(tap, px(1.5, 60));
    expect(last(tap.log.commits).after).toEqual([]);
    expect(last(tap.log.commits).label).toBe("Erase a note");
  });
  it("erasing empty space commits nothing", () => {
    const r = rig([note("a")], { tool: "erase" });
    run(r, px(5, 70), px(6, 70));
    expect(r.log.commits).toEqual([]);
  });
});

describe("cancel (a second finger arrives)", () => {
  it("drops the draft and commits nothing, in every tool", () => {
    for (const tool of ["draw", "select", "erase"] as const) {
      const r = rig([note("a")], { tool });
      r.g.down(px(1.5, 60));
      r.g.move(px(2.5, 62));
      r.g.cancel();
      r.g.up(px(2.5, 62));
      expect(r.log.commits, tool).toEqual([]);
      expect(r.g.active).toBe(false);
    }
  });
});

describe("a gesture through the store", () => {
  const REF: NoteRef = { pattern: "roll", channel: "bass" };
  const store = () => {
    let n = 0;
    return createSynthStore(psyTemplate(() => "2026-09-29T12:00:00.000Z"), { uid: () => `g-key-${++n}`, now: () => 1 });
  };
  it("each finished gesture is one edit and one undo step, whatever the number of moves in it", () => {
    const s = store();
    const before = notesOf(s.getState().song, REF);
    const notes = before.slice(0, 2);
    const r = rig([...notes.map((n) => ({ ...n }))], { selection: notes.map((n) => n.id), lengthBeats: 4 });
    const a = notes[0]!;
    run(r, px(a.start + 0.05, a.pitch), px(a.start + 0.3, a.pitch + 1), px(a.start + 0.6, a.pitch + 2), px(a.start + 0.9, a.pitch + 3));
    const c = last(r.log.commits);
    const cmds = diffCommands(REF, notesOf(s.getState().song, REF), [...c.after, ...before.slice(2)]);
    expect(cmds).toHaveLength(1);
    s.getState().edit(c.label, cmds);
    s.getState().undo();
    expect(notesOf(s.getState().song, REF)).toEqual(before);
  });
});
