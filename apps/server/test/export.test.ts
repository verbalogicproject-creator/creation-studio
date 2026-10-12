vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-dk2-test-"));
});
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { addAsset } from "@creation-studio/core";
import { encodeWav, type RenderJob } from "@creation-studio/synth";
import { applyToSong, createSong, getSong, jobOutputDir, loadSamples, writeSongRevision } from "@creation-studio/synth/node";
import { songRoutes } from "../src/synth.ts";
import { renderJobs, renderJobRoutes } from "../src/render-jobs.ts";
const post = (url: string, body: unknown) => songRoutes.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function finish(job: RenderJob): Promise<RenderJob> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const current = renderJobs.get(job.id)!;
    if (!["queued", "running"].includes(current.status)) return current;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("The test export did not finish.");
}
describe("export job routes", () => {
  it("never renders on GET and validates options and the saved revision", async () => {
    const song = createSong("Export options", { template: "psy" });
    expect((await songRoutes.request(`/${song.id}/export`)).status).toBe(404);
    for (const body of [{}, { wav: true, fromBar: 0 }, { midi: true, revision: 0.5 }, { wav: true, fromBar: 5, toBar: 2 }]) expect((await post(`/${song.id}/export`, body)).status).toBe(422);
    await applyToSong(song.id, { baseRevision: 0, idempotencyKey: `rename-${song.id}`, commands: [{ op: "set", field: "title", value: "Latest title" }] });
    expect((await post(`/${song.id}/export`, { midi: true, revision: 0 })).status).toBe(409);
    expect((await post("/song-missing/export", { midi: true })).status).toBe(404);
  });
  it("answers another request in under 100 ms while the child runs and serves only finished listed files", async () => {
    const song = createSong("MIDI worker", { template: "psy" });
    const res = await post(`/${song.id}/export`, { midi: true, revision: song.revision });
    expect(res.status).toBe(202);
    const queued = await res.json() as RenderJob;
    expect(["queued", "running"]).toContain(queued.status);
    const start = performance.now();
    expect((await songRoutes.request(`/${song.id}`)).status).toBe(200);
    expect(performance.now() - start).toBeLessThan(100);
    const job = await finish(queued);
    expect(job.status).toBe("done");
    const file = job.files.find((f) => f.name.endsWith(".mid"))!;
    expect(file.bytes).toBeGreaterThan(0);
    const got = await songRoutes.request(`/${song.id}/export/file?job=${job.id}&path=${file.name}`);
    expect(got.status).toBe(200); expect((await got.arrayBuffer()).byteLength).toBe(file.bytes);
    for (const bad of ["../../x.mid", "stems/../x.mid", "a/b/c.wav", "x.exe"]) expect((await songRoutes.request(`/${song.id}/export/file?job=${job.id}&path=${bad}`)).status).toBe(404);
    expect((await songRoutes.request(`/${song.id}/export/file?path=${file.name}`)).status).toBe(404);
    expect((await renderJobRoutes.request(`/${job.id}`)).status).toBe(200);
  });
  it("cancels a real worker with no unfinished files", async () => {
    const song = createSong("Cancel worker", { template: "psy" });
    const job = await (await post(`/${song.id}/export`, { wav: true, toBar: 10000 })).json() as RenderJob;
    const response = await renderJobRoutes.request(`/${job.id}/cancel`, { method: "POST" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "cancelled", files: [] });
    expect(fs.existsSync(jobOutputDir(job))).toBe(false);
  });
  it("reports a failed render in the job in plain words", async () => {
    const song = createSong("Empty export");
    const job = await (await post(`/${song.id}/export`, { wav: true })).json() as RenderJob;
    expect(await finish(job)).toMatchObject({ status: "failed", error: expect.stringContaining("Nothing to export"), files: [] });
  });
  it("resolves library WAV bytes inside the worker so the render is audible", async () => {
    const rate = 48000, tone = new Float32Array(rate).map((_, i) => 0.5 * Math.sin(2 * Math.PI * 330 * i / rate));
    const asset = await addAsset({ source: "upload", model: "test", kind: "derived", title: "tone", prompt: "", audio: Buffer.from(encodeWav([tone], rate)), ext: "wav", mime: "audio/wav" });
    const song = createSong("Take worker", { bpm: 120 });
    writeSongRevision({ ...getSong(song.id), channels: [{ id: "take", name: "Take", kind: "audio" }], patterns: [{ id: "a1", kind: "audio", name: "Take", lengthBeats: 2, asset: { id: asset.id }, srcIn: 0, loop: false, channel: "take" }], lanes: [{ id: "L1", name: "Take", mute: false, blocks: [{ id: "b1", pattern: "a1", start: 0, length: 2, offset: 0 }] }] }, "take");
    const job = await finish(await (await post(`/${song.id}/export`, { wav: true, tailSeconds: 0 })).json() as RenderJob);
    expect(job.status, job.error).toBe("done");
    const wav = job.files.find((f) => f.name.endsWith(".wav"))!;
    const decoded = loadSamples(["x"], () => new Uint8Array(fs.readFileSync(path.join(jobOutputDir(job), wav.name))))["x"]!;
    expect(decoded.channels[0]!.some((n) => Math.abs(n) > 0.05)).toBe(true);
  });
});
