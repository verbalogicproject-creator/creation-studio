import { RenderJob } from "@creation-studio/synth";
// The Export dialog's client: POST /api/songs/:id/export renders the saved song and lists the files; the finished files are plain links.
// `fetchImpl` is injectable so the logic is tested in Node with no server.
export type ExportOptions = { wav: boolean; mp3: boolean; stems: boolean; midi: boolean; fromBar?: number; toBar?: number; tailSeconds: number; revision?: number;
  /** The WAV's sample format (default 24 bit) and rate (default 48 kHz); sent only when they differ from the defaults. */
  format?: "s16" | "s24" | "f32"; sampleRate?: 44100 | 48000 };
export type ExportedFile = { kind: string; name: string; detail?: string; bytes: number; url: string };
/** The release report beside the file: the server's `ReleaseSummary` (numbers are null for silence). */
export type ExportReport = { integratedLufs: number | null; truePeakDb: number | null; loudnessRange: number | null; targets: { lufs: number; truePeakDb: number }; lufsOverTarget: number | null; truePeakOk: boolean | null };
export type ExportReply = { seconds: number; peakDb: number | null; truePeakDb: number | null; warnings: string[]; files: ExportedFile[]; report?: ExportReport };
export type ExportFetch = (input: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** The request body: only the formats that are on, and the bar range when it was typed. */
export function exportBody(o: ExportOptions): Record<string, unknown> {
  return {
    ...(o.revision !== undefined ? { revision: o.revision } : {}),
    ...(o.wav ? { wav: true } : {}), ...(o.mp3 ? { mp3: true } : {}), ...(o.stems ? { stems: true } : {}), ...(o.midi ? { midi: true } : {}),
    ...(o.fromBar !== undefined ? { fromBar: o.fromBar } : {}), ...(o.toBar !== undefined ? { toBar: o.toBar } : {}), tailSeconds: o.tailSeconds,
    ...(o.format !== undefined && o.format !== "s24" ? { format: o.format } : {}), ...(o.sampleRate !== undefined && o.sampleRate !== 48000 ? { sampleRate: o.sampleRate } : {}),
  };
}

/** A problem with the options before anything is sent, in plain words; undefined when they are fine. */
export function exportProblem(o: ExportOptions): string | undefined {
  if (!(o.wav || o.mp3 || o.stems || o.midi)) return "Choose at least one format.";
  if (o.fromBar !== undefined && o.toBar !== undefined && o.toBar < o.fromBar) return "The last bar is before the first bar.";
  return undefined;
}

/** The report in plain words for the sheet: each figure with its streaming target, and a verdict. Silence reads as "silent". */
export function reportLines(r: ExportReport): { label: string; value: string; note: string; ok: boolean | null }[] {
  const n = (v: number | null, unit: string) => (v === null ? "silent" : `${v.toFixed(1)} ${unit}`);
  return [
    { label: "Loudness", value: n(r.integratedLufs, "LUFS"), note: `streaming target ${r.targets.lufs} LUFS${r.lufsOverTarget === null ? "" : r.lufsOverTarget === 0 ? ", on target" : `, ${Math.abs(r.lufsOverTarget).toFixed(1)} LU ${r.lufsOverTarget > 0 ? "louder" : "quieter"}`}`, ok: r.lufsOverTarget === null ? null : Math.abs(r.lufsOverTarget) <= 1 },
    { label: "True peak", value: n(r.truePeakDb, "dBTP"), note: `ceiling ${r.targets.truePeakDb} dBTP`, ok: r.truePeakOk },
    { label: "Loudness range", value: n(r.loudnessRange, "LU"), note: "", ok: null },
  ];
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
    if (job.status === "done") {
      const files = job.files.map((f) => ({ ...f, kind: f.name.endsWith(".mid") ? "midi" : "file", url: `/api/songs/${encodeURIComponent(songId)}/export/file?job=${encodeURIComponent(job.id)}&path=${encodeURIComponent(f.name)}` }));
      const report = await readReport(files.find((f) => f.name.endsWith(".release-report.json")), fetchImpl);
      return { seconds: 0, peakDb: null, truePeakDb: null, warnings: [], files, ...(report ? { report } : {}) };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    const response = await fetchImpl(`/api/render-jobs/${encodeURIComponent(job.id)}`, { method: "GET", headers: {} });
    const next: unknown = await response.json();
    if (!response.ok) throw new Error(typeof (next as { error?: unknown })?.error === "string" ? (next as { error: string }).error : "The export status could not be read. Try again.");
    job = RenderJob.parse(next);
  }
}

/** The release report file of a finished export; undefined when there is none or it cannot be read (the export itself still succeeded). */
async function readReport(file: ExportedFile | undefined, fetchImpl: ExportFetch): Promise<ExportReport | undefined> {
  if (!file) return undefined;
  try {
    const res = await fetchImpl(file.url, { method: "GET", headers: {} });
    return res.ok ? (await res.json()) as ExportReport : undefined;
  } catch { return undefined; }
}

export async function cancelExportJob(jobId: string): Promise<void> {
  const response = await fetch(`/api/render-jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
  if (!response.ok) throw new Error("The export could not be cancelled. Try again.");
}
