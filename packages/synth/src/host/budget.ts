import type { Song } from "../schema/song.ts";
import { canonicalModuleId } from "../engine/compile.ts";
export type DescriptorCost = { percentOfCore: number; per?: string; voices: number };
/** Descriptor estimate in phone-core percent, independent of this machine's measured render load. */
export function descriptorBudget(song: Song, costs: Map<string, DescriptorCost>): number | undefined {
  let total = 0;
  const used = new Set(song.lanes.flatMap((l) => l.blocks.filter((b) => !b.muted).map((b) => b.pattern)));
  const add = (nodes: Song["master"]["inserts"]["nodes"], peak: number) => {
    for (const n of nodes) {
      if (n.bypass) continue;
      const cost = costs.get(canonicalModuleId(n.module.id));
      if (!cost || !Number.isFinite(cost.percentOfCore)) return false;
      total += cost.percentOfCore * (cost.per === "instance" ? 1 : Math.min(peak, cost.voices));
    }
    return true;
  };
  for (const c of song.channels) {
    let peak = 0;
    for (const p of song.patterns) {
      if (p.kind !== "midi" || !used.has(p.id)) continue;
      const edges = (p.notes[c.id] ?? []).flatMap((n) => [[n.start, 1], [n.start + n.duration, -1]]);
      edges.sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
      let count = 0;
      for (const e of edges) { count += e[1]!; peak = Math.max(peak, count); }
    }
    if (!add(c.instrument?.nodes ?? [], peak) || !add(c.inserts.nodes, 1)) return undefined;
  }
  for (const b of song.buses) if (!add(b.inserts.nodes, 1)) return undefined;
  return add(song.master.inserts.nodes, 1) ? total : undefined;
}
