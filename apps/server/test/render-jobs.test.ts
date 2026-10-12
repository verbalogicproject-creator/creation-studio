vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-dk2-test-"));
});
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createJobRunner, createSong, jobOutputDir, transitionJob, writeAtomic } from "@creation-studio/synth/node";
import { RenderJob } from "@creation-studio/synth";

const tick = () => new Promise((r) => setTimeout(r, 0));
describe("render runner", () => {
  it("saves freeze jobs with the target and acknowledged revision, then completes through the same queue", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "freeze-runner-"));
    const song = createSong("Freeze job");
    const runner = createJobRunner((_song, opts, _dir, progress) => {
      expect(opts.freezeChannel).toBe("bass"); progress(0.5);
      return { result: Promise.resolve([{ name: "freeze.json", bytes: 100 }]), cancel: async () => {} };
    }, root);
    const job = runner.enqueue(song, { freezeChannel: "bass" });
    expect(job).toMatchObject({ kind: "freeze", revision: song.revision, options: { freezeChannel: "bass" } });
    await tick();
    expect(runner.get(job.id)).toMatchObject({ status: "done", progress: 1, files: [{ name: "freeze.json", bytes: 100 }] });
    fs.rmSync(root, { recursive: true, force: true });
  });
  it("queues one at a time, progress only rises, and cancellation cleans partial files", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "render-runner-"));
    let notify: (n: number) => void = () => {}, fail: (e: Error) => void = () => {};
    let starts = 0;
    const runner = createJobRunner((_song, _opts, dir, progress) => {
      starts++; notify = progress;
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "half.wav"), "partial");
      const result = new Promise<RenderJob["files"]>((_resolve, reject) => { fail = reject; });
      return { result, async cancel() { fail(new Error("stopped")); } };
    }, root);
    const song = createSong("Job tests"), a = runner.enqueue(song, { midi: true }), b = runner.enqueue(song, { midi: true });
    await tick(); expect(starts).toBe(1); expect(runner.get(b.id)?.status).toBe("queued");
    notify(0.7); notify(0.2); notify(-1); expect(runner.get(a.id)?.progress).toBe(0.7);
    expect((await runner.cancel(a.id))?.status).toBe("cancelled"); expect(fs.existsSync(jobOutputDir(a))).toBe(false); expect(runner.get(a.id)?.files).toEqual([]);
    expect(starts).toBe(2); await runner.cancel(b.id);
  });
  it("rejects transitions outside the shared contract", () => {
    const job = RenderJob.parse({ id: "j", songId: "s", kind: "export", revision: 0, status: "queued", createdAt: "t" });
    expect(() => transitionJob(job, "done")).toThrow("cannot move");
    expect(() => transitionJob(transitionJob(job, "cancelled"), "running")).toThrow("cannot move");
  });
  it("reports an interrupted export after a restart and removes unfinished output", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "render-restart-"));
    const job = RenderJob.parse({ id: "job-abcdef", songId: "s", kind: "export", revision: 0, status: "running", createdAt: "t" });
    writeAtomic(path.join(root, `${job.id}.json`), job);
    fs.mkdirSync(jobOutputDir(job), { recursive: true }); fs.writeFileSync(path.join(jobOutputDir(job), "half.wav"), "half");
    const runner = createJobRunner(() => { throw new Error("must not restart the worker"); }, root);
    expect(runner.get(job.id)).toMatchObject({ status: "failed", error: "The server restarted during this export.", files: [] });
    expect(fs.existsSync(jobOutputDir(job))).toBe(false);
  });
});
