import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ openSong: vi.fn(async () => {}), newSong: vi.fn(async () => "song-new"), edit: vi.fn(() => true), state: { sync: "server", song: { id: "song-1", title: "Demo", revision: 4, channels: [], patterns: [], lanes: [] }, savedRevision: 4, saving: false, saveFailed: false, pending: [] as unknown[], edit: undefined as unknown } }));
mocks.state.edit = mocks.edit;
vi.mock("../../pages/Synth/session.ts", () => ({ session: { openSong: mocks.openSong, newSong: mocks.newSong } }));
vi.mock("../../pages/Synth/store.ts", () => ({ synthStore: { getState: () => mocks.state }, saveBadge: (s: typeof mocks.state) => ({ kind: s.savedRevision === s.song.revision ? "saved" : "unsaved" }) }));
vi.mock("../windows/projectApi.ts", () => ({ projectApi: {}, downloadProject: vi.fn() }));
vi.mock("../../pages/Synth/filehandle.ts", async (orig) => ({ ...(await orig<typeof import("../../pages/Synth/filehandle.ts")>()), recall: vi.fn(async () => undefined) }));
import { createWorkspaceStore } from "../workspace.ts";
import { useMenuHost } from "./host.ts";
import { downloadProjectFile, fileHandlers, newFromTemplate, saveAs, saveTemplateFromSong, saveVersion, songState } from "./files.ts";
import type { Template } from "../../pages/Synth/templates.ts";
import { downloadProject } from "../windows/projectApi.ts";
import type { CommandContext } from "../commands.ts";
import type { ProjectApi } from "../windows/projectApi.ts";

const context = () => ({ session: { newSong: mocks.newSong }, workspace: createWorkspaceStore({ getItem: () => null, setItem: () => {} }), palette: vi.fn(), saveLayout: vi.fn() }) as unknown as CommandContext;
beforeEach(() => { vi.clearAllMocks(); mocks.state.savedRevision = 4; mocks.state.sync = "server"; useMenuHost.setState({ dialog: undefined, notice: undefined, recent: [] }); });

describe("File menu actions", () => {
  it("New project makes a song when saved, and asks first when edits are unsaved", async () => {
    await fileHandlers["file.new"]!(context()); expect(mocks.newSong).toHaveBeenCalledOnce();
    mocks.state.savedRevision = 3;
    await fileHandlers["file.new"]!(context()); expect(mocks.newSong).toHaveBeenCalledOnce();
    expect(useMenuHost.getState().dialog).toEqual({ kind: "new-unsaved" });
  });
  it("New from template lists the templates when saved, and asks first when edits are unsaved", async () => {
    await fileHandlers["file.new-template"]!(context());
    expect(useMenuHost.getState().dialog).toEqual({ kind: "templates" });
    mocks.state.savedRevision = 3;
    await fileHandlers["file.new-template"]!(context());
    expect(useMenuHost.getState().dialog).toEqual({ kind: "new-unsaved" });
  });
  it("a template makes a normal new song that opens at once; unsaved edits refuse it in words", async () => {
    const template = { id: "empty", label: "Empty", blurb: "", build: () => { throw new Error("not built here"); } } as Template;
    const create = vi.fn(async () => "song-t");
    await newFromTemplate(template, create);
    expect(create).toHaveBeenCalledWith(template);
    expect(mocks.openSong).toHaveBeenCalledWith("song-t");
    expect(useMenuHost.getState().notice?.text).toContain("Empty template");
    mocks.state.savedRevision = 3;
    await expect(newFromTemplate(template, create)).rejects.toThrow("Wait for the song to finish saving");
    expect(create).toHaveBeenCalledOnce();
  });
  it("From this song saves the open song as a template and says where to find it", async () => {
    const save = vi.fn(async () => ({ id: "user-x", name: "Mine", created: "t", song: {} }));
    await saveTemplateFromSong("Mine", save);
    expect(save).toHaveBeenCalledWith(mocks.state.song, "Mine");
    expect(useMenuHost.getState().notice?.text).toContain("Mine");
  });
  it("Save keeps a named version of the saved song and says which revision", async () => {
    const api = { saveVersion: vi.fn(async () => ({ revision: 7, label: "x", at: "now" })) } as unknown as ProjectApi;
    await saveVersion(api);
    expect(api.saveVersion).toHaveBeenCalledWith("song-1", "Saved from the File menu");
    expect(useMenuHost.getState().notice?.text).toContain("Revision 7");
  });
  it("refuses Save, Save as and collected downloads while edits are unsaved, in words", async () => {
    mocks.state.savedRevision = 3;
    expect(songState().saved).toBe(false);
    await expect(saveVersion({} as ProjectApi)).rejects.toThrow("Save needs a saved song");
    await expect(downloadProjectFile("cspz", {} as ProjectApi)).rejects.toThrow("Saving a collected project needs a saved song");
    expect(() => fileHandlers["file.saveas"]!(context())).toThrow("Save as needs a saved song");
  });
  it("Save collected downloads the .cspz of the saved song with the workspace", async () => {
    const blob = new Blob(["z"]);
    const api = { save: vi.fn(async () => blob) } as unknown as ProjectApi;
    const workspace = { windows: [] } as never;
    await downloadProjectFile("cspz", api, workspace);
    expect(api.save).toHaveBeenCalledWith("song-1", "cspz", workspace);
    expect(downloadProject).toHaveBeenCalledWith(blob, "Demo.cspz");
  });
  it("Save as branches the saved revision under the new name and opens the copy", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ id: "song-2" }), { status: 201 }));
    await saveAs(" My copy ", fetcher as unknown as typeof fetch, { picker: undefined });
    expect(fetcher).toHaveBeenCalledWith("/api/songs/song-1/branch", expect.objectContaining({ method: "POST", body: JSON.stringify({ revision: 4, title: "My copy" }) }));
    expect(mocks.openSong).toHaveBeenCalledWith("song-2");
    await expect(saveAs("  ", fetcher as unknown as typeof fetch, { picker: undefined })).rejects.toThrow("Give the new project a name.");
  });
  it("Save as and Add pack open their dialogs; Export items open the Export window; the MIDI import needs a song", async () => {
    fileHandlers["file.saveas"]!(context()); expect(useMenuHost.getState().dialog).toEqual({ kind: "saveas", title: "Demo copy" });
    fileHandlers["file.import.pack"]!(context()); expect(useMenuHost.getState().dialog).toEqual({ kind: "pack" });
    const c = context(); fileHandlers["file.export.stems"]!(c);
    expect(c.workspace.getState().windows.map((w) => w.type)).toEqual(["export"]);
    mocks.state.sync = "memory";
    expect(() => fileHandlers["file.import.midi"]!(context())).toThrow("Open a saved song first");
  });
  it("opens the Journey console from Help", () => {
    const c = context(); fileHandlers["help.journeys"]!(c);
    expect(c.workspace.getState().windows.map((w) => w.type)).toEqual(["journeys"]);
  });
});
