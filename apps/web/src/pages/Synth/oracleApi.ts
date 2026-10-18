// Oracle pipeline ids are not GPU broker ids. Progress updates only change status; terminal audio is schema-validated.
import { bpmAt, OracleCell, type OracleRecipe } from "@creation-studio/synth";
import { oracleConformStale } from "@creation-studio/analysis/gate";
import type { ExportFetch } from "./exportApi.ts";
import { synthStore, type SynthStore } from "./store.ts";

export type OracleRequestCell = { id: string; row: string; col: number; oneShot?: boolean; recipe: OracleRecipe };
export type OracleSubmission = { done: Promise<void>; cancel(): void };
/** `follow`: keep polling while the cell is undone, and hand a result that arrives then to `onUnwritten` (a re-roll's redo). */
export type SubmitOptions = { follow?: boolean; onUnwritten?: (request: OracleRequestCell, cell: OracleCell) => void };
export type OracleApi = { submit(song: string, oracle: string, cells: readonly OracleRequestCell[], priority?: "interactive" | "refill" | "prefetch", options?: SubmitOptions): OracleSubmission };
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The Oracle server returned an invalid response.");
  return value as Record<string, unknown>;
};
const reason = (e: unknown) => e instanceof Error ? e.message : String(e);

/** Cancel ends page polling, including its timer; it does not cancel server/GPU work. */
export function createOracleApi(opts: { store?: SynthStore; fetch?: ExportFetch; onJob?: (oracle: string, job: Record<string, unknown>) => void } = {}): OracleApi {
  const store = opts.store ?? synthStore, fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init));
  return {
    submit(song, oracle, cells, priority = "interactive", options = {}) {
      let cancelled = false;
      const follow = options.follow === true;
      const waits = new Map<ReturnType<typeof setTimeout>, () => void>();
      const pause = () => new Promise<void>((resolve) => {
        const timer = setTimeout(() => { waits.delete(timer); resolve(); }, 250);
        waits.set(timer, resolve);
      });
      const current = (request: OracleRequestCell) => {
        const s = store.getState().song;
        return s.id === song ? s.oracle.find((o) => o.id === oracle)?.cells.find((c) => c.id === request.id && c.row === request.row && c.col === request.col && (c.status === "queued" || c.status === "generating") && JSON.stringify(c.recipe) === JSON.stringify(request.recipe)) : undefined;
      };
      const write = (request: OracleRequestCell, patch: Record<string, unknown>) => {
        if (cancelled || !current(request)) return;
        if (!store.getState().commitQuiet("Oracle cell arrived", [{ op: "update", coll: `oracle/${oracle}/cells`, id: request.id, patch }])) throw new Error(store.getState().error ?? "The Oracle cell could not be saved.");
      };
      const fail = (request: OracleRequestCell, message: string) => write(request, { status: "failed", error: message.slice(0, 500) });
      const read = async (url: string, method: string, body?: unknown) => {
        const response = await fetchImpl(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        const value = object(await response.json());
        if (!response.ok) throw new Error(typeof value.error === "string" ? value.error : `The Oracle server answered ${response.status}.`);
        return value;
      };
      const poll = async (id: string, request: OracleRequestCell) => {
        while (!cancelled && (follow || current(request))) {
          await pause();
          if (cancelled || (!follow && !current(request))) return;
          const job = await read(`/api/oracle/jobs/${encodeURIComponent(id)}`, "GET");
          if (cancelled || (!follow && !current(request))) return;
          if (job.id !== id || job.song !== song || job.oracle !== oracle || job.cell !== request.id) throw new Error("The Oracle job belongs to a different song or cell.");
          opts.onJob?.(oracle, job);
          if (job.status === "failed" || job.status === "cancelled") {
            fail(request, typeof job.reason === "string" ? job.reason : typeof job.error === "string" ? job.error : "The Oracle job was cancelled.");
            return;
          }
          if (job.status === "done") {
            const cell = OracleCell.parse(job.result);
            if (cell.id !== request.id || cell.row !== request.row || cell.col !== request.col || cell.status !== "ready" || !cell.asset) throw new Error("The Oracle result is not the requested ready cell.");
            const songNow = store.getState().song;
            if (oracleConformStale(cell.gate, { bpm: bpmAt(songNow.tempo, 0), key: songNow.key ?? undefined })) {
              fail(request, "The song tempo or key changed. This cell needs to be generated again.");
              return;
            }
            if (current(request)) write(request, cell); else options.onUnwritten?.(request, cell);
            return;
          }
          if (!["queued", "waiting", "loading", "running"].includes(String(job.status))) throw new Error("The Oracle job has an unknown status.");
          const status = job.status === "loading" || job.status === "running" ? "generating" : "queued";
          if (current(request) && current(request)?.status !== status) write(request, { status });
        }
      };
      const run = async () => {
        // C2 server rule: ace-base/continue and paid Lyria are refused before submission.
        if (cells.some((c) => !["ace-turbo", "minimax", "own"].includes(c.recipe.engine) || c.recipe.task === "continue")) throw new Error("Oracle automatic work supports ACE turbo, MiniMax and your own audio only.");
        if (!cells.length || cancelled) return;
        const reply = await read(`/api/oracle/${encodeURIComponent(song)}/cells`, "POST", { oracle, priority, cells: cells.map((c) => ({ ...c, oneShot: c.oneShot ?? false })) });
        if (cancelled) return;
        if (!Array.isArray(reply.jobs) || reply.jobs.length !== cells.length) throw new Error("The Oracle server did not return one job per cell.");
        const jobs = reply.jobs.map(object), seen = new Set<string>();
        const pairs = jobs.map((job) => {
          const request = cells.find((c) => c.id === job.cell);
          if (typeof job.id !== "string" || !job.id || !request || seen.has(request.id)) throw new Error("The Oracle server returned invalid job ids.");
          seen.add(request.id);
          return { id: job.id, request };
        });
        const results = await Promise.allSettled(pairs.map(({ id, request }) => poll(id, request).catch((e: unknown) => { fail(request, reason(e)); throw e; })));
        const failed = results.find((r) => r.status === "rejected");
        if (failed?.status === "rejected") throw failed.reason;
      };
      const done = run().catch((e: unknown) => { for (const cell of cells) fail(cell, reason(e)); throw e; });
      return { done, cancel() { cancelled = true; for (const [timer, resolve] of waits) { clearTimeout(timer); resolve(); } waits.clear(); } };
    },
  };
}
export const oracleApi = createOracleApi();
