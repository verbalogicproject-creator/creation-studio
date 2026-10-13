import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GpuTask, GpuPriority, modelFor, type GpuBroker, type GpuJob, type GpuModel, type HelperEvent } from "./protocol.ts";
import { createModelTable, type HelperModel } from "./models.ts";
import { createGpuJobStore, finishedJob, writeGpuAtomic } from "./jobs.ts";
import { inspectForeignGpu, preflight, systemProbes, type GpuProbes } from "./preflight.ts";
import { realClock, startHelper, type BrokerClock, type HelperProcess, type HelperSpawn } from "./proc.ts";

export interface BrokerOptions {
  dataDir?: string;
  models?: ReturnType<typeof createModelTable>;
  clock?: BrokerClock;
  spawn?: HelperSpawn;
  probes?: GpuProbes;
  pythonExists?: (python: string) => boolean;
  env?: NodeJS.ProcessEnv;
  pid?: number;
  isPidAlive?: (pid: number) => boolean;
  killGroup?: (pid: number) => void;
}

function pidAlive(pid: number) {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    if ((error as NodeJS.ErrnoException).code === "EPERM") return true;
    throw error;
  }
}

function takeLock(file: string, pid: number, alive: (pid: number) => boolean) {
  // Claims serialize stale-lock takeover without flock. A contender sees the other live claim
  // before it can remove owner.lock; a crash leaves a claim whose dead pid can be ignored.
  const claim = `${file}.claim-${pid}-${crypto.randomBytes(8).toString("hex")}`;
  fs.writeFileSync(claim, `${pid}\n`, { flag: "wx" });
  const write = () => { const fd = fs.openSync(file, "wx"); try { fs.writeFileSync(fd, `${pid}\n`); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };
  try {
    for (const name of fs.readdirSync(path.dirname(file))) {
      const match = /^owner\.lock\.claim-(\d+)-[a-f0-9]+$/.exec(name);
      if (match && path.join(path.dirname(file), name) !== claim && alive(Number(match[1]))) throw new Error(`The GPU broker ownership is being claimed by pid ${match[1]}.`);
    }
    try { write(); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const owner = Number(fs.readFileSync(file, "utf8").trim());
      if (!Number.isInteger(owner) || owner <= 0) throw new Error("The GPU owner.lock has an invalid pid; inspect it before starting the broker.");
      if (alive(owner)) throw new Error(`The GPU broker is already owned by pid ${owner}.`);
      fs.unlinkSync(file);
      write();
    }
  } finally {
    fs.unlinkSync(claim);
  }
}

type Loaded = {
  model: HelperModel;
  proc?: HelperProcess;
  ready: boolean;
  active?: string;
  cancelling: boolean;
  idleSince: number;
  loadTimer?: unknown;
  cancelTimer?: unknown;
  stopping?: Promise<void>;
};
type ClientWaiter = { resolve(release: () => void): void; reject(error: Error): void; signal?: AbortSignal; abort(): void };
const rank = { interactive: 0, refill: 1, prefetch: 2 };

/** One owner, one serialized scheduling pass, and no replacement helper until close of the old group. */
export function createBroker(options: BrokerOptions = {}): GpuBroker {
  const clock = options.clock ?? realClock;
  const table = options.models ?? createModelTable();
  const root = path.join(options.dataDir ?? process.env.STUDIO_DATA ?? path.join(os.homedir(), "creation-studio-data"), "gpu");
  fs.mkdirSync(root, { recursive: true });
  const lock = path.join(root, "owner.lock"), pausedFile = path.join(root, "paused");
  const pid = options.pid ?? process.pid;
  takeLock(lock, pid, options.isPidAlive ?? pidAlive);
  const store = createGpuJobStore(path.join(root, "jobs"), () => clock.now());
  try { store.init(); } catch (error) { fs.unlinkSync(lock); throw error; }
  let paused = fs.existsSync(pausedFile), closed = false;
  let helper: Loaded | undefined;
  let foreign: string[] = [];
  let wake: unknown;
  let pumping = false, requested = false;
  let pumpTask: Promise<void> = Promise.resolve();
  let closeTask: Promise<void> | undefined;
  let qwen = false;
  let qwenReleased: (() => void) | undefined;
  const clients: ClientWaiter[] = [];
  const listeners = new Set<(job: GpuJob) => void>();
  const leases = new Map<string, { model: GpuModel; until: number }>();
  const queue: string[] = [];
  const stamp = () => new Date(clock.now()).toISOString();
  const update = (id: string, change: Partial<GpuJob>) => {
    const old = store.get(id);
    if (!old) throw new Error(`GPU job ${id} was not found.`);
    const job = store.save({ ...old, ...change, updated: stamp(), progress: Math.max(old.progress, change.progress ?? old.progress) });
    for (const listener of listeners) listener(structuredClone(job));
    return job;
  };
  const queued = () => queue.map((id) => store.get(id)!).filter((job) => !finishedJob(job));
  const expireLeases = () => { for (const [holder, lease] of leases) if (lease.until <= clock.now()) leases.delete(holder); };
  const idleDeadline = (state: Loaded) => Math.max(state.idleSince + table[state.model].idleMs, 0, ...[...leases.values()].filter((lease) => lease.model === state.model).map((lease) => lease.until));
  const schedule = (ms: number) => { if (wake !== undefined) clock.clearTimeout(wake); wake = clock.setTimeout(() => { wake = undefined; kick(); }, Math.max(1, ms)); };
  const remove = (id: string) => { const index = queue.indexOf(id); if (index >= 0) queue.splice(index, 1); };
  const waiting = (reason: string) => { for (const job of queued()) if (job.status !== "waiting" || job.reason !== reason) update(job.id, { status: "waiting", reason }); };
  const finish = (state: Loaded, change: Partial<GpuJob>) => {
    if (!state.active) return;
    const id = state.active;
    state.active = undefined;
    if (state.cancelTimer !== undefined) clock.clearTimeout(state.cancelTimer);
    state.cancelTimer = undefined;
    update(id, state.cancelling ? { status: "cancelled", reason: undefined, files: [] } : { ...change, reason: undefined });
    state.cancelling = false;
    state.idleSince = clock.now();
  };

  function stop(state: Loaded, graceful: boolean): Promise<void> {
    if (state.stopping) return state.stopping;
    if (state.loadTimer !== undefined) clock.clearTimeout(state.loadTimer);
    if (state.cancelTimer !== undefined) clock.clearTimeout(state.cancelTimer);
    const proc = state.proc;
    if (!proc) throw new Error("The GPU helper has no process to stop.");
    // Install the stop promise before sending quit: errors and exit callbacks may re-enter.
    let resolve!: () => void, reject!: (error: unknown) => void;
    state.stopping = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    let deadline: unknown;
    const ended = () => {
      if (deadline !== undefined) clock.clearTimeout(deadline);
      if (helper === state) helper = undefined;
      resolve(); kick();
    };
    void proc.exited.then(ended);
    if (graceful) {
      deadline = clock.setTimeout(() => { void proc.kill().catch(reject); }, 2000);
      proc.send({ op: "quit" });
    } else void proc.kill().catch(reject);
    return state.stopping;
  }

  function helperError(state: Loaded, message: string) {
    if (helper !== state || state.stopping) return;
    finish(state, { status: "failed", error: message.slice(0, 2000), files: [] });
    void stop(state, false).catch((error: unknown) => { waiting(`The GPU helper could not stop: ${String(error)}`.slice(0, 200)); });
  }

  function event(state: Loaded, value: HelperEvent) {
    if (helper !== state || state.stopping) return;
    if (value.event === "ready") {
      if (state.ready || value.model !== state.model) { helperError(state, "The GPU helper announced the wrong model or became ready twice."); return; }
      state.ready = true;
      if (state.loadTimer !== undefined) clock.clearTimeout(state.loadTimer);
      state.loadTimer = undefined;
      kick(); return;
    }
    if (value.event === "pong") return;
    if (value.event === "error" && !value.id) { helperError(state, value.message); return; }
    if (!state.active || value.id !== state.active) { helperError(state, "The GPU helper sent an event for an unexpected job."); return; }
    if (!state.cancelling && (!state.ready || store.get(state.active)?.status !== "running")) { helperError(state, "The GPU helper sent a job event before the job started."); return; }
    if (value.event === "progress") {
      if (!state.cancelling) update(state.active, { progress: value.frac, stage: value.stage });
    } else if (value.event === "done") {
      finish(state, { status: "done", progress: 1, files: value.files, meta: value.meta }); kick();
    } else if (value.event === "error") {
      finish(state, { status: "failed", error: value.message, files: [] }); kick();
    }
  }

  function launch(job: GpuJob) {
    const state: Loaded = { model: job.model as HelperModel, ready: false, active: job.id, cancelling: false, idleSince: clock.now() };
    helper = state;
    remove(job.id);
    try {
      state.proc = startHelper(table[state.model], {
        spawn: options.spawn, env: options.env, killGroup: options.killGroup,
        onEvent: (value) => event(state, value), onError: (message) => helperError(state, message),
        onExit() {
          if (helper !== state) return;
          if (state.loadTimer !== undefined) clock.clearTimeout(state.loadTimer);
          const logs = state.proc?.logs();
          finish(state, { status: "failed", error: `The GPU helper stopped before finishing.\n${[...(logs?.stdout ?? []), ...(logs?.stderr ?? [])].join("\n")}`.slice(0, 2000), files: [] });
          helper = undefined; kick();
        },
      });
    } catch (error) {
      // Only the synchronous process-launch failure is translated into a job failure.
      helper = undefined;
      finish(state, { status: "failed", error: `The GPU helper could not start: ${error instanceof Error ? error.message : String(error)}`.slice(0, 2000) });
      kick(); return;
    }
    state.loadTimer = clock.setTimeout(() => helperError(state, "The GPU model took too long to load."), table[state.model].loadTimeoutMs);
    update(job.id, { status: "loading", reason: undefined });
  }

  function choose(jobs: GpuJob[]): GpuJob | undefined {
    const ordered = [...jobs].sort((a, b) => rank[a.priority] - rank[b.priority] || a.created.localeCompare(b.created));
    if (!helper) return ordered[0];
    const interactive = ordered.filter((job) => job.priority === "interactive");
    if (interactive.length) return interactive.find((job) => job.model === helper!.model) ?? interactive[0];
    const starved = ordered.find((job) => job.priority === "refill" && job.model !== helper!.model && clock.now() - Date.parse(job.created) >= 90_000);
    if (starved) return starved;
    const affinity = ordered.find((job) => job.model === helper!.model);
    if (affinity) return affinity;
    return ordered[0];
  }

  async function pump() {
    expireLeases();
    if (helper?.stopping) return;
    if (helper?.active) {
      if (helper.ready && !helper.cancelling && store.get(helper.active)?.status === "loading") {
        const job = update(helper.active, { status: "running" });
        helper.proc!.send({ op: "run", id: job.id, task: job.task, outDir: path.join(root, "outputs", job.id) });
      }
      return;
    }
    if (helper && !helper.ready) return;
    if (qwen) { waiting("the Copilot's model holds the GPU"); return; }
    if (clients.length && !paused) {
      if (helper) await stop(helper, true);
      if (closed || paused || !clients.length) return;
      // No music helper can load while this preflight is pending (the pump is serialized).
      const check = await inspectForeignGpu(options.probes ?? systemProbes);
      foreign = check.foreign;
      if (check.reason) { waiting(check.reason); schedule(1000); return; }
      if (closed || paused || !clients.length) return;
      const client = clients.shift()!;
      client.signal?.removeEventListener("abort", client.abort);
      qwen = true;
      let released = false;
      client.resolve(() => { if (released) return; released = true; qwen = false; qwenReleased?.(); kick(); });
      waiting("the Copilot's model holds the GPU"); return;
    }
    const jobs = queued();
    if (paused) { waiting("paused for a worker wave"); }
    else {
      const job = choose(jobs);
      if (job) {
        if (helper && helper.model !== job.model) {
          const age = clock.now() - Date.parse(job.created);
          if (job.priority === "refill" && age < 90_000 && clock.now() < idleDeadline(helper)) { waiting("waiting for the loaded model (up to 90 seconds)"); schedule(Math.min(90_000 - age, idleDeadline(helper) - clock.now())); return; }
          if (job.priority === "prefetch" && jobs.some((other) => other.model !== job.model)) {
            // Background queues must not suppress the loaded model's independent idle expiry.
            const remaining = idleDeadline(helper) - clock.now();
            if (remaining <= 0) { await stop(helper, true); requested = true; return; }
            waiting("prefetch waits for other models' jobs"); schedule(Math.min(1000, remaining)); return;
          }
          await stop(helper, true);
          if (closed) return;
          requested = true; return; // Re-select after asynchronous exit: pause, cancel, Qwen or a click may have arrived.
        }
        if (helper) {
          remove(job.id); helper.active = job.id; helper.cancelling = false;
          const running = update(job.id, { status: "running", reason: undefined });
          helper.proc!.send({ op: "run", id: job.id, task: running.task, outDir: path.join(root, "outputs", job.id) });
          return;
        }
        const spec = table[job.model as HelperModel];
        if (!(options.pythonExists ?? fs.existsSync)(spec.python)) {
          remove(job.id); update(job.id, { status: "failed", error: spec.missingMessage, reason: undefined }); requested = true; return;
        }
        const check = await preflight(spec, options.probes ?? systemProbes);
        foreign = check.foreign;
        if (closed) return;
        if (paused || qwen || clients.length || finishedJob(store.get(job.id)!)) { requested = true; return; }
        if (check.reason) { waiting(check.reason); schedule(1000); return; }
        // Re-select if a higher-priority click arrived during the probes.
        if (choose(queued())?.id !== job.id) { requested = true; return; }
        launch(job); return;
      }
    }
    if (helper) {
      const until = idleDeadline(helper);
      if (clock.now() >= until) await stop(helper, true);
      else schedule(until - clock.now());
    }
  }

  function kick() {
    if (closed) return;
    requested = true;
    if (pumping) return;
    pumping = true;
    if (wake !== undefined) clock.clearTimeout(wake);
    wake = undefined;
    pumpTask = Promise.resolve().then(async () => {
      while (requested && !closed) { requested = false; await pump(); }
    }).catch((error: unknown) => {
      // A failed probe/launcher operation refuses queued work; never invent a successful state.
      waiting(`The GPU service could not continue: ${error instanceof Error ? error.message : String(error)}`.slice(0, 200));
      if (!closed) schedule(1000);
    }).finally(() => { pumping = false; if (requested && !closed) kick(); });
  }

  const ensureOpen = () => { if (closed) throw new Error("The GPU broker is closed."); };
  const broker: GpuBroker = {
    submit(task, submission) {
      ensureOpen();
      const parsed = GpuTask.parse(task);
      const job = store.save({ id: `gpu-${crypto.randomBytes(8).toString("hex")}`, model: modelFor(parsed), task: parsed,
        priority: GpuPriority.parse(submission?.priority ?? "interactive"), status: "queued", progress: 0, files: [], tag: submission?.tag ?? {}, created: stamp(), updated: stamp() });
      queue.push(job.id);
      for (const listener of listeners) listener(structuredClone(job));
      kick(); return job;
    },
    get: store.get,
    cancel(id) {
      ensureOpen();
      const job = store.get(id);
      if (!job || finishedJob(job)) return job;
      if (helper?.active === id) {
        const state = helper;
        if (!state.cancelling) {
          state.cancelling = true;
          update(id, { reason: "cancelling" });
          state.cancelTimer = clock.setTimeout(() => { void stop(state, false).catch((error: unknown) => waiting(`The GPU helper could not stop: ${String(error)}`.slice(0, 200))); }, 2000);
          state.proc!.send({ op: "cancel", id });
        }
      } else { remove(id); update(id, { status: "cancelled", reason: undefined }); kick(); }
      return store.get(id);
    },
    status() {
      expireLeases();
      return { loaded: qwen ? "qwen" : helper?.model ?? null, paused, foreign: [...foreign],
        queue: [...queued(), ...(helper?.active ? [store.get(helper.active)!] : [])].map(({ id, model, priority, status, reason }) => ({ id, model, priority, status, ...(reason ? { reason } : {}) })),
        leases: [...leases].map(([holder, lease]) => ({ holder, model: lease.model, until: new Date(lease.until).toISOString() })) };
    },
    acquire(_model, acquisition) {
      ensureOpen();
      return new Promise<() => void>((resolve, reject) => {
        const signal = acquisition?.signal;
        const client: ClientWaiter = { resolve, reject, signal, abort() {
          const index = clients.indexOf(client);
          if (index >= 0) clients.splice(index, 1);
          signal?.removeEventListener("abort", client.abort);
          reject(new Error("The GPU acquisition was aborted.")); kick();
        } };
        if (signal?.aborted) { reject(new Error("The GPU acquisition was aborted.")); return; }
        clients.push(client); signal?.addEventListener("abort", client.abort, { once: true }); kick();
      });
    },
    lease(holder, model, ms) {
      ensureOpen();
      if (!holder || !Number.isFinite(ms) || ms <= 0) throw new Error("A GPU lease needs a holder and a positive duration.");
      leases.set(holder, { model, until: clock.now() + ms }); kick();
    },
    release(holder) { ensureOpen(); leases.delete(holder); kick(); },
    pause(on) {
      ensureOpen();
      if (on) writeGpuAtomic(pausedFile, "paused\n");
      else if (fs.existsSync(pausedFile)) fs.unlinkSync(pausedFile);
      paused = on; kick();
    },
    async unload() {
      ensureOpen();
      const state = helper;
      if (!state) return;
      if (state.active) { state.cancelling = true; }
      await stop(state, true);
    },
    onJob(listener) { ensureOpen(); listeners.add(listener); return () => listeners.delete(listener); },
    close() {
      if (closeTask) return closeTask;
      closed = true;
      if (wake !== undefined) clock.clearTimeout(wake);
      for (const client of clients.splice(0)) { client.signal?.removeEventListener("abort", client.abort); client.reject(new Error("The GPU broker closed.")); }
      // A Qwen grant is an external client: do not release the owner lock until its holder releases.
      closeTask = (async () => {
        if (helper) { if (helper.active) helper.cancelling = true; await stop(helper, true); }
        await pumpTask;
        for (const job of queued()) { remove(job.id); update(job.id, { status: "cancelled", reason: undefined }); }
        if (qwen) await new Promise<void>((resolve) => { qwenReleased = resolve; });
        if (fs.readFileSync(lock, "utf8").trim() !== String(pid)) throw new Error("The GPU owner lock changed while the broker was running.");
        fs.unlinkSync(lock); listeners.clear();
      })();
      return closeTask;
    },
  };
  return broker;
}
