import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps, PointerEvent } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { Workspace, type Command, type Note, type WindowState } from "@creation-studio/synth";

vi.mock("react", async (actual) => {
  const { hooks } = await import("../page-test-support.ts");
  return { ...await actual<typeof import("react")>(), ...hooks, useMemo: <T>(fn: () => T, deps: readonly unknown[]) => {
    const memo = hooks.useRef<{ deps: readonly unknown[]; value: T } | undefined>(undefined);
    if (!memo.current || deps.some((d, i) => !Object.is(d, memo.current!.deps[i]))) memo.current = { deps, value: fn() };
    return memo.current.value;
  } };
});
vi.mock("./store.ts", async (actual) => {
  const module = await actual<typeof import("./store.ts")>();
  return { ...module, useSynth: (select: Parameters<typeof module.useSynth>[0]) => select(module.synthStore.getState()) };
});
vi.mock("./audio.ts", async (actual) => {
  const module = await actual<typeof import("./audio.ts")>();
  return { ...module, useAudio: Object.assign((select: Parameters<typeof module.useAudio>[0]) => select(module.useAudio.getState()), module.useAudio), auditionNote: vi.fn(), positionBeat: () => 0 };
});
vi.mock("./parts/LiveLamp.tsx", () => ({ useArm: vi.fn() }));
vi.mock("./toolsui.ts", async (actual) => {
  const module = await actual<typeof import("./toolsui.ts")>();
  return { ...module, useTools: (select: Parameters<typeof module.useTools>[0]) => select(module.useTools.getState()) };
});

import { elements, renderPage, resetPage, textOf } from "../page-test-support.ts";
import { synthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { ROLL_DEFAULTS, type RollMemory } from "./rollui.ts";
import { DROLL_DEFAULTS, type DrollMemory } from "./drollui.ts";
import { addNotes, copyClip, createNoteMuteGesture, diffCommands, duplicateNotes, hitNote, moveNotes, notesOf, pasteClip, rowMap } from "./roll.ts";
import { RollView } from "./parts/RollView.tsx";
import { Grid } from "./parts/RollGrid.tsx";
import { DrumGrid, DrumRoll } from "./parts/DrumRoll.tsx";
import { workspaceStore } from "../../desk/workspace.ts";
import { memoryFor } from "../../desk/editors/memory.ts";
import { EDITOR_VERBS, setEditorTool } from "../../desk/editors/verbs.ts";
import { resolveKey } from "../../desk/keymap.ts";
import { commandContext, runCommand } from "../../desk/commands.ts";
import "../../desk/windows/editors.tsx";

const ref = { pattern: "roll", channel: "bass" };
const note = (id: string, start: number, muted?: boolean): Note => ({ id, start, duration: 0.25, pitch: 48, velocity: 0.8, slide: false, accent: false, ...(muted === undefined ? {} : { muted }) });
const map = rowMap(undefined, false), view = { x: 0, y: map.indexOf(48), ppb: 100, rowPx: 40 };
const original = [note("n1", 0), note("n2", 1, true), note("n3", 2)];
function readable<T>(store: UseBoundStore<StoreApi<T>>): UseBoundStore<StoreApi<T>> {
  return Object.assign(((select: (state: T) => unknown = (s) => s) => select(store.getState())) as UseBoundStore<StoreApi<T>>, store);
}
const rollMemory = () => readable(create<RollMemory>()(() => ({ ...structuredClone(ROLL_DEFAULTS), ...ref, view })));
const stepsMemory = () => readable(create<DrollMemory>()(() => ({ ...DROLL_DEFAULTS })));
const pointer = (x: number, y = 20, id = 1, shiftKey = false): PointerEvent<SVGSVGElement> => ({
  pointerId: id, pointerType: "mouse", button: 0, clientX: x, clientY: y, shiftKey, ctrlKey: false, metaKey: false,
  currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: vi.fn(), focus: vi.fn() },
} as unknown as PointerEvent<SVGSVGElement>);
function open(type: "roll" | "steps", channel = "bass") {
  workspaceStore.getState().setSelection({ pattern: "roll", channel });
  const id = workspaceStore.getState().open(type, { kind: "channel", id: channel });
  const win = workspaceStore.getState().windows.find((w) => w.id === id)!;
  const memory = memoryFor(synthStore.getState().song, win);
  memory.roll.setState({ ...ref, channel, view });
  return { win, memory };
}
function activateT(win: WindowState) {
  expect(resolveKey({ key: "t", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }, { keymap: {}, focused: win.type, pianoArmed: false })?.id).toBe("tool.mute");
  expect(setEditorTool(win.id, "mute")).toBe(true);
  expect(memoryFor(synthStore.getState().song, win).tool.getState().special).toBe("mute");
}
let sent: Command[][] = [];
const originalEdit = synthStore.getState().edit;
const savedCommands = () => sent.at(-1)!;
beforeEach(() => {
  const song = psyTemplate(), pattern = song.patterns[0]!;
  if (pattern.kind !== "midi") throw new Error("Expected MIDI");
  pattern.notes.bass = structuredClone(original);
  pattern.notes.kick = [note("k1", 0), note("k2", 1, true)];
  synthStore.getState().loadSong(song, { sync: "memory" });
  synthStore.setState({ undoStack: [], redoStack: [], log: [], notice: undefined });
  sent = [];
  synthStore.setState({ edit: (label, commands, source) => { sent.push(commands); return originalEdit(label, commands, source); } });
  workspaceStore.getState().load(Workspace.parse({}));
});
afterEach(() => { resetPage(); vi.restoreAllMocks(); });

