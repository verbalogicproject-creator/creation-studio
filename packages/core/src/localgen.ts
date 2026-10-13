// Local model work shares the ledger, without a cloud price or budget reservation.
import { record } from "./ledger.ts";

export type LocalGeneration = { engine: string; task: string; assetId: string; gpuSeconds: number; audioSeconds: number };

export function recordLocal(input: LocalGeneration): number {
  if (!input.engine.trim() || !input.task.trim() || !input.assetId.trim() || !Number.isFinite(input.gpuSeconds) || input.gpuSeconds < 0 || !Number.isFinite(input.audioSeconds) || input.audioSeconds < 0) {
    throw new Error("Record local work with an engine, task, asset id and nonnegative GPU and audio seconds.");
  }
  return record(input.engine, 0, input.assetId, JSON.stringify({ provider: "local", task: input.task, gpuSeconds: input.gpuSeconds, audioSeconds: input.audioSeconds }));
}
