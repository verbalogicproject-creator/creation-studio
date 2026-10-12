import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command as SongCommand } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { createSynthStore, synthStore } from "../../pages/Synth/store.ts";
import { CopilotContent, CopilotWindow } from "../windows/copilot.tsx";
import { COMMANDS, WINDOWS } from "../registry.ts";
import { workspaceStore } from "../workspace.ts";
import { START_LOCAL, useLocalModel } from "./localModel.ts";
import { applyPreview, describeCommand, discardPreview, proposeCurrent, useCopilot } from "./model.ts";

const initial = synthStore.getState();
const workspaceInitial = workspaceStore.getState();
const commands = [{ op: "add_bus" as const, bus: { id: "space-new", name: "Space", kind: "return" as const } }];
beforeEach(() => {
  useCopilot.setState({ request: "Add Space", provider: "local", preview: undefined, history: [], busy: false, problem: undefined }, true);
  useLocalModel.setState({ calls: 0, health: { state: "off", reason: "Model is down", start: START_LOCAL } }, true);
});
afterEach(() => { synthStore.setState(initial, true); workspaceStore.setState(workspaceInitial, true); vi.unstubAllGlobals(); });
describe("desk Copilot", () => {
  it("is a single window with a Windows menu command and renders the down instructions", () => {
    expect(WINDOWS.find((w) => w.type === "copilot")).toMatchObject({ multi: false, status: "built" });
    expect(COMMANDS.find((c) => c.id === "window.copilot")).toMatchObject({ menu: "Windows" });
    const html = renderToStaticMarkup(<CopilotWindow />);
    expect(html).toContain("Local model: off"); expect(html).toContain("serve-qwen.sh iq4"); expect(html).not.toContain("<textarea");
  });
  it("renders a running model's field, preview, controls and session history", () => {
    useLocalModel.setState({ health: { state: "on", start: START_LOCAL } });
    const song = synthStore.getState().song;
    useCopilot.setState({ preview: { commands, explanation: "Add a return", baseRevision: song.revision, songId: song.id, request: "Add Space" }, history: [{ request: "Add Space", songId: song.id, status: "preview" }] });
    const html = renderToStaticMarkup(<CopilotContent health={useLocalModel.getState().health} state={useCopilot.getState()} song={song} saved />);
    for (const text of ["Put a phaser on the acid", "Propose", "Add return bus Space", "Apply", "Discard", "This session"]) expect(html).toContain(text);
  });
  it("applies several commands in exactly one undo step and rejects a stale/song-switched preview", () => {
    const song = psyTemplate(), store = createSynthStore(song);
    const batch = [...commands, { op: "add_send" as const, owner: { kind: "channel" as const, id: "bass" }, bus: "space-new", levelDb: -12, pre: false, on: true }];
    const preview = { commands: batch, explanation: "Space send", baseRevision: song.revision, songId: song.id, request: "Add Space" };
    useCopilot.setState({ preview }); expect(applyPreview(store)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1); expect(store.getState().song.buses.some((b) => b.id === "space-new")).toBe(true);
    store.getState().undo(); expect(store.getState().song.buses).toEqual(song.buses);
    useCopilot.setState({ preview }); expect(applyPreview(store)).toBe(false);
    useCopilot.setState({ preview: { ...preview, baseRevision: store.getState().song.revision, songId: "another-song" } }); expect(applyPreview(store)).toBe(false);
  });
  it("discard changes no song and records the session outcome", () => {
    const song = synthStore.getState().song;
    useCopilot.setState({ preview: { commands, explanation: "Add", baseRevision: song.revision, songId: song.id, request: "Add Space" }, history: [{ request: "Add Space", songId: song.id, status: "preview" }] });
    discardPreview(); expect(synthStore.getState().song).toBe(song); expect(useCopilot.getState().preview).toBeUndefined(); expect(useCopilot.getState().history[0].status).toBe("discarded");
  });
  it("describes placement after an effect in words", () => {
    const song = psyTemplate(); song.channels[0].inserts.nodes.push({ id: "delay1", module: { id: "delay", version: "0.1.0" }, state: { params: {}, data: {} }, bypass: false });
    song.channels[0].inserts.edges = [{ id: "last", kind: "audio", from: { node: "delay1", port: "out" }, to: { node: "out", port: "in" }, delaySamples: 0 }];
    const command = SongCommand.parse({ op: "add_insert", owner: { kind: "channel", id: "kick" }, node: { id: "filter1", module: { id: "profilter", version: "0.1.0" } } });
    expect(describeCommand(song, command)).toBe("Add Pro Filter to Kick, after Delay");
  });
  it("uses the studio API and the saved revision, retaining a request after preview", async () => {
    const song = psyTemplate(); synthStore.getState().loadSong(song, { sync: "server" });
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith("/health") ? { state: "on", start: START_LOCAL } : { commands, explanation: "Add Space", baseRevision: song.revision }))); vi.stubGlobal("fetch", fetch);
    workspaceStore.getState().load({ version: 1, windows: [], layouts: [], cableMode: "full", browserWidth: 240, snap: true });
    workspaceStore.getState().open("mixer");
    workspaceStore.getState().open("plugin");
    await proposeCurrent();
    expect(fetch).toHaveBeenCalledWith(`/api/songs/${song.id}/copilot`, expect.objectContaining({ body: JSON.stringify({ request: "Add Space", baseRevision: song.revision, provider: "local", context: { focusedWindow: "w:plugin", openWindows: ["w:mixer", "w:plugin"] } }) }));
    expect(useCopilot.getState().history[0]).toMatchObject({ status: "preview" }); expect(useCopilot.getState().preview?.songId).toBe(song.id);
  });
});
