import fs from "node:fs";
import crypto from "node:crypto";
import { Hono } from "hono";
import { z, ZodError } from "zod";
import { addAsset, assetPath, getAsset, listAssets, recordLocal, type Asset } from "@creation-studio/core";
import { AssetRef, type AssetRef as Ref } from "@creation-studio/synth";
import type { GpuBroker, GpuJob, GpuJobStatus } from "@creation-studio/gpu";
import { ensureWav } from "./samples.ts";
import { gpuBroker } from "./gpu.ts";

const MODEL = "htdemucs_ft";
const roles = ["drums", "bass", "other", "vocals", "no_vocals"] as const;
type Role = typeof roles[number];
type Stems = Partial<Record<Role, Ref>>;
type Result = { status: GpuJobStatus; stems: Stems; error?: string; reason?: string };
const Body = z.object({ asset: z.string().min(1).max(80), two: z.literal("vocals").optional() }).strict();
const identity = (parent: Asset) => typeof parent.meta.contentHash === "string" ? parent.meta.contentHash : crypto.createHash("sha256").update(fs.readFileSync(assetPath(parent))).digest("hex");
const required = (two?: "vocals"): readonly Role[] => two ? ["vocals", "no_vocals"] : ["drums", "bass", "other", "vocals"];

function refOf(asset: Asset, parent: string): Ref {
  return AssetRef.parse({ id: asset.id, hash: asset.meta.contentHash, provider: "demucs", model: MODEL, licence: asset.meta.licence, parentAsset: parent });
}

/** Walk all matching assets; no arbitrary library-size limit can invalidate the cache. */
function savedStems(hash: string, parent: string, two?: "vocals", jobId?: string): Stems | undefined {
  const groups = new Map<string, Stems>();
  for (let offset = 0; ; offset += 200) {
    const page = listAssets({ model: MODEL, limit: 200, offset });
    for (const asset of page) {
      const of = z.object({ hash: z.string(), model: z.string(), two: z.literal("vocals").optional(), job: z.string() }).safeParse(asset.meta.stemsOf);
      const role = z.enum(roles).safeParse(asset.meta.stem);
      if (!of.success || !role.success || of.data.hash !== hash || of.data.model !== MODEL || of.data.two !== two || (jobId && of.data.job !== jobId) || !fs.existsSync(assetPath(asset))) continue;
      const stems = groups.get(of.data.job) ?? {};
      stems[role.data] = refOf(asset, parent);
      groups.set(of.data.job, stems);
    }
    if (page.length < 200) break;
  }
  return [...groups.values()].find((stems) => required(two).every((role) => stems[role]));
}

