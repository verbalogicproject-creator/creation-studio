import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAsset, assetPath } from "@creation-studio/core";
import { FrozenState, channelFreezeHash } from "@creation-studio/synth";
import { createSong, freezeChannelToAsset, jobOutputDir } from "@creation-studio/synth/node";
import { songRoutes } from "../src/synth.ts";
import { renderJobs } from "../src/render-jobs.ts";

afterEach(() => vi.restoreAllMocks());
const post = (url: string, body: unknown) => songRoutes.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
describe("freeze routes and library ingestion (throwaway STUDIO_DATA)", () => {
  it("requires the saved revision and queues the selected channel without a GET render", async () => {
    const song = createSong("Freeze route", { template: "psy" });
    const enqueue = vi.spyOn(renderJobs, "enqueue").mockReturnValue({ id: "job-fixture", kind: "freeze", songId: song.id, revision: song.revision,
      options: { freezeChannel: "bass" }, status: "queued", progress: 0, createdAt: "x", files: [] });
    expect((await post(`/${song.id}/freeze`, { channel: "bass", revision: song.revision + 1 })).status).toBe(409);
    expect((await post(`/${song.id}/freeze`, { channel: "missing", revision: song.revision })).status).toBe(422);
    expect((await post(`/${song.id}/freeze`, { channel: "bass", revision: song.revision })).status).toBe(202);
    expect(enqueue).toHaveBeenCalledOnce(); expect(enqueue).toHaveBeenCalledWith(song, { freezeChannel: "bass" });
    expect((await songRoutes.request(`/${song.id}/freeze`)).status).toBe(404);
  });
  it("serves only this song's finished freeze manifest", async () => {
    const song = createSong("Freeze manifest", { template: "psy" }), job = { id: "job-manifest", kind: "freeze" as const, songId: song.id, revision: song.revision,
      options: { freezeChannel: "bass" }, status: "done" as const, progress: 1, createdAt: "x", files: [] };
    const frozen = FrozenState.parse({ asset: { id: "freeze-asset", provider: "local-synth" }, hash: channelFreezeHash(song, "bass"), endBeat: 4, seconds: 4 });
    const dir = jobOutputDir(job); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "freeze.json"), JSON.stringify(frozen));
    const get = vi.spyOn(renderJobs, "get").mockReturnValue(job);
    expect(await (await songRoutes.request(`/${song.id}/freeze/${job.id}`)).json()).toEqual(frozen);
    expect((await songRoutes.request(`/other-song/freeze/${job.id}`)).status).toBe(404);
    get.mockReturnValue({ ...job, status: "running" });
    expect((await songRoutes.request(`/${song.id}/freeze/${job.id}`)).status).toBe(404);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("stores freeze metadata in the library and render provenance beside a 48 kHz float WAV", async () => {
    const song = createSong("Freeze library", { template: "psy" });
    // Keep the integration sample short; every asset lives under Vitest's disposable data root.
    song.lanes.forEach((l) => l.blocks.forEach((b) => { b.length = 1; }));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "freeze-library-"));
    try {
      const frozen = await freezeChannelToAsset(song, dir, { channel: "bass" }), asset = getAsset(frozen.asset.id)!;
      expect(asset.meta).toMatchObject({ kind: "freeze", song: song.id, channel: "bass", songRevision: song.revision, hash: frozen.hash });
      expect(asset).toMatchObject({ kind: "derived", sampleRate: 48000, channels: 2, cost: 0 });
      const file = assetPath(asset), wav = fs.readFileSync(file);
      expect(wav.readUInt16LE(20)).toBe(3);
      expect(JSON.parse(fs.readFileSync(path.join(path.dirname(file), "provenance.json"), "utf8"))).toMatchObject({ source: "render", source_status: "derived", kind: "freeze", hash: frozen.hash });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
