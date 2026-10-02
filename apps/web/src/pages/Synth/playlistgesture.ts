// One finger on the playlist's lanes, as a small state machine with no DOM (the method of rollgesture.ts): pointer down, move, up (and cancel, when a second finger
// arrives) go in as plain coordinates relative to the lanes area; what to draw (a draft of the blocks, the selection, a selection box) and what to commit (ONE change per
// gesture) come out as callbacks. The view owns the pointers and the two-finger scroll and zoom; this owns what a single finger MEANS in each tool:
//   Paint   a tap puts one copy of the chosen pattern on that lane at the snapped start; a drag paints copies end to end to the right; a copy that would land on an occupied
//           span of the lane is skipped (painting never stacks); on an existing block Paint works as Select
//   Select  a tap selects (a tap on a selected block lets go of it), a drag on a block moves the selection (time and lane), an end grip (22 px, on a block 44 px or wider)
//           changes its length (past the pattern's length the pattern repeats), a drag on empty space draws a selection box; a long press on a block opens its menu
//   Both    a second tap on the same block within 300 ms deletes it (one change); a block placed less than 300 ms ago ignores that second tap, so a double tap on empty space
//           leaves one block
//   Erase   a tap or a swipe removes the blocks the finger crosses, as one change
// A drag begins only after `slop` pixels, so a tap is never a tiny drag.
import { LANE_H, beatAtX, blockEnd, deleteBlocks, laneAtY, moveBlocks, paintBlocks, resizeBlocks, snapTo, xOfBeat, type PView, type Placed } from "./playlist.ts";
import type { Pt } from "./roll.ts";
import { toggleId } from "./roll.ts";
import type { Song } from "@creation-studio/synth";

export type Tool = "paint" | "select" | "erase";

export type GestureContext = {
  tool: Tool;
  song: Song;
  blocks: Placed[];
  /** The lane ids, top to bottom. */
  lanes: string[];
  selection: string[];
  view: PView;
  /** The snap step in beats. */
  step: number;
  /** The pattern Paint puts down (its id and one pass in beats); undefined until one is chosen. */
  paint: { id: string; length: number } | undefined;
};

export type GestureOutput = {
  /** The blocks to draw while the finger is down; undefined clears the draft. */
  draft: (blocks: Placed[] | undefined) => void;
  select: (ids: string[]) => void;
  box: (box: { a: Pt; b: Pt } | undefined) => void;
  /** The gesture is done: `before` and `after` are all the blocks of the song. The caller turns the difference into one envelope (diffBlocks). */
  commit: (label: string, before: Placed[], after: Placed[]) => void;
  /** A long press on a block: the block, the blocks the menu acts on (the selection when the block is in it, else just the block), and the selection before the press. */
  menu?: (target: { id: string; lane: string; ids: string[]; selection: string[] }) => void;
};

export type Hit = { id: string; lane: string; part: "body" | "end" };

export const SLOP = 6;
export const DOUBLE_TAP_MS = 300;
/** The width of the end grip, and the narrowest block that has one (a narrower block moves wherever it is grabbed). */
export const GRIP = 22;
export const GRIP_MIN_WIDTH = 44;

/** The block under a point (the last one drawn wins where blocks overlap), and which part of it. */
export function hitBlock(c: Pick<GestureContext, "blocks" | "lanes" | "view">, p: Pt): Hit | undefined {
  if (p.y < 0 || p.y >= c.lanes.length * LANE_H) return undefined;
  const lane = c.lanes[laneAtY(p.y, c.lanes.length)]!;
  for (let i = c.blocks.length - 1; i >= 0; i--) {
    const b = c.blocks[i]!;
    if (b.lane !== lane) continue;
    const x0 = xOfBeat(c.view, b.block.start), x1 = xOfBeat(c.view, blockEnd(b.block));
    if (p.x < x0 || p.x > x1) continue;
    return { id: b.block.id, lane, part: x1 - x0 >= GRIP_MIN_WIDTH && p.x > x1 - GRIP ? "end" : "body" };
  }
  return undefined;
}

