import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("../../pages/Synth/session.ts", () => ({ session: {}, useSession: () => undefined }));
import { COMMANDS } from "../registry.ts";
import { flatItems, mergeRecent, menuEntries, readRecent, rememberRecent, MENU_ORDER, RECENT_KEY, type MenuEntry, type MenuItem, type MenuState } from "./model.ts";
import { editSupport, targetOf } from "./edit.ts";
import { MenuPanel } from "./MenuPanel.tsx";
import { sagIds } from "../sag/ids.ts";
import { matchesKey } from "../commands.ts";

const ready: MenuState = { songId: "song-1", saved: true, canUndo: true, canRedo: false, edit: { cut: true, copy: true, paste: true, selectall: true }, recent: [{ id: "a", title: "First" }] };
const blank: MenuState = { songId: undefined, saved: false, canUndo: false, canRedo: false, edit: editSupport(undefined), recent: [] };
const find = (entries: ReturnType<typeof menuEntries>, id: string) => flatItems(entries).find((e) => e.id === id)!;
const rows = (sub: MenuEntry | undefined) => (sub?.kind === "sub" ? sub.items : []) as MenuItem[];

describe("the menu model", () => {
  it("gives every command a place in exactly one menu, and the bar lists the six conventional menus", () => {
    expect([...MENU_ORDER]).toEqual(["File", "Edit", "View", "Transport", "Windows", "Help"]);
    const placed = MENU_ORDER.flatMap((g) => flatItems(menuEntries(g, ready)).map((i) => i.id));
    // Open recent is the submenu whose rows are the songs; its command is the palette's way in.
    for (const c of COMMANDS.filter((c) => c.id !== "file.recent")) expect(placed, c.id).toContain(c.id);
    expect(new Set(placed).size).toBe(placed.length);
  });
  it("orders File as the brief does, with Import and Export submenus", () => {
    const file = menuEntries("File", ready);
    expect(file.map((e) => e.kind === "sub" ? `${e.label}>` : e.label)).toEqual(["New project", "New from template…", "Open project…", "Open recent>", "Save", "Save as…", "Save collected (.cspz)", "Import>", "Export>", "Project info"]);
    const imports = file.find((e) => e.kind === "sub" && e.label === "Import");
    expect(imports?.kind === "sub" && imports.items.map((i) => i.label)).toEqual(["Audio file…", "MIDI file…", "Project…", "Wavetable…", "Sample pack folder…"]);
    const exports = file.find((e) => e.kind === "sub" && e.label === "Export");
    expect(exports?.kind === "sub" && exports.items.map((i) => i.label)).toEqual(["All formats…", "Audio mix…", "Stems…", "MIDI…", "Project (.csp)…", "Project with samples (.cspz)…"]);
    expect(find(file, "file.new").keys).toBe("Ctrl+N"); expect(find(file, "file.saveas").keys).toBe("Ctrl+Shift+S");
  });
  it("disables an item with its reason", () => {
    const file = menuEntries("File", blank);
    for (const id of ["file.save", "file.saveas", "file.savecollected", "file.export.project", "file.export.mix", "file.import.midi", "file.project"]) expect(find(file, id).disabled, id).toMatch(/saved song|saved|Open a saved song/);
    expect(find(file, "file.savecollected").disabled).toBe("Save collected needs a saved song. Wait for the save badge to say saved.");
    expect(find(file, "file.new").disabled).toBeUndefined();
    const ok = menuEntries("File", ready);
    for (const id of ["file.save", "file.saveas", "file.savecollected", "file.export.collected", "file.open"]) expect(find(ok, id).disabled, id).toBeUndefined();
    expect(find(menuEntries("File", { ...ready, saved: false }), "file.save").disabled).toBe("Wait for the song to finish saving.");
  });
  it("disables undo and redo with a reason, and Cut, Copy, Paste and Select all outside an editor", () => {
    const edit = menuEntries("Edit", { ...ready, ...{ edit: editSupport(undefined) } });
    expect(find(edit, "edit.undo").disabled).toBeUndefined(); expect(find(edit, "edit.redo").disabled).toBe("Nothing to redo.");
    for (const id of ["edit.cut", "edit.copy", "edit.paste", "edit.selectall"]) expect(find(edit, id).disabled, id).toMatch(/Click into a text field/);
    expect(find(edit, "edit.copy").native).toBe("Ctrl+C");
  });
  it("lists recent songs as a submenu, or says there are none", () => {
    const some = menuEntries("File", ready).find((e) => e.kind === "sub" && e.id === "recent");
    expect(some?.kind === "sub" && some.items.map((i) => i.id)).toEqual(["file.recent:a"]);
    const none = menuEntries("File", blank).find((e) => e.kind === "sub" && e.id === "recent");
    expect(rows(none)[0]?.disabled).toMatch(/Nothing opened yet/);
  });
  it("binds the new keys without a clash and never binds the editor's own keys", () => {
    const keys = COMMANDS.flatMap((c) => c.keys ? [c.keys] : []);
    expect(new Set(COMMANDS.flatMap((c) => c.keys ? [`${c.scope ?? "desk"}:${c.keys}`] : [])).size).toBe(keys.length);
    expect(keys).not.toEqual(expect.arrayContaining(["Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A"]));
    expect(matchesKey("Ctrl+Shift+S", { key: "S", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false })).toBe(true);
    expect(matchesKey("Ctrl+S", { key: "S", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false })).toBe(false);
  });
  it("uses sentence case and no middle dot in labels", () => {
    for (const c of COMMANDS) { expect(c.label, c.id).not.toMatch(/·/); }
    for (const g of MENU_ORDER) for (const i of flatItems(menuEntries(g, ready))) expect(i.label, i.id).not.toMatch(/^[a-z]|·/);
  });
});

