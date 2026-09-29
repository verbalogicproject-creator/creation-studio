// Generation jobs run in the background; the web app follows them over Server-Sent Events.
import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import type { Asset, GenerateRequest } from "@creation-studio/core";
import { generateSmart } from "@creation-studio/prompt";

export type JobEvent = { type: "start" | "take" | "error" | "note" | "done"; take?: number; asset?: Asset; message?: string };
type Job = { id: string; created: number; events: JobEvent[]; done: boolean; bus: EventEmitter };

const jobs = new Map<string, Job>();

export function startJob(req: GenerateRequest, fallbackModel?: string): string {
  const id = crypto.randomBytes(6).toString("hex");
  const job: Job = { id, created: Date.now(), events: [], done: false, bus: new EventEmitter() };
  jobs.set(id, job);
  const emit = (e: JobEvent) => {
    job.events.push(e);
    job.bus.emit("event", e);
  };
  generateSmart(req, { fallbackModel, onProgress: (e) => e.type !== "done" && emit(e) })
    .then((r) => {
      for (const n of r.notes) emit({ type: "note", message: n });
      if (!r.assets.length && !r.errors.length) emit({ type: "error", message: "Nothing was generated." });
    })
    .catch((err: Error) => emit({ type: "error", message: err.message }))
    .finally(() => {
      job.done = true;
      emit({ type: "done" });
      setTimeout(() => jobs.delete(id), 10 * 60_000);
    });
  return id;
}

export function jobStream(id: string) {
  return jobs.get(id);
}
