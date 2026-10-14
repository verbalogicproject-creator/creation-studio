import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
// Real SQL/library and WAV handling; probing/fingerprinting cannot launch a subprocess in these tests.
vi.mock("../../../packages/core/src/ffmpeg.ts", () => ({ probe: async () => ({ duration: 5, sampleRate: 8000, channels: 1 }), loudness: async () => -12 }));
vi.mock("../../../packages/analysis/src/fingerprint/index.ts", () => ({ fingerprintAsset: async () => {} }));
import { addAsset, assetPath, database, dataDir, getAsset, listAssets } from "@creation-studio/core";
import { OracleCell, Song } from "@creation-studio/synth";
import { decodeOracleWav } from "@creation-studio/synth/node";
import { idleBroker, sineWav, type GpuBroker, type GpuJob } from "@creation-studio/gpu";
import { createOracleRoutes } from "../src/oracle.ts";
import { setGpuBroker } from "../src/gpu.ts";
import { app } from "../src/app.ts";

let sequence = 0;
function fixtureBroker(mode: "normal" | "bad-stems" | "failed" = "normal", synchronous = false) {
  const base = idleBroker(), jobs = new Map<string, GpuJob>(), listeners = new Set<(job: GpuJob) => void>();
  const emit = (job: GpuJob) => { jobs.set(job.id, job); for (const listen of listeners) listen(job); };
  const broker: GpuBroker = { ...base, onJob: (listen) => { listeners.add(listen); return () => { listeners.delete(listen); }; }, get: (id) => jobs.get(id),
    submit: vi.fn((task, options) => {
      const job: GpuJob = { ...base.submit(task, options), id: `fixture-${++sequence}`, status: "queued", error: undefined };
      emit(job);
      const complete = () => {
        if (mode === "failed") { emit({ ...job, status: "failed", error: "Fixture model refused work" }); return; }
        const roles = task.task === "stems" ? mode === "bad-stems" ? ["vocals"] : ["drums", "bass", "other", "vocals"] : ["main"];
        const dir = path.join(dataDir, "oracle-fixtures", job.id); fs.mkdirSync(dir, { recursive: true });
        const files = roles.map((role, i) => {
          const file = path.join(dir, `${role}.wav`); fs.writeFileSync(file, sineWav(220 * (i + 1), 5));
          return { path: file, role, seconds: 5, sampleRate: 8000 };
        });
        emit({ ...job, status: "done", files, meta: { gpuSeconds: 8, engineVersion: "fixture-v1", ...("seed" in task ? { seed: task.seed } : {}) } });
      };
      if (synchronous) complete(); else setImmediate(complete);
      return jobs.get(job.id)!;
    }),
  };
  return { broker, listeners, emit };
}
function songFixture() {
  const id = `oracle-song-${++sequence}`;
  const song = Song.parse({ id, schemaVersion: 2, title: "Fixture", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }], key: { tonic: "C", mode: "minor" },
    channels: [{ id: "orc", name: "Oracle", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "oracle", version: "0.1.0" } }] } }],
    oracle: [{ id: "orc", rows: [{ id: "lead", name: "Lead", role: "lead" }, { id: "vox", name: "Vox", role: "vox" }, { id: "drums", name: "Drums", role: "drums" }] }],
  });
  fs.mkdirSync(path.join(dataDir, "songs"), { recursive: true });
  const file = path.join(dataDir, "songs", `${id}.json`); fs.writeFileSync(file, JSON.stringify(song));
  return { song, file };
}
const cell = (recipe: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ id: "c1", row: "lead", col: 0,
  recipe: { engine: "ace-turbo", task: "text2music", bars: 1, prompt: "Acid melody", seed: 7, ...recipe }, ...extra });
