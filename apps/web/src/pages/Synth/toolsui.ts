// Which tool rows are folded away, per view. The piano roll's tool rows once took half of a phone's screen, so each roll has ONE "Tools" key that folds them (the
// tool keys stay), and the choice is remembered per view: in memory while the tab is open and, where the browser lets it, in localStorage (wrapped in try/catch, and the
// page works without it). A pure state function (`toggled`) and a small zustand store, so a test drives it without a browser.
import { create } from "zustand";

export type ToolsView = "roll" | "droll";
export type ToolsOpen = Record<ToolsView, boolean>;

/** The piano roll starts open (it always was); the drum roll starts folded (its grid is the point and the screen is small). */
export const TOOLS_DEFAULT: ToolsOpen = { roll: true, droll: false };
export const TOOLS_STORAGE_KEY = "cs.synth.tools";

/** The next state when `view` is opened or folded. */
export const toggled = (open: ToolsOpen, view: ToolsView, to?: boolean): ToolsOpen => ({ ...open, [view]: to ?? !open[view] });

/** What was remembered, read defensively: anything that is not an object of booleans is ignored, a missing view keeps its default. */
export function parseTools(raw: string | null | undefined): ToolsOpen {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<Record<ToolsView, unknown>> | null;
    return { roll: typeof v?.roll === "boolean" ? v.roll : TOOLS_DEFAULT.roll, droll: typeof v?.droll === "boolean" ? v.droll : TOOLS_DEFAULT.droll };
  } catch {
    return { ...TOOLS_DEFAULT };
  }
}

function load(): ToolsOpen {
  try {
    return parseTools(globalThis.localStorage?.getItem(TOOLS_STORAGE_KEY));
  } catch {
    return { ...TOOLS_DEFAULT };
  }
}
function save(open: ToolsOpen) {
  try {
    globalThis.localStorage?.setItem(TOOLS_STORAGE_KEY, JSON.stringify(open));
  } catch {
    /* private window, blocked site data: the choice lasts for this visit only */
  }
}

export const useTools = create<{ open: ToolsOpen }>()(() => ({ open: load() }));
export function setToolsOpen(view: ToolsView, to?: boolean) {
  const open = toggled(useTools.getState().open, view, to);
  useTools.setState({ open });
  save(open);
}
/** For tests: back to the defaults without touching storage. */
export const resetTools = () => useTools.setState({ open: { ...TOOLS_DEFAULT } });
