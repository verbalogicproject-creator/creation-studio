// What the Drums tab remembers about the drum roll while the tab is open: Pads or Roll, the grid, the selected row, the page of steps shown. Page-side only; the NOTES are
// the song's. The pattern being edited is the piano roll's (`useRoll.pattern`), so both rolls always work on the same one.
import { create } from "zustand";
import type { GridId } from "./roll.ts";

export type DrumsView = "pads" | "roll";

export type DrollMemory = {
  view: DrumsView;
  /** The step length: 1/8, 1/16, 1/32 or a triplet. */
  grid: GridId;
  /** The row the tools act on (`kick`, `pad1` ...): the last row name touched. */
  row: string;
  /** Which page of 16 steps is shown, from 0. */
  page: number;
};

export const DROLL_GRIDS: readonly GridId[] = ["1/8", "1/16", "1/32", "1/8T", "1/16T", "1/32T"];
export const DROLL_DEFAULTS: DrollMemory = { view: "pads", grid: "1/16", row: "pad1", page: 0 };

export const useDroll = create<DrollMemory>()(() => ({ ...DROLL_DEFAULTS }));
export const setDroll = (patch: Partial<DrollMemory>) => useDroll.setState(patch);
export const resetDroll = () => useDroll.setState({ ...DROLL_DEFAULTS });

/** The steps shown at a time: a page is 16 steps (a bar of 1/16), or fewer when the pattern has fewer. */
export const PAGE_STEPS = 16;
export const pageCount = (steps: number): number => Math.max(1, Math.ceil(steps / PAGE_STEPS));
export const pageRange = (steps: number, page: number): { from: number; count: number } => {
  const p = Math.min(Math.max(0, page), pageCount(steps) - 1);
  return { from: p * PAGE_STEPS, count: Math.min(PAGE_STEPS, steps - p * PAGE_STEPS) };
};
