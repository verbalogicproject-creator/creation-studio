import type { SagSurface } from "./surface.ts";
import { knownIdentity } from "./known.ts";
import type { SagRow } from "./live.ts";

/** Measurements are checked without a browser so the gate itself can be falsified. */
export function geometryFailures(surface: SagSurface, row: SagRow, instances: readonly { address: string; module: string }[], viewport: { width: number; height: number }): string[] {
  const problems: string[] = [];
  if (!knownIdentity(surface, row.id, instances)) problems.push(`unknown ${row.id}`);
  if (!row.drawn) return problems;
  const r = row.rect, hit = row.interactiveRect;
  if (r.width <= 0 || r.height <= 0) problems.push(`zero size ${row.id}`);
  if (r.x < 0 || r.y < 0 || r.x + r.width > viewport.width + 1 || r.y + r.height > viewport.height + 1) problems.push(`off-screen ${row.id}`);
  if (Math.min(hit.width, hit.height) < 20) problems.push(`hit below 20px ${row.id} (${hit.width}x${hit.height})`);
  return problems;
}
