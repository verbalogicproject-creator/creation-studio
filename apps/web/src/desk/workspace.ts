import { director } from "../debug/director.ts";
import { useGlassboxTarget } from "./glassbox/selection.ts";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { Workspace, WindowState, pruneWorkspace, type Song, type WindowRef, type NodeAddress } from "@creation-studio/synth";
import { WINDOWS, type WindowType, type OpenPlugin } from "./registry.ts";
import { dockAfterReload } from "./detach.ts";
import { MIN_WINDOW, builtinLayout, clampRect, tileWindows, type Bench, type BuiltinLayout, type Rect } from "./layout.ts";

/**
 * Face windows waiting to fit their face: a Plugin or Instrument window opens at the registry's size, then its frame
 * measures the face and sets the height once (and again after a face-size change). Session-only: a saved or
 * user-resized layout is never refitted on reload.
 */
const fitPending = new Set<string>();
export const wantsFaceFit = (id: string): boolean => fitPending.has(id);
export const faceFitted = (id: string): void => { fitPending.delete(id); anchors.delete(id); };
/** An instrument window opened beside an editor remembers the editor, so the face-fit growth never pushes it back over. */
const anchors = new Map<string, string>();
const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Where a window of this size goes beside its opener: right when it fits, else below, else left; shrunk to the free room when nothing fits at full size. Never over the opener unless the bench has no room at all. */
export function placeBeside(opener: Rect, size: { w: number; h: number }, bench: Bench): Rect {
  const gap = 8, min = MIN_WINDOW;
  const rightX = opener.x + opener.w + gap, belowY = opener.y + opener.h + gap;
  const sides = [
    { room: { w: bench.w - rightX, h: bench.h }, at: (w: number, h: number): Rect => ({ x: rightX, y: Math.min(opener.y, Math.max(0, bench.h - h)), w, h }) },
    { room: { w: bench.w, h: bench.h - belowY }, at: (w: number, h: number): Rect => ({ x: Math.min(opener.x, Math.max(0, bench.w - w)), y: belowY, w, h }) },
    { room: { w: opener.x - gap, h: bench.h }, at: (w: number, h: number): Rect => ({ x: opener.x - gap - w, y: Math.min(opener.y, Math.max(0, bench.h - h)), w, h }) },
  ];
  const full = sides.find((side) => side.room.w >= size.w && side.room.h >= size.h);
  if (full) return full.at(size.w, size.h);
  const shrunk = sides.find((side) => side.room.w >= min.w && side.room.h >= min.h);
  if (shrunk) return shrunk.at(Math.min(size.w, shrunk.room.w), Math.min(size.h, shrunk.room.h));
  // No side has room even at the minimum: open at the minimum, so the face covers as little of its editor as it can.
  return clampRect({ x: rightX, y: opener.y, w: min.w, h: min.h }, bench);
}

export type WorkspaceStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void };
const browserStorage: WorkspaceStorage = {
  getItem(key) { try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; } },
  setItem(key, value) { try { globalThis.localStorage?.setItem(key, value); } catch { /* Keep the layout in memory when browser storage is blocked. */ } },
};
export const workspaceKey = (id: string) => `creation-studio.desk.workspace.${encodeURIComponent(id)}`;
const blank = () => Workspace.parse({});
function singleEditors(ws: Workspace): Workspace {
  const keep = new Map<string, string>();
  for (const win of [...ws.windows].sort((a, b) => a.z - b.z)) if (win.type === "roll" || win.type === "steps") keep.set(win.type, win.id);
  const windows = ws.windows.filter((win) => !keep.has(win.type) || keep.get(win.type) === win.id);
  const oldFocus = ws.windows.find((w) => w.id === ws.focused);
  return { ...ws, windows, focused: oldFocus && keep.has(oldFocus.type) ? keep.get(oldFocus.type) : ws.focused };
}
function read(storage: WorkspaceStorage, id: string): Workspace {
  const raw = storage.getItem(workspaceKey(id));
  if (raw === null) return blank();
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return blank(); }
  const parsed = Workspace.safeParse(json);
  return parsed.success ? { ...singleEditors(parsed.data), browserWidth: Math.max(240, Math.min(264, parsed.data.browserWidth)) } : blank();
}

