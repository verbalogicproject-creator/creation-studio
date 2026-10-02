// The playlist's gesture machine: what one finger means in Paint, Select and Erase, one envelope per gesture, the 300 ms rule. Plain coordinates, an injected clock.
import { applyEnvelope, validateSong, type Command, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { LANE_H, diffBlocks, placedOf, seams, type PView, type Placed } from "./playlist.ts";
import { DOUBLE_TAP_MS, createGesture, hitBlock, type GestureContext, type Tool } from "./playlistgesture.ts";
import { psyTemplate } from "./template.ts";

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `pl-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });

/** Three lanes: L1 holds one block of "roll" (4 beats) over 8 beats (it repeats), L2 one short block at beat 8, L3 is empty. */
function song3(): Song {
  const base = psyTemplate();
  const s0 = apply(base, { op: "update", coll: "lanes/L1/blocks", id: "b1", patch: { length: 8 } }, { op: "add", coll: "lanes", item: { id: "L2", name: "Two", blocks: [] } }, { op: "add", coll: "lanes", item: { id: "L3", name: "Three", blocks: [] } }, { op: "add", coll: "lanes/L2/blocks", item: { id: "b2", pattern: "roll", start: 8, length: 4, offset: 0, muted: false } }).song;
  return s0;
}
const VIEW: PView = { x: 0, ppb: 20 };
const px = (beat: number, lane: number) => ({ x: beat * VIEW.ppb, y: lane * LANE_H + LANE_H / 2 });

function rig(tool: Tool, over: Partial<GestureContext> = {}, song = song3()) {
  let t = 0;
  const log = { drafts: [] as (Placed[] | undefined)[], commits: [] as { label: string; before: Placed[]; after: Placed[] }[], selects: [] as string[][], menus: [] as { id: string; lane: string; ids: string[] }[], box: [] as unknown[] };
  const ctx: GestureContext = { tool, song, blocks: placedOf(song), lanes: song.lanes.map((l) => l.id), selection: [], view: VIEW, step: 1, paint: { id: "roll", length: 4 }, ...over };
  const g = createGesture(
    () => ctx,
    {
      draft: (b) => log.drafts.push(b),
      select: (ids) => {
        ctx.selection = ids;
        log.selects.push(ids);
      },
      box: (b) => log.box.push(b),
      commit: (label, before, after) => {
        log.commits.push({ label, before, after });
        ctx.blocks = after; // the page re-reads the song after a commit
      },
      menu: (m) => log.menus.push(m),
    },
    6,
    () => t,
  );
  return { g, ctx, log, tick: (ms: number) => (t += ms) };
}
const last = <T,>(a: T[]) => a[a.length - 1]!;
const drag = (r: ReturnType<typeof rig>, a: { x: number; y: number }, b: { x: number; y: number }) => {
  r.g.down(a);
  r.g.move({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  r.g.move(b);
  r.g.up(b);
};
const tap = (r: ReturnType<typeof rig>, p: { x: number; y: number }) => {
  r.g.down(p);
  r.g.up(p);
};

describe("hit testing", () => {
  const c = { blocks: placedOf(song3()), lanes: ["L1", "L2", "L3"], view: VIEW };
  it("finds the block under a point on its own lane, and its end grip only on a wide block", () => {
    expect(hitBlock(c, px(2, 0))).toEqual({ id: "b1", lane: "L1", part: "body" });
    expect(hitBlock(c, { x: 8 * 20 - 5, y: 30 })).toEqual({ id: "b1", lane: "L1", part: "end" });
    expect(hitBlock(c, px(9, 1))!.id).toBe("b2");
    expect(hitBlock(c, px(2, 1))).toBeUndefined();
    expect(hitBlock(c, px(2, 2))).toBeUndefined();
    expect(hitBlock(c, { x: 5, y: -3 })).toBeUndefined();
    // b2 is 4 beats = 80 px wide: it has a grip; a view zoomed out to 8 px per beat makes it 32 px: no grip, the whole block moves it.
    expect(hitBlock({ ...c, view: { x: 0, ppb: 8 } }, { x: 11.5 * 8, y: LANE_H + 30 })!.part).toBe("body");
  });
});

describe("Paint", () => {
  it("a tap puts one copy of the chosen pattern at the snapped start: one commit that is one envelope", () => {
    const r = rig("paint");
    tap(r, px(16.3, 2));
    expect(r.log.commits).toHaveLength(1);
    const after = last(r.log.commits).after;
    const made = after.filter((p) => !r.log.commits[0]!.before.some((b) => b.block.id === p.block.id));
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ lane: "L3", block: { pattern: "roll", start: 16, length: 4, offset: 0, muted: false } });
    const cmds = diffBlocks(last(r.log.commits).before, after);
    expect(cmds).toHaveLength(1);
    const done = apply(song3(), ...cmds);
    expect(done.changes).toHaveLength(1);
    expect(validateSong(done.song).problems.filter((p) => p.severity === "error")).toEqual([]);
  });
  it("a drag paints copies end to end and skips the spans that are taken: painting never stacks", () => {
    const r = rig("paint");
    drag(r, px(4, 1), px(16.5, 1)); // L2 has a block at [8, 12)
    expect(r.log.commits).toHaveLength(1);
    const made = last(r.log.commits).after.filter((p) => p.lane === "L2" && p.block.id !== "b2");
    expect(made.map((p) => p.block.start)).toEqual([4, 12, 16]);
    for (const m of made) expect(m.block.length).toBe(4);
  });
  it("shows a draft while the finger is down and clears it on release", () => {
    const r = rig("paint");
    r.g.down(px(0, 2));
    r.g.move(px(7, 2));
    expect(last(r.log.drafts)).toBeDefined();
    r.g.up(px(7, 2));
    expect(last(r.log.drafts)).toBeUndefined();
  });
  it("does nothing without a chosen pattern", () => {
    const r = rig("paint", { paint: undefined });
    tap(r, px(2, 2));
    expect(r.log.commits).toEqual([]);
  });
  it("on an existing block it works as Select", () => {
    const r = rig("paint");
    tap(r, px(2, 0));
    expect(r.log.commits).toEqual([]);
    expect(last(r.log.selects)).toEqual(["b1"]);
  });
  it("a block placed a moment ago ignores the second tap of a double tap on empty space: one block is left", () => {
    const r = rig("paint");
    tap(r, px(16, 2));
    r.tick(120);
    tap(r, px(17, 2)); // inside the new block
    expect(r.log.commits).toHaveLength(1);
  });
});

describe("Select", () => {
  it("a tap selects, a tap on the selected block lets go", () => {
    const r = rig("select");
    tap(r, px(2, 0));
    expect(last(r.log.selects)).toEqual(["b1"]);
    r.tick(DOUBLE_TAP_MS + 100);
    tap(r, px(2, 0));
    expect(last(r.log.selects)).toEqual([]);
    expect(r.log.commits).toEqual([]);
  });
  it("a drag moves the block in time and across lanes, as one commit; the id stays, and the diff is a remove and an add", () => {
    const r = rig("select");
    drag(r, px(10, 1), px(14, 2));
    expect(r.log.commits).toHaveLength(1);
    const moved = last(r.log.commits).after.find((p) => p.block.id === "b2")!;
    expect(moved).toMatchObject({ lane: "L3", block: { start: 12 } });
    const cmds = diffBlocks(last(r.log.commits).before, last(r.log.commits).after);
    expect(cmds.map((c) => c.op)).toEqual(["remove", "add"]);
    const done = apply(song3(), ...cmds);
    expect(done.song.lanes.find((l) => l.id === "L3")!.blocks.map((b) => b.id)).toEqual(["b2"]);
    expect(done.song.lanes.find((l) => l.id === "L2")!.blocks).toEqual([]);
    expect(apply(done.song, ...done.inverse).song.lanes.find((l) => l.id === "L2")!.blocks).toHaveLength(1);
  });
  it("a block never gets a negative start: dragged left past 0 it stops there", () => {
    const r = rig("select");
    drag(r, px(10, 1), { x: -200, y: LANE_H + 30 });
    expect(last(r.log.commits).after.find((p) => p.block.id === "b2")!.block.start).toBe(0);
  });
  it("the end grip changes the length; past the pattern's length the pattern repeats and shows seams", () => {
    const r = rig("select");
    drag(r, { x: 8 * 20 - 5, y: 30 }, { x: 16 * 20 - 5, y: 30 });
    const b = last(r.log.commits).after.find((p) => p.block.id === "b1")!.block;
    expect(b.length).toBe(16);
    expect(seams(b, 4)).toEqual([4, 8, 12]);
    expect(last(r.log.commits).label).toBe("Resize blocks");
  });
  it("a block is never shorter than one snap step", () => {
    const r = rig("select", { step: 0.25 });
    drag(r, { x: 8 * 20 - 5, y: 30 }, { x: -50, y: 30 });
    expect(last(r.log.commits).after.find((p) => p.block.id === "b1")!.block.length).toBeGreaterThanOrEqual(0.25);
  });
  it("a drag on empty space draws a box and selects the blocks it touches", () => {
    const r = rig("select");
    drag(r, { x: 170, y: 4 }, { x: 100, y: LANE_H + 40 });
    expect(last(r.log.selects).sort()).toEqual(["b1", "b2"]);
    expect(r.log.commits).toEqual([]);
  });
  it("a double tap deletes the block as one change; a second tap after 300 ms does not", () => {
    const r = rig("select");
    tap(r, px(10, 1));
    r.tick(150);
    tap(r, px(10, 1));
    expect(r.log.commits).toHaveLength(1);
    expect(last(r.log.commits).label).toBe("Delete block");
    expect(last(r.log.commits).after.some((p) => p.block.id === "b2")).toBe(false);
    const slow = rig("select");
    tap(slow, px(10, 1));
    slow.tick(DOUBLE_TAP_MS + 50);
    tap(slow, px(10, 1));
    expect(slow.log.commits).toEqual([]);
  });
  it("a long press on a block asks for its menu with the block (or the selection it belongs to)", () => {
    const r = rig("select");
    r.g.down(px(10, 1));
    expect(r.g.pendingOnBlock).toBe(true);
    expect(r.g.longPress()).toBe(true);
    expect(r.log.menus).toEqual([{ id: "b2", lane: "L2", ids: ["b2"], selection: [] }]);
    const sel = rig("select", { selection: ["b1", "b2"] });
    sel.g.down(px(10, 1));
    sel.g.longPress();
    expect(sel.log.menus[0]!.ids).toEqual(["b1", "b2"]);
  });
  it("a moving selection moves together", () => {
    const r = rig("select", { selection: ["b1", "b2"] });
    drag(r, px(10, 1), px(12, 1));
    const after = last(r.log.commits).after;
    expect(after.find((p) => p.block.id === "b1")!.block.start).toBe(2);
    expect(after.find((p) => p.block.id === "b2")!.block.start).toBe(10);
  });
  it("cancel (a second finger) drops the draft and commits nothing", () => {
    const r = rig("select");
    r.g.down(px(10, 1));
    r.g.move(px(14, 1));
    r.g.cancel();
    r.g.up(px(14, 1));
    expect(r.log.commits).toEqual([]);
  });
});

describe("Erase", () => {
  it("a swipe removes every block it crosses, as ONE change", () => {
    const r = rig("erase");
    r.g.down(px(2, 0));
    r.g.move(px(5, 0));
    r.g.move(px(10, 1));
    r.g.up(px(10, 1));
    expect(r.log.commits).toHaveLength(1);
    expect(last(r.log.commits).after).toEqual([]);
    expect(diffBlocks(last(r.log.commits).before, last(r.log.commits).after).map((c) => c.op)).toEqual(["remove", "remove"]);
  });
  it("a tap on nothing commits nothing", () => {
    const r = rig("erase");
    tap(r, px(2, 2));
    expect(r.log.commits).toEqual([]);
  });
});