/** The blocks a box over the lanes touches. */
export function blocksInBox(c: Pick<GestureContext, "blocks" | "lanes" | "view">, a: Pt, b: Pt): string[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
  const l0 = laneAtY(Math.min(a.y, b.y), c.lanes.length), l1 = laneAtY(Math.max(a.y, b.y), c.lanes.length);
  return c.blocks
    .filter((p) => {
      const i = c.lanes.indexOf(p.lane);
      return i >= l0 && i <= l1 && xOfBeat(c.view, blockEnd(p.block)) >= x0 && xOfBeat(c.view, p.block.start) <= x1;
    })
    .map((p) => p.block.id);
}

type State =
  | { kind: "idle" }
  | { kind: "erase"; ids: Set<string> }
  | { kind: "paint"; lane: string; from: number; to: number; at: Pt; before: Placed[]; made: Placed[] }
  | { kind: "pending"; hit: Hit; at: Pt; before: Placed[]; grabbed: Placed; wasSelected: boolean; selectionAtDown: string[]; offset: number; second: boolean }
  | { kind: "moving" | "resizing"; hit: Hit; at: Pt; before: Placed[]; grabbed: Placed; ids: string[]; offset: number }
  | { kind: "boxing"; at: Pt; moved: boolean };

export type Gesture = {
  down(p: Pt, mods?: { toggle?: boolean }): void;
  move(p: Pt): void;
  up(p: Pt): void;
  /** Another finger came down, or the browser took the touch: drop the draft, commit nothing. */
  cancel(): void;
  /** The finger has been held still on a block: open its menu (or add it to the selection when there is no menu). True when it did. */
  longPress(): boolean;
  readonly active: boolean;
  readonly pendingOnBlock: boolean;
};

