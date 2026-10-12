import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace, WindowState } from "@creation-studio/synth";
import { copyStyles, dockAfterReload, forwardKeys, isStyleNode, popupFeatures, type StyleDoc, type StyleNode, type StyleTarget } from "./detach.ts";
import { createWorkspaceStore, workspaceKey } from "./workspace.ts";
import { handleDeskKey, isTyping, type CommandContext } from "./commands.ts";

const rig = () => {
  const map = new Map<string, string>();
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } };
  return { map, storage, store: createWorkspaceStore(storage) };
};

describe("the workspace detach and attach transitions", () => {
  it("detaches a window (un-minimised, un-maximised), attaches it again and leaves the others alone", () => {
    const { store } = rig(); const s = store.getState(); const a = s.open("mixer"), b = s.open("rack");
    s.minimise(a); s.maximise(b);
    s.detach(a); s.detach(b);
    expect(store.getState().windows.map((w) => [w.detached, w.minimised, w.maximised])).toEqual([[true, false, false], [true, false, false]]);
    s.attach(a);
    expect(store.getState().windows.find((w) => w.id === a)?.detached).toBe(false);
    expect(store.getState().windows.find((w) => w.id === b)?.detached).toBe(true);
    s.attach("missing"); expect(store.getState().windows).toHaveLength(2);
  });
  it("saves the detached flag, and saves a named layout docked", () => {
    const { store, map } = rig(); const s = store.getState(); s.switchSong("a"); const id = s.open("mixer"); s.detach(id); s.saveLayout("L");
    expect(JSON.parse(map.get(workspaceKey("a"))!).windows[0].detached).toBe(true);
    expect(store.getState().layouts[0]?.windows[0]?.detached).toBe(false);
  });
});

describe("the reload rule", () => {
  const ws = Workspace.parse({ windows: [
    WindowState.parse({ id: "a", type: "mixer", ref: { kind: "song" }, x: 0, y: 0, w: 400, h: 300, z: 1, detached: true }),
    WindowState.parse({ id: "b", type: "rack", ref: { kind: "song" }, x: 0, y: 0, w: 400, h: 300, z: 2 }),
  ] });
  it("docks every detached window and lists them for the offer to reopen", () => {
    const r = dockAfterReload(ws);
    expect(r.workspace.windows.map((w) => w.detached)).toEqual([false, false]);
    expect(r.reopen).toEqual(["a"]);
    expect(ws.windows[0]?.detached).toBe(true);
  });
  it("returns a workspace with nothing detached as it is", () => {
    const plain = Workspace.parse({});
    expect(dockAfterReload(plain)).toEqual({ workspace: plain, reopen: [] });
  });
  it("applies on switching to a saved song, not to windows detached in this session", () => {
    const { store, storage } = rig(); const s = store.getState(); s.switchSong("a"); const id = s.open("mixer"); s.detach(id);
    expect(store.getState().windows[0]?.detached).toBe(true);
    const reloaded = createWorkspaceStore(storage); reloaded.getState().switchSong("a");
    expect(reloaded.getState().windows[0]?.detached).toBe(false);
    expect(reloaded.getState().reopen).toEqual([id]);
    reloaded.getState().detach(id); expect(reloaded.getState().reopen).toEqual([]);
    reloaded.getState().switchSong("b"); reloaded.getState().switchSong("a"); expect(reloaded.getState().windows[0]?.detached).toBe(false);
    expect(reloaded.getState().reopen).toEqual([id]);
    reloaded.getState().forgetReopen(id); expect(reloaded.getState().reopen).toEqual([]);
  });
  it("applies to a loaded layout or project workspace", () => {
    const { store } = rig(); store.getState().load(ws);
    expect(store.getState().windows[0]?.detached).toBe(false); expect(store.getState().reopen).toEqual(["a"]);
  });
});

class FakeNode implements StyleTarget {
  removed = false; children: FakeNode[] = [];
  attrs = new Map<string, string>();
  constructor(readonly tagName: string, public textContent: string | null = null, attrs: Record<string, string> = {}, public href?: string) { for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); if (name === "href") this.href = value; }
  remove() { this.removed = true; }
}
class FakeDoc {
  children: FakeNode[] = [];
  created: FakeNode[] = [];
  appended: StyleTarget[] = [];
  head = { children: this.children as ArrayLike<StyleNode>, append: (n: StyleTarget) => { this.appended.push(n); const at = this.children.indexOf(n as FakeNode); if (at >= 0) this.children.splice(at, 1); this.children.push(n as FakeNode); } };
  createElement(tag: string) { const n = new FakeNode(tag.toUpperCase()); this.created.push(n); return n; }
}
const asDoc = (d: FakeDoc) => d as unknown as StyleDoc;

