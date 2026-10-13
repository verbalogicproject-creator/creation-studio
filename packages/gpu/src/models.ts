import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { GpuModel } from "./protocol.ts";

export type HelperModel = Exclude<GpuModel, "qwen">;
export interface ModelSpec {
  model: HelperModel;
  python: string;
  script: string;
  memoryGiB: number;
  swapGiB: number;
  vramGiB: number;
  idleMs: number;
  loadTimeoutMs: number;
  missingMessage: string;
}

export function createModelTable(root = process.env.STUDIO_AI_MUSIC ?? path.join(os.homedir(), "Desktop/codex/my_project/ai-music")) {
  const make = (model: HelperModel, folder: string, script: string, memoryGiB: number, swapGiB: number, vramGiB: number, idleMs: number, loadTimeoutMs: number, name: string): ModelSpec => ({
    model, python: path.join(root, folder, ".venv/bin/python"), script: fileURLToPath(new URL(`../python/${script}`, import.meta.url)),
    memoryGiB, swapGiB, vramGiB, idleMs, loadTimeoutMs,
    missingMessage: `${name} isn't installed: run ../ai-music/install.sh`,
  });
  return {
    "ace-turbo": make("ace-turbo", "ace-step", "ace_server.py", 11, 4, 7, 600_000, 300_000, "ACE-Step"),
    "ace-base": make("ace-base", "ace-step", "ace_server.py", 11, 4, 7, 600_000, 300_000, "ACE-Step"),
    minimax: make("minimax", "minimax", "minimax_server.py", 11, 4, 10, 180_000, 600_000, "MiniMax"),
    demucs: make("demucs", "demucs", "demucs_server.py", 6, 0, 2, 120_000, 120_000, "Demucs"),
    qwen: { model: "qwen", client: true } as const,
  };
}

export const models = createModelTable();
