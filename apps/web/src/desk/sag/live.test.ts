import { expect, it, vi } from "vitest";
import { addressKey, allNodes } from "@creation-studio/synth";
import { createSag } from "./live.ts";
import { createSynthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { director } from "../../debug/director.ts";
import { snapshotOf, workspaceStore } from "../workspace.ts";
import { windowRefKey } from "./ids.ts";
import { sagIds } from "./ids.ts";

it("live act set commits exactly one agent envelope and a completed director journey", async () => {
  const store = createSynthStore(psyTemplate()); store.setState({ sync: "server" });
  const node = [...allNodes(store.getState().song)].find((n) => n.node.module.id === "psybass")!;
  const id = sagIds.parameter(addressKey(node.address), "cutoff");
  const el = { dataset: { sagId: id }, getClientRects: () => [{}], closest: () => null, scrollIntoView: vi.fn(), focus: vi.fn() };
  const doc = { querySelectorAll: () => [el], dispatchEvent: vi.fn() } as unknown as Document;
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { fn(); return 1; });
  vi.stubGlobal("CustomEvent", class { constructor(public type: string, public init?: unknown) {} });
  let allowed = true;
  const opener = vi.fn();
  const sag = createSag(doc, vi.fn(), () => allowed, { store, openPlugin: opener, engine: { live: () => {}, touch: () => {}, applied: async () => undefined, ready: () => false } });
  try {
    const result = await sag.act(id, { type: "set", value: 1200 });
    expect(result).toMatchObject({ ok: true, value: 1200 });
    expect(opener).toHaveBeenCalledWith(node.address);
    expect(store.getState().pending).toHaveLength(1);
    expect(store.getState().pending[0]).toMatchObject({ source: "agent", commands: [{ op: "set_params", address: node.address, params: { cutoff: 1200 } }] });
    expect(store.getState().undoStack).toHaveLength(1);
    const journey = director.getState().journeys.find((j) => j.id === result.journey)!;
    expect(journey).toMatchObject({ kind: "gesture", done: true });
    expect(journey.stages.map((s) => s.name)).toEqual(["resolve", "commit", "act"]);
    allowed = false;
    await expect(sag.act(id, { type: "set", value: 1400 })).rejects.toThrow("off");
    expect(store.getState().pending).toHaveLength(1);
  } finally { sag.dispose(); vi.unstubAllGlobals(); }
});

it("borrows the mounted bridge so parameter-menu automation state survives across acts", async () => {
  const { studioBridge } = await import("../../pages/Synth/pluginbridge.ts");
  const { specOf } = await import("../catalog.ts");
  const { bindSagBridge } = await import("./bindings.ts");
  const store = createSynthStore(psyTemplate()); store.setState({ sync: "server" });
  const node = [...allNodes(store.getState().song)].find((n) => n.node.module.id === "psybass")!;
  const id = sagIds.parameter(addressKey(node.address), "cutoff");
  const engine = { live: () => {}, touch: () => {}, applied: async () => undefined, ready: () => false };
  const bound = studioBridge(node.address, specOf("psybass")!, { store, engine });
  const off = bindSagBridge("test-face", bound.agent);
  const el = { dataset: { sagId: id }, getClientRects: () => [{}], closest: (selector: string) => selector === ".desk-plugin" ? { dataset: { bridgeOwner: "test-face" } } : null, scrollIntoView: vi.fn(), focus: vi.fn() };
  const doc = { querySelectorAll: () => [el], dispatchEvent: vi.fn() } as unknown as Document;
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { fn(); return 1; });
  vi.stubGlobal("CustomEvent", class { constructor(public type: string, public init?: unknown) {} });
  const sag = createSag(doc, vi.fn(), () => true, { store, openPlugin: vi.fn(), engine });
  try {
    expect(await sag.act(id, { type: "menu", item: "record-automation" })).toMatchObject({ ok: true });
    expect(bound.bridge.get("cutoff").automation?.armed).toBe(true);
    expect(await sag.act(id, { type: "set", value: 1200 })).toMatchObject({ ok: true, value: 1200 });
    expect(bound.bridge.get("cutoff").automation?.armed).toBe(true);
    expect(store.getState().pending).toHaveLength(1);
    expect(store.getState().pending[0]!.source).toBe("agent");
  } finally { off(); bound.dispose(); sag.dispose(); vi.unstubAllGlobals(); }
});

it("installs only during dev/consent lifetime and revokes retained references", async () => {
  const { bridgeStore } = await import("../../pages/Synth/bridge-client.ts");
  const { installSag } = await import("./live.ts");
  const previous = bridgeStore.getState();
  bridgeStore.setState({ enabled: false });
  const view = { location: { href: "http://127.0.0.1:5174/?desk=1" } } as unknown as Window;
  const doc = { defaultView: view } as unknown as Document;
  const off = installSag(doc, vi.fn());
  try {
    expect(view.__sag).toBeUndefined();
    bridgeStore.setState({ enabled: true });
    const reference = view.__sag!;
    expect(reference).toBeDefined();
    bridgeStore.setState({ enabled: false });
    expect(view.__sag).toBeUndefined();
    expect(() => reference.find("play")).toThrow("off");
  } finally { off(); bridgeStore.setState(previous); }
});

