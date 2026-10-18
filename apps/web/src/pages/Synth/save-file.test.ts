import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ openSong: vi.fn(async () => {}), state: { sync: "server", song: { id: "song-1", title: "psy roll", revision: 4 }, savedRevision: 4, pending: [] as unknown[] } }));
vi.mock("./session.ts", () => ({ session: { openSong: mocks.openSong, newSong: vi.fn() } }));
vi.mock("./store.ts", () => ({ synthStore: { getState: () => mocks.state }, saveBadge: (s: typeof mocks.state) => ({ kind: s.savedRevision === s.song.revision ? "saved" : "unsaved" }) }));
import { useMenuHost } from "../../desk/menu/host.ts";
import { saveAs, saveVersion } from "../../desk/menu/files.ts";
import { clearLoadedHandles, projectFileName, safeFileName, useFileNames, type FileHandle, type HandleStore, type SavePicker } from "./filehandle.ts";
import type { ProjectApi } from "../../desk/windows/projectApi.ts";

function fakeHandle(name: string, permission: PermissionState = "granted") {
  const writes: Blob[] = [];
  const handle: FileHandle = {
    name,
    createWritable: async () => ({ write: async (b) => { writes.push(b); }, close: async () => {} }),
    queryPermission: async () => permission,
    requestPermission: vi.fn(async () => permission),
  };
  return { handle, writes };
}
const memoryStore = (): HandleStore & { map: Map<string, FileHandle> } => {
  const map = new Map<string, FileHandle>();
  return { map, get: async (id) => map.get(id), set: async (id, h) => { map.set(id, h); } };
};
const branch = () => vi.fn(async () => new Response(JSON.stringify({ id: "song-2" }), { status: 201 })) as unknown as typeof fetch;
const api = (blob = new Blob(["zip"])) => ({ save: vi.fn(async () => blob), saveVersion: vi.fn(async () => ({ revision: 5, label: "x", at: "t" })) }) as unknown as ProjectApi & { save: ReturnType<typeof vi.fn>; saveVersion: ReturnType<typeof vi.fn> };
const workspace = { windows: [] } as never;

beforeEach(() => { vi.clearAllMocks(); mocks.state.savedRevision = 4; useMenuHost.setState({ dialog: undefined, notice: undefined, recent: [] }); useFileNames.setState({ names: {} }); clearLoadedHandles(); });

describe("saving to a file like FL", () => {
  it("Save as picks the file first, writes the copy once and remembers the file for the new song", async () => {
    const { handle, writes } = fakeHandle("psy roll copy.cspz");
    const picker = vi.fn(async () => handle) as unknown as SavePicker;
    const store = memoryStore(), project = api();
    await saveAs("psy roll copy", branch(), { picker, store, api: project, workspace });
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: "psy roll copy.cspz" }));
    expect(project.save).toHaveBeenCalledWith("song-2", "cspz", workspace);
    expect(writes).toHaveLength(1);
    expect(store.map.get("song-2")).toBe(handle);
    expect(useFileNames.getState().names["song-2"]).toBe("psy roll copy.cspz");
    expect(useMenuHost.getState().notice?.text).toContain("Saved psy roll copy.cspz");
  });
  it("Save rewrites the remembered file and keeps the library version", async () => {
    const { handle, writes } = fakeHandle("psy roll copy.cspz");
    const store = memoryStore(); store.map.set("song-1", handle);
    const project = api();
    await saveVersion(project, { store, workspace });
    expect(project.saveVersion).toHaveBeenCalledOnce();
    expect(writes).toHaveLength(1);
    expect(useMenuHost.getState().notice?.text).toContain("Saved psy roll copy.cspz");
    expect(useFileNames.getState().names["song-1"]).toBe("psy roll copy.cspz");
  });
  it("Save without a remembered file only keeps the library version", async () => {
    const project = api();
    await saveVersion(project, { store: memoryStore(), workspace });
    expect(project.save).not.toHaveBeenCalled();
    expect(useMenuHost.getState().notice?.text).toBe("Saved. Revision 5 is kept in Project, Versions.");
  });
  it("without a save dialog, or when it is cancelled, Save as makes the library copy and says where it lives", async () => {
    const store = memoryStore(), project = api();
    await saveAs("copy", branch(), { picker: undefined, store, api: project, workspace });
    expect(useMenuHost.getState().notice?.text).toMatch(/studio library, not in a file \(this browser has no save dialog\)/);
    const cancel = vi.fn(async () => { throw new DOMException("closed", "AbortError"); }) as unknown as SavePicker;
    await saveAs("copy", branch(), { picker: cancel, store, api: project, workspace });
    expect(useMenuHost.getState().notice?.text).toMatch(/you cancelled the save dialog/);
    expect(mocks.openSong).toHaveBeenCalledTimes(2);
    expect(project.save).not.toHaveBeenCalled();
    expect(store.map.size).toBe(0);
  });
  it("a refused write permission says so in words and still keeps the library version", async () => {
    const { handle, writes } = fakeHandle("a.cspz", "denied");
    const store = memoryStore(); store.map.set("song-1", handle);
    const project = api();
    await saveVersion(project, { store, workspace });
    expect(handle.requestPermission).toHaveBeenCalledOnce();
    expect(project.saveVersion).toHaveBeenCalledOnce();
    expect(writes).toHaveLength(0);
    expect(useMenuHost.getState().notice?.text).toMatch(/a\.cspz was not rewritten: the browser did not give write permission/);
  });
  it("names are filename-safe", () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe("a b c d e f g h i j");
    expect(safeFileName("  ..hidden. ")).toBe("hidden");
    expect(safeFileName("   ")).toBe("project");
    expect(safeFileName("x".repeat(200))).toHaveLength(80);
    expect(projectFileName("psy roll copy")).toBe("psy roll copy.cspz");
    expect(projectFileName("שיר", "csp")).toBe("שיר.csp");
  });

  it("a file deleted on disk is forgotten, and Save says to use Save as (Grok, Wave 3 review)", async () => {
    const store = memoryStore(), { handle } = fakeHandle("gone.cspz");
    handle.createWritable = async () => { throw new DOMException("The file is gone.", "NotFoundError"); };
    store.map.set("song-1", handle);
    useFileNames.setState({ names: { "song-1": "gone.cspz" } });
    await saveVersion(api(), { store, workspace });
    expect(useMenuHost.getState().notice?.text ?? String(useMenuHost.getState().notice)).toMatch(/gone\.cspz is gone.*Save as/);
    expect(useFileNames.getState().names["song-1"]).toBeUndefined();
  });
});
