import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ModelSpec } from "./models.ts";

type ProbeValue<T> = T | Promise<T>;
export interface GpuProbes {
  meminfo(): ProbeValue<string>;
  freeVram(): ProbeValue<string>;
  processes(): ProbeValue<string>;
  belongsToGroup(pid: number, group: number): boolean;
}
const exec = promisify(execFile);
const smi = async (query: string) => (await exec("nvidia-smi", [query, "--format=csv,noheader,nounits"], { timeout: 5000, maxBuffer: 128 * 1024 })).stdout;
export const systemProbes: GpuProbes = {
  meminfo: () => fs.readFileSync("/proc/meminfo", "utf8"),
  freeVram: () => smi("--query-gpu=memory.free"),
  processes: () => smi("--query-compute-apps=pid,process_name"),
  belongsToGroup(pid, group) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[2]) === group;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  },
};

export interface PreflightResult { reason?: string; foreign: string[] }
export function foreignGpuProcesses(text: string, probes: Pick<GpuProbes, "belongsToGroup">, childGroup?: number): PreflightResult {
  const foreign: string[] = [];
  for (const line of text.trim().split(/\r?\n/).filter(Boolean)) {
    const match = /^\s*(\d+)\s*,\s*(.+)$/.exec(line);
    if (!match) return { reason: "GPU preflight could not read GPU processes", foreign };
    const pid = Number(match[1]);
    if (childGroup === undefined || (pid !== childGroup && !probes.belongsToGroup(pid, childGroup))) foreign.push(`${match[2]} (pid ${pid})`);
  }
  return foreign.length ? { reason: `Another process holds the GPU: ${foreign.join(", ")}`.slice(0, 200), foreign } : { foreign };
}

export async function inspectForeignGpu(probes: GpuProbes, childGroup?: number): Promise<PreflightResult> {
  return Promise.resolve().then(() => probes.processes()).then((text) => foreignGpuProcesses(text, probes, childGroup)).catch((error: unknown) => ({
    reason: `GPU preflight could not read GPU processes: ${error instanceof Error ? error.message : String(error)}`.slice(0, 200), foreign: [],
  }));
}
/** All resource decisions are pure with respect to injected probes; probe failures refuse a load. */
export async function preflight(model: ModelSpec, probes: GpuProbes, childGroup?: number): Promise<PreflightResult> {
  const readings = await Promise.allSettled([
    Promise.resolve().then(() => probes.meminfo()), Promise.resolve().then(() => probes.freeVram()), Promise.resolve().then(() => probes.processes()),
  ]);
  const failed = readings.find((value) => value.status === "rejected");
  if (failed?.status === "rejected") return { reason: `GPU preflight could not read resources: ${failed.reason instanceof Error ? failed.reason.message : String(failed.reason)}`.slice(0, 200), foreign: [] };
  const [mem, vram, processes] = readings.map((value) => value.status === "fulfilled" ? value.value : "");
  const available = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(mem!);
  const free = vram!.trim().split(/\r?\n/).map((line) => Number(line.trim()));
  const check = foreignGpuProcesses(processes!, probes, childGroup);
  const foreign = check.foreign;
  if (check.reason) return check;
  if (!available) return { reason: "GPU preflight could not read MemAvailable", foreign };
  if (Number(available[1]) < (model.memoryGiB - model.swapGiB) * 1024 ** 2) return { reason: `Not enough free memory: ${model.memoryGiB - model.swapGiB} GB available RAM is required`, foreign };
  if (!vram!.trim() || free.some((n) => !Number.isFinite(n) || n < 0)) return { reason: "GPU preflight could not read free VRAM", foreign };
  // The helpers target device 0, so capacity on a different GPU cannot make this load safe.
  if (free[0]! < model.vramGiB * 1024) return { reason: `Not enough free VRAM: ${model.vramGiB} GB is required`, foreign };
  return { foreign };
}
