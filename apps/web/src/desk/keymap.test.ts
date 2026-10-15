import { describe, expect, it } from "vitest";
import { bindings, keysOfEvent, normalizeKeys, rebind, resolveKey, type KeyState } from "./keymap.ts";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
const state = (patch: Partial<KeyState> = {}): KeyState => ({ keymap: {}, focused: undefined, pianoArmed: false, ...patch });
const id = (event: ReturnType<typeof key>, s: KeyState = state()) => resolveKey(event, s)?.id;

describe("the desk key map", () => {
  it("resolves FL's defaults and the commands' own keys", () => {
    expect(id(key("F5"))).toBe("window.playlist");
    expect(id(key("F8"))).toBe("view.browser");
    expect(id(key("F9"))).toBe("window.mixer");
    expect(id(key("z", { ctrlKey: true }))).toBe("edit.undo");
    expect(id(key("ArrowUp", { altKey: true }))).toBe("select.prev-channel");
    expect(id(key("Insert", { ctrlKey: true }))).toBe("lane.new-clip");
    expect(id(key("q"))).toBeUndefined();
  });

  it("lets the workspace override a key and unbind one", () => {
    const playlist = state({ focused: "playlist" });
    expect(id(key("b", { ctrlKey: true }), playlist)).toBe("clip.duplicate");
    const moved = { ...playlist, keymap: { "clip.duplicate": "Ctrl+D" } };
    expect(id(key("d", { ctrlKey: true }), moved)).toBe("clip.duplicate");
    expect(id(key("b", { ctrlKey: true }), moved)).toBeUndefined();
    expect(id(key("F5"), state({ keymap: { "window.playlist": "" } }))).toBeUndefined();
    expect(id(key("F5"), state({ keymap: { "window.roll": "F5", "window.playlist": "" } }))).toBe("window.roll");
  });

  it("answers editor keys only while the playlist, roll or steps window has focus", () => {
    expect(id(key("t"), state({ focused: "mixer" }))).toBe("transport.tap");
    expect(id(key("t"))).toBe("transport.tap");
    expect(id(key("t"), state({ focused: "playlist" }))).toBe("tool.mute");
    expect(id(key("t"), state({ focused: "roll" }))).toBe("tool.mute");
    expect(id(key("c"), state({ focused: "mixer" }))).toBe("view.cables");
    expect(id(key("c"), state({ focused: "steps" }))).toBe("tool.slice");
    expect(id(key("p"), state({ focused: "mixer" }))).toBeUndefined();
    expect(id(key("p"), state({ focused: "playlist" }))).toBe("tool.paint");
    expect(id(key("Delete"), state({ focused: "mixer" }))).toBeUndefined();
    // The roll and steps keep Delete and Enter (their notes); the playlist has no clip handler, so its clip verbs take them.
    expect(id(key("Delete"), state({ focused: "playlist" }))).toBe("clip.delete");
    expect(id(key("Enter"), state({ focused: "playlist" }))).toBe("clip.open");
    expect(id(key("Enter"), state({ focused: "roll" }))).toBeUndefined();
    expect(id(key("Delete"), state({ focused: "roll" }))).toBeUndefined();
    expect(id(key("F2"), state({ focused: "playlist" }))).toBe("clip.rename");
    expect(id(key("F2"), state({ focused: "roll" }))).toBeUndefined();
  });

  it("gives letter keys to an armed piano first, but not chords", () => {
    const armed = state({ focused: "playlist", pianoArmed: true });
    expect(id(key("p"), armed)).toBeUndefined();
    expect(id(key("t"), armed)).toBeUndefined();
    expect(id(key("b", { ctrlKey: true }), armed)).toBe("clip.duplicate");
    expect(id(key("F5"), armed)).toBe("window.playlist");
  });
});

describe("rebinding", () => {
  it("binds a free key, drops an override that equals the default, and unbinds", () => {
    expect(rebind({}, "window.mixer", "ctrl+shift+m")).toEqual({ keymap: { "window.mixer": "Ctrl+Shift+M" } });
    expect(rebind({ "window.mixer": "Ctrl+Shift+M" }, "window.mixer", "F9")).toEqual({ keymap: {} });
    expect(rebind({}, "window.mixer", "")).toEqual({ keymap: { "window.mixer": "" } });
    expect(rebind({}, "window.sounds", "")).toEqual({ keymap: {} });
  });

  it("refuses a clash in the same scope and names the other command", () => {
    const refused = rebind({}, "window.mixer", "F5");
    expect(refused).toEqual({ problem: expect.stringContaining("Playlist") });
    expect("keymap" in refused).toBe(false);
    const overridden = rebind({ "window.roll": "Ctrl+K" }, "window.sounds", "ctrl+k");
    expect(overridden).toEqual({ problem: expect.stringContaining("Piano roll") });
  });

  it("allows an editor key and a desk key to share a spelling", () => {
    expect(rebind({}, "tool.paint", "k")).toEqual({ keymap: { "tool.paint": "K" } });
    expect(rebind({}, "tool.paint", "R")).toEqual({ keymap: { "tool.paint": "R" } });
  });

  it("refuses keys the editors answer themselves and words that are not keys", () => {
    expect(rebind({}, "window.mixer", "Ctrl+C")).toEqual({ problem: expect.stringContaining("Copy") });
    expect(rebind({}, "window.mixer", "Ctrl+")).toEqual({ problem: expect.stringContaining("not a key") });
    expect(rebind({}, "window.mixer", "Ctrl+Ctrl")).toEqual({ problem: expect.stringContaining("not a key") });
    expect(rebind({}, "missing", "F2")).toEqual({ problem: expect.stringContaining("not a command") });
  });

  it("spells keys one way and reads them from events", () => {
    expect(normalizeKeys(" alt + shift + arrowup ".replaceAll(" ", ""))).toBe("Shift+Alt+ArrowUp");
    expect(normalizeKeys("f2")).toBe("F2");
    expect(keysOfEvent(key("b", { ctrlKey: true }))).toBe("Ctrl+B");
    expect(keysOfEvent(key(" "))).toBe("Space");
    expect(keysOfEvent(key("Shift", { shiftKey: true }))).toBeUndefined();
  });

  it("lists every key-taking command with its effective key", () => {
    const rows = bindings({ "clip.duplicate": "Ctrl+D", "transport.tap": "" });
    expect(rows.find((r) => r.id === "clip.duplicate")).toMatchObject({ keys: "Ctrl+D", changed: true, scope: "editor" });
    expect(rows.find((r) => r.id === "transport.tap")).toMatchObject({ keys: undefined, changed: true });
    expect(rows.some((r) => r.id === "edit.copy")).toBe(false);
  });
});
