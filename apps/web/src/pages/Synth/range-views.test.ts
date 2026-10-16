import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Workspace } from "@creation-studio/synth";
import type { StateCreator } from "zustand/vanilla";
vi.mock("react", async (actual) => {
  const react = await actual<typeof import("react")>();
  const overrides = {
    ...(await import("../page-test-support.ts")).hooks,
    useMemo: <T>(fn: () => T) => fn(),
    useCallback: <T>(fn: T) => fn,
    useSyncExternalStore: <T>(_subscribe: unknown, snapshot: () => T) => snapshot(),
  };
  return { ...react, ...overrides };
});
// Zustand is an external dependency, so its React import is outside Vitest's React mock.
// Give the offline harness selector access to the real vanilla stores instead.
vi.mock("zustand", async (actual) => {
  const module = await actual<typeof import("zustand")>();
  const { createStore } = await import("zustand/vanilla");
  const useStore = <T, U>(store: { getState: () => T }, select: (s: T) => U) => select(store.getState());
  const create = <T>(init?: StateCreator<T>) => {
    const bind = (fn: StateCreator<T>) => {
      const store = createStore<T>(fn);
      return Object.assign((select: (s: T) => unknown) => useStore(store, select), store);
    };
    return init ? bind(init) : bind;
  };
  return { ...module, create, useStore };
});
import { elements, renderPage, resetPage } from "../page-test-support.ts";
import { getSelection, selectRange } from "../../desk/selection.ts";
import { workspaceStore } from "../../desk/workspace.ts";
import { PlaylistView } from "./parts/PlaylistView.tsx";
import { RollView } from "./parts/RollView.tsx";
import { Ruler } from "./parts/RollGrid.tsx";
import { setPlaylist } from "./playlistui.ts";
import { resetRoll, setRoll } from "./rollui.ts";
import { notesOf } from "./roll.ts";
import { synthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
const target = { setPointerCapture: vi.fn(), getBoundingClientRect: () => ({ left: 0, top: 0 }), closest: () => null };
const pointer = (x: number) => ({ pointerId: 1, button: 0, pointerType: "mouse", clientX: x, clientY: 0, altKey: false, currentTarget: target });
const page = () => renderPage(() => PlaylistView({ desktop: true, onOpen: vi.fn() }));
const ctl = (tree: ReturnType<typeof page>, id: string) => {
  const el = elements(tree).find((e) => (e.props["data-ctl"] ?? e.props.ctl) === id);
  if (!el) throw new Error(`Missing control ${id}`);
  return el;
};
beforeEach(() => {
  const song = psyTemplate(); song.sections = [{ id: "intro", name: "Intro", role: "intro", start: 0, length: 8, locked: false }];
  synthStore.getState().loadSong(song, { sync: "memory" }); workspaceStore.getState().load(Workspace.parse({}));
  setPlaylist({ view: { x: 0, ppb: 20 }, snap: "bar", selected: [] }); resetRoll();
});
afterEach(resetPage);
it("the actual playlist ruler drag enables the snapped loop without undo; Escape clears it", () => {
  const ruler = ctl(page(), "playlist.ruler");
  ruler.props.onPointerDown(pointer(5)); ruler.props.onPointerMove(pointer(158)); ruler.props.onPointerUp(pointer(158));
  expect(getSelection().range).toEqual({ start: 0, end: 8 });
  expect(synthStore.getState().song.loop).toEqual({ enabled: true, start: 0, end: 8 });
  expect(synthStore.getState().undoStack).toHaveLength(0);
  expect(ctl(page(), "playlist.range").props["data-range-end"]).toBe(8);
  ctl(page(), "playlist").props.onKeyDown({ key: "Escape", target, preventDefault: vi.fn(), stopPropagation: vi.fn() });
  expect(getSelection().range).toBeUndefined(); expect(synthStore.getState().song.loop.enabled).toBe(false);
  expect(synthStore.getState().undoStack).toHaveLength(0);
  // Escape also cancels an in-flight drag: release must not recreate the range.
  const next = ctl(page(), "playlist.ruler");
  next.props.onPointerDown(pointer(0)); next.props.onPointerMove(pointer(158));
  ctl(page(), "playlist").props.onKeyDown({ key: "Escape", target, preventDefault: vi.fn(), stopPropagation: vi.fn() });
  next.props.onPointerUp(pointer(158));
  expect(getSelection().range).toBeUndefined();
});
it("a real section click selects its time span quietly", () => {
  const section = ctl(page(), "playlist.section.intro");
  const name = elements(section).find((el) => el.type === "button")!;
  name.props.onClick();
  expect(getSelection().range).toEqual({ start: 0, end: 8 });
  expect(synthStore.getState().song.loop.enabled).toBe(true);
  expect(synthStore.getState().undoStack).toHaveLength(0);
});
it("loop handle keyboard changes also select quietly, and cancellation leaves the selection alone", () => {
  selectRange({ start: 0, end: 8 });
  ctl(page(), "playlist.loop.end").props.onKeyDown({ key: "ArrowRight", preventDefault: vi.fn() });
  expect(getSelection().range).toEqual({ start: 0, end: 12 });
  const ruler = ctl(page(), "playlist.ruler");
  ruler.props.onPointerDown(pointer(0)); ruler.props.onPointerMove(pointer(400)); ruler.props.onPointerCancel();
  expect(getSelection().range).toEqual({ start: 0, end: 12 });
  expect(synthStore.getState().undoStack).toHaveLength(0);
});
it("roll ruler range buttons edit notes once; its Escape keeps the playlist loop", () => {
  selectRange({ start: 16, end: 24 });
  setRoll({ pattern: "roll", channel: "bass", view: { x: 0, y: 40, ppb: 40, rowPx: 16 } });
  const rollPage = () => renderPage(() => RollView({}));
  const tree = rollPage();
  const ruler = elements(tree).find((el) => elements(el.props.children).some((child) => child.type === Ruler) && typeof el.props.onPointerDown === "function")!;
  ruler.props.onPointerDown(pointer(0)); ruler.props.onPointerMove(pointer(40)); ruler.props.onPointerUp(pointer(40));
  expect(synthStore.getState().undoStack).toHaveLength(0);
  const ref = { pattern: "roll", channel: "bass" }, before = notesOf(synthStore.getState().song, ref);
  const button = ctl(rollPage(), "roll.range.duplicate"); button.props.onClick();
  expect(synthStore.getState().undoStack).toHaveLength(1);
  expect(notesOf(synthStore.getState().song, ref).length).toBeGreaterThan(before.length);
  const escape = { key: "Escape", target, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() };
  ctl(rollPage(), "roll").props.onKeyDown(escape);
  expect(elements(rollPage()).some((el) => el.props["data-ctl"] === "roll.range.actions")).toBe(false);
  expect(getSelection().range).toEqual({ start: 16, end: 24 });
  expect(synthStore.getState().song.loop.enabled).toBe(true);
});

it("the mounted slice tool submits slice_range with one replay prefix", () => {
  const edit = vi.spyOn(synthStore.getState(), "edit");
  const tree = renderPage(() => PlaylistView({ desktop: true, specialTool: "slice", onOpen: vi.fn() }));
  ctl(tree, "playlist.lanes").props.onPointerDown(pointer(80));
  expect(edit).toHaveBeenCalledExactlyOnceWith("Slice clip", [{ op: "slice_range", start: 4, end: 64, lanes: ["L1"], blocks: [expect.any(String)], carryTails: true, idPrefix: expect.stringMatching(/^range-[0-9a-f-]+$/) }]);
  expect(synthStore.getState().undoStack).toHaveLength(1);
  edit.mockRestore();
});
