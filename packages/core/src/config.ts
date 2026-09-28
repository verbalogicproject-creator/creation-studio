// Paths, keys and budget settings. The library lives outside the repo (LYRIA_DATA,
// default ~/lyria-data) so code and music have separate lifecycles and backups.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const envFile = process.env.LYRIA_ENV ?? path.join(repoRoot, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

export const dataDir = process.env.LYRIA_DATA ?? path.join(os.homedir(), "lyria-data");
export const assetsDir = path.join(dataDir, "assets");
export const dbFile = path.join(dataDir, "library.sqlite");
export const presetsDir = process.env.LYRIA_PRESETS ?? path.join(repoRoot, "presets");
fs.mkdirSync(assetsDir, { recursive: true });

export const budget = {
  /** Hard stop for a calendar day (UTC), in USD. */
  dailyUsd: Number(process.env.LYRIA_DAILY_USD ?? 3),
  /** Calls costing more than this need explicit confirmation (CLI --yes, MCP confirm). */
  confirmAboveUsd: Number(process.env.LYRIA_CONFIRM_USD ?? 0.5),
};

export function geminiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set (put it in .env or set LYRIA_ENV).");
  return key;
}
