// The studio server's GPU routes as the page sees them (Oracle C1): status, job reads, cancel, pause, unload. Plain fetch wrappers with plain-word errors; the shapes
// are the GPU package's contract (packages/gpu/src/protocol.ts), which the page mirrors as types only (a package never imports an app, a page reaches a package by name).
export type GpuModelName = "ace-turbo" | "ace-base" | "minimax" | "demucs" | "qwen";
export type GpuJobState = "queued" | "waiting" | "loading" | "running" | "done" | "failed" | "cancelled";
export type GpuStatusView = {
  loaded: GpuModelName | null;
  paused: boolean;
  foreign: string[];
  queue: { id: string; model: GpuModelName; priority: string; status: GpuJobState; reason?: string }[];
  leases: { holder: string; model: GpuModelName; until: string }[];
};
export type GpuJobView = { id: string; model: GpuModelName; status: GpuJobState; reason?: string; progress: number; stage?: string; error?: string; files: { path: string; role: string }[] };
export type GpuFetch = (input: string, init?: { method: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const defaultFetch: GpuFetch = (i, init) => fetch(i, init);
export const GPU_UNREACHABLE = "The studio server did not answer. Check that it is running.";

export async function gpuCall<T>(url: string, method: "GET" | "POST", body?: unknown, f: GpuFetch = defaultFetch): Promise<T> {
  let res: Awaited<ReturnType<GpuFetch>>;
  try { res = await f(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); } catch { throw new Error(GPU_UNREACHABLE); }
  let data: unknown;
  try { data = await res.json(); } catch { data = undefined; }
  if (!res.ok) {
    const said = (data as { error?: unknown } | undefined)?.error;
    throw new Error(typeof said === "string" && said !== "" ? said : `The studio server answered ${res.status}.`);
  }
  return data as T;
}

export const gpuStatus = (f?: GpuFetch) => gpuCall<GpuStatusView>("/api/gpu/status", "GET", undefined, f);
export const gpuJob = (id: string, f?: GpuFetch) => gpuCall<GpuJobView>(`/api/gpu/jobs/${encodeURIComponent(id)}`, "GET", undefined, f);
export const gpuCancel = (id: string, f?: GpuFetch) => gpuCall<GpuJobView>(`/api/gpu/jobs/${encodeURIComponent(id)}/cancel`, "POST", undefined, f);
export const gpuPause = (on: boolean, f?: GpuFetch) => gpuCall<GpuStatusView>("/api/gpu/pause", "POST", { on }, f);
export const gpuUnload = (f?: GpuFetch) => gpuCall<GpuStatusView>("/api/gpu/release", "POST", undefined, f);

const MODEL_WORDS: Record<GpuModelName, string> = { "ace-turbo": "ACE-Step", "ace-base": "ACE-Step base", minimax: "MiniMax", demucs: "Demucs", qwen: "Copilot model" };
export const modelWords = (m: GpuModelName): string => MODEL_WORDS[m];

/** The chip's words: the loaded model or "GPU idle", then "paused" and the queue count. */
export function chipText(s: GpuStatusView | undefined): string {
  if (s === undefined) return "GPU unavailable";
  const parts = [s.loaded === null ? "GPU idle" : `GPU ${modelWords(s.loaded)}`];
  if (s.paused) parts.push("paused");
  if (s.queue.length > 0) parts.push(`${s.queue.length} queued`);
  return parts.join(" / ");
}

/** How often the status is read: fast while the panel is open, slow otherwise, never while the page is hidden (undefined). */
export const pollInterval = (panelOpen: boolean, hidden: boolean): number | undefined => (hidden ? undefined : panelOpen ? 2000 : 10000);
