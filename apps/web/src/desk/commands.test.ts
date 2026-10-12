import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../pages/Synth/session.ts", () => ({ session: {} }));
import { COMMANDS, WINDOWS } from "./registry.ts";
import { createWorkspaceStore } from "./workspace.ts";
import { handleDeskKey, handlers, matchesKey, runCommand, type CommandContext } from "./commands.ts";
const rig = () => ({
  session: { undo: vi.fn(() => true), redo: vi.fn(() => true), togglePlay: vi.fn(async () => {}), panic: vi.fn(), newSong: vi.fn(async () => "song-new") },
  workspace: createWorkspaceStore({ getItem: () => null, setItem: () => {} }), palette: vi.fn(), saveLayout: vi.fn(),
}) satisfies CommandContext;

describe("registry handlers", () => {
  it("has one handler for every command and no unregistered handler", () => { expect(Object.keys(handlers).sort()).toEqual(COMMANDS.map((c) => c.id).sort()); });
  it("opens and focuses every registered visible window", () => {
    const c = rig(); for (const w of WINDOWS.filter((w) => w.status !== "hidden")) { runCommand(w.command, c); expect(c.workspace.getState().windows.find((x) => x.id === c.workspace.getState().focused)?.type).toBe(w.type); }
    expect(c.workspace.getState().windows).toHaveLength(WINDOWS.filter((w) => w.status !== "hidden").length);
  });
  it("calls session actions, makes a new song on File New, routes Open and Save to Project and handles view actions", async () => {
    const c = rig(); await runCommand("transport.play", c); runCommand("transport.panic", c); runCommand("edit.undo", c); runCommand("edit.redo", c);
    expect(c.session.togglePlay).toHaveBeenCalledOnce(); expect(c.session.panic).toHaveBeenCalledOnce(); expect(c.session.undo).toHaveBeenCalledOnce(); expect(c.session.redo).toHaveBeenCalledOnce();
    await runCommand("file.new", c); expect(c.session.newSong).toHaveBeenCalledOnce();
    for (const id of ["file.open", "file.save"]) runCommand(id, c);
    expect(c.workspace.getState().windows.map((w) => w.type)).toEqual(["project"]);
    runCommand("view.cables", c); expect(c.workspace.getState().cableMode).toBe("off"); runCommand("view.snap", c); expect(c.workspace.getState().snap).toBe(false);
    runCommand("view.palette", c); expect(c.palette).toHaveBeenCalledOnce(); runCommand("view.layout.save", c); expect(c.saveLayout).toHaveBeenCalledOnce();
  });
  it("rejects a command not in the registry", () => { expect(() => runCommand("missing", rig())).toThrow("no handler"); });
});

// No DOM environment is installed. These doubles test the native listener's boundary;
// Chrome remains the proof for browser focus and propagation.
class Field {
  isContentEditable = false;
  constructor(readonly editable = false) {}
  closest(selector: string) { return this.editable && selector.startsWith("input") ? this : null; }
}
describe("the desk key map", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => { vi.stubGlobal("HTMLElement", Field); });
  it("takes exact modifier combinations from the registry", () => {
    const key = { key: "p", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false };
    expect(matchesKey("Ctrl+Shift+P", key)).toBe(true); expect(matchesKey("Ctrl+P", key)).toBe(false);
    expect(matchesKey("Space", { ...key, key: " ", ctrlKey: false, shiftKey: false })).toBe(true);
  });
  it("does nothing while typing, with focus outside the desk, on repeat or during composition", () => {
    const c = rig(); const focus = new Field(); vi.stubGlobal("document", { activeElement: focus });
    const root = { contains: (el: unknown) => el === focus } as unknown as HTMLElement;
    const event = { key: "c", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: new Field(true), defaultPrevented: false, isComposing: false, repeat: false, preventDefault: vi.fn() };
    expect(handleDeskKey(event as unknown as KeyboardEvent, root, c)).toBe(false); expect(c.workspace.getState().cableMode).toBe("focused");
    event.target = focus; vi.stubGlobal("document", { activeElement: new Field() }); expect(handleDeskKey(event as unknown as KeyboardEvent, root, c)).toBe(false);
    vi.stubGlobal("document", { activeElement: focus }); event.repeat = true; expect(handleDeskKey(event as unknown as KeyboardEvent, root, c)).toBe(false);
    event.repeat = false; event.isComposing = true; expect(handleDeskKey(event as unknown as KeyboardEvent, root, c)).toBe(false);
    event.isComposing = false; expect(handleDeskKey(event as unknown as KeyboardEvent, root, c)).toBe(true); expect(c.workspace.getState().cableMode).toBe("off"); expect(event.preventDefault).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
