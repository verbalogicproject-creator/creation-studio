// Brief-specified weighted RRF design: NLKE-declared_core (Apache-2.0; upstream unavailable).
// TypeScript adaptation. See NOTICE.
import { compare } from "./schema.ts";
export type RankedSource = { label: string; weight: number; ids: readonly string[] };
export type FusedHit = { id: string; score: number; signals: { label: string; rank: number; weight: number; score: number }[] };
const round = (n: number) => Math.round(n * 1e6) / 1e6;
/** Empty weights are redistributed proportionally to the nonempty sources' original weights. */
export function rrf(sources: readonly RankedSource[], k = 60): FusedHit[] {
  if (!Number.isFinite(k) || k <= 0 || new Set(sources.map((s) => s.label)).size !== sources.length || sources.some((s) => !s.label.trim() || !Number.isFinite(s.weight) || s.weight < 0)) throw new Error("RRF needs unique labels, finite nonnegative weights, and positive k.");
  const total = sources.reduce((sum, s) => sum + s.weight, 0);
  const active = sources.filter((s) => s.ids.length && s.weight > 0).sort((a, b) => compare(a.label, b.label));
  const activeWeight = active.reduce((sum, s) => sum + s.weight, 0);
  const hits = new Map<string, FusedHit>();
  for (const s of active) {
    const weight = s.weight * total / activeWeight;
    [...new Set(s.ids)].forEach((id, i) => {
      const score = weight / (k + i + 1), hit = hits.get(id) ?? { id, score: 0, signals: [] };
      hit.score += score; hit.signals.push({ label: s.label, rank: i + 1, weight: round(weight), score: round(score) }); hits.set(id, hit);
    });
  }
  return [...hits.values()].map((h) => ({ ...h, score: round(h.score) })).sort((a, b) => b.score - a.score || compare(a.id, b.id));
}