type WorkspaceActions = {
  songId: string | undefined;
  bench: Bench;
  problem: string | undefined;
  /** Windows that were detached when the workspace was saved: they come back docked and offer to open in their own window. */
  reopen: string[];
  switchSong(id: string | undefined, song?: Song): void;
  reconcile(song: Song): void;
  load(ws: Omit<Workspace, "selection" | "keymap"> & Partial<Pick<Workspace, "selection" | "keymap">>): void;
  open(type: WindowType, ref?: WindowRef): string;
  setSelection(selection: Workspace["selection"]): void;
  focus(id: string | undefined): void;
  close(id: string): void;
  minimise(id: string): void;
  restore(id: string): void;
  maximise(id: string): void;
  /** The window is shown in its own browser window (the popup is opened by detach.ts, from the click). */
  detach(id: string): void;
  /** The popup closed or the user chose Bring back: the window is docked again. */
  attach(id: string): void;
  /** Forget the offer to reopen a window in its own window. */
  forgetReopen(id: string): void;
  /** A plugin or instrument window's face scale (plugin-spec: 1, 1.25, 1.5 or 2). */
  setScale(id: string, scale: 1 | 1.25 | 1.5 | 2): void;
  geometry(id: string, rect: Rect): void;
  setBench(bench: Bench): void;
  browserWidthTo(width: number): void;
  cycleCables(): void;
  toggleSnap(): void;
  tile(): void;
  layout(kind: BuiltinLayout): void;
  saveLayout(name: string): void;
  applyLayout(name: string, song?: Song): void;
};
export type WorkspaceStoreState = Workspace & WorkspaceActions;
/** Only the schema fields travel to localStorage or a project file. */
export const snapshotOf = (s: Workspace): Workspace => Workspace.parse({ version: s.version, windows: s.windows, focused: s.focused, layouts: s.layouts, cableMode: s.cableMode, browserWidth: s.browserWidth, snap: s.snap, selection: s.selection, keymap: s.keymap });