describe("the recent list", () => {
  const memory = () => { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, map }; };
  it("keeps ten, newest first, without repeats", () => {
    const store = memory();
    for (let i = 0; i < 12; i++) rememberRecent({ id: `s${i}`, title: `Song ${i}` }, store);
    rememberRecent({ id: "s5", title: "Song 5" }, store);
    const list = readRecent(store);
    expect(list).toHaveLength(10); expect(list[0]!.id).toBe("s5"); expect(new Set(list.map((r) => r.id)).size).toBe(10);
  });
  it("survives broken storage", () => {
    const bad = { getItem: () => "{not json", setItem: () => { throw new Error("full"); } };
    expect(readRecent(bad)).toEqual([]); expect(() => rememberRecent({ id: "x", title: "X" }, bad)).not.toThrow();
    expect(RECENT_KEY).toContain("recent");
  });
  it("merges remembered songs with the library, dropping deleted ones and the open one", () => {
    const merged = mergeRecent([{ id: "b", title: "old name" }, { id: "gone", title: "Gone" }], [{ id: "a", title: "A" }, { id: "b", title: "B" }, { id: "c", title: "C" }], "c");
    expect(merged).toEqual([{ id: "b", title: "B" }, { id: "a", title: "A" }]);
  });
});

describe("the edit target", () => {
  const el = (matches: Record<string, unknown>): Element => ({ closest: (sel: string) => matches[sel.includes("textarea") ? "text" : sel] ?? null }) as unknown as Element;
  it("reads a text field, the piano roll, or nothing", () => {
    const field = { disabled: false };
    expect(targetOf(el({ text: field }))?.kind).toBe("text");
    const grid = { };
    expect(targetOf({ closest: (sel: string) => sel === ".cs-roll" ? { querySelector: () => grid } : null } as unknown as Element)).toEqual({ kind: "roll", el: grid });
    expect(targetOf(el({}))).toBeUndefined(); expect(targetOf(undefined)).toBeUndefined();
  });
  it("says the roll has no Cut, and a text field has everything", () => {
    expect(editSupport({ kind: "roll", el: {} as HTMLElement }).cut).toMatch(/no Cut yet/);
    expect(editSupport({ kind: "roll", el: {} as HTMLElement }).copy).toBe(true);
    expect(Object.values(editSupport({ kind: "text", el: {} as HTMLInputElement }))).toEqual([true, true, true, true]);
  });
});

describe("the menu panel markup", () => {
  it("gives every command item a SAG id, marks disabled items with their reason, and lists shortcuts", () => {
    const html = renderToStaticMarkup(<MenuPanel label="File" entries={menuEntries("File", blank)} run={() => {}} onClose={() => {}} />);
    expect(html).toContain(`data-sag-id="${sagIds.command("file.new")}"`);
    expect(html).toContain('aria-disabled="true"'); expect(html).toContain('title="Save needs a saved song. Wait for the save badge to say saved."');
    expect(html).toContain("Ctrl+Shift+S"); expect(html).toContain('aria-haspopup="menu"');
    const open = renderToStaticMarkup(<MenuPanel label="Edit" entries={menuEntries("Edit", ready)} run={() => {}} onClose={() => {}} />);
    expect(open).toContain("Ctrl+C");
  });
});
