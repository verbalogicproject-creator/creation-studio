import type { Command } from "commander";
import { z } from "zod";
import { AssetRef } from "@creation-studio/synth";

const Result = z.object({ job: z.string().optional(), status: z.enum(["queued", "waiting", "loading", "running", "done", "failed", "cancelled"]), stems: z.record(AssetRef), error: z.string().optional() });
const Status = z.object({ loaded: z.string().nullable(), paused: z.boolean(), queue: z.array(z.unknown()) });
export async function gpuRequest(route: string, body?: unknown): Promise<unknown> {
  const url = `http://127.0.0.1:${process.env.STUDIO_PORT ?? 5174}`;
  const response = await fetch(`${url}${route}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(process.env.STUDIO_TOKEN ? { authorization: `Bearer ${process.env.STUDIO_TOKEN}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(16 * 60_000),
  }).catch((error: unknown) => { throw new Error(`The studio server did not answer on ${url}: ${error instanceof Error ? error.message : String(error)}. Start it with npm start.`); });
  const data: unknown = await response.json();
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(data);
    throw new Error(error.success ? error.data.error : `The server answered ${response.status}. Check its terminal.`);
  }
  return data;
}

export function registerGpuTools(program: Command, out: (text: string, data: unknown) => void, request = gpuRequest): void {
  const gpu = program.command("gpu").description("The studio's local GPU queue. Free ($0).");
  for (const action of ["status", "pause", "resume", "release"] as const) {
    gpu.command(action).action(async () => {
      const data = await request(`/api/gpu/${action === "resume" ? "pause" : action}`, action === "status" ? undefined : action === "release" ? {} : { on: action === "pause" });
      const status = Status.parse(data);
      out(`GPU: ${status.loaded ?? "unloaded"}; ${status.paused ? "paused" : "loads enabled"}; ${status.queue.length} queued`, data);
    });
  }
  program.command("stems <asset>").description("Split an audio asset locally with Demucs; waits for stem ids. Free ($0).")
    .option("--two <part>", "vocals: vocals + no_vocals only")
    .action(async (asset: string, options: { two?: string }) => {
      if (options.two !== undefined && options.two !== "vocals") throw new Error("--two must be vocals; omit it for drums, bass, other and vocals.");
      let result = Result.parse(await request("/api/gpu/stems", { asset, ...(options.two ? { two: options.two } : {}) }));
      const deadline = Date.now() + 30 * 60_000;
      while (!["done", "failed", "cancelled"].includes(result.status)) {
        if (!result.job) throw new Error("The server returned no stem job id. Check its terminal and split again.");
        if (Date.now() >= deadline) throw new Error(`Stem job ${result.job} is still pending. Check studio gpu status or POST /api/gpu/jobs/${result.job}/cancel.`);
        await new Promise((resolve) => setTimeout(resolve, 250));
        const job = result.job;
        result = { ...Result.parse(await request(`/api/gpu/stems/${encodeURIComponent(job)}`)), job };
      }
      if (result.status !== "done") throw new Error(result.error ?? `Stem job ${result.status}. Split again when the GPU is ready.`);
      out(Object.entries(result.stems).map(([role, ref]) => `${role}: ${ref.id}`).join("\n"), result);
    });
  program.command("groove <asset>").description("Capture drum or bass notes on a 1/16 grid; returns notes for the page. Free ($0).")
    .requiredOption("--part <part>", "drums or bass").requiredOption("--bpm <bpm>", "tempo, 30–300")
    .action(async (asset: string, options: { part: string; bpm: string }) => {
      const body = z.object({ asset: z.string(), part: z.enum(["drums", "bass"]), bpm: z.number().min(30).max(300) }).parse({ asset, part: options.part, bpm: Number(options.bpm) });
      const result = await request("/api/groove", body);
      out(JSON.stringify(result, null, 2), result);
    });
}