export function createWorkspaceStore(storage: WorkspaceStorage = browserStorage) {
  const store = createStore<WorkspaceStoreState>()((set, get) => ({
    ...blank(), songId: undefined, bench: { w: 1000, h: 640 }, problem: undefined, reopen: [],
    switchSong(id, song) {
      if (get().songId === id) { if (song) get().reconcile(song); return; }
      const docked = dockAfterReload(id === undefined ? blank() : read(storage, id)), ws = docked.workspace;
      set({ ...(song ? pruneWorkspace(ws, song) : ws), focused: ws.focused, songId: id, problem: undefined, reopen: docked.reopen });
      if (song) get().reconcile(song);
    },
    reconcile(song) { const pruned = pruneWorkspace(snapshotOf(get()), song); set({ ...pruned, focused: pruned.focused }); },
    load(ws) {
      const docked = dockAfterReload(singleEditors(Workspace.parse(ws))), parsed = docked.workspace;
      set({ ...parsed, browserWidth: Math.max(240, Math.min(264, parsed.browserWidth)), focused: parsed.focused, problem: undefined, reopen: docked.reopen });
      get().setBench(get().bench);
    },
    setSelection(selection) { set({ selection }); },
    open(type, ref = { kind: "song" }) {
      if ((type === "roll" || type === "steps") && ref.kind === "song" && get().selection.pattern) ref = { kind: "pattern", id: get().selection.pattern! };
      const def = WINDOWS.find((w) => w.type === type);
      if (!def) throw new Error(`Unknown window type: ${type}`);
      const old = get().windows.find((w) => w.type === type && (!def.multi || type === "roll" || type === "steps" || JSON.stringify(w.ref) === JSON.stringify(ref)));
      const opener = get().windows.find((w) => w.id === get().focused);
      const placed = (size: { w: number; h: number }) => type === "instrument" && opener && !opener.maximised ? placeBeside(opener, size, get().bench) : undefined;
      if (old) {
        const position = opener?.id !== old.id ? placed({ w: old.w, h: old.h }) : undefined;
        set({ windows: get().windows.map((w) => w.id === old.id ? { ...w, ...(position ? clampRect({ ...old, ...position }, get().bench) : {}), ref, minimised: false } : w) });
        if (position && opener) anchors.set(old.id, opener.id);
        get().focus(old.id); return old.id;
      }
      const position = placed(def.size);
      const id = `win-${crypto.randomUUID()}`;
      const offset = (get().windows.length % 8) * 24;
      const window = WindowState.parse({ id, type, ref, ...clampRect(position ?? { x: offset, y: offset, ...def.size }, get().bench), z: Math.max(0, ...get().windows.map((w) => w.z)) + 1 });
      set({ windows: [...get().windows, window], focused: id });
      if (type === "plugin" || type === "instrument") fitPending.add(id);
      if (position && opener) anchors.set(id, opener.id);
      return id;
    },
    focus(id) {
      if (id !== undefined && !get().windows.some((w) => w.id === id)) throw new Error(`Window ${id} is not open.`);
      // Renumber to keep a long-lived session's stacking order bounded.
      const ordered = [...get().windows].sort((a, b) => a.z - b.z).filter((w) => w.id !== id);
      const focused = get().windows.find((w) => w.id === id);
      set({ focused: id, windows: [...ordered, ...(focused ? [focused] : [])].map((w, z) => ({ ...w, z })) });
    },
    close(id) { set({ windows: get().windows.filter((w) => w.id !== id), focused: get().focused === id ? undefined : get().focused }); },
    restore(id) { set({ windows: get().windows.map((w) => w.id === id ? { ...w, minimised: false } : w) }); get().focus(id); },
    minimise(id) { set({ windows: get().windows.map((w) => w.id === id ? { ...w, minimised: true } : w), focused: get().focused === id ? undefined : get().focused }); },
    maximise(id) { set({ windows: get().windows.map((w) => w.id === id ? { ...w, maximised: !w.maximised } : w) }); get().focus(id); },
    detach(id) { set({ windows: get().windows.map((w) => w.id === id ? { ...w, detached: true, minimised: false, maximised: false } : w), reopen: get().reopen.filter((r) => r !== id) }); },
    attach(id) { set({ windows: get().windows.map((w) => w.id === id ? { ...w, detached: false } : w) }); },
    forgetReopen(id) { set({ reopen: get().reopen.filter((r) => r !== id) }); },
    setScale(id, scale) { fitPending.add(id); set({ windows: get().windows.map((w) => w.id === id ? { ...w, scale } : w) }); },
    geometry(id, rect) {
      const anchor = fitPending.has(id) ? get().windows.find((w) => w.id === anchors.get(id)) : undefined;
      set({ windows: get().windows.map((w) => {
        if (w.id !== id) return w;
        const next = clampRect(rect, get().bench);
        // Face-fit growth below an editor stops at the bench edge instead of sliding up over it.
        if (anchor && !overlaps(w, anchor) && overlaps(next, anchor) && w.y >= anchor.y + anchor.h) {
          const h = Math.max(MIN_WINDOW.h, Math.min(rect.h, get().bench.h - w.y));
          return { ...w, ...next, y: w.y, h };
        }
        // A face that already covers its editor (a bench too small for both) may shrink while it fits, never grow over it.
        if (anchor && overlaps(w, anchor)) return { ...w, w: Math.min(next.w, w.w), h: Math.min(next.h, w.h) };
        return { ...w, ...next };
      }) });
    },
    setBench(bench) { set({ bench, windows: get().windows.map((w) => clampRect(w, bench)) }); },
    browserWidthTo(width) { set({ browserWidth: Math.max(240, Math.min(264, width)) }); },
    cycleCables() { const modes = ["full", "dim", "focused", "off"] as const; set({ cableMode: modes[(modes.indexOf(get().cableMode) + 1) % modes.length] }); },
    toggleSnap() { set({ snap: !get().snap }); },
    tile() { const result = tileWindows(get().windows, get().bench); set({ windows: result.windows, problem: result.problem }); },
    layout(kind) {
      const types: WindowType[] = kind === "arrange" ? ["playlist", "rack", "mixer"] : kind === "mix" ? ["playlist", "mixer"] : ["rack", get().windows.some((w) => w.type === "instrument") ? "instrument" : "plugin", "roll"];
      for (const t of types) get().open(t);
      const result = builtinLayout(kind, get().windows, get().bench);
      set({ windows: result.windows, problem: result.problem });
    },
    saveLayout(name) {
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 60) { set({ problem: "Name the layout using 1 to 60 characters." }); return; }
      set({ layouts: [...get().layouts.filter((l) => l.name !== trimmed), { name: trimmed, windows: structuredClone(get().windows).map((w) => ({ ...w, detached: false })) }], problem: undefined });
    },
    applyLayout(name, song) {
      const saved = get().layouts.find((l) => l.name === name);
      if (!saved) throw new Error(`Layout ${name} was not found.`);
      const ws = { ...snapshotOf(get()), windows: structuredClone(saved.windows), focused: undefined };
      get().load(song ? pruneWorkspace(ws, song) : ws);
    },
  }));
  store.subscribe((s) => { if (s.songId !== undefined) storage.setItem(workspaceKey(s.songId), JSON.stringify(snapshotOf(s))); });
  return store;
}
export const workspaceStore = createWorkspaceStore();
export const useWorkspace = <T,>(selector: (s: WorkspaceStoreState) => T): T => useStore(workspaceStore, selector);
export const workspaceSnapshot = (): Workspace => snapshotOf(workspaceStore.getState());
export const loadWorkspace = (ws: Workspace): void => workspaceStore.getState().load(ws);
/** Lane C calls this on song changes/deletes, with the id on project switches.
 * Passing the id loads the correct browser workspace before pruning; no song is retained. */
export const reconcileWorkspace = (song: Song, songId?: string): void => {
  if (songId === undefined) workspaceStore.getState().reconcile(song);
  else workspaceStore.getState().switchSong(songId, song);
};
export const openPlugin: OpenPlugin = (address: NodeAddress) => { workspaceStore.getState().open("plugin", { kind: "node", address }); };
export const openGlassbox = (nodeId: string): void => {
  if (!nodeId || nodeId.length > 240) throw new Error("Graph ids use 1 to 240 characters.");
  useGlassboxTarget.setState((s) => ({ nodeId, revision: s.revision + 1 }));
  workspaceStore.getState().open("glassbox");
};

director.registerState("workspace", () => { const s = workspaceStore.getState(); return { windows: s.windows.map((w) => ({ id: w.id, type: w.type, minimised: w.minimised, detached: w.detached })), focused: s.focused ?? null }; });
