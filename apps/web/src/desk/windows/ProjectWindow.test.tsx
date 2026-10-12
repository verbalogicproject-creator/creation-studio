import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("react", async (actual) => ({ ...await actual<typeof import("react")>(), ...(await import("../../pages/page-test-support.ts")).hooks }));
vi.mock("../../pages/Synth/session.ts", () => ({ session: { openSong: vi.fn(async () => {}), refresh: vi.fn(async () => {}) }, useSession: (key: string) => ({ songId: "song-project", revision: 0, save: "saved" })[key as "songId" | "revision" | "save"] }));
vi.mock("../../pages/Synth/samples.ts", () => ({ useMissingSamples: () => [], forgetSample: vi.fn(), ensureSample: vi.fn(async () => {}) }));
vi.mock("./projectApi.ts", async (actual) => ({ ...await actual<typeof import("./projectApi.ts")>(), downloadProject: vi.fn() }));
import { ProjectWindow } from "./ProjectWindow.tsx";
import { createProjectApi, type ProjectApi } from "./projectApi.ts";
import { memoryJournal } from "../../pages/Synth/journal.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { session } from "../../pages/Synth/session.ts";
import { button, elements, renderPage, resetPage, textOf } from "../../pages/page-test-support.ts";
import { SONG_SCHEMA_VERSION } from "@creation-studio/synth";
const imported = { ...psyTemplate(), id: "song-imported" };
let api: ProjectApi, journal = memoryJournal();
const page = () => renderPage(() => ProjectWindow({ api, journal }));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = async (label: string) => { button(page(), label).props.onClick(); page(); await tick(); page(); };
beforeEach(() => {
  vi.clearAllMocks(); journal = memoryJournal();
  api = { versions: vi.fn(async () => []), saveVersion: vi.fn(async () => ({ revision: 0, at: "t", label: "Checkpoint" })), restore: vi.fn(async () => imported), missing: vi.fn(async () => []), library: vi.fn(async () => []), relink: vi.fn(async () => imported), save: vi.fn(async () => new Blob()), open: vi.fn(async () => ({ song: imported, missing: [] })) };
});
afterEach(resetPage);
describe("Project content", () => {
  it("renders each tab's empty state", async () => {
    page(); await tick(); expect(textOf(page())).toContain("No saved versions yet.");
    await click("Recover"); expect(textOf(page())).toContain("No edits need recovery.");
    await click("Missing media"); expect(textOf(page())).toContain("No samples are missing.");
  });
  it("lists versions, restores the original and opens a restored new song", async () => {
    api.versions = vi.fn(async () => [{ revision: 4, label: "Before breakdown", at: "2026-10-11T12:00:00Z" }]);
    page(); await tick(); expect(textOf(page())).toContain("Before breakdown"); expect(textOf(page())).toContain("Revision 4");
    await click("Restore"); expect(api.restore).toHaveBeenCalledWith("song-project", 4, false); expect(session.refresh).toHaveBeenCalled();
    await tick(); await click("Open as new song"); expect(api.restore).toHaveBeenCalledWith("song-project", 4, true); expect(session.openSong).toHaveBeenCalledWith("song-imported");
  });
  it("keeps recoverable entries readable and asks before discarding", async () => {
    await journal.put({ songId: "song-project", songFormat: SONG_SCHEMA_VERSION - 1, baseRevision: 1, idempotencyKey: "refused-edit-key", envelope: { commands: [] }, label: "Old cutoff edit", at: "2026-10-11T12:00:00Z" });
    page(); await tick(); await click("Recover"); expect(textOf(page())).toContain("Old cutoff edit");
    await click("Discard"); expect(await journal.list("song-project")).toHaveLength(1); expect(textOf(page())).toContain("Discard this edit?");
    await click("Discard edit"); expect(await journal.list("song-project")).toEqual([]);
  });
  it("lists missing media and relinks through the library picker", async () => {
    api.missing = vi.fn(async () => ["lost-sample"]); api.library = vi.fn(async () => [{ id: "library-clap", title: "Clap" }]);
    page(); await tick(); await click("Missing media"); expect(textOf(page())).toContain("lost-sample");
    await click("Locate…"); expect(textOf(page())).toContain("Clap"); await click("Clap");
    expect(api.relink).toHaveBeenCalledWith("song-project", "lost-sample", "library-clap"); expect(session.refresh).toHaveBeenCalled();
  });
  it("opens the imported song through the session", async () => {
    page(); await tick();
    const input = elements(page()).find((el) => el.type === "input" && el.props.type === "file")!;
    input.props.onChange({ target: { files: [{ name: "tune.cspz" }], value: "tune.cspz" } }); await tick();
    expect(api.open).toHaveBeenCalled(); expect(session.openSong).toHaveBeenCalledWith("song-imported");
  });
});
describe("Project API", () => {
  it("posts restore and open-as-new with their correct routes and bodies", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ song: imported }), { status: 200 }));
    const client = createProjectApi(fetcher);
    await client.restore("song-a", 7, false); await client.restore("song-a", 7, true);
    expect(fetcher).toHaveBeenNthCalledWith(1, "/api/songs/song-a/versions/7/restore", expect.objectContaining({ method: "POST", body: '{"asNew":false}' }));
    expect(fetcher).toHaveBeenNthCalledWith(2, "/api/songs/song-a/versions/7/restore", expect.objectContaining({ body: '{"asNew":true}' }));
  });
});
