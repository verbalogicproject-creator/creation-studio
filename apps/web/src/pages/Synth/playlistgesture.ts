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
import { LANE_H, beatAtX, blockEnd, clipFade, clipGainDb, clipGainY, deleteBlocks, laneAtY, moveBlocks, paintBlocks, patternOf, resizeBlocks, xOfBeat, type PView, type Placed } from "./playlist.ts";
import { beyondSlop, boxBounds, SLOP, DOUBLE_TAP_MS, GRIP, GRIP_MIN_WIDTH, snapGrid as snapTo, toggleId, type Pt } from "./grid.ts";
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

export type Hit = { id: string; lane: string; part: "body" | "end" | "fadeIn" | "fadeOut" | "gain" };

export { SLOP, DOUBLE_TAP_MS, GRIP, GRIP_MIN_WIDTH } from "./grid.ts";
/** The width of the end grip, and the narrowest block that has one (a narrower block moves wherever it is grabbed). */


/** The block under a point (the last one drawn wins where blocks overlap), and which part of it. */
export function hitBlock(c: Pick<GestureContext, "blocks" | "lanes" | "view"> & Partial<Pick<GestureContext, "song" | "selection">>, p: Pt): Hit | undefined {
  if (p.y < 0 || p.y >= c.lanes.length * LANE_H) return undefined;
  const lane = c.lanes[laneAtY(p.y, c.lanes.length)]!;
  // Selected clips draw above their neighbours (z-index 2); their handles must win there too.
  const blocks = c.selection?.length ? [...c.blocks.filter((b) => !c.selection!.includes(b.block.id)), ...c.blocks.filter((b) => c.selection!.includes(b.block.id))] : c.blocks;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i]!;
    if (b.lane !== lane) continue;
    const x0 = xOfBeat(c.view, b.block.start), x1 = xOfBeat(c.view, blockEnd(b.block));
    if (p.x < x0 || p.x > x1) continue;
    if (c.song && patternOf(c.song, b.block.pattern)?.kind === "audio") {
      const y = p.y % LANE_H;
      const fadeIn = x0 + Math.max(7, (b.block.fadeIn?.beats ?? 0) * c.view.ppb);
      const fadeOut = x1 - Math.max(7, (b.block.fadeOut?.beats ?? 0) * c.view.ppb);
      if (y >= 3 && y <= 19) {
        if (Math.abs(p.x - fadeIn) <= 8) return { id: b.block.id, lane, part: "fadeIn" };
        if (Math.abs(p.x - fadeOut) <= 8) return { id: b.block.id, lane, part: "fadeOut" };
      }
      if (p.x < x1 - 10 && Math.abs(y - clipGainY(b.block.gainDb)) <= 4) return { id: b.block.id, lane, part: "gain" };
    }
    return { id: b.block.id, lane, part: x1 - x0 >= GRIP_MIN_WIDTH && p.x > x1 - GRIP ? "end" : "body" };
  }
  return undefined;
}

/** The blocks a box over the lanes touches. */
export function blocksInBox(c: Pick<GestureContext, "blocks" | "lanes" | "view">, a: Pt, b: Pt): string[] {
  const { x0, x1, y0, y1 } = boxBounds(a, b);
  const l0 = laneAtY(y0, c.lanes.length), l1 = laneAtY(y1, c.lanes.length);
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
  | { kind: "moving" | "resizing" | "levels"; hit: Hit; at: Pt; before: Placed[]; grabbed: Placed; ids: string[]; offset: number }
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
  const far = (a: Pt, b: Pt) => beyondSlop(a, b, slop);

  const paintFor = (c: GestureContext, s: Extract<State, { kind: "paint" }>, to: number): Placed[] => (c.paint === undefined ? [] : paintBlocks(c.song, s.lane, c.paint, s.from, to, c.step));
  const compute = (c: GestureContext, s: Extract<State, { kind: "moving" | "resizing" | "levels" }>, p: Pt): Placed[] => {
    if (s.kind === "levels") {
      const block = { ...s.grabbed.block };
      if (s.hit.part === "gain") {
        const db = clipGainDb((block.gainDb ?? 0) + (s.at.y - p.y) * 0.5);
        if (db === 0) delete block.gainDb; else block.gainDb = db;
      } else if (s.hit.part === "fadeIn" || s.hit.part === "fadeOut") {
        const side = s.hit.part;
        const beats = snapTo((block[side]?.beats ?? 0) + (p.x - s.at.x) / c.view.ppb * (side === "fadeIn" ? 1 : -1), c.step);
        const fade = clipFade(block, side, beats);
        if (fade) block[side] = fade; else delete block[side];
      }
      return s.before.map((b) => b.block.id === block.id ? { ...b, block } : b);
    }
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
      // Audio double-click opens Properties in the view, including on touch. It must never delete first.
      const second = patternOf(c.song, grabbed.block.pattern)?.kind !== "audio" && lastTap !== undefined && lastTap.id === hit.id && now - lastTap.t < DOUBLE_TAP_MS && !far(lastTap.at, p);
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
        state = { kind: s.hit.part === "end" ? "resizing" : s.hit.part === "body" ? "moving" : "levels", hit: s.hit, at: s.at, before: s.before, grabbed: s.grabbed, ids, offset: s.offset };
        if (!s.wasSelected) out.select([s.hit.id]);
      }
      const t = state;
      if (t.kind === "moving" || t.kind === "resizing" || t.kind === "levels") out.draft(compute(c, t, p));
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
        if (s.hit.part === "gain" || s.hit.part === "fadeIn" || s.hit.part === "fadeOut") { lastTap = undefined; return; }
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
      if (s.kind === "moving" || s.kind === "resizing" || s.kind === "levels") {
        const final = compute(c, s, p);
        out.draft(undefined);
        out.commit(s.kind === "moving" ? "Move blocks" : s.kind === "resizing" ? "Resize blocks" : s.hit.part === "gain" ? "Clip gain" : "Clip fade", s.before, final);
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