describe("T in the roll", () => {
  it("toggles a note on release through one set_notes_muted envelope and undoes exactly", () => {
    const { win, memory } = open("roll"); activateT(win);
    const mem = readable(memory.roll);
    const grid = () => elements(renderPage(() => RollView({ memory: mem, specialTool: memory.tool.getState().special }))).find((el) => el.type === Grid)!.props as ComponentProps<typeof Grid>;
    grid().pointer.onPointerDown(pointer(10));
    expect(synthStore.getState().log).toHaveLength(0);
    const preview = grid();
    expect(preview.notes[0]!.muted).toBe(true);
    preview.pointer.onPointerUp(pointer(10));
    expect(savedCommands()).toEqual([{ op: "set_notes_muted", ...ref, ids: ["n1"], muted: true }]);
    expect(synthStore.getState().undoStack).toHaveLength(1);
    synthStore.getState().undo(); expect(notesOf(synthStore.getState().song, ref)).toEqual(original);
    const next = grid();
    expect(hitNote(next.notes, next.view, next.map, { x: 110, y: 20 })?.id).toBe("n2");
    next.pointer.onPointerDown(pointer(110)); next.pointer.onPointerUp(pointer(110));
    expect(savedCommands()).toEqual([{ op: "set_notes_muted", ...ref, ids: ["n2"], muted: false }]);
    expect(notesOf(synthStore.getState().song, ref)[1]).not.toHaveProperty("muted");
  });
  it("uses the first touched note for a mixed selection and commits it once", () => {
    const memory = rollMemory(); memory.setState({ selected: ["n1", "n2"] });
    const tree = renderPage(() => RollView({ memory, specialTool: "mute" }));
    const p = elements(tree).find((el) => el.type === Grid)!.props.pointer as ComponentProps<typeof Grid>["pointer"];
    expect(textOf(tree)).toContain("Mute notes");
    p.onPointerDown(pointer(110)); p.onPointerUp(pointer(110));
    expect(savedCommands()).toEqual([{ op: "set_notes_muted", ...ref, ids: ["n2", "n1"], muted: false }]);
    expect(synthStore.getState().undoStack).toHaveLength(1);
    expect(notesOf(synthStore.getState().song, ref).every((n) => !n.muted)).toBe(true);
  });
  it("paints a drag without toggling twice on re-entry, in one envelope", () => {
    const memory = rollMemory();
    const p = elements(renderPage(() => RollView({ memory, specialTool: "mute" }))).find((el) => el.type === Grid)!.props.pointer as ComponentProps<typeof Grid>["pointer"];
    p.onPointerDown(pointer(10)); p.onPointerMove(pointer(210)); p.onPointerMove(pointer(10));
    expect(synthStore.getState().log).toHaveLength(0);
    p.onPointerUp(pointer(10));
    expect(savedCommands()).toEqual([{ op: "set_notes_muted", ...ref, ids: ["n1", "n2", "n3"], muted: true }]);
    expect(synthStore.getState().undoStack).toHaveLength(1);
  });
  it("can box notes from empty space; cancel and a second finger save nothing", () => {
    const commit = vi.fn(), draft = vi.fn(), box = vi.fn();
    const g = createNoteMuteGesture(() => ({ ref, notes: original, selection: [], view, map, grid: 0.25 }), { commit, draft, box });
    g.down({ x: 90, y: 50 }); g.move({ x: 230, y: 10 }); g.up({ x: 230, y: 10 });
    expect(commit).toHaveBeenCalledExactlyOnceWith({ op: "set_notes_muted", ...ref, ids: ["n2", "n3"], muted: false });
    commit.mockClear(); g.down({ x: 10, y: 20 }); g.cancel(); g.up({ x: 10, y: 20 }); expect(commit).not.toHaveBeenCalled();
    const memory = rollMemory();
    const p = elements(renderPage(() => RollView({ memory, specialTool: "mute" }))).find((el) => el.type === Grid)!.props.pointer as ComponentProps<typeof Grid>["pointer"];
    p.onPointerDown(pointer(10)); p.onPointerDown(pointer(110, 20, 2)); p.onPointerUp(pointer(10)); p.onPointerUp(pointer(110, 20, 2));
    expect(synthStore.getState().log).toHaveLength(0);
  });
});

