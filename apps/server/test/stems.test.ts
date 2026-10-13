import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
// Exercise real library ingestion and SQL, with media probing/fingerprinting replaced; no subprocess/model.
vi.mock("../../../packages/core/src/ffmpeg.ts", () => ({ probe: async () => ({ duration: 0.1, sampleRate: 44100, channels: 1 }), loudness: async () => -12 }));
vi.mock("../../../packages/analysis/src/fingerprint/index.ts", () => ({ fingerprintAsset: async () => {} }));
import { addAsset, assetPath, database, dataDir, getAsset, listAssets } from "@creation-studio/core";
import { AssetRef } from "@creation-studio/synth";
import { idleBroker, type GpuBroker, type GpuJob } from "@creation-studio/gpu";
import { createStemsRoutes } from "../src/stems.ts";

let sequence = 0;
function wav(): Buffer {
  const n = 4410, bytes = Buffer.alloc(44 + n * 2), value = ++sequence;
  bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(44100, 24); bytes.writeUInt32LE(88200, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) bytes.writeInt16LE(Math.round(10000 * Math.sin(i * value * 0.01)), 44 + i * 2);
  return bytes;
}
const parent = (audio = wav()) => addAsset({ source: "upload", model: "upload", kind: "clip", title: "Parent loop", prompt: "fixture", audio, ext: "wav", mime: "audio/wav", licence: "yours" });
function fixtureBroker() {
  const base = idleBroker(), jobs = new Map<string, GpuJob>(), listeners = new Set<(job: GpuJob) => void>();
  const broker: GpuBroker = { ...base,
    submit: vi.fn((task, options) => {
      const job = { ...base.submit(task, options), id: `fixture-${++sequence}`, status: "queued" as const, error: undefined };
      jobs.set(job.id, job); for (const on of listeners) on(job); return job;
    }), get: (id) => jobs.get(id), onJob: (on) => { listeners.add(on); return () => { listeners.delete(on); }; },
  };
  const emit = (job: GpuJob) => { jobs.set(job.id, job); for (const on of listeners) on(job); };
  const complete = (id: string, roles?: string[]) => {
    const job = jobs.get(id)!;
    const wanted = roles ?? (job.task.task === "stems" && job.task.two ? ["vocals", "no_vocals"] : ["drums", "bass", "other", "vocals"]);
    const dir = path.join(dataDir, "gpu-fixtures", id); fs.mkdirSync(dir, { recursive: true });
    const files = wanted.map((role) => { const file = path.join(dir, `${role}.wav`); fs.writeFileSync(file, wav()); return { path: file, role, seconds: 0.1, sampleRate: 44100 }; });
    emit({ ...job, status: "done", files, meta: { gpuSeconds: 8 } });
  };
  return { broker, complete, emit };
}
const post = (routes: ReturnType<typeof createStemsRoutes>, body: unknown) => routes.request("/stems", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function saved(routes: ReturnType<typeof createStemsRoutes>, id: string) {
  let result: { status: string; stems: Record<string, { id: string; parentAsset: string }>; error?: string };
  await vi.waitFor(async () => {
    result = await (await routes.request(`/stems/${id}`)).json();
    expect(["done", "failed"]).toContain(result.status);
  });
  return result!;
}
describe("stem pipeline with fixture WAVs", () => {
  it("ingests four outputs with references, inherited rights, provenance and $0 accounting; GETs never submit", async () => {
    const fixture = fixtureBroker(), routes = createStemsRoutes(() => fixture.broker), take = await parent();
    const response = await post(routes, { asset: take.id }); expect(response.status).toBe(202);
    const start = await response.json() as { job: string; status: string };
    expect(start.status).toBe("queued");
    expect(fixture.broker.submit).toHaveBeenCalledWith({ task: "stems", src: assetPath(take) }, { tag: { asset: take.id } });
    expect(await (await routes.request(`/stems/${start.job}`)).json()).toMatchObject({ status: "queued", stems: {} });
    fixture.complete(start.job);
    const result = await saved(routes, start.job); expect(result.status).toBe("done");
    expect(Object.keys(result.stems).sort()).toEqual(["bass", "drums", "other", "vocals"]);
    for (const [role, ref] of Object.entries(result.stems)) {
      expect(AssetRef.safeParse(ref).success).toBe(true);
      expect(ref.parentAsset).toBe(take.id);
      const asset = getAsset(ref.id)!;
      expect(asset).toMatchObject({ kind: "derived", model: "htdemucs_ft", title: expect.stringContaining("Parent loop ·"), meta: { stem: role, licence: "yours", parentAssets: [take.id], stemsOf: { hash: take.meta.contentHash, model: "htdemucs_ft", job: start.job }, provenance: { engine: "demucs", model: "htdemucs_ft", licence: "MIT", termsCheckedOn: "2026-10-13", gpuSeconds: 8 } } });
      const rows = database().prepare("SELECT usd, note FROM ledger WHERE asset_id = ?").all(ref.id) as { usd: number; note: string }[];
      expect(rows).toHaveLength(1); expect(rows[0]!.usd).toBe(0); expect(JSON.parse(rows[0]!.note)).toMatchObject({ task: "stems", gpuSeconds: 2, audioSeconds: 0.1 });
      expect(JSON.parse(fs.readFileSync(path.join(path.dirname(assetPath(asset)), "provenance.json"), "utf8"))).toMatchObject({ source: "stems", source_status: "derived", parent_ids: [take.id] });
    }
    const before = listAssets({ model: "htdemucs_ft", limit: 1000 }).length;
    expect(await (await createStemsRoutes(() => fixture.broker).request(`/stems/${start.job}`)).json()).toMatchObject({ status: "done" });
    expect(listAssets({ model: "htdemucs_ft", limit: 1000 })).toHaveLength(before);
    expect(fixture.broker.submit).toHaveBeenCalledOnce();
  });
  it("reuses a complete content-hash cache across duplicate parent ids and route restarts; isolates two-stem mode", async () => {
    const fixture = fixtureBroker(), routes = createStemsRoutes(() => fixture.broker), audio = wav(), take = await parent(audio), duplicate = await parent(audio);
    const { job } = await (await post(routes, { asset: take.id })).json() as { job: string };
    fixture.complete(job); const original = await saved(routes, job);
    const cached = await (await post(createStemsRoutes(() => fixture.broker), { asset: duplicate.id })).json() as { cached: boolean; stems: Record<string, { id: string; parentAsset: string }> };
    expect(cached.cached).toBe(true); expect(cached.stems.drums.id).toBe(original.stems.drums.id); expect(cached.stems.drums.parentAsset).toBe(duplicate.id);
    expect(fixture.broker.submit).toHaveBeenCalledOnce();
    const two = await (await post(routes, { asset: take.id, two: "vocals" })).json() as { job: string };
    fixture.complete(two.job);
    expect(Object.keys((await saved(routes, two.job)).stems).sort()).toEqual(["no_vocals", "vocals"]);
    expect(await (await post(routes, { asset: take.id, two: "vocals" })).json()).toMatchObject({ status: "done", cached: true });
    expect(fixture.broker.submit).toHaveBeenCalledTimes(2);
  });
  it("deduplicates simultaneous requests and handles cancellation, refusal, missing and malformed outputs", async () => {
    const fixture = fixtureBroker(), routes = createStemsRoutes(() => fixture.broker), take = await parent();
    const answers = await Promise.all([post(routes, { asset: take.id }), post(routes, { asset: take.id })]);
    const first = await answers[0].json() as { job: string }, second = await answers[1].json() as { job: string };
    expect(first.job).toBe(second.job); expect(fixture.broker.submit).toHaveBeenCalledOnce();
    fixture.emit({ ...fixture.broker.get(first.job)!, status: "cancelled" });
    expect(await (await routes.request(`/stems/${first.job}`)).json()).toMatchObject({ status: "cancelled", stems: {} });
    const retry = await (await post(routes, { asset: take.id })).json() as { job: string };
    fixture.complete(retry.job, ["vocals"]);
    expect(await saved(routes, retry.job)).toMatchObject({ status: "failed", error: expect.stringContaining("exactly drums, bass, other, vocals") });
    expect((await post(routes, { asset: "missing" })).status).toBe(404);
    expect((await post(routes, { asset: take.id, two: "bass" })).status).toBe(422);
    expect((await routes.request("/stems/missing")).status).toBe(404);
    expect((await routes.request("/stems")).status).toBe(404);
    const refused = await (await post(createStemsRoutes(() => idleBroker()), { asset: take.id })).json();
    expect(refused).toMatchObject({ status: "failed", error: expect.stringContaining("isn't built") });
  });
  it("reports missing output files as failed instead of claiming ready stems", async () => {
    const fixture = fixtureBroker(), routes = createStemsRoutes(() => fixture.broker), take = await parent();
    const { job } = await (await post(routes, { asset: take.id, two: "vocals" })).json() as { job: string };
    fixture.emit({ ...fixture.broker.get(job)!, status: "done", meta: { gpuSeconds: 1 }, files: ["vocals", "no_vocals"].map((role) => ({ role, path: path.join(dataDir, "absent.wav"), seconds: 1, sampleRate: 44100 })) });
    expect(await saved(routes, job)).toMatchObject({ status: "failed", error: expect.stringContaining("Could not save stems") });
  });
  it("ingests a synchronous completion only once, even if the broker repeats done", async () => {
    const fixture = fixtureBroker(), submit = fixture.broker.submit;
    fixture.broker.submit = vi.fn((task, options) => {
      const job = submit(task, options); fixture.complete(job.id); return fixture.broker.get(job.id)!;
    });
    const routes = createStemsRoutes(() => fixture.broker), take = await parent();
    const { job } = await (await post(routes, { asset: take.id })).json() as { job: string };
    const first = await saved(routes, job);
    fixture.emit(fixture.broker.get(job)!);
    const second = await saved(routes, job);
    expect(second.stems).toEqual(first.stems);
    const ids = Object.values(first.stems).map((ref) => ref.id);
    const rows = database().prepare(`SELECT usd, note FROM ledger WHERE asset_id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { usd: number; note: string }[];
    expect(rows).toHaveLength(4); expect(rows.reduce((sum, row) => sum + JSON.parse(row.note).gpuSeconds, 0)).toBe(8);
  });
});
