// What the Roll view remembers while the tab is open: which pattern and track it edits, the tool, the grid and the other settings, the selection, the
// clipboard, and where it is scrolled and zoomed. Page-side only: none of it is in the song, so none of it is undoable (the NOTES are). zustand selectors
// elsewhere return primitives or memoised values.
import { create } from "zustand";
import type { ArpPattern, Clip, GridId, View } from "./roll.ts";
import type { Tool } from "./rollgesture.ts";

export type Lane = "velocity" | "slide" | "accent";
export type StampKind = "off" | "chord" | "arp";

export type RollMemory = {
  /** The pattern and track being edited; undefined until the view picks the first ones. */
  pattern: string | undefined;
  /** The block the roll was opened from (the playlist's Open): the playhead follows that block. Cleared when another pattern is chosen. */
  block: string | undefined;
  channel: string | undefined;
  tool: Tool;
  grid: GridId;
  /**
   * The length a tap places, in cells of the grid, per track (a count may be a fraction: a half, or Short). A track not listed has `defaultDrawCells`. The last note
   * touched sets it (as in FL Studio). Page-side roll memory.
   */
  lengthBy: Record<string, number>;
  snap: boolean;
  fine: boolean;
  /** Taps land only on scale notes. */
  lock: boolean;
  /** Show only the scale's rows (and rows that hold a note). */
  fold: boolean;
  ghosts: boolean;
  lane: Lane;
  stamp: StampKind;
  chord: string;
  inversion: number;
  arp: ArpPattern;
  arpRate: GridId;
  /** How long an arp stamp runs, in bars... counted in grid cells of the arp's own rate. */
  arpCells: number;
  selected: string[];
  clip: Clip | undefined;
  /** Scroll and zoom; undefined until the grid has a size to start from. */
  view: View | undefined;
  /** Quantise strength, 0..1. */
  strength: number;
  /** The 303 feel the user set per track (page-side for now); a track not listed here has `feelDefault` (on for the Acid). */
  feel: Record<string, boolean>;
};

export const ROLL_DEFAULTS: RollMemory = {
  pattern: undefined,
  block: undefined,
  channel: undefined,
  tool: "draw",
  grid: "1/16",
  lengthBy: {},
  snap: true,
  fine: false,
  lock: false,
  fold: false,
  ghosts: true,
  lane: "velocity",
  stamp: "off",
  chord: "min",
  inversion: 0,
  arp: "up",
  arpRate: "1/16",
  arpCells: 8,
  selected: [],
  clip: undefined,
  view: undefined,
  strength: 1,
  feel: {},
};

export const useRoll = create<RollMemory>()(() => ({ ...ROLL_DEFAULTS }));
export const setRoll = (patch: Partial<RollMemory>) => useRoll.setState(patch);
export const resetRoll = () => useRoll.setState({ ...ROLL_DEFAULTS });