it("refuses remote-model windows and their opening commands before any mount", async () => {
  const store = createSynthStore(psyTemplate());
  const command = vi.fn();
  const sag = createSag({ querySelectorAll: () => [] } as unknown as Document, command, () => true, { store });
  try {
    await expect(sag.open("w:designer")).rejects.toThrow("remote models");
    await expect(sag.open("w:designer:any")).rejects.toThrow("remote models");
    expect(await sag.act("c:window.designer", { type: "click" })).toMatchObject({ ok: false, error: expect.stringContaining("remote models") });
    expect(command).not.toHaveBeenCalled();
  } finally { sag.dispose(); }
});

it("word actions return tied candidates without opening or editing", async () => {
  const song = psyTemplate(); song.channels.find((c) => c.id === "kick")!.name = "Bass";
  const store = createSynthStore(song), opener = vi.fn(), command = vi.fn();
  const sag = createSag({ querySelectorAll: () => [] } as unknown as Document, command, () => true, { store, openPlugin: opener });
  try {
    expect(await sag.act("bass level", { type: "set", value: -8 })).toMatchObject({ ok: false, ambiguous: true, candidates: [expect.objectContaining({ id: "s:channel:bass/volDb" }), expect.objectContaining({ id: "s:channel:kick/volDb" })] });
    expect(store.getState().pending).toHaveLength(0);
    expect(opener).not.toHaveBeenCalled(); expect(command).not.toHaveBeenCalled();
  } finally { sag.dispose(); }
});

// The fake renderer reads the real workspace, but commits its DOM only on a later frame.
it.each(["glassbox", "findings", "mixer", "plugin"] as const)("opens, restores and focuses %s after its titlebar draws", async (type) => {
  const previous = snapshotOf(workspaceStore.getState());
  workspaceStore.getState().load({ ...previous, windows: [], focused: undefined });
  const store = createSynthStore(psyTemplate());
  const address = [...allNodes(store.getState().song)][0]!.address;
  const id = sagIds.window(type, type === "plugin" ? addressKey(address) : undefined);
  let frames = 0;
  const focus = vi.fn();
  const doc = { querySelectorAll: () => frames < 5 ? [] : workspaceStore.getState().windows.map((w) => {
    const sagId = sagIds.window(w.type, windowRefKey(w.ref));
    return { dataset: { sagId }, getClientRects: () => [{}],
      closest: (selector: string) => selector === ".desk-window" ? { querySelector: () => ({ dataset: { sagId } }) } : w.minimised || w.detached ? {} : null,
      scrollIntoView: vi.fn(), focus };
  }) } as unknown as Document;
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { frames++; fn(); return frames; });
  const sag = createSag(doc, vi.fn(), () => true, { store });
  try {
    expect(await sag.open(id)).toMatchObject({ ok: true, id, drawn: true, window: id });
    const win = workspaceStore.getState().windows[0]!;
    expect(workspaceStore.getState().focused).toBe(win.id);
    workspaceStore.getState().minimise(win.id);
    workspaceStore.getState().detach(win.id);
    expect(await sag.open(id)).toMatchObject({ ok: true, drawn: true });
    expect(workspaceStore.getState().windows).toHaveLength(1);
    expect(workspaceStore.getState().windows[0]).toMatchObject({ id: win.id, minimised: false, detached: false });
    expect(focus).toHaveBeenCalled();
    if (type === "plugin") {
      const second = [...allNodes(store.getState().song)][1]!.address;
      expect(await sag.open(sagIds.window(type, addressKey(second)))).toMatchObject({ ok: true, drawn: true });
      expect(workspaceStore.getState().windows).toHaveLength(2);
      expect(workspaceStore.getState().windows.find((w) => w.id === workspaceStore.getState().focused)?.ref).toEqual({ kind: "node", address: second });
    }
  } finally { sag.dispose(); workspaceStore.getState().load(previous); vi.unstubAllGlobals(); }
});

it("returns a bounded failure when an opened window never draws", async () => {
  const previous = snapshotOf(workspaceStore.getState());
  const store = createSynthStore(psyTemplate());
  const sag = createSag({ querySelectorAll: () => [] } as unknown as Document, vi.fn(), () => true, { store });
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", () => 1); // Also exercises a background tab with no frames.
  try {
    const opening = sag.open("w:glassbox");
    await vi.advanceTimersByTimeAsync(2000);
    expect(await opening).toMatchObject({ ok: false, drawn: false, reason: expect.stringContaining("deadline") });
  } finally { sag.dispose(); workspaceStore.getState().load(previous); vi.useRealTimers(); vi.unstubAllGlobals(); }
});