describe("copying the page's styles into the popup", () => {
  const link = (href: string) => new FakeNode("LINK", null, { rel: "stylesheet", href: `/rel/${href}` }, `http://host/${href}`);
  const make = () => {
    const from = new FakeDoc(), to = new FakeDoc();
    from.children.push(link("app.css"), new FakeNode("STYLE", "a{color:red}"), new FakeNode("LINK", null, { rel: "icon" }), new FakeNode("META"), new FakeNode("STYLE", "b{color:blue}", { media: "print" }));
    let change = () => {}; let unwatched = false;
    const watch = (_head: unknown, cb: () => void) => { change = cb; return () => { unwatched = true; }; };
    return { from, to, watch, fire: () => change(), unwatched: () => unwatched };
  };
  it("knows a style from other head nodes", () => {
    expect(isStyleNode(new FakeNode("LINK", null, { rel: "stylesheet" }))).toBe(true);
    expect(isStyleNode(new FakeNode("LINK", null, { rel: "preload stylesheet" }))).toBe(true);
    expect(isStyleNode(new FakeNode("LINK", null, { rel: "icon" }))).toBe(false);
    expect(isStyleNode(new FakeNode("STYLE"))).toBe(true);
    expect(isStyleNode(new FakeNode("META"))).toBe(false);
  });
  it("copies stylesheets in order with absolute link addresses and media, and nothing else", () => {
    const r = make(); copyStyles(asDoc(r.from), asDoc(r.to), r.watch);
    expect(r.to.children.map((n) => n.tagName)).toEqual(["LINK", "STYLE", "STYLE"]);
    expect(r.to.children[0]!.attrs.get("href")).toBe("http://host/app.css");
    expect(r.to.children[0]!.attrs.get("rel")).toBe("stylesheet");
    expect(r.to.children.map((n) => n.textContent)).toEqual([null, "a{color:red}", "b{color:blue}"]);
    expect(r.to.children[2]!.attrs.get("media")).toBe("print");
  });
  it("copies a style injected later, rewrites a changed one and removes a removed one", () => {
    const r = make(); copyStyles(asDoc(r.from), asDoc(r.to), r.watch);
    r.from.children.push(new FakeNode("STYLE", "c{color:green}")); r.fire();
    expect(r.to.children.map((n) => n.textContent)).toEqual([null, "a{color:red}", "b{color:blue}", "c{color:green}"]);
    const second = r.from.children[1]!; second.textContent = "a{color:pink}"; r.fire();
    expect(r.to.children.map((n) => n.textContent)[1]).toBe("a{color:pink}");
    expect(r.to.created).toHaveLength(4);
    const gone = r.to.created[2]!; r.from.children.splice(4, 1); r.fire();
    expect(gone.removed).toBe(true);
    expect(r.to.children.filter((n) => !n.removed).map((n) => n.textContent)).toEqual([null, "a{color:pink}", "c{color:green}"]);
  });
  it("does not touch an unchanged copy, and stop removes the copies and the watch", () => {
    const r = make(); const c = copyStyles(asDoc(r.from), asDoc(r.to), r.watch);
    const before = r.to.appended.length; r.fire(); expect(r.to.appended.length).toBe(before);
    c.stop(); expect(r.unwatched()).toBe(true); expect(r.to.created.every((n) => n.removed)).toBe(true);
  });
});

describe("keys typed in the popup", () => {
  class Doc { l: ((e: KeyboardEvent) => void)[] = []; addEventListener(t: string, f: (e: KeyboardEvent) => void) { if (t === "keydown") this.l.push(f); } removeEventListener(t: string, f: (e: KeyboardEvent) => void) { if (t === "keydown") this.l = this.l.filter((x) => x !== f); } }
  it("hands keydown to the handler until stopped", () => {
    const doc = new Doc(), handle = vi.fn(); const stop = forwardKeys(doc as unknown as Document, handle);
    const event = { key: " " } as KeyboardEvent; doc.l.forEach((f) => f(event)); expect(handle).toHaveBeenCalledWith(event);
    stop(); expect(doc.l).toHaveLength(0);
  });
  // An element from another window is not an `instanceof HTMLElement` of this one; the check is by shape.
  const foreign = (editable: boolean, dialog = false) => ({ isContentEditable: false, closest: (sel: string) => editable && sel.startsWith("input") ? {} : dialog && sel.includes("dialog") ? {} : null });
  it("recognises typing in an element of another window", () => {
    expect(isTyping(foreign(true) as unknown as EventTarget)).toBe(true);
    expect(isTyping(foreign(false) as unknown as EventTarget)).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
  const context = () => ({ session: { togglePlay: vi.fn(async () => {}), undo: vi.fn(), redo: vi.fn(), panic: vi.fn(), newSong: vi.fn() }, workspace: rig().store, palette: vi.fn(), saveLayout: vi.fn() }) as unknown as CommandContext & { session: { togglePlay: ReturnType<typeof vi.fn>; undo: ReturnType<typeof vi.fn> } };
  const key = (k: string, target: unknown, extra: object = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target, defaultPrevented: false, isComposing: false, repeat: false, preventDefault: vi.fn(), ...extra }) as unknown as KeyboardEvent;
  const root = { contains: () => false, dispatchEvent: vi.fn() } as unknown as HTMLElement;
  beforeEach(() => { vi.stubGlobal("document", { activeElement: null }); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it("runs Space and Ctrl+Z from a popup (inside), and not from the main page when focus is outside the desk", () => {
    const c = context();
    expect(handleDeskKey(key(" ", foreign(false)), root, c)).toBe(false);
    expect(handleDeskKey(key(" ", foreign(false)), root, c, true)).toBe(true);
    expect(c.session.togglePlay).toHaveBeenCalledOnce();
    expect(handleDeskKey(key("z", foreign(false), { ctrlKey: true }), root, c, true)).toBe(true);
    expect(c.session.undo).toHaveBeenCalledOnce();
  });
  it("leaves keys alone in a popup's text field or dialog", () => {
    const c = context();
    expect(handleDeskKey(key(" ", foreign(true)), root, c, true)).toBe(false);
    expect(handleDeskKey(key(" ", foreign(false, true)), root, c, true)).toBe(false);
    expect(c.session.togglePlay).not.toHaveBeenCalled();
  });
});

describe("popup features", () => {
  it("sizes the popup to the window with a floor", () => {
    expect(popupFeatures({ w: 960.4, h: 600 })).toBe("width=960,height=600");
    expect(popupFeatures({ w: 100, h: 50 })).toBe("width=360,height=240");
  });
});
