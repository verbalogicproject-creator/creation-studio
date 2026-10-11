// The export routes: POST renders, GET only serves a finished file. exportSong is wrapped so the options and a failure can be seen.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@creation-studio/synth/node", async (importActual) => {
  const actual = await importActual<typeof import("@creation-studio/synth/node")>();
  return { ...actual, exportSong: vi.fn(actual.exportSong) };
});
import fs from "node:fs";
import path from "node:path";
import { addAsset, dataDir } from "@creation-studio/core";
import { encodeWav } from "@creation-studio/synth";
import * as node from "@creation-studio/synth/node";
import { songRoutes } from "../src/synth.ts";

const exportSong = vi.mocked(node.exportSong);
const post = (path: string, body: unknown) => songRoutes.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function newSong() {
  const res = await post("/", { title: "Export route test", bpm: 140, template: "psy" });
  return (await res.json()) as { id: string; revision: number };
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
    expect(o).toEqual({ midi: true, fromBar: 2, toBar: 3, tailSeconds: 1, resolveSample: expect.any(Function) });
  });

  it("renders only the requested saved revision, while accepting older clients without one", async () => {
    const song = await newSong();
    await node.applyToSong(song.id, { baseRevision: song.revision, idempotencyKey: `rename-${song.id}`, commands: [{ op: "set", field: "title", value: "Latest title" }], source: "ui" });
    const saved = node.getSong(song.id).revision;
    for (const sent of [saved - 1, saved + 1].filter((n) => n >= 0)) {
      const res = await post(`/${song.id}/export`, { midi: true, revision: sent });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "stale", saved, sent });
    }
    expect(exportSong).not.toHaveBeenCalled();
    expect((await post(`/${song.id}/export`, { midi: true, revision: 0.5 })).status).toBe(422);
    expect((await post(`/${song.id}/export`, { midi: true, revision: saved })).status).toBe(200);
    expect(exportSong.mock.calls[0]![0].revision).toBe(saved);
    expect((await post(`/${song.id}/export`, { midi: true })).status).toBe(200);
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

  // A song with only an audio channel playing one take from the library (8 beats at 120 bpm = 4 s).
  async function takeSong(assetId: string) {
    const song = node.createSong("Take export", { bpm: 120, template: "empty" });
    const withTake = {
      ...song,
      channels: [{ id: "take", name: "Take", kind: "audio" }],
      patterns: [{ id: "a1", kind: "audio", name: "take", lengthBeats: 8, asset: { id: assetId, provider: "test" }, srcIn: 0, loop: false, channel: "take" }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "a1", start: 0, length: 8, offset: 0 }] }],
    };
    fs.writeFileSync(path.join(dataDir, "songs", `${song.id}.json`), JSON.stringify(withTake));
    return song.id;
  }

  it("resolves a library WAV sample so the export is not silent", async () => {
    const SR = 48000, tone = new Float32Array(SR * 2).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 330 * i) / SR));
    const asset = await addAsset({ model: "test", kind: "upload", title: "tone", prompt: "", audio: Buffer.from(encodeWav([tone], SR, { format: "s16" })), ext: "wav", mime: "audio/wav", parentId: null, meta: {} });
    const id = await takeSong(asset.id);
    const body = (await (await post(`/${id}/export`, { wav: true, tailSeconds: 0.2 })).json()) as Reply & { peakDb: number | null };
    expect(body.warnings.filter((w) => /missing sample/.test(w))).toEqual([]);
    expect(Number.isFinite(body.peakDb)).toBe(true);
    const wav = body.files.find((f) => f.kind === "wav")!;
    const decoded = node.loadSamples(["x"], () => new Uint8Array(fs.readFileSync(path.join(dataDir, "renders", id, wav.name))))["x"]!;
    const ch = decoded.channels[0]!;
    let peak = 0;
    for (let k = 0; k < SR; k++) peak = Math.max(peak, Math.abs(ch[k]!));
    expect(peak).toBeGreaterThan(0.05);
  });

  it("warns about a sample that is not in the library and still renders", async () => {
    const id = await takeSong("no-such-asset");
    const body = (await (await post(`/${id}/export`, { wav: true, tailSeconds: 0.1 })).json()) as Reply;
    expect(body.warnings).toContain("missing sample no-such-asset");
    expect(body.files.some((f) => f.kind === "wav")).toBe(true);
  });
});
