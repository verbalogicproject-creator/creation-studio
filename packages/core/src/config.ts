// Paths, keys and budget settings. The library lives outside the repo (STUDIO_DATA,
// default ~/creation-studio-data) so code and music have separate lifecycles and backups.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const envFile = process.env.STUDIO_ENV ?? path.join(repoRoot, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

export const dataDir = process.env.STUDIO_DATA ?? path.join(os.homedir(), "creation-studio-data");
/** The story repository whose takes must survive library cleanup. An absent repo is skipped. */
export const parentsDir = () => process.env.STUDIO_PARENTS_DIR ?? path.resolve(repoRoot, "../parents");
export const assetsDir = path.join(dataDir, "assets");
export const dbFile = path.join(dataDir, "library.sqlite");
export const presetsDir = process.env.STUDIO_PRESETS ?? path.join(repoRoot, "presets");
fs.mkdirSync(assetsDir, { recursive: true });

export const budget = {
  /** Hard stop for a calendar day (UTC), in USD. */
  dailyUsd: Number(process.env.STUDIO_DAILY_USD ?? 3),
  /** Calls costing more than this need explicit confirmation (CLI --yes, MCP confirm). */
  confirmAboveUsd: Number(process.env.STUDIO_CONFIRM_USD ?? 0.5),
};

export function anthropicKey(): string {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set (put it in .env next to GEMINI_API_KEY).");
  return key;
}

export function geminiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set (put it in .env or set STUDIO_ENV).");
  return key;
}
