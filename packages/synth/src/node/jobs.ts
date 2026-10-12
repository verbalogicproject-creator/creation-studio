import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fork, type ChildProcess } from "node:child_process";
import { dataDir } from "@creation-studio/core";
import { JOB_TRANSITIONS, RenderJob } from "../schema/persist.ts";
import type { Song } from "../schema/song.ts";
import { writeAtomic } from "./store.ts";
import type { ExportOptions } from "./export.ts";

export type JobWorker = {
  result: Promise<RenderJob["files"]>;
  cancel(): Promise<void>;
};
export type JobOptions = ExportOptions & { freezeChannel?: string };
export type WorkerStart = (song: Song, options: JobOptions, outDir: string, progress: (n: number) => void) => JobWorker;
export const jobOutputDir = (job: Pick<RenderJob, "songId" | "id">) => path.join(dataDir, "renders", job.songId, job.id);

export function transitionJob(job: RenderJob, status: RenderJob["status"]): RenderJob {
  if (!JOB_TRANSITIONS[job.status].includes(status)) throw new Error(`An export cannot move from ${job.status} to ${status}.`);
  return { ...job, status, ...(["done", "failed", "cancelled"].includes(status) ? { finishedAt: new Date().toISOString() } : {}) };
}

export function childExportWorker(entry: URL): WorkerStart {
  return (song, options, outDir, progress) => {
    const child: ChildProcess = fork(entry, [], { execArgv: ["--import", "tsx"], detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe", "ipc"], env: { ...process.env } });
    child.stderr?.resume();
    let failure = "The export worker stopped before finishing. Try exporting again.";
    let completed: RenderJob["files"] | undefined;
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    const result = new Promise<RenderJob["files"]>((resolve, reject) => {
      child.on("error", reject);
      child.on("message", (raw: unknown) => {
        if (!raw || typeof raw !== "object") return;
        const message = raw as { progress?: number; files?: RenderJob["files"]; error?: string };
        if (typeof message.progress === "number") progress(message.progress);
        if (message.files) completed = message.files;
        if (message.error) failure = message.error;
      });
      child.once("exit", (code) => code === 0 && completed ? resolve(completed) : reject(new Error(failure)));
    });
    child.send({ song, options, outDir });
    return { result, async cancel() {
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform !== "win32" && child.pid) {
          try { process.kill(-child.pid, "SIGKILL"); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e; }
        } else child.kill("SIGKILL");
      }
      await exited;
    } };
  };
}

/** Single runner, injectable worker for tests. Saved snapshots survive a process restart. */
export function createJobRunner(start: WorkerStart, root = path.join(dataDir, "jobs")) {
  const jobs = new Map<string, RenderJob>(), queue: { id: string; song: Song; options: JobOptions }[] = [];
  const cancelling = new Map<string, Promise<RenderJob | undefined>>();
  let active: { id: string; worker: JobWorker; cancelling: boolean } | undefined;
  let initialized = false;
  const save = (job: RenderJob) => { writeAtomic(path.join(root, `${job.id}.json`), job); jobs.set(job.id, job); return structuredClone(job); };
  function init() {
    if (initialized) return;
    initialized = true;
    if (!fs.existsSync(root)) return;
    for (const name of fs.readdirSync(root).filter((n) => /^job-[a-f0-9]+\.json$/.test(n))) {
      let job = RenderJob.parse(JSON.parse(fs.readFileSync(path.join(root, name), "utf8")));
      if (job.status === "queued" || job.status === "running") {
        if (job.status === "queued") job = transitionJob(job, "running");
        job = { ...transitionJob(job, "failed"), error: "The server restarted during this export.", files: [] };
        fs.rmSync(jobOutputDir(job), { recursive: true, force: true });
        save(job);
      } else jobs.set(job.id, job);
    }
  }
  const get = (id: string) => { init(); const job = jobs.get(id); return job ? structuredClone(job) : undefined; };
  function pump() {
    if (active || !queue.length) return;
    const item = queue.shift()!, job = save(transitionJob(jobs.get(item.id)!, "running"));
    let worker: JobWorker;
    try {
      worker = start(item.song, item.options, jobOutputDir(job), (n) => {
        const current = jobs.get(job.id)!;
        if (current.status !== "running" || active?.cancelling || !Number.isFinite(n)) return;
        const progress = Math.max(current.progress, Math.min(1, Math.max(0, n)));
        if (progress > current.progress) save({ ...current, progress });
      });
    } catch (e) {
      fs.rmSync(jobOutputDir(job), { recursive: true, force: true });
      save({ ...transitionJob(job, "failed"), error: `The export could not start: ${e instanceof Error ? e.message : String(e)}` });
      pump(); return;
    }
    const running = { id: job.id, worker, cancelling: false };
    active = running;
    void worker.result.then((files) => {
      if (!running.cancelling) save({ ...transitionJob(jobs.get(job.id)!, "done"), progress: 1, files });
    }, (e: unknown) => {
      if (!running.cancelling) {
        fs.rmSync(jobOutputDir(job), { recursive: true, force: true });
        save({ ...transitionJob(jobs.get(job.id)!, "failed"), files: [], error: `The export failed: ${e instanceof Error ? e.message : String(e)}` });
      }
    }).finally(() => {
      // Cancellation owns cleanup and releases the queue only after the worker exits.
      if (!running.cancelling) { active = undefined; pump(); }
    });
  }
  async function cancelOnce(id: string): Promise<RenderJob | undefined> {
    const job = get(id);
    if (!job || !["queued", "running"].includes(job.status)) return job;
    const running = active?.id === id ? active : undefined;
    if (running) { running.cancelling = true; await running.worker.cancel(); }
    const i = queue.findIndex((q) => q.id === id);
    if (i >= 0) queue.splice(i, 1);
    fs.rmSync(jobOutputDir(job), { recursive: true, force: true });
    const cancelled = save({ ...transitionJob(jobs.get(id)!, "cancelled"), files: [] });
    if (running) active = undefined;
    pump();
    return cancelled;
  }
  return {
    get,
    enqueue(song: Song, options: JobOptions): RenderJob {
      init();
      const job = RenderJob.parse({ id: `job-${crypto.randomBytes(8).toString("hex")}`, kind: options.freezeChannel ? "freeze" : "export", songId: song.id, revision: song.revision, options, status: "queued", createdAt: new Date().toISOString() });
      const queued = save(job);
      queue.push({ id: job.id, song: structuredClone(song), options });
      queueMicrotask(pump);
      return queued;
    },
    cancel(id: string): Promise<RenderJob | undefined> {
      const previous = cancelling.get(id);
      if (previous) return previous;
      const task = cancelOnce(id).finally(() => cancelling.delete(id));
      cancelling.set(id, task);
      return task;
    },
  };
}
