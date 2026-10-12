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
