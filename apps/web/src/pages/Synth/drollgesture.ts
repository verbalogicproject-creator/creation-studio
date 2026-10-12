// One finger on the drum roll's grid, as a small state machine with no DOM (like rollgesture.ts, which does the same for the piano roll):
//   tap        a step goes off, on, accent, off: the three-state cycle (an off step turns on, an on step turns accent, an accent step turns off)
//   drag       along a row paints: the FIRST cell's new state is painted on every cell the finger crosses (in that row), as ONE change
//   long press on a step opens its sheet (velocity, accent, delete, fill every 2, 4, 8): nothing is changed by the press itself
// Coordinates are plain pixels inside the grid (the row names are a column of their own), `scrollX` is how far the grid is scrolled sideways. A drag begins only after
// `slop` pixels, so a tap is never a tiny drag. Every number comes from droll.ts. A second finger (the page's scroll by bar) cancels the gesture.
import type { Note } from "@creation-studio/synth";
import { cellState, nextState, setStep, setSteps, type DrumEdit, type DrumRow, type StepState } from "./droll.ts";
import { beyondSlop, SLOP, type Pt } from "./grid.ts";

export const DROLL_SLOP = SLOP;

export type DrollContext = {
  rows: DrumRow[];
  stepW: number;
  rowH: number;
  scrollX: number;
  steps: number;
  stepBeats: number;
  lengthBeats: number;
  /** The notes of a channel in the pattern now. */
  notesOf: (channel: string) => Note[];
};

export type DrollOutput = {
  /** What to draw while the finger is down; undefined clears it. */
  draft: (edits: DrumEdit[] | undefined) => void;
  /** The gesture is done: the edits are ONE change. */
  commit: (label: string, edits: DrumEdit[]) => void;
  /** A step was switched on: hear its row (accented or not). */
  sound: (row: DrumRow, accent: boolean) => void;
  /** A long press on a step. */
  menu: (target: { row: DrumRow; step: number }) => void;
};

export type Cell = { row: number; step: number };

/** The cell under a point, or undefined outside the grid. */
export function cellAt(c: Pick<DrollContext, "rows" | "stepW" | "rowH" | "scrollX" | "steps">, p: Pt): Cell | undefined {
  const step = Math.floor((p.x + c.scrollX) / c.stepW), row = Math.floor(p.y / c.rowH);
  return p.x < 0 || p.y < 0 || step < 0 || step >= c.steps || row < 0 || row >= c.rows.length ? undefined : { row, step };
}

type State = { kind: "idle" } | { kind: "pending"; cell: Cell; at: Pt } | { kind: "painting"; row: number; state: StepState; steps: number[]; last: number };

export type DrollGesture = {
  down(p: Pt): void;
  move(p: Pt): void;
  up(p: Pt): void;
  cancel(): void;
  /** The finger has been held still on a step: open its sheet. True when it did. */
  longPress(): boolean;
  readonly active: boolean;
};

export function createDrollGesture(getContext: () => DrollContext, out: DrollOutput, slop = DROLL_SLOP): DrollGesture {
  let state: State = { kind: "idle" };
  const far = (a: Pt, b: Pt) => beyondSlop(a, b, slop);

  /** The edit that puts `steps` of a row into a state. */
  const edit = (c: DrollContext, rowIx: number, steps: readonly number[], to: StepState): DrumEdit[] => {
    const row = c.rows[rowIx]!;
    const before = c.notesOf(row.channel);
    return [{ channel: row.channel, before, after: setSteps(before, row, steps, c.stepBeats, to, c.lengthBeats) }];
  };
  const range = (a: number, b: number) => (a <= b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : Array.from({ length: a - b + 1 }, (_, i) => a - i));

  return {
    get active() {
      return state.kind !== "idle";
    },
    down(p) {
      const c = getContext();
      const cell = cellAt(c, p);
      state = cell === undefined ? { kind: "idle" } : { kind: "pending", cell, at: p };
    },
    move(p) {
      const c = getContext();
      const s = state;
      if (s.kind === "pending") {
        if (!far(s.at, p)) return;
        const row = c.rows[s.cell.row]!;
        const to = nextState(cellState(row, c.notesOf(row.channel), s.cell.step, c.stepBeats));
        state = { kind: "painting", row: s.cell.row, state: to, steps: [s.cell.step], last: s.cell.step };
        out.draft(edit(c, s.cell.row, [s.cell.step], to));
      }
      const t = state;
      if (t.kind !== "painting") return;
      // the cell under the finger, in the row the drag began on (the finger may wander up or down, the row stays)
      const cell = cellAt(c, { x: p.x, y: t.row * c.rowH + c.rowH / 2 });
      const step = cell?.step ?? (p.x + c.scrollX < 0 ? 0 : c.steps - 1);
      if (step === t.last) return;
      const steps = [...new Set([...t.steps, ...range(t.last, step)])];
      state = { ...t, steps, last: step };
      out.draft(edit(c, t.row, steps, t.state));
    },
    up() {
      const c = getContext();
      const s = state;
      state = { kind: "idle" };
      if (s.kind === "pending") {
        const row = c.rows[s.cell.row]!;
        const now = cellState(row, c.notesOf(row.channel), s.cell.step, c.stepBeats);
        const to = nextState(now);
        const before = c.notesOf(row.channel);
        out.commit(to === "off" ? "Clear a step" : to === "accent" ? "Accent a step" : "Add a step", [{ channel: row.channel, before, after: setStep(before, row, s.cell.step, c.stepBeats, to, c.lengthBeats) }]);
        if (to !== "off") out.sound(row, to === "accent");
        return;
      }
      if (s.kind === "painting") {
        out.draft(undefined);
        const row = c.rows[s.row]!;
        out.commit(s.state === "off" ? "Clear steps" : "Paint steps", edit(c, s.row, s.steps, s.state));
        if (s.state !== "off") out.sound(row, s.state === "accent");
      }
    },
    cancel() {
      if (state.kind === "painting") out.draft(undefined);
      state = { kind: "idle" };
    },
    longPress() {
      const s = state;
      if (s.kind !== "pending") return false;
      state = { kind: "idle" };
      out.menu({ row: getContext().rows[s.cell.row]!, step: s.cell.step });
      return true;
    },
  };
}
