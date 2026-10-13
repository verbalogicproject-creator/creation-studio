import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GpuJob } from "./protocol.ts";

export const finishedJob = (job: GpuJob) => ["done", "failed", "cancelled"].includes(job.status);

/** Same-filesystem rename after fsync: a restart never reads a partial snapshot. */
export function writeGpuAtomic(target: string, text: string) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  const fd = fs.openSync(tmp, "wx");
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, target);
}

export function createGpuJobStore(root: string, now: () => number = Date.now) {
  const jobs = new Map<string, GpuJob>();
  let initialized = false;
  const prune = () => {
    const finished = [...jobs.values()].filter(finishedJob).sort((a, b) => b.updated.localeCompare(a.updated) || b.created.localeCompare(a.created) || b.id.localeCompare(a.id));
    for (const job of finished.slice(200)) {
      fs.unlinkSync(path.join(root, `${job.id}.json`));
      jobs.delete(job.id);
    }
  };
  const save = (value: GpuJob) => {
    const job = GpuJob.parse(value);
    if (!/^[A-Za-z0-9_-]+$/.test(job.id)) throw new Error("Invalid GPU job id.");
    writeGpuAtomic(path.join(root, `${job.id}.json`), JSON.stringify(job, null, 2));
    jobs.set(job.id, job);
    return structuredClone(job);
  };
  function init() {
    if (initialized) return;
    fs.mkdirSync(root, { recursive: true });
    for (const name of fs.readdirSync(root).filter((name) => /^[A-Za-z0-9_-]+\.json$/.test(name))) {
      const job = GpuJob.parse(JSON.parse(fs.readFileSync(path.join(root, name), "utf8")));
      if (name !== `${job.id}.json`) throw new Error(`GPU job id does not match ${name}.`);
      if (!finishedJob(job)) save({ ...job, status: "failed", error: "The studio restarted", reason: undefined, files: [], updated: new Date(now()).toISOString() });
      else jobs.set(job.id, job);
    }
    prune();
    initialized = true;
  }
  return {
    init,
    save(job: GpuJob) { init(); const saved = save(job); prune(); return saved; },
    get(id: string) { init(); const job = jobs.get(id); return job ? structuredClone(job) : undefined; },
    list() { init(); return [...jobs.values()].map((job) => structuredClone(job)); },
  };
}
