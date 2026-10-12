import { FrozenState, RenderJob, type Song, channelFreezeHash } from "@creation-studio/synth";
import type { ExportFetch } from "./exportApi.ts";

/** Poll the existing render jobs. Only a finished job's validated manifest may become song state. */
export async function runFreeze(song: Song, channel: string, onJob: (job: RenderJob) => void,
  fetchImpl: ExportFetch = (i, init) => fetch(i, init), pause = () => new Promise<void>((resolve) => setTimeout(resolve, 250))): Promise<FrozenState> {
  const read = async (url: string, method: "POST" | "GET", body?: unknown) => {
    const r = await fetchImpl(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result: unknown = await r.json();
    if (!r.ok) throw new Error(typeof (result as { error?: unknown })?.error === "string" ? (result as { error: string }).error : "The studio server could not freeze this track.");
    return result;
  };
  const base = `/api/songs/${encodeURIComponent(song.id)}/freeze`;
  let job = RenderJob.parse(await read(base, "POST", { channel, revision: song.revision }));
  for (;;) {
    if (job.kind !== "freeze" || job.songId !== song.id || job.revision !== song.revision || job.options.freezeChannel !== channel) throw new Error("The render job belongs to a different track or revision.");
    onJob(job);
    if (job.status === "failed" || job.status === "cancelled") throw new Error(job.error ?? "The freeze was cancelled.");
    if (job.status === "done") {
      const frozen = FrozenState.parse(await read(`${base}/${encodeURIComponent(job.id)}`, "GET"));
      if (frozen.hash !== channelFreezeHash(song, channel)) throw new Error("The track changed. Freeze it again.");
      return frozen;
    }
    await pause();
    job = RenderJob.parse(await read(`/api/render-jobs/${encodeURIComponent(job.id)}`, "GET"));
  }
}