describe("T in the steps", () => {
  function grid(memory: ReturnType<typeof rollMemory>, specialTool?: "mute") {
    const steps = stepsMemory();
    return elements(renderPage(() => DrumRoll({ memory: steps, rollMemory: memory, specialTool }))).find((el) => el.type === DrumGrid)!.props as ComponentProps<typeof DrumGrid>;
  }
  it("routes T to steps, toggles only the clicked cell, and P returns to painting", () => {
    const { win, memory } = open("steps", "kick"); activateT(win);
    const roll = readable(memory.roll), p = grid(roll, "mute"), x = p.stepW / 2;
    p.handlers.onPointerDown(pointer(x)); expect(synthStore.getState().log).toHaveLength(0);
    p.handlers.onPointerUp(pointer(x));
    expect(savedCommands()).toEqual([{ op: "set_notes_muted", pattern: "roll", channel: "kick", ids: ["k1"], muted: true }]);
    expect(synthStore.getState().undoStack).toHaveLength(1);
    synthStore.getState().undo(); expect(notesOf(synthStore.getState().song, { pattern: "roll", channel: "kick" })[0]).not.toHaveProperty("muted");
    const again = grid(roll, "mute"); again.handlers.onPointerDown(pointer(4 * again.stepW + x)); again.handlers.onPointerUp(pointer(4 * again.stepW + x));
    expect(savedCommands()[0]).toMatchObject({ ids: ["k2"], muted: false });
    expect(setEditorTool(win.id, "paint")).toBe(true); expect(memory.tool.getState().special).toBeUndefined();
  });
  it("leaves an empty step empty; cancel never creates an edit", () => {
    const memory = rollMemory(); memory.setState({ channel: "kick" });
    const p = grid(memory, "mute"), x = 1.5 * p.stepW;
    p.handlers.onPointerDown(pointer(x)); p.handlers.onPointerUp(pointer(x));
    p.handlers.onPointerDown(pointer(p.stepW / 2)); p.handlers.onPointerCancel(pointer(p.stepW / 2)); p.handlers.onPointerUp(pointer(p.stepW / 2));
    expect(synthStore.getState().log).toHaveLength(0);
  });
  it("Shift-click selects filled steps without editing for the shared verb", () => {
    const { memory } = open("steps", "kick"), roll = readable(memory.roll);
    const p = grid(roll), x = p.stepW / 2;
    for (const at of [x, 4 * p.stepW + x]) { p.handlers.onPointerDown(pointer(at, 20, 1, true)); p.handlers.onPointerUp(pointer(at, 20, 1, true)); }
    expect(memory.roll.getState().selected).toEqual(["k1", "k2"]); expect(synthStore.getState().log).toHaveLength(0);
    EDITOR_VERBS["note.mute"]!();
    expect(savedCommands()).toEqual([{ op: "set_notes_muted", pattern: "roll", channel: "kick", ids: ["k1", "k2"], muted: true }]);
  });
});

describe("muted notes stay visible and editable", () => {
  it("draws dim/dashed roll notes with selection and retains hit testing", () => {
    const memory = rollMemory(); memory.setState({ selected: ["n2"] });
    const props = elements(renderPage(() => RollView({ memory }))).find((el) => el.type === Grid)!.props as ComponentProps<typeof Grid>;
    const tree = Grid(props), n = elements(tree).find((el) => el.props["data-ctl"] === "roll.note.n2")!;
    expect(n.props.className).toContain("is-muted"); expect(n.props.className).toContain("is-selected");
    expect(hitNote(original, view, map, { x: 110, y: 20 })?.id).toBe("n2");
    const p = props.pointer; p.onKeyDown({ key: "ArrowRight", preventDefault: vi.fn(), stopPropagation: vi.fn(), ctrlKey: false, metaKey: false, altKey: false, shiftKey: false } as unknown as React.KeyboardEvent<SVGSVGElement>);
    expect(notesOf(synthStore.getState().song, ref).find((n) => n.id === "n2")).toMatchObject({ start: 1.25, muted: true });
  });
  it("dims individual muted steps even when the row is audible", () => {
    const memory = rollMemory(); memory.setState({ channel: "kick", selected: ["k2"] });
    const props = elements(renderPage(() => DrumRoll({ memory: stepsMemory(), rollMemory: memory }))).find((el) => el.type === DrumGrid)!.props as ComponentProps<typeof DrumGrid>;
    const cells = elements(DrumGrid(props)).filter((el) => String(el.props["data-ctl"]).startsWith("droll.step."));
    expect(cells[0]!.props.className).not.toContain("is-muted"); expect(cells[4]!.props.className).toContain("is-muted"); expect(cells[4]!.props.className).toContain("is-selected");
    const x = 4.5 * props.stepW;
    props.handlers.onPointerDown(pointer(x)); props.handlers.onPointerUp(pointer(x));
    expect(notesOf(synthStore.getState().song, { pattern: "roll", channel: "kick" })[1]).toMatchObject({ id: "k2", accent: true, muted: true });
  });
});

