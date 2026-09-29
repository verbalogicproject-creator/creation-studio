// Content-addressed cache for derived results (judgements, descriptions, analyses), so the
// same question about the same input is never paid for or computed twice. The key is a hash
// of everything that determines the answer: model, prompt version, input hash, settings.
import { createHash } from "node:crypto";
import { database } from "./db.ts";

export function cacheKey(parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function cacheGet<T>(key: string): T | undefined {
  const row = database().prepare("SELECT value FROM derived_cache WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : undefined;
}

export function cachePut(key: string, value: unknown) {
  database().prepare("INSERT OR REPLACE INTO derived_cache (key, value, at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), new Date().toISOString());
}

/** The cached value for `parts`, or compute and store it. */
export async function cached<T>(parts: unknown[], compute: () => Promise<T>): Promise<T> {
  const key = cacheKey(parts);
  const hit = cacheGet<T>(key);
  if (hit !== undefined) return hit;
  const value = await compute();
  cachePut(key, value);
  return value;
}
