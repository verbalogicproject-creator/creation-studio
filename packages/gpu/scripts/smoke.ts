// The coordinator's GPU smoke test (Oracle C1): the real broker runs the real helpers on the RTX 3060, one model at a time.
// Run only with no worker wave running and nothing else on the GPU:
//   node --import tsx packages/gpu/scripts/smoke.ts <a WAV loop to split> [--all]
// Without --all it runs Demucs only; --all adds ACE-Step (8 bars at 145 F# minor) and MiniMax (a 10 s spoken line), checks that a
// model switch leaves one GPU process, and cancels a job mid-run. Uses a throwaway data folder; never the user's library.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createBroker, type GpuJob, type GpuTask } from "../src/index.ts";

const src = path.resolve(process.argv[2] ?? "");
if (!fs.existsSync(src)) throw new Error("Give a WAV file to split: node --import tsx packages/gpu/scripts/smoke.ts <file.wav> [--all]");
const all = process.argv.includes("--all");
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "gpu-smoke-"));
const broker = createBroker({ dataDir });
const gpuProcs = () => execFileSync("nvidia-smi", ["--query-compute-apps=pid,process_name,used_memory", "--format=csv,noheader"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const finished = (id: string) => new Promise<GpuJob>((resolve) => {
  const check = (j: GpuJob) => { if (j.id === id && ["done", "failed", "cancelled"].includes(j.status)) { off(); resolve(j); } };
  const off = broker.onJob(check);
  const now = broker.get(id); if (now) check(now);
});
async function run(name: string, task: GpuTask) {
  const t0 = Date.now();
  const job = broker.submit(task, { priority: "interactive" });
  const end = await finished(job.id);
  const row = { name, status: end.status, seconds: (Date.now() - t0) / 1000, gpuSeconds: end.meta?.gpuSeconds, peakVramMb: end.meta?.peakVramMb, files: end.files.map((f) => `${f.role}:${f.seconds}s@${f.sampleRate}`), error: end.error?.slice(0, 300), gpu: gpuProcs() };
  console.log(JSON.stringify(row));
  return end;
}
try {
  await run("demucs stems", { task: "stems", src });
  await run("demucs stems again (model warm)", { task: "stems", src });
  if (all) {
    await run("ace 8 bars 145 F#m", { task: "text2music", caption: "Full-on psytrance, rolling bassline, punchy kick, acid lead", seconds: 8 * 4 * 60 / 145, bpm: 145, key: "F# minor", seed: 7, instrumental: true });
    await run("minimax speech (switch: ACE must unload)", { task: "speech", lines: "The universe is not outside of you.", voice: "a calm deep male narrator", seconds: 10, seed: 7 });
    const job = broker.submit({ task: "text2music", caption: "dark psytrance", seconds: 30, bpm: 145, seed: 1, instrumental: true }, { priority: "interactive" });
    setTimeout(() => broker.cancel(job.id), 15_000);
    const end = await finished(job.id);
    console.log(JSON.stringify({ name: "cancel mid-run", status: end.status, gpu: gpuProcs() }));
  }
  await broker.unload();
  console.log(JSON.stringify({ name: "after unload", gpu: gpuProcs(), dataDir }));
} finally {
  await broker.close();
}