const body = (cells = [cell()]) => ({ oracle: "orc", cells });
const post = (routes: ReturnType<typeof createOracleRoutes>, song: string, value: unknown) => routes.request(`/${song}/cells`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
async function submit(routes: ReturnType<typeof createOracleRoutes>, song: string, value = body()) {
  const answer = await post(routes, song, value); expect(answer.status).toBe(202);
  const start = await answer.json() as { jobs: { id: string; cell: string }[] };
  expect(start.jobs[0]!.cell).toBe("c1");
  return start.jobs[0]!.id;
}
async function finished(routes: ReturnType<typeof createOracleRoutes>, id: string) {
  let job: { status: string; attempt: number; gpuJobs: string[]; result: ReturnType<typeof OracleCell.parse>; error?: string };
  await vi.waitFor(async () => { job = await (await routes.request(`/jobs/${id}`)).json(); expect(["done", "failed", "cancelled"]).toContain(job.status); });
  return job!;
}
const measure = () => ({ bpm: 120, key: "C minor" });
describe("Oracle pipeline with fake.ts canned WAVs", () => {
  it("returns a complete schema cell, auto stems, nodrums and root; never writes the song", async () => {
    const f = fixtureBroker(), s = songFixture(), original = fs.readFileSync(s.file), routes = createOracleRoutes({ broker: () => f.broker, measure });
    const id = await submit(routes, s.song.id), job = await finished(routes, id), result = job.result;
    expect(job.status).toBe("done"); expect(OracleCell.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({ id: "c1", status: "ready", row: "lead", col: 0, root: 60, srcIn: 0, srcOut: 2, lengthBeats: 4,
      gate: { verdict: "ok", conformedAt: { bpm: 120, key: "C minor" } } });
    expect(Object.keys(result.stems!).sort()).toEqual(["bass", "drums", "nodrums", "other", "vocals"]);
    for (const ref of [result.asset!, ...Object.values(result.stems!)]) {
      expect(decodeOracleWav(fs.readFileSync(assetPath(getAsset(ref.id)!))).channels[0]!.length).toBe(16000);
    }
    const calls = vi.mocked(f.broker.submit).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]![0]).toMatchObject({ task: "text2music", seconds: 4, bpm: 120, key: "C minor", seed: 7, instrumental: true });
    expect(calls[1]![0]).toMatchObject({ task: "stems", src: assetPath(getAsset(result.raw!.id)!) });
    expect(fs.readFileSync(s.file)).toEqual(original);
    expect(f.listeners.size).toBe(0);
    // All newly produced assets carry complete recipe/seed/terms fields, and children link their parents.
    for (const ref of [result.raw!, result.asset!, ...Object.values(result.stems!)]) {
      const asset = getAsset(ref.id)!;
      expect(asset.meta.provenance).toMatchObject({ engine: expect.any(String), version: expect.any(String), weights: expect.any(String),
        licence: expect.any(String), termsCheckedOn: "2026-10-13", seed: 7, recipe: { engine: "ace-turbo", bpm: 120, key: { tonic: "C", mode: "minor" } } });
      const sidecar = JSON.parse(fs.readFileSync(path.join(path.dirname(assetPath(asset)), "provenance.json"), "utf8"));
      if (ref.id !== result.raw!.id) expect(sidecar.parent_ids.length).toBeGreaterThan(0);
    }
    const nodrums = getAsset(result.stems!.nodrums.id)!;
    expect(nodrums.meta.parentAssets).toEqual([result.stems!.bass.id, result.stems!.other.id, result.stems!.vocals.id]);
    const ledger = database().prepare("SELECT usd, note FROM ledger WHERE asset_id IN (?, ?, ?, ?, ?)").all(result.raw!.id, ...["bass", "drums", "other", "vocals"].map((k) => result.stems![k as "bass"].id)) as { usd: number; note: string }[];
    expect(ledger).toHaveLength(5); expect(ledger.every((r) => r.usd === 0)).toBe(true);
    expect(ledger.reduce((sum, row) => sum + JSON.parse(row.note).gpuSeconds, 0)).toBe(16);
  });
  it("retries a rejected ACE once with a distinct seed, then attaches stems only to the admitted audio", async () => {
    const f = fixtureBroker(), s = songFixture(), measurement = vi.fn().mockReturnValueOnce({ bpm: 90, key: "C minor" }).mockReturnValue(measure());
    const routes = createOracleRoutes({ broker: () => f.broker, measure: measurement });
    const result = await finished(routes, await submit(routes, s.song.id));
    expect(result.status).toBe("done"); expect(result.attempt).toBe(1); expect(measurement).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(f.broker.submit).mock.calls.map(([task]) => task);
    expect(calls.map((t) => t.task)).toEqual(["text2music", "text2music", "stems"]);
    expect("seed" in calls[1]! && calls[1].seed).not.toBe("seed" in calls[0]! && calls[0].seed);
    expect(result.result.recipe!.seed).toBe("seed" in calls[1]! ? calls[1].seed : undefined);
    expect(result.result.gate!.verdict).toBe("ok");
  });
  it("stops after two ACE rejections and never separates rejected audio", async () => {
    const f = fixtureBroker(), s = songFixture(), routes = createOracleRoutes({ broker: () => f.broker, measure: () => ({ bpm: 90, key: null }) });
    const result = await finished(routes, await submit(routes, s.song.id));
    expect(result).toMatchObject({ status: "failed", attempt: 1, result: { status: "failed", gate: { verdict: "rejected" } } });
    expect(result.result.asset).toBeUndefined(); expect(result.result.raw).toBeDefined();
    expect(f.broker.submit).toHaveBeenCalledTimes(2);
  });
  it("ignores unpitched key and derives loop lengths from the song's meter", async () => {
    const f = fixtureBroker(), s = songFixture();
    s.song.meter = [{ beat: 0, numerator: 7, denominator: 8 }];
    fs.writeFileSync(s.file, JSON.stringify(s.song));
    const routes = createOracleRoutes({ broker: () => f.broker, measure: () => ({ bpm: 60, key: "F# major" }) });
    const result = await finished(routes, await submit(routes, s.song.id, body([cell({}, { row: "drums" })])));
    expect(result.status).toBe("done"); expect(result.result.root).toBeUndefined();
    expect(result.result).toMatchObject({ srcOut: 1.75, lengthBeats: 3.5, gate: { verdict: "stretched", sourceBpm: 120, semitones: 0 } });
    expect(vi.mocked(f.broker.submit).mock.calls[0]![0]).toMatchObject({ seconds: 3.5 });
  });
  it("does not retry MiniMax and keeps its release check on the failed raw take", async () => {
    const f = fixtureBroker(), s = songFixture(), routes = createOracleRoutes({ broker: () => f.broker, measure: () => ({ bpm: null, key: null }) });
    const result = await finished(routes, await submit(routes, s.song.id, body([cell({ engine: "minimax" })])));
    expect(result.status).toBe("failed"); expect(f.broker.submit).toHaveBeenCalledOnce();
    expect(getAsset(result.result.raw!.id)!.meta.provenance).toMatchObject({ engine: "minimax", releaseCheck: { required: true, credit: "MiniMax-Music3" } });
  });
  it("imports own WAV with parent/licence provenance and only queues Demucs", async () => {
    const source = await addAsset({ source: "upload", model: "upload", kind: "clip", title: "Own loop", prompt: "fixture", audio: sineWav(220, 5), ext: "wav", mime: "audio/wav", licence: "yours" });
    const f = fixtureBroker(), s = songFixture(), routes = createOracleRoutes({ broker: () => f.broker, measure });
    const result = await finished(routes, await submit(routes, s.song.id, body([cell({ engine: "own", task: "import", source: { id: source.id } })])));
    expect(result.status).toBe("done"); expect(f.broker.submit).toHaveBeenCalledOnce();
    expect(getAsset(result.result.raw!.id)!.meta).toMatchObject({ parentAssets: [source.id], licence: "yours", provenance: { engine: "own", termsCheckedOn: "not found" } });
    expect(getAsset(result.result.asset!.id)!.meta.licence).toBe("yours");
  });
  it("cleans a MiniMax quote with vocals, skips measurements and preserves release checks on every child", async () => {
    const f = fixtureBroker(), s = songFixture(), measurement = vi.fn(measure), routes = createOracleRoutes({ broker: () => f.broker, measure: measurement });
    const result = await finished(routes, await submit(routes, s.song.id, body([cell({ engine: "minimax", task: "quote", prompt: "A fixture quote" }, { row: "vox" })])));
    expect(result.status).toBe("done"); expect(measurement).not.toHaveBeenCalled();
    expect(result.result).toMatchObject({ oneShot: true, srcOut: 5, lengthBeats: 10, gate: { verdict: "skipped", bpm: null, key: null } });
    expect(result.result.asset!.id).toBe(result.result.stems!.vocals.id); expect(result.result.root).toBeUndefined();
    for (const ref of [result.result.raw!, ...Object.values(result.result.stems!)]) expect(getAsset(ref.id)!.meta.provenance).toMatchObject({ releaseCheck: { required: true } });
  });
  it("handles synchronous completions once and polling/restart reads never mutate or submit", async () => {
    const f = fixtureBroker("normal", true), s = songFixture(), routes = createOracleRoutes({ broker: () => f.broker, measure });
    const id = await submit(routes, s.song.id), result = await finished(routes, id);
    expect(result.status).toBe("done"); expect(f.broker.submit).toHaveBeenCalledTimes(2);
    const file = path.join(dataDir, "oracle", "jobs", `${id}.json`), stat = fs.statSync(file).mtimeMs, count = listAssets({ limit: 1000 }).length;
    await routes.request(`/jobs/${id}`); await routes.request(`/jobs/${id}`);
    expect(listAssets({ limit: 1000 })).toHaveLength(count); expect(fs.statSync(file).mtimeMs).toBe(stat);
    const restarted = createOracleRoutes({ broker: () => f.broker, measure });
    expect((await (await restarted.request(`/jobs/${id}`)).json()).status).toBe("done");
    const persisted = JSON.parse(fs.readFileSync(file, "utf8")); persisted.status = "running"; fs.writeFileSync(file, JSON.stringify(persisted));
    const before = fs.readFileSync(file);
    expect(await (await restarted.request(`/jobs/${id}`)).json()).toMatchObject({ status: "failed", error: expect.stringContaining("restarted") });
    expect(fs.readFileSync(file)).toEqual(before); expect(f.broker.submit).toHaveBeenCalledTimes(2);
    expect((await routes.request("/jobs/missing")).status).toBe(404); expect((await routes.request(`/${s.song.id}/cells`)).status).toBe(404);
  });
  it.each(["bad-stems", "failed"] as const)("reports %s as failed without a playable asset", async (mode) => {
    const f = fixtureBroker(mode), s = songFixture(), routes = createOracleRoutes({ broker: () => f.broker, measure });
    const result = await finished(routes, await submit(routes, s.song.id));
    expect(result.status).toBe("failed"); expect(result.error).toContain(mode === "bad-stems" ? "Demucs must return exactly" : "refused work");
    expect(result.result.asset).toBeUndefined(); expect(f.listeners.size).toBe(0);
  });
  it("refuses Lyria, malformed or unsupported recipes and validates the entire batch before work", async () => {
    const f = fixtureBroker(), s = songFixture(), routes = createOracleRoutes({ broker: () => f.broker, measure });
    const lyria = await post(routes, s.song.id, body([cell({ engine: "lyria" })]));
    expect(lyria.status).toBe(422); expect(await lyria.json()).toMatchObject({ error: expect.stringMatching(/\/api\/estimate.*\/api\/generate.*generateSmart/) });
    for (const value of [body([cell({ seed: -1 })]), body([cell({ knobs: { density: 2 } })]), body([cell({ unknown: true })]), body([cell({ engine: "own" })]),
      body([cell({ engine: "ace-base" })]), body([cell({ task: "continue" })]), body([cell({ task: "cover" })]), body([cell({ bpm: 145 })]),
      body([cell(), cell({}, { id: "c2", row: "missing", col: 1 })]), body([cell(), cell()])]) expect((await post(routes, s.song.id, value)).status).toBe(422);
    const invalid = await routes.request(`/${s.song.id}/cells`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" }); expect(invalid.status).toBe(422);
    expect((await post(routes, "no-song", body())).status).toBe(404);
    expect(f.broker.submit).not.toHaveBeenCalled();
  });
  it("mounted route passes same-origin and refuses hostile Origin/Host before submitting", async () => {
    const f = fixtureBroker(), s = songFixture(); setGpuBroker(f.broker);
    const env = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    const request = (host: string, origin: string, method = "POST") => app.request(`http://${host}/api/oracle/${s.song.id}/cells`, {
      method, headers: { host, origin, "content-type": "application/json" }, ...(method === "POST" ? { body: JSON.stringify(body([cell({ engine: "lyria" })])) } : {}),
    }, env);
    expect((await request("127.0.0.1:5174", "https://evil.example")).status).toBe(403);
    expect((await request("evil.example:5174", "http://evil.example:5174")).status).toBe(403);
    expect((await request("127.0.0.1:5174", "http://127.0.0.1:5174")).status).toBe(422);
    // Once built, the app's existing SPA fallback serves HTML for unknown GETs; no API handler runs.
    const get = await request("127.0.0.1:5174", "http://127.0.0.1:5174", "GET");
    expect([200, 404]).toContain(get.status);
    if (get.status === 200) expect(get.headers.get("content-type")).toContain("text/html");
    expect(f.broker.submit).not.toHaveBeenCalled();
    const original = fs.readFileSync(s.file), sameOrigin = { host: "127.0.0.1:5174", origin: "http://127.0.0.1:5174", "content-type": "application/json" };
    const accepted = await app.request(`http://127.0.0.1:5174/api/oracle/${s.song.id}/cells`, {
      method: "POST", headers: sameOrigin, body: JSON.stringify(body([cell({ engine: "minimax", task: "quote", prompt: "Fixture speech" }, { row: "vox" })])),
    }, env);
    expect(accepted.status).toBe(202);
    const start = await accepted.json() as { jobs: { id: string }[] };
    await vi.waitFor(async () => {
      const response = await app.request(`http://127.0.0.1:5174/api/oracle/jobs/${start.jobs[0]!.id}`, { headers: sameOrigin }, env);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ status: "done", result: { status: "ready", oneShot: true } });
    });
    expect(f.broker.submit).toHaveBeenCalledTimes(2); expect(fs.readFileSync(s.file)).toEqual(original);
  });
});