describe("copy helpers keep the optional mute flag", () => {
  it("preserves true, false and absent mute through moves, duplicate, copy and paste", () => {
    const notes = [...original, note("n4", 3, false)], ids = notes.map((n) => n.id);
    const moved = moveNotes(notes, ids, 0.25, 1, 8).notes;
    const copied = copyClip(notes, ids)!, pasted = pasteClip([], copied, 4, 8).notes, duplicated = duplicateNotes(notes, ids, 8, 0.25, 4).notes.slice(notes.length);
    for (const result of [moved, copied.notes, pasted, duplicated, addNotes([], notes, 8).notes]) {
      expect(result.map((n) => n.muted)).toEqual([undefined, true, undefined, false]);
      expect(result[0]).not.toHaveProperty("muted"); expect(result[3]).toHaveProperty("muted", false);
    }
  });
  it("diffs optional mute changes without undefined patches, with exact JSON undo", () => {
    const after = original.map((n) => n.id === "n1" ? { ...n, muted: true } : n.id === "n2" ? note("n2", 1) : n);
    const commands = diffCommands(ref, original, after);
    expect(commands).toHaveLength(4);
    synthStore.getState().edit("Mute diff", JSON.parse(JSON.stringify(commands)));
    expect(notesOf(synthStore.getState().song, ref)).toEqual(after);
    synthStore.getState().undo(); expect(notesOf(synthStore.getState().song, ref)).toEqual(original);
  });
  it("keeps mute through the roll's Copy and Paste keyboard handlers in one undo step", () => {
    const memory = rollMemory(); memory.setState({ selected: ["n2"] });
    const grid = () => elements(renderPage(() => RollView({ memory }))).find((el) => el.type === Grid)!.props as ComponentProps<typeof Grid>;
    const key = (value: string) => ({ key: value, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as React.KeyboardEvent<SVGSVGElement>);
    grid().pointer.onKeyDown(key("c")); expect(synthStore.getState().undoStack).toHaveLength(0);
    expect(memory.getState().clip?.notes[0]!.muted).toBe(true);
    grid().pointer.onKeyDown(key("v"));
    expect(notesOf(synthStore.getState().song, ref).at(-1)).toMatchObject({ muted: true });
    expect(synthStore.getState().undoStack).toHaveLength(1);
    synthStore.getState().undo(); expect(notesOf(synthStore.getState().song, ref)).toEqual(original);
  });
});

describe("the shared note.mute verb", () => {
  it("uses the focused roll's actual subject and selected ids, once, and toggles back", () => {
    const { memory } = open("roll"); memory.roll.setState({ selected: ["n1", "n2", "stale"] });
    runCommand("note.mute", commandContext(() => {}, () => {}));
    expect(savedCommands()).toEqual([{ op: "set_notes_muted", ...ref, ids: ["n1", "n2"], muted: true }]);
    expect(synthStore.getState().undoStack).toHaveLength(1);
    EDITOR_VERBS["note.mute"]!(); expect(savedCommands()[0]).toMatchObject({ muted: false });
    synthStore.getState().undo(); synthStore.getState().undo(); expect(notesOf(synthStore.getState().song, ref)).toEqual(original);
  });
  it("uses an explicit note target, while a selected target applies to the whole selection", () => {
    const { win, memory } = open("roll"); memory.roll.setState({ selected: ["n1", "n3"] });
    EDITOR_VERBS["note.mute"]!({ kind: "note", window: win.id, ...ref, note: "n2" });
    expect(savedCommands()[0]).toMatchObject({ ids: ["n2"], muted: false });
    EDITOR_VERBS["note.mute"]!({ kind: "note", window: win.id, ...ref, note: "n1" });
    expect(savedCommands()[0]).toMatchObject({ ids: ["n1", "n3"], muted: true });
  });
  it("says what to select when the editor or valid selection is missing", () => {
    EDITOR_VERBS["note.mute"]!(); expect(synthStore.getState().notice).toContain("Focus the piano roll or steps");
    open("roll"); EDITOR_VERBS["note.mute"]!(); expect(synthStore.getState().notice).toContain("Select notes");
    expect(synthStore.getState().log).toHaveLength(0);
  });
});
