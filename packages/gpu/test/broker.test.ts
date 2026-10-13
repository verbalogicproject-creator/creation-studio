import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createBroker, type BrokerOptions } from "../src/broker.ts";
import { createModelTable } from "../src/models.ts";
import { createGpuJobStore } from "../src/jobs.ts";
import { preflight, foreignGpuProcesses, type GpuProbes } from "../src/preflight.ts";
import { helperCommand, startHelper, type BrokerClock, type HelperSpawn } from "../src/proc.ts";
import { GpuTask, type GpuBroker, type GpuJob } from "../src/protocol.ts";

class FakeClock implements BrokerClock {
  time = Date.parse("2026-10-13T12:00:00Z");
  sequence = 0;
  timers = new Map<number, { due: number; callback(): void }>();
  now = () => this.time;
  setTimeout = (callback: () => void, ms: number) => { const id = ++this.sequence; this.timers.set(id, { due: this.time + ms, callback }); return id; };
  clearTimeout = (id: unknown) => { this.timers.delete(id as number); };
  advance(ms: number) {
    const until = this.time + ms;
    while (true) {
      const next = [...this.timers].filter(([, timer]) => timer.due <= until).sort((a, b) => a[1].due - b[1].due)[0];
      if (!next) break;
      this.time = next[1].due; this.timers.delete(next[0]); next[1].callback();
    }
    this.time = until;
  }
}
const probes: GpuProbes = { meminfo: () => "MemAvailable: 16000000 kB\n", freeVram: () => "12288\n", processes: () => "", belongsToGroup: () => false };
const ace = GpuTask.parse({ task: "text2music", caption: "fixture", seconds: 1, seed: 7 });
const mini = GpuTask.parse({ task: "atmos", caption: "fixture", seconds: 1, seed: 8 });
const stems = GpuTask.parse({ task: "stems", src: "fixture.wav" });
const fake = fileURLToPath(new URL("../src/fake.ts", import.meta.url));
const roots: string[] = [];
const brokers: GpuBroker[] = [];
const children: ChildProcess[] = [];
function temp() { const root = fs.mkdtempSync(path.join(os.tmpdir(), "gpu-broker-")); roots.push(root); return root; }
async function until(predicate: () => boolean, message = "condition", timeout = 8000) {
  const end = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= end) throw new Error(`Timed out waiting for ${message}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
async function flush() { await new Promise((resolve) => setTimeout(resolve, 15)); }
function rig(extra: BrokerOptions = {}) {
  const clock = new FakeClock();
  const launches: string[] = [], kills: number[] = [];
  const live = new Set<number>();
  let maxLive = 0;
  const launcher: HelperSpawn = (_command, _args, options) => {
    launches.push(options.env!.STUDIO_GPU_MODEL!);
    const child = spawn(process.execPath, ["--import", "tsx", fake], options);
    children.push(child);
    live.add(child.pid!); maxLive = Math.max(maxLive, live.size);
    child.once("close", () => live.delete(child.pid!));
    return child;
  };
  const dataDir = extra.dataDir ?? temp();
  const broker = createBroker({ dataDir, clock, probes, pythonExists: () => true, spawn: launcher,
    killGroup: (pid) => { kills.push(pid); process.kill(-pid, "SIGKILL"); }, ...extra });
  brokers.push(broker);
  return { broker, clock, dataDir, launches, kills, live, maxLive: () => maxLive };
}
async function done(broker: GpuBroker, job: GpuJob) { await until(() => broker.get(job.id)?.status === "done", `done ${job.model}: ${JSON.stringify(broker.get(job.id))}`); }
async function close(broker: GpuBroker) { await broker.close(); brokers.splice(brokers.indexOf(broker), 1); }
afterEach(async () => {
  // Kill first even on an assertion failure: a stalled fake may ignore graceful quit.
  for (const child of children) if (child.exitCode === null && child.signalCode === null && child.pid) {
    process.kill(-child.pid, "SIGKILL");
    await new Promise<void>((resolve) => child.once("close", resolve));
  }
  for (const broker of brokers.splice(0)) await broker.close();
  expect(children.every((child) => child.exitCode !== null || child.signalCode !== null)).toBe(true);
  children.length = 0;
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
afterAll(() => {
  const remaining = fs.readdirSync("/proc").filter((name) => /^\d+$/.test(name)).filter((pid) => {
    try { return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").includes(fake); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT" || (error as NodeJS.ErrnoException).code === "ESRCH") return false; throw error; }
  });
  expect(remaining, "No fake GPU helper remains in /proc").toEqual([]);
});

describe("model and preflight contracts", () => {
  it("uses the required memory scopes and client-only Qwen", () => {
    const table = createModelTable("/fixture/ai-music");
    expect(table["ace-turbo"].python).toBe("/fixture/ai-music/ace-step/.venv/bin/python");
    expect(table.qwen).toEqual({ model: "qwen", client: true });
    expect(helperCommand(table["ace-turbo"])).toEqual({ command: "systemd-run", args: ["--user", "--scope", "-q", "-p", "MemoryMax=11G", "-p", "MemorySwapMax=4G", "-p", "CPUWeight=20", "env", "OMP_NUM_THREADS=4", "nice", "-n", "10", table["ace-turbo"].python, table["ace-turbo"].script] });
    expect(helperCommand(table.demucs).args).toContain("MemorySwapMax=0");
    expect(table.demucs.vramGiB).toBe(2);
    expect(table.minimax.idleMs).toBe(180_000);
  });
  it("refuses memory, VRAM, foreign processes and unavailable probes in plain words", async () => {
    const spec = createModelTable().demucs;
    expect((await preflight(spec, { ...probes, meminfo: () => "MemAvailable: 6291455 kB" })).reason).toMatch(/free memory/);
    expect((await preflight(spec, { ...probes, meminfo: () => "MemAvailable: 6291456 kB" })).reason).toBeUndefined();
    expect((await preflight(spec, { ...probes, freeVram: () => "2047" })).reason).toMatch(/free VRAM/);
    expect((await preflight(spec, { ...probes, freeVram: () => "10\n12000" })).reason).toMatch(/free VRAM/);
    expect((await preflight(spec, { ...probes, processes: () => "91, llama-server" })).foreign).toEqual(["llama-server (pid 91)"]);
    expect(foreignGpuProcesses("91, python\n92, python", { belongsToGroup: () => true }, 91)).toEqual({ foreign: [] });
    expect((await preflight(spec, { ...probes, processes: () => "bad" })).reason).toMatch(/read GPU processes/);
    expect((await preflight(spec, { ...probes, freeVram: () => "N/A" })).reason).toMatch(/read free VRAM/);
    expect((await preflight(spec, { ...probes, meminfo: () => { throw new Error("fixture probe denied"); } })).reason).toMatch(/fixture probe denied/);
  });
});

describe("GPU broker", () => {
  it("runs one process at a time, preserves affinity, stores stems and monotonic progress", async () => {
    const r = rig({ env: { FAKE_GPU_JOB_MS: "80" } });
    const arrivals: GpuJob[] = [];
    r.broker.onJob((job) => arrivals.push(job));
    const first = r.broker.submit(ace);
    await until(() => r.broker.get(first.id)?.status === "running");
    const other = r.broker.submit(mini);
    const same = r.broker.submit(ace);
    const split = r.broker.submit(stems);
    await done(r.broker, split);
    expect(r.maxLive()).toBe(1);
    expect(r.launches).toEqual(["ace-turbo", "minimax", "demucs"]);
    expect(arrivals.filter((job) => job.status === "done").map((job) => job.id)).toEqual([first.id, same.id, other.id, split.id]);
    const updates = arrivals.filter((job) => job.id === first.id).map((job) => job.progress);
    expect(updates).toEqual([...updates].sort((a, b) => a - b));
    expect(updates).toContain(0.4);
    expect(r.broker.get(split.id)!.files.map((file) => file.role)).toEqual(["drums", "bass", "other", "vocals"]);
    for (const file of r.broker.get(split.id)!.files) expect(fs.readFileSync(file.path).subarray(0, 4).toString()).toBe("RIFF");
    const snapshot = r.broker.get(first.id)!; snapshot.status = "failed";
    expect(r.broker.get(first.id)!.status).toBe("done");
    await close(r.broker); expect(r.live.size).toBe(0);
  });
  it("schedules interactive before refill before prefetch", async () => {
    const r = rig(); r.broker.pause(true);
    const low = r.broker.submit(stems, { priority: "prefetch" });
    const middle = r.broker.submit(mini, { priority: "refill" });
    const click = r.broker.submit(ace);
    const order: string[] = [];
    r.broker.onJob((job) => { if (job.status === "done") order.push(job.id); });
    r.broker.pause(false);
    await done(r.broker, click);
    // Refill can wait for affinity until 90 seconds, then it may swap.
    await until(() => r.broker.get(middle.id)?.status === "waiting");
    r.clock.advance(90_000);
    await done(r.broker, low);
    expect(order).toEqual([click.id, middle.id, low.id]);
  });
  it("bounds refill starvation at 90 seconds despite same-model refill jobs", async () => {
    const r = rig(); await done(r.broker, r.broker.submit(ace));
    const other = r.broker.submit(mini, { priority: "refill" });
    await done(r.broker, r.broker.submit(ace, { priority: "refill" }));
    r.clock.advance(89_999); await flush();
    expect(r.launches).toEqual(["ace-turbo"]);
    r.clock.advance(1);
    const same = r.broker.submit(ace, { priority: "refill" });
    await done(r.broker, other);
    expect(r.launches).toEqual(["ace-turbo", "minimax"]);
    expect(r.broker.get(same.id)!.status).toBe("waiting");
  });
  it("lets an interactive job swap immediately and keeps prefetch behind other queued models", async () => {
    const r = rig(); await done(r.broker, r.broker.submit(ace));
    const pref = r.broker.submit(stems, { priority: "prefetch" });
    const refill = r.broker.submit(mini, { priority: "refill" });
    await flush(); expect(r.launches).toEqual(["ace-turbo"]);
    const click = r.broker.submit(mini);
    await done(r.broker, click); await done(r.broker, refill); await done(r.broker, pref);
    expect(r.launches).toEqual(["ace-turbo", "minimax", "demucs"]);
  });
  it("does not let competing prefetch queues suppress idle unload forever", async () => {
    const r = rig(); await done(r.broker, r.broker.submit(ace));
    const first = r.broker.submit(mini, { priority: "prefetch" });
    const second = r.broker.submit(stems, { priority: "prefetch" });
    await flush(); expect(r.launches).toEqual(["ace-turbo"]);
    r.clock.advance(599_999); await flush(); expect(r.launches).toEqual(["ace-turbo"]);
    r.clock.advance(1); await done(r.broker, first); await done(r.broker, second);
    expect(r.launches).toEqual(["ace-turbo", "minimax", "demucs"]);
    expect(r.maxLive()).toBe(1);
  });
  it("unloads at idle expiry, renews leases and releases them", async () => {
    const r = rig(); await done(r.broker, r.broker.submit(stems));
    r.broker.lease("oracle", "demucs", 180_000);
    r.clock.advance(120_000); await flush(); expect(r.broker.status().loaded).toBe("demucs");
    r.broker.lease("oracle", "demucs", 180_000);
    r.clock.advance(60_000); await flush(); expect(r.broker.status().leases).toHaveLength(1);
    r.broker.release("oracle");
    await until(() => r.broker.status().loaded === null);
    expect(r.kills).toEqual([]);
    await done(r.broker, r.broker.submit(stems));
    r.broker.lease("expiring", "demucs", 180_000);
    r.clock.advance(180_000);
    await until(() => r.broker.status().loaded === null);
    expect(r.broker.status().leases).toEqual([]);
  });
  it("persists pause across restart and resumes queued jobs", async () => {
    const r = rig(); r.broker.pause(true);
    const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.reason === "paused for a worker wave");
    expect(r.launches).toEqual([]);
    await close(r.broker);
    const restarted = rig({ dataDir: r.dataDir });
    expect(restarted.broker.status().paused).toBe(true);
    const next = restarted.broker.submit(stems); await flush(); expect(restarted.launches).toEqual([]);
    restarted.broker.pause(false); await done(restarted.broker, next);
    expect(fs.existsSync(path.join(r.dataDir, "gpu/paused"))).toBe(false);
  });
  it("holds a refused job, reports foreign processes, and retries after resources recover", async () => {
    let foreign = "42, external-model";
    const r = rig({ probes: { ...probes, processes: () => foreign } });
    const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.status === "waiting");
    expect(r.broker.get(job.id)!.reason).toMatch(/external-model/);
    expect(r.broker.status().foreign).toEqual(["external-model (pid 42)"]);
    expect(r.launches).toEqual([]);
    foreign = ""; r.clock.advance(1000); await done(r.broker, job);
    expect(r.broker.status().foreign).toEqual([]);
  });
  it("refuses a live pid lock and takes over a stale one", async () => {
    const root = temp(); fs.mkdirSync(path.join(root, "gpu"));
    fs.writeFileSync(path.join(root, "gpu/owner.lock"), "99999\n");
    expect(() => createBroker({ dataDir: root, isPidAlive: () => true })).toThrow(/owned by pid 99999/);
    expect(fs.readFileSync(path.join(root, "gpu/owner.lock"), "utf8")).toBe("99999\n");
    const r = rig({ dataDir: root, isPidAlive: () => false });
    expect(fs.readFileSync(path.join(root, "gpu/owner.lock"), "utf8").trim()).toBe(String(process.pid));
    expect(() => createBroker({ dataDir: root })).toThrow(/already owned/);
    await close(r.broker); expect(fs.existsSync(path.join(root, "gpu/owner.lock"))).toBe(false);
  });
  it("refuses a live startup claim before stale takeover, but ignores a dead claim", async () => {
    const root = temp(); fs.mkdirSync(path.join(root, "gpu"));
    fs.writeFileSync(path.join(root, "gpu/owner.lock"), "99999\n");
    fs.writeFileSync(path.join(root, "gpu/owner.lock.claim-88888-abc"), "88888\n");
    expect(() => createBroker({ dataDir: root, isPidAlive: (pid) => pid === 88888 })).toThrow(/being claimed by pid 88888/);
    const r = rig({ dataDir: root, isPidAlive: () => false });
    expect(fs.readFileSync(path.join(root, "gpu/owner.lock"), "utf8").trim()).toBe(String(process.pid));
    await close(r.broker);
  });
  it("drops a queued cancellation without loading and cancels a cooperative running job", async () => {
    const r = rig({ env: { FAKE_GPU_JOB_MS: "500" } }); r.broker.pause(true);
    const queued = r.broker.submit(stems);
    expect(r.broker.cancel(queued.id)!.status).toBe("cancelled");
    r.broker.pause(false); await flush(); expect(r.launches).toEqual([]);
    const run = r.broker.submit(ace);
    await until(() => r.broker.get(run.id)?.progress === 0.4);
    r.broker.cancel(run.id);
    await until(() => r.broker.get(run.id)?.status === "cancelled");
    expect(r.kills).toEqual([]); expect(r.broker.status().loaded).toBe("ace-turbo");
  });
  it("kills the group after a 2-second cancellation timeout and reloads for the next job", async () => {
    const r = rig({ env: { FAKE_GPU_HANG: "cancel" } });
    const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.progress === 0.4);
    r.broker.cancel(job.id); r.clock.advance(1999); await flush();
    expect(r.kills).toEqual([]); expect(r.broker.get(job.id)!.status).toBe("running");
    r.clock.advance(1);
    await until(() => r.broker.get(job.id)?.status === "cancelled");
    expect(r.kills).toHaveLength(1);
    const next = r.broker.submit(ace);
    await until(() => r.broker.get(next.id)?.progress === 0.4);
    expect(r.launches).toEqual(["ace-turbo", "ace-turbo"]); expect(r.maxLive()).toBe(1);
    r.broker.cancel(next.id); r.clock.advance(2000);
    await until(() => r.broker.get(next.id)?.status === "cancelled");
  });
  it("kills a helper that ignores quit before starting another model", async () => {
    const r = rig({ env: { FAKE_GPU_HANG: "quit" } });
    await done(r.broker, r.broker.submit(ace));
    const next = r.broker.submit(stems);
    await flush(); r.clock.advance(1999); await flush(); expect(r.launches).toHaveLength(1);
    r.clock.advance(1); await done(r.broker, next);
    expect(r.kills).toHaveLength(1); expect(r.maxLive()).toBe(1);
    const closing = r.broker.close(); r.clock.advance(2000); await closing;
    brokers.splice(brokers.indexOf(r.broker), 1);
  });
  it("gives Qwen the GPU after running music, unloads idle music, then resumes music on release", async () => {
    const r = rig({ env: { FAKE_GPU_JOB_MS: "150" } });
    const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.progress === 0.4);
    let granted = false;
    const acquired = r.broker.acquire("qwen").then((release) => { granted = true; return release; });
    const next = r.broker.submit(stems);
    await flush(); expect(granted).toBe(false);
    const release = await acquired;
    expect(r.broker.get(job.id)!.status).toBe("done"); expect(r.live.size).toBe(0);
    expect(r.broker.status().loaded).toBe("qwen");
    expect(r.broker.get(next.id)!.reason).toBe("the Copilot's model holds the GPU");
    release(); release(); await done(r.broker, next);
    await r.broker.unload();
    const releaseIdle = await r.broker.acquire("qwen"); expect(r.live.size).toBe(0); releaseIdle();
  });
  it("holds Qwen acquisition while paused, handles abort and orders multiple clients", async () => {
    const r = rig(); r.broker.pause(true);
    const controller = new AbortController();
    const aborted = r.broker.acquire("qwen", { signal: controller.signal });
    const rejection = expect(aborted).rejects.toThrow(/aborted/);
    controller.abort(); await rejection;
    let firstGranted = false, secondGranted = false;
    const first = r.broker.acquire("qwen").then((release) => { firstGranted = true; return release; });
    const second = r.broker.acquire("qwen").then((release) => { secondGranted = true; return release; });
    await flush(); expect(firstGranted).toBe(false);
    r.broker.pause(false); const release = await first;
    expect(secondGranted).toBe(false); release(); const releaseSecond = await second; releaseSecond();
  });
  it("turns malformed helper protocol into a failed job with log context", async () => {
    const r = rig({ env: { FAKE_GPU_FAIL: "malformed" } });
    const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.status === "failed");
    expect(r.broker.get(job.id)!.error).toMatch(/malformed JSON/);
    expect(r.broker.get(job.id)!.error).toMatch(/Fake GPU stderr log/);
    await until(() => r.live.size === 0);
  });
  it("fails a missing Python with the install message and never spawns", async () => {
    const r = rig({ pythonExists: () => false }); const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.status === "failed");
    expect(r.broker.get(job.id)!.error).toBe("ACE-Step isn't installed: run ../ai-music/install.sh");
    expect(r.launches).toEqual([]);
  });
  it("times out a stalled load on the injected clock", async () => {
    const r = rig({ env: { FAKE_GPU_HANG: "load" } }); const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.status === "loading");
    r.clock.advance(300_000);
    await until(() => r.broker.get(job.id)?.status === "failed");
    expect(r.broker.get(job.id)!.error).toMatch(/too long to load/);
    await until(() => r.live.size === 0); expect(r.kills).toHaveLength(1);
  });
  it("cancels from a loading notification without running the task, then kills at the deadline", async () => {
    const r = rig({ env: { FAKE_GPU_READY_MS: "100" } });
    r.broker.onJob((job) => { if (job.status === "loading" && !job.reason) r.broker.cancel(job.id); });
    const job = r.broker.submit(ace);
    await until(() => r.broker.get(job.id)?.reason === "cancelling");
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(r.broker.get(job.id)!.progress).toBe(0);
    r.clock.advance(2000);
    await until(() => r.broker.get(job.id)?.status === "cancelled");
    expect(r.kills).toHaveLength(1);
  });
  it("rechecks pause and cancellation when asynchronous probes return", async () => {
    let answer!: (value: string) => void;
    const r = rig({ probes: { ...probes, meminfo: () => new Promise<string>((resolve) => { answer = resolve; }) } });
    const job = r.broker.submit(ace);
    await until(() => answer !== undefined);
    r.broker.pause(true); r.broker.cancel(job.id);
    answer("MemAvailable: 16000000 kB"); await flush();
    expect(r.launches).toEqual([]); expect(r.broker.get(job.id)!.status).toBe("cancelled");
  });
  it("does not release the owner lock on close until Qwen releases its grant", async () => {
    const r = rig(); const release = await r.broker.acquire("qwen");
    let closed = false;
    const closing = r.broker.close().then(() => { closed = true; });
    await flush(); expect(closed).toBe(false);
    expect(fs.existsSync(path.join(r.dataDir, "gpu/owner.lock"))).toBe(true);
    release(); await closing;
    brokers.splice(brokers.indexOf(r.broker), 1);
    expect(fs.existsSync(path.join(r.dataDir, "gpu/owner.lock"))).toBe(false);
  });
});

describe("persisted GPU jobs and process logs", () => {
  const record = (id: string, status: GpuJob["status"], created: string): GpuJob => ({ id, task: ace, model: "ace-turbo", priority: "interactive", status, progress: 0, files: [], tag: {}, created, updated: created });
  it("marks queued, waiting, loading and running snapshots failed at init", () => {
    const root = path.join(temp(), "gpu/jobs"); const store = createGpuJobStore(root); store.init();
    for (const status of ["queued", "waiting", "loading", "running", "done"] as const) store.save(record(`gpu-${status}`, status, "2026-10-12T12:00:00Z"));
    const restarted = createGpuJobStore(root, () => Date.parse("2026-10-13T12:00:00Z")); restarted.init();
    for (const status of ["queued", "waiting", "loading", "running"]) {
      expect(restarted.get(`gpu-${status}`)).toMatchObject({ status: "failed", error: "The studio restarted" });
      expect(JSON.parse(fs.readFileSync(path.join(root, `gpu-${status}.json`), "utf8")).status).toBe("failed");
    }
    expect(restarted.get("gpu-done")!.status).toBe("done");
    expect(fs.readdirSync(root).some((name) => name.includes(".tmp-"))).toBe(false);
  });
  it("keeps 200 finished jobs without pruning unfinished jobs", () => {
    const root = temp(); const store = createGpuJobStore(root); store.init();
    store.save(record("gpu-active", "running", "2020-01-01T00:00:00Z"));
    for (let i = 0; i < 201; i++) store.save(record(`gpu-${i}`, "done", new Date(1_000_000 + i * 1000).toISOString()));
    expect(store.list()).toHaveLength(201); expect(store.get("gpu-0")).toBeUndefined();
    expect(store.get("gpu-active")!.status).toBe("running"); expect(fs.readdirSync(root)).toHaveLength(201);
  });
  it("keeps only the last 200 lines on each log pipe, and parses fd 3 alone", async () => {
    let error: string | undefined;
    const launcher: HelperSpawn = (_command, _args, options) => {
      const child = spawn(process.execPath, ["-e", 'const fs = require("node:fs"); for (let i=0;i<220;i++){fs.writeSync(1,"out-"+i+"\\n");fs.writeSync(2,"err-"+i+"\\n");} setTimeout(()=>fs.writeSync(3,"{}\\n"),50); setInterval(()=>{},1000);'], options);
      children.push(child); return child;
    };
    const proc = startHelper(createModelTable().demucs, { spawn: launcher, onEvent: () => { throw new Error("Unexpected protocol on stdout"); }, onError: (value) => { error = value; }, onExit: () => {} });
    await until(() => error !== undefined);
    expect(error).toMatch(/invalid protocol event/);
    expect(proc.logs().stdout).toHaveLength(200); expect(proc.logs().stderr).toHaveLength(200);
    expect(proc.logs().stdout[0]).toBe("out-20"); expect(proc.logs().stderr[199]).toBe("err-219");
    await proc.kill();
  });
  it("kills descendants that retain pipes after the group leader exits", async () => {
    let leader: ChildProcess | undefined, ready = false;
    const launcher: HelperSpawn = (_command, _args, options) => {
      const code = 'const fs=require("node:fs"); require("node:child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:["ignore",1,2,3]}); fs.writeSync(3,JSON.stringify({event:"ready",model:"demucs",loadSeconds:0})+"\\n"); process.exit(0);';
      leader = spawn(process.execPath, ["-e", code], options); children.push(leader); return leader;
    };
    const proc = startHelper(createModelTable().demucs, { spawn: launcher, onEvent: () => { ready = true; }, onError: (value) => { throw new Error(value); }, onExit: () => {} });
    await until(() => ready && leader?.exitCode === 0);
    await proc.kill();
    expect(leader!.exitCode).toBe(0);
  });
});