export function createStemsRoutes(getBroker: () => GpuBroker = gpuBroker): Hono {
  const routes = new Hono();
  const services = new WeakMap<GpuBroker, { results: Map<string, Result>; observe: (job: GpuJob) => void; pending: Map<string, Promise<GpuJob>> }>();
  function service(broker: GpuBroker) {
    const existing = services.get(broker);
    if (existing) return existing;
    const results = new Map<string, Result>();
    const ingested = new Set<string>();
    const pending = new Map<string, Promise<GpuJob>>();
    const ingest = async (job: GpuJob): Promise<Stems> => {
      const parent = getAsset(job.tag.asset);
      if (!parent) throw new Error(`Stem parent ${job.tag.asset} is missing. Restore the asset and split again.`);
      if (job.task.task !== "stems" || !job.meta) throw new Error("Demucs finished without stem metadata. Check the GPU helper and split again.");
      const wanted = required(job.task.two);
      if (job.files.length !== wanted.length || wanted.some((role) => job.files.filter((file) => file.role === role).length !== 1)) {
        throw new Error(`Demucs must return exactly ${wanted.join(", ")}. Check the GPU helper and split again.`);
      }
      // Check every file before ingesting any, so malformed completions cannot become cache hits.
      const files = job.files.map((file) => ({ ...file, audio: fs.readFileSync(file.path) }));
      const stems: Stems = {};
      const hash = identity(parent);
      for (const file of files) {
        const stem = z.enum(roles).parse(file.role);
        const made = await addAsset({ source: "stems", kind: "derived", parentIds: [parent.id], model: MODEL,
          title: `${parent.title} · ${stem === "no_vocals" ? "No vocals" : stem.charAt(0).toUpperCase() + stem.slice(1)}`,
          prompt: `Demucs ${MODEL}: ${stem} of ${parent.title}`, audio: file.audio, ext: "wav", mime: "audio/wav",
          meta: { stem, stemsOf: { asset: parent.id, hash, model: MODEL, job: job.id, ...(job.task.two ? { two: job.task.two } : {}) },
            provenance: { engine: "demucs", model: MODEL, licence: "MIT", termsCheckedOn: "2026-10-13", gpuSeconds: job.meta.gpuSeconds } } });
        // Allocate a job's GPU time over its outputs; ledger totals count the work once.
        recordLocal({ engine: "demucs", task: "stems", assetId: made.id, gpuSeconds: job.meta.gpuSeconds / files.length, audioSeconds: file.seconds });
        stems[stem] = refOf(made, parent.id);
      }
      return stems;
    };
    const observe = (job: GpuJob) => {
      if (job.task.task === "stems" && job.tag.asset) {
        if (job.status !== "done") {
          results.set(job.id, { status: job.status, stems: {}, error: job.error, reason: job.reason });
        } else if (!ingested.has(job.id)) {
          ingested.add(job.id);
          results.set(job.id, { status: "running", stems: {}, reason: "Saving stems to the library." });
          // Async boundary: report ingestion failures as failed, never as an empty success.
          void ingest(job).then((stems) => results.set(job.id, { status: "done", stems }), (error: unknown) => {
            results.set(job.id, { status: "failed", stems: {}, error: `Could not save stems: ${error instanceof Error ? error.message : String(error)}. Check the files and split again.` });
          });
        }
      }
    };
    broker.onJob(observe);
    const made = { results, observe, pending };
    services.set(broker, made);
    return made;
  }
  routes.post("/stems", async (c) => {
    const body = Body.parse(await c.req.json());
    const parent = getAsset(body.asset);
    if (!parent) return c.json({ error: `There is no asset ${body.asset}. Choose an audio asset.` }, 404);
    if (!parent.mime.startsWith("audio/")) return c.json({ error: "Choose an audio asset to split into stems." }, 415);
    const hash = identity(parent);
    const saved = savedStems(hash, parent.id, body.two);
    if (saved) return c.json({ status: "done", stems: saved, cached: true });
    const broker = getBroker(), state = service(broker), key = `${hash}:${MODEL}:${body.two ?? "four"}`;
    let work = state.pending.get(key);
    const previous = work && broker.get((await work).id);
    if (!work || previous?.status === "failed" || previous?.status === "cancelled" || (previous && state.results.get(previous.id)?.status === "failed")) {
      work = (async () => {
        const wav = await ensureWav(parent.id);
        if (!wav.asset) throw new Error(wav.error ?? "Could not resolve audio. Convert the asset to WAV first.");
        const job = broker.submit({ task: "stems", src: assetPath(wav.asset), ...(body.two ? { two: body.two } : {}) }, { tag: { asset: parent.id } });
        state.observe(job); // Handles a broker that completes synchronously, including fixtures.
        return job;
      })();
      state.pending.set(key, work);
      void work.catch(() => state.pending.delete(key));
    }
    const job = await work;
    return c.json({ job: job.id, ...(state.results.get(job.id) ?? { status: job.status, stems: {} }) }, 202);
  });
  routes.get("/stems/:job", (c) => {
    const broker = getBroker(), id = c.req.param("job"), job = broker.get(id);
    if (!job || job.task.task !== "stems" || !job.tag.asset) return c.json({ error: "There is no such stem job. Split an audio asset first." }, 404);
    const result = services.get(broker)?.results.get(id);
    if (result) return c.json(result);
    // A restarted server may serve previously ingested stems without starting work on GET.
    const parent = getAsset(job.tag.asset);
    const saved = parent && savedStems(identity(parent), parent.id, job.task.two, id);
    if (saved) return c.json({ status: "done", stems: saved });
    if (job.status === "done") return c.json({ status: "failed", stems: {}, error: "This job has no saved stems. Split the asset again to recover it." });
    return c.json({ status: job.status, stems: {}, error: job.error, reason: job.reason });
  });
  routes.onError((error, c) => c.json({ error: error.message }, error instanceof ZodError ? 422 : 400));
  return routes;
}
export const stemsRoutes = createStemsRoutes();
