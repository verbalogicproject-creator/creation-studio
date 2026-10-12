import { RenderJob } from "@creation-studio/synth";
// The Export dialog's client: POST /api/songs/:id/export renders the saved song and lists the files; the finished files are plain links.
// `fetchImpl` is injectable so the logic is tested in Node with no server.
export type ExportOptions = { wav: boolean; mp3: boolean; stems: boolean; midi: boolean; fromBar?: number; toBar?: number; tailSeconds: number; revision?: number };
export type ExportedFile = { kind: string; name: string; detail?: string; bytes: number; url: string };
export type ExportReply = { seconds: number; peakDb: number | null; truePeakDb: number | null; warnings: string[]; files: ExportedFile[] };
export type ExportFetch = (input: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** The request body: only the formats that are on, and the bar range when it was typed. */
export function exportBody(o: ExportOptions): Record<string, unknown> {
  return {
    ...(o.revision !== undefined ? { revision: o.revision } : {}),
    ...(o.wav ? { wav: true } : {}), ...(o.mp3 ? { mp3: true } : {}), ...(o.stems ? { stems: true } : {}), ...(o.midi ? { midi: true } : {}),
    ...(o.fromBar !== undefined ? { fromBar: o.fromBar } : {}), ...(o.toBar !== undefined ? { toBar: o.toBar } : {}), tailSeconds: o.tailSeconds,
  };
}

/** A problem with the options before anything is sent, in plain words; undefined when they are fine. */
export function exportProblem(o: ExportOptions): string | undefined {
  if (!(o.wav || o.mp3 || o.stems || o.midi)) return "Choose at least one format.";
  if (o.fromBar !== undefined && o.toBar !== undefined && o.toBar < o.fromBar) return "The last bar is before the first bar.";
  return undefined;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export class StaleExportError extends Error {
  constructor() {
    super("The song changed. Save, then export again.");
  }
}

export class CancelledExportError extends Error {
  constructor() { super("The export was cancelled. No unfinished files were kept."); }
}

/** Render. Rejects with an Error whose message is the server's own words (a failed render shows its error). */
export async function runExport(songId: string, o: ExportOptions, fetchImpl: ExportFetch = (i, init) => globalThis.fetch(i, init), onJob?: (job: RenderJob) => void): Promise<ExportReply> {
  const problem = exportProblem(o);
  if (problem !== undefined) throw new Error(problem);
  let res: Awaited<ReturnType<ExportFetch>>;
  try {
    res = await fetchImpl(`/api/songs/${encodeURIComponent(songId)}/export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(exportBody(o)) });
  } catch (e) {
    throw new Error(`The studio server could not be reached: ${e instanceof Error ? e.message : String(e)}`);
  }
  const body = (await res.json().catch(() => undefined)) as Partial<ExportReply> & { error?: string } | undefined;
  if (res.status === 409 && body?.error === "stale") throw new StaleExportError();
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `The studio server answered ${res.status}.`);
  let job = RenderJob.parse(body);
  for (;;) {
    onJob?.(job);
    if (job.status === "failed") throw new Error(job.error ?? "The export failed. Try again.");
    if (job.status === "cancelled") throw new CancelledExportError();
    if (job.status === "done") return {
      seconds: 0, peakDb: null, truePeakDb: null, warnings: [],
      files: job.files.map((f) => ({ ...f, kind: f.name.endsWith(".mid") ? "midi" : "file", url: `/api/songs/${encodeURIComponent(songId)}/export/file?job=${encodeURIComponent(job.id)}&path=${encodeURIComponent(f.name)}` })),
    };
    await new Promise((resolve) => setTimeout(resolve, 250));
    const response = await fetchImpl(`/api/render-jobs/${encodeURIComponent(job.id)}`, { method: "GET", headers: {} });
    const next: unknown = await response.json();
    if (!response.ok) throw new Error(typeof (next as { error?: unknown })?.error === "string" ? (next as { error: string }).error : "The export status could not be read. Try again.");
    job = RenderJob.parse(next);
  }
}

export async function cancelExportJob(jobId: string): Promise<void> {
  const response = await fetch(`/api/render-jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
  if (!response.ok) throw new Error("The export could not be cancelled. Try again.");
}
