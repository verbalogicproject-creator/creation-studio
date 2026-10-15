import { describe, expect, it } from "vitest";
import { Workspace } from "@creation-studio/synth";
import { psyTemplate } from "../pages/Synth/template.ts";
import { createWorkspaceStore, snapshotOf, workspaceKey } from "./workspace.ts";
const rig = () => {
  const map = new Map<string, string>();
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } };
  return { map, storage, store: createWorkspaceStore(storage) };
};
describe("workspace persistence", () => {
  it("survives a store reload with geometry, cable mode, snap, focus and named layouts", () => {
    const { store, storage, map } = rig(); const s = store.getState(); s.switchSong("song-a");
    const id = s.open("playlist"); s.geometry(id, { x: 40, y: 48, w: 600, h: 400 }); s.cycleCables(); s.toggleSnap(); s.saveLayout("My mix");
    const reloaded = createWorkspaceStore(storage); reloaded.getState().switchSong("song-a");
    expect(snapshotOf(reloaded.getState())).toEqual(snapshotOf(store.getState()));
    expect(Workspace.safeParse(JSON.parse(map.get(workspaceKey("song-a"))!)).success).toBe(true);
    expect(map.get(workspaceKey("song-a"))).not.toContain("songId");
  });
  it("isolates layouts per song", () => {
    const { store } = rig(); const s = store.getState(); s.switchSong("a"); s.open("mixer"); s.switchSong("b");
    expect(store.getState().windows).toHaveLength(0); s.open("rack"); s.switchSong("a");
    expect(store.getState().windows.map((w) => w.type)).toEqual(["mixer"]);
  });
  it("rejects malformed storage using the workspace schema", () => {
    const { store, map } = rig(); map.set(workspaceKey("a"), '{"windows":[{"type":"mixer"}]}'); store.getState().switchSong("a");
    expect(store.getState().windows).toEqual([]); expect(store.getState().cableMode).toBe("focused");
    map.set(workspaceKey("b"), "not json"); store.getState().switchSong("b"); expect(store.getState().windows).toEqual([]);
  });
  it("prunes a deleted channel's window and focus, retains its saved layout for valid future subjects", () => {
    const { store } = rig(); const song = psyTemplate(); const s = store.getState(); s.switchSong("a", song);
    const id = s.open("instrument", { kind: "channel", id: song.channels[0]!.id }); s.saveLayout("Sound");
    s.reconcile({ ...song, channels: song.channels.slice(1) });
    expect(store.getState().windows).toHaveLength(0); expect(store.getState().focused).toBeUndefined();
    expect(store.getState().layouts[0]?.windows[0]?.id).toBe(id);
    s.applyLayout("Sound", { ...song, channels: song.channels.slice(1) }); expect(store.getState().windows).toHaveLength(0);
  });
  it("prunes on loading a stored song workspace", () => {
    const { store } = rig(); const song = psyTemplate(); const s = store.getState(); s.switchSong("a", song);
    s.open("roll", { kind: "pattern", id: song.patterns[0]!.id }); s.switchSong("b"); s.switchSong("a", { ...song, patterns: [] });
    expect(store.getState().windows).toEqual([]); expect(store.getState().focused).toBeUndefined();
  });
  it("focuses an existing subject and allows separate subjects of multi-instance windows", () => {
    const { store } = rig(); const s = store.getState(); const a = s.open("instrument", { kind: "channel", id: "a" });
    const b = s.open("instrument", { kind: "channel", id: "b" }); expect(a).not.toBe(b); expect(s.open("instrument", { kind: "channel", id: "a" })).toBe(a);
    expect(store.getState().focused).toBe(a); expect(store.getState().windows.at(-1)?.id).toBe(a);
    s.minimise(a); s.restore(a); expect(store.getState().windows.find((w) => w.id === a)?.minimised).toBe(false);
  });
  it("clamps all windows and browser width, and restores maximised geometry", () => {
    const { store } = rig(); const s = store.getState(); const id = s.open("mixer"); const before = store.getState().windows[0];
    s.maximise(id); s.maximise(id); expect(store.getState().windows[0]?.w).toBe(before?.w);
    s.setBench({ w: 500, h: 300 }); expect(store.getState().windows[0]?.w).toBe(500); s.browserWidthTo(999); expect(store.getState().browserWidth).toBe(264);
    s.browserWidthTo(10); expect(store.getState().browserWidth).toBe(240);
  });
});

// Rule R5, saved means saved: a key added to the Workspace schema must travel through snapshotOf, storage and a reload.
describe("every Workspace key is saved (R5)", () => {
  const win = { id: "w1", type: "mixer", ref: { kind: "song" as const }, x: 12, y: 34, w: 500, h: 300, z: 3, minimised: true, maximised: false, scale: 1.5 as const, detached: false };
  // Required<Workspace>: a new schema key will not compile here until the test gives it a non-default value.
  const full: Required<Workspace> = {
    version: Workspace.parse({}).version,
    windows: [win],
    focused: "w1",
    layouts: [{ name: "Mix", windows: [{ ...win, id: "w2" }] }],
    cableMode: "off",
    browserWidth: 260,
    snap: false,
    selection: { channel: "kick", pattern: "roll", lane: "L1", range: { start: 4, end: 12 } },
    keymap: { "view.snap": "Ctrl+B" },
  };
  it("the test sets every schema key to a non-default value", () => {
    const defaults = Workspace.parse({}) as Record<string, unknown>;
    for (const key of Object.keys(Workspace.shape)) {
      expect(Object.keys(full), key).toContain(key);
      if (key !== "version") expect(full[key as keyof Workspace], key).not.toEqual(defaults[key]);
    }
    expect(Object.keys(full).sort()).toEqual(Object.keys(Workspace.shape).sort());
  });
  it("snapshotOf keeps exactly the schema's keys, and every value", () => {
    const snap = snapshotOf(Workspace.parse(full));
    expect(Object.keys(snap).sort()).toEqual(Object.keys(Workspace.shape).sort());
    expect(snap).toEqual(full);
  });
  it("every key survives the store's save and a reload", () => {
    const { store, storage } = rig(); store.getState().switchSong("song-r5");
    store.setState({ ...full });
    const reloaded = createWorkspaceStore(storage); reloaded.getState().switchSong("song-r5");
    expect(snapshotOf(reloaded.getState())).toEqual(full);
  });
});

