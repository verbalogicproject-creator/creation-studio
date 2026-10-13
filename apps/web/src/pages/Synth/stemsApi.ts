// Split into stems (Oracle C1): start the Demucs job on the server and poll it at 250 ms like the freeze does. A cached split answers with the stems at once.
import type { AssetRef } from "@creation-studio/synth";
import { gpuCall, type GpuFetch, type GpuJobView } from "./gpuApi.ts";

export type StemRole = "drums" | "bass" | "other" | "vocals" | "no_vocals";
export type StemMap = Partial<Record<StemRole, AssetRef>>;
type StartAnswer = { job?: string; stems?: StemMap };
type StemsAnswer = { status: string; stems?: StemMap; error?: string; progress?: number; stage?: string; reason?: string };

export type StemsProgress = { status: string; progress: number; stage?: string; reason?: string; job?: string };

/**
 * Start the split of `asset` and wait for it. `two: "vocals"` asks for vocals and the rest only. Rejects with a plain sentence on failure or cancel. `onProgress` is
 * called with every poll so the sheet can show the bar and the Cancel key can name the job.
 */
export async function runStems(asset: string, opts: { two?: "vocals"; onProgress?: (p: StemsProgress) => void; signal?: AbortSignal }, f?: GpuFetch,
  pause = () => new Promise<void>((resolve) => setTimeout(resolve, 250))): Promise<StemMap> {
  const start = await gpuCall<StartAnswer>("/api/gpu/stems", "POST", { asset, ...(opts.two === undefined ? {} : { two: opts.two }) }, f);
  if (start.stems !== undefined && Object.keys(start.stems).length > 0) { opts.onProgress?.({ status: "done", progress: 1 }); return start.stems; }
  const job = start.job;
  if (typeof job !== "string" || job === "") throw new Error("The studio server did not start a split.");
  for (;;) {
    if (opts.signal?.aborted) throw new Error("The split was cancelled.");
    const a = await gpuCall<StemsAnswer>(`/api/gpu/stems/${encodeURIComponent(job)}`, "GET", undefined, f);
    // The progress lives on the job record; the stems route answers the status. Read the job only while it is not finished.
    let detail: GpuJobView | undefined;
    if (a.status !== "done" && a.status !== "failed" && a.status !== "cancelled") detail = await gpuCall<GpuJobView>(`/api/gpu/jobs/${encodeURIComponent(job)}`, "GET", undefined, f).catch(() => undefined);
    opts.onProgress?.({ status: a.status, progress: detail?.progress ?? a.progress ?? (a.status === "done" ? 1 : 0), stage: detail?.stage ?? a.stage, reason: detail?.reason ?? a.reason, job });
    if (a.status === "done") {
      if (a.stems === undefined || Object.keys(a.stems).length === 0) throw new Error("The split finished without any stems.");
      return a.stems;
    }
    if (a.status === "failed") throw new Error(a.error ?? detail?.error ?? "The split failed.");
    if (a.status === "cancelled") throw new Error("The split was cancelled.");
    await pause();
  }
}