/** `clock` is the time in ms (injected, so a test passes its own): it times the double tap. */
export function createGesture(getContext: () => GestureContext, out: GestureOutput, slop = SLOP, clock: () => number = () => Date.now()): Gesture {
  let state: State = { kind: "idle" };
  let lastTap: { id: string; at: Pt; t: number } | undefined;
  let lastPlaced: { ids: string[]; t: number } | undefined;
  const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) > slop;

  const paintFor = (c: GestureContext, s: Extract<State, { kind: "paint" }>, to: number): Placed[] => (c.paint === undefined ? [] : paintBlocks(c.song, s.lane, c.paint, s.from, to, c.step));
  const compute = (c: GestureContext, s: Extract<State, { kind: "moving" | "resizing" }>, p: Pt): Placed[] => {
    if (s.kind === "resizing") return resizeBlocks(s.before, s.ids, snapTo(beatAtX(c.view, p.x), c.step) - blockEnd(s.grabbed.block), c.step);
    const start = snapTo(beatAtX(c.view, p.x) - s.offset, c.step);
    return moveBlocks(s.before, s.ids, start - s.grabbed.block.start, laneAtY(p.y, c.lanes.length) - c.lanes.indexOf(s.grabbed.lane), c.lanes);
  };

  return {
    get active() {
      return state.kind !== "idle";
    },
    get pendingOnBlock() {
      return state.kind === "pending";
    },
    down(p, mods = {}) {
      const c = getContext();
      state = { kind: "idle" };
      const hit = hitBlock(c, p);
      if (c.tool === "erase") {
        const ids = new Set<string>(hit === undefined ? [] : [hit.id]);
        state = { kind: "erase", ids };
        if (ids.size > 0) out.draft(deleteBlocks(c.blocks, [...ids]));
        return;
      }
      if (hit === undefined) {
        if (c.tool === "paint") {
          if (c.paint === undefined || p.y < 0 || p.y >= c.lanes.length * LANE_H) return;
          const lane = c.lanes[laneAtY(p.y, c.lanes.length)]!;
          const from = beatAtX(c.view, p.x);
          const s = { kind: "paint" as const, lane, from, to: from, at: p, before: c.blocks, made: [] as Placed[] };
          const made = paintFor(c, s, from);
          state = { ...s, made };
          out.draft([...c.blocks, ...made]);
          out.select(made.map((m) => m.block.id));
        } else state = { kind: "boxing", at: p, moved: false };
        return;
      }
      const grabbed = c.blocks.find((b) => b.block.id === hit.id)!;
      if (mods.toggle === true) {
        out.select(toggleId(c.selection, hit.id));
        return;
      }
      const now = clock();
      // A block a tap placed a moment ago ignores the next tap (a double tap on empty space must leave one block, not delete it).
      if (lastPlaced !== undefined && lastPlaced.ids.includes(hit.id) && now - lastPlaced.t < DOUBLE_TAP_MS) return;
      const second = lastTap !== undefined && lastTap.id === hit.id && now - lastTap.t < DOUBLE_TAP_MS && !far(lastTap.at, p);
      const selectionAtDown = [...c.selection];
      const wasSelected = selectionAtDown.includes(hit.id);
      if (!wasSelected && !second) out.select([hit.id]);
      state = { kind: "pending", hit, at: p, before: c.blocks, grabbed, wasSelected, selectionAtDown, offset: beatAtX(c.view, p.x) - grabbed.block.start, second };
    },

    move(p) {
      const c = getContext();
      const s = state;
      if (s.kind === "erase") {
        const hit = hitBlock(c, p);
        if (hit !== undefined && !s.ids.has(hit.id)) {
          s.ids.add(hit.id);
          out.draft(deleteBlocks(c.blocks, [...s.ids]));
        }
        return;
      }
      if (s.kind === "paint") {
        if (!far(s.at, p) && s.made.length > 0) return;
        const to = beatAtX(c.view, p.x);
        const made = paintFor(c, s, to);
        state = { ...s, to, made };
        out.draft([...s.before, ...made]);
        out.select(made.map((m) => m.block.id));
        return;
      }
      if (s.kind === "boxing") {
        if (!s.moved && !far(s.at, p)) return;
        state = { ...s, moved: true };
        out.box({ a: s.at, b: p });
        out.select(blocksInBox(c, s.at, p));
        return;
      }
      if (s.kind === "pending") {
        if (!far(s.at, p)) return;
        const ids = s.wasSelected ? s.selectionAtDown : [s.hit.id];
        state = { kind: s.hit.part === "end" ? "resizing" : "moving", hit: s.hit, at: s.at, before: s.before, grabbed: s.grabbed, ids, offset: s.offset };
        if (!s.wasSelected) out.select([s.hit.id]);
      }
      const t = state;
      if (t.kind === "moving" || t.kind === "resizing") out.draft(compute(c, t, p));
    },

    up(p) {
      const c = getContext();
      const s = state;
      state = { kind: "idle" };
      if (s.kind === "erase") {
        out.draft(undefined);
        if (s.ids.size > 0) out.commit(s.ids.size === 1 ? "Erase a block" : "Erase blocks", c.blocks, deleteBlocks(c.blocks, [...s.ids]));
        return;
      }
      if (s.kind === "paint") {
        out.draft(undefined);
        const made = s.made;
        if (made.length > 0) {
          out.commit(made.length === 1 ? "Paint a block" : "Paint blocks", s.before, [...s.before, ...made]);
          lastPlaced = { ids: made.map((m) => m.block.id), t: clock() };
        }
        out.select(made.map((m) => m.block.id));
        return;
      }
      if (s.kind === "boxing") {
        out.box(undefined);
        if (!s.moved) out.select([]);
        return;
      }
      if (s.kind === "pending") {
        if (s.second) {
          // the second tap of a double tap: the block goes, as one change, and leaves the selection
          lastTap = undefined;
          out.commit("Delete block", c.blocks, deleteBlocks(c.blocks, [s.hit.id]));
          out.select(s.selectionAtDown.filter((id) => id !== s.hit.id));
          return;
        }
        // a tap: a selected block lets go (a single one) or becomes the only one (in a group); the next tap on it may be the second of a double tap
        lastTap = { id: s.hit.id, at: s.at, t: clock() };
        if (s.wasSelected) out.select(s.selectionAtDown.length > 1 ? [s.hit.id] : []);
        return;
      }
      if (s.kind === "moving" || s.kind === "resizing") {
        const final = compute(c, s, p);
        out.draft(undefined);
        out.commit(s.kind === "moving" ? "Move blocks" : "Resize blocks", s.before, final);
      }
    },

    cancel() {
      if (state.kind !== "idle") {
        out.draft(undefined);
        out.box(undefined);
      }
      state = { kind: "idle" };
    },

    longPress() {
      const s = state;
      if (s.kind !== "pending") return false;
      state = { kind: "idle" };
      lastTap = undefined;
      if (out.menu === undefined) {
        out.select(toggleId(s.selectionAtDown, s.hit.id));
        return true;
      }
      out.menu({ id: s.hit.id, lane: s.hit.lane, ids: s.wasSelected ? s.selectionAtDown : [s.hit.id], selection: s.selectionAtDown });
      return true;
    },
  };
}
