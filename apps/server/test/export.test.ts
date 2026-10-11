// The export routes: POST renders, GET only serves a finished file. exportSong is wrapped so the options and a failure can be seen.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@creation-studio/synth/node", async (importActual) => {
  const actual = await importActual<typeof import("@creation-studio/synth/node")>();
  return { ...actual, exportSong: vi.fn(actual.exportSong) };
});
import * as node from "@creation-studio/synth/node";
import { songRoutes } from "../src/synth.ts";

const exportSong = vi.mocked(node.exportSong);
const post = (path: string, body: unknown) => songRoutes.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function newSong() {
  const res = await post("/", { title: "Export route test", bpm: 140, template: "psy" });
  return (await res.json()) as { id: string };
}
type Reply = { error?: string; files: { kind: string; name: string; bytes: number; url: string }[]; warnings: string[] };

beforeEach(() => {
  exportSong.mockClear();
});

describe("export routes", () => {
  it("does not render on a GET, and serves nothing that was not exported", async () => {
    const song = await newSong();
    const res = await songRoutes.request(`/${song.id}/export`);
    expect([404, 405]).toContain(res.status);
    expect((await songRoutes.request(`/${song.id}/export/file?path=nothing.wav`)).status).toBe(404);
    expect(exportSong).not.toHaveBeenCalled();
  });

  it("refuses a bad body and an unknown song", async () => {
    const song = await newSong();
    expect((await post(`/${song.id}/export`, {})).status).toBe(422);
    expect((await post(`/${song.id}/export`, { wav: true, fromBar: 0 })).status).toBe(422);
    expect((await post(`/${song.id}/export`, { wav: true, fromBar: 5, toBar: 2 })).status).toBe(422);
    expect((await post(`/${song.id}/export`, { wav: true, tailSeconds: 999 })).status).toBe(422);
    expect((await post(`/song-nope/export`, { midi: true })).status).toBe(404);
    expect(exportSong).not.toHaveBeenCalled();
  });

  it("hands the chosen options to exportSong", async () => {
    const song = await newSong();
    await post(`/${song.id}/export`, { midi: true, fromBar: 2, toBar: 3, tailSeconds: 1 });
    expect(exportSong).toHaveBeenCalledTimes(1);
    const [s, o] = exportSong.mock.calls[0]!;
    expect(s.id).toBe(song.id);
    expect(o).toEqual({ midi: true, fromBar: 2, toBar: 3, tailSeconds: 1 });
  });

  it("exports a file, lists its size, and serves it only through the checked name", async () => {
    const song = await newSong();
    const res = await post(`/${song.id}/export`, { midi: true });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Reply;
    const mid = body.files.find((f) => f.kind === "midi")!;
    expect(mid.bytes).toBeGreaterThan(0);
    const got = await songRoutes.request(mid.url.replace("/api/songs", ""));
    expect(got.status).toBe(200);
    expect(got.headers.get("content-disposition")).toContain("attachment");
    expect((await got.arrayBuffer()).byteLength).toBe(mid.bytes);
    for (const bad of ["../../x.mid", "..%2F..%2Fx.mid", "/etc/passwd", "stems/../x.mid", "a/b/c.wav", "x.exe"]) {
      expect((await songRoutes.request(`/${song.id}/export/file?path=${bad}`)).status).toBe(404);
    }
  });

  it("answers a failed render with its error", async () => {
    const song = await newSong();
    exportSong.mockRejectedValueOnce(new Error("ffmpeg fell over"));
    const res = await post(`/${song.id}/export`, { wav: true });
    expect(res.status).toBe(500);
    expect(((await res.json()) as Reply).error).toBe("ffmpeg fell over");
    exportSong.mockRejectedValueOnce(new Error("Nothing to export: the song has no blocks in that range."));
    expect((await post(`/${song.id}/export`, { wav: true })).status).toBe(422);
  });
});
