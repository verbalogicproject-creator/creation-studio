// @creation-studio/gpu: the one GPU owner (Oracle track). The contract is protocol.ts; lane A of wave 1 adds the
// broker, the process launcher, the model table, preflight, the job store and the fake helper.
export * from "./protocol.ts";
export * from "./broker.ts";
export * from "./proc.ts";
export * from "./models.ts";
export * from "./preflight.ts";
export * from "./jobs.ts";
export * from "./fake.ts";
import { modelFor, type GpuBroker, type GpuJob, type GpuStatus } from "./protocol.ts";

/** A broker that runs nothing (until lane A lands, and in tests that need the shape only): every submit fails. */
export function idleBroker(): GpuBroker {
  const now = () => new Date().toISOString();
  const jobs = new Map<string, GpuJob>();
  let n = 0;
  const status = (): GpuStatus => ({ loaded: null, paused: false, foreign: [], queue: [], leases: [] });
  return {
    submit(task, options) {
      const job: GpuJob = { id: `gpu-${++n}`, model: modelFor(task), task, priority: options?.priority ?? "interactive", status: "failed", error: "The GPU service isn't built yet.", progress: 0, files: [], tag: options?.tag ?? {}, created: now(), updated: now() };
      jobs.set(job.id, job);
      return job;
    },
    get: (id) => jobs.get(id),
    cancel: (id) => jobs.get(id),
    status,
    acquire: async () => () => {},
    lease() {},
    release() {},
    pause() {},
    unload: async () => {},
    onJob: () => () => {},
    close: async () => {},
  };
}
