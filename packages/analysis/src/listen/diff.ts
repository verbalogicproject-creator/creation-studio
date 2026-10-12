// AL1: A/B listening. Two reports (two takes, two renders, or a render before and after an edit) laid side by side bar by bar.
// Every number is a difference of measured numbers; the ranking uses a fixed scale per metric (how big a change of that kind is
// worth a look), so a 6 dB level step on one bar outranks a handful of small drifts. Nothing here is judged by a model.
import type { ListenBar, ListenInput, ListenReport } from "../listen.ts";

export type DiffChange = { bar: number; metric: string; a: number | string | null; b: number | string | null; delta: number | null; /** |delta| in units of the metric's own scale (1 = a change worth a look). */ score: number; text: string };

export type ListenDiff = {
  schema: "listen.diff/v1";
  a: ListenReport["source"];
  b: ListenReport["source"];
  /** b minus a, for the summary numbers; the key and tempo also say whether they changed. */
  summaryDelta: Record<string, number | { a: string; b: string; changed: boolean } | null>;
  /** Per bar present in both, the change of each metric (b minus a; chord and key as "a to b" when they differ). Only changed metrics appear. */
  bars: { bar: number; deltas: Record<string, number | string> }[];
  /** The ten biggest changes, ranked by score. */
  biggest: DiffChange[];
  alignment: { compared: number; onlyInA: number[]; onlyInB: number[] };
  units: Record<string, string>;
  scales: Record<string, number>;
};

type Metric = { id: string; unit: string; scale: number; get: (b: ListenBar) => number | null; floor?: number; relative?: boolean; log?: boolean };
const dbGet = (k: keyof ListenBar["bandsDb"]) => (b: ListenBar) => b.bandsDb?.[k] ?? null;

/** A change of this size, in the metric's unit, scores 1. Band levels under -60 dB count as -60 (below that they are leakage, not sound). */
const METRICS: Metric[] = [
  { id: "lufsM", unit: "LU", scale: 3, get: (b) => b.lufsM },
  { id: "subDb", unit: "dB", scale: 6, get: dbGet("subDb"), floor: -60 },
  { id: "lowDb", unit: "dB", scale: 6, get: dbGet("lowDb"), floor: -60 },
  { id: "lowMidDb", unit: "dB", scale: 6, get: dbGet("lowMidDb"), floor: -60 },
  { id: "highMidDb", unit: "dB", scale: 6, get: dbGet("highMidDb"), floor: -60 },
  { id: "airDb", unit: "dB", scale: 6, get: dbGet("airDb"), floor: -60 },
  { id: "crestDb", unit: "dB", scale: 6, get: (b) => b.crestDb },
  { id: "onsetsPerSecond", unit: "relative change", scale: 0.5, get: (b) => b.onsetsPerSecond, relative: true },
  { id: "centroidHz", unit: "octaves", scale: 0.5, get: (b) => b.centroidHz, log: true },
  { id: "swing", unit: "of a 1/16", scale: 0.1, get: (b) => b.swing },
  { id: "timingMs", unit: "ms", scale: 10, get: (b) => b.timing?.meanMs ?? null },
];
const SCALES = Object.fromEntries([...METRICS.map((m) => [m.id, m.scale]), ["chord", 1], ["key", 0.8]]);
const UNITS = Object.fromEntries([...METRICS.map((m) => [m.id, m.unit]), ["chord", "changed = 1"], ["key", "changed = 0.8"]]);
const r2 = (v: number) => Number(v.toFixed(2));

function measure(m: Metric, a: ListenBar, b: ListenBar): { a: number; b: number; delta: number; score: number } | null {
  let x = m.get(a), y = m.get(b);
  if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (m.floor !== undefined) { x = Math.max(x, m.floor); y = Math.max(y, m.floor); }
  if (m.log) { if (x <= 0 || y <= 0) return null; return { a: x, b: y, delta: r2(y - x), score: Math.abs(Math.log2(y / x)) / m.scale }; }
  if (m.relative) { const d = y - x, base = Math.max(x, y, 1); return { a: x, b: y, delta: r2(d), score: Math.abs(d) / base / m.scale }; }
  return { a: x, b: y, delta: r2(y - x), score: Math.abs(y - x) / m.scale };
}

const num = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? r2(v) : null);

export function listenDiff(a: ListenReport, b: ListenReport): ListenDiff {
  const sa = a.measured.summary, sb = b.measured.summary;
  const d = (x: number | null | undefined, y: number | null | undefined) => (num(x) !== null && num(y) !== null ? r2(y! - x!) : null);
  const summaryDelta: ListenDiff["summaryDelta"] = {
    durationSeconds: d(sa.durationSeconds, sb.durationSeconds), lufsI: d(sa.lufsI, sb.lufsI), lraLu: d(sa.lraLu, sb.lraLu), truePeakDb: d(sa.truePeakDb, sb.truePeakDb), crestDb: d(sa.crestDb, sb.crestDb),
    tempoBpm: d(sa.tempo.bpm, sb.tempo.bpm), key: { a: sa.key.name, b: sb.key.name, changed: sa.key.name !== sb.key.name },
    swing: d(sa.groove?.swing, sb.groove?.swing),
  };
  const ta = new Map((a.measured.timeline ?? []).map((r) => [r.bar, r])), tb = new Map((b.measured.timeline ?? []).map((r) => [r.bar, r]));
  const common = [...ta.keys()].filter((k) => tb.has(k)).sort((x, y) => x - y);
  const bars: ListenDiff["bars"] = [];
  const all: DiffChange[] = [];
  for (const bar of common) {
    const ra = ta.get(bar)!, rb = tb.get(bar)!;
    const deltas: Record<string, number | string> = {};
    for (const m of METRICS) {
      const v = measure(m, ra, rb);
      if (!v) continue;
      if (v.delta !== 0) deltas[m.id] = v.delta;
      if (v.score > 0) all.push({ bar, metric: m.id, a: r2(v.a), b: r2(v.b), delta: v.delta, score: r2(v.score), text: `bar ${bar}: ${m.id} ${r2(v.a)} to ${r2(v.b)} (${v.delta > 0 ? "+" : ""}${v.delta} ${m.unit})` });
    }
    for (const [id, x, y, w] of [["chord", ra.chord?.name ?? null, rb.chord?.name ?? null, 1], ["key", ra.key?.name ?? null, rb.key?.name ?? null, 0.8]] as const) {
      if (x !== y) { deltas[id] = `${x ?? "-"} to ${y ?? "-"}`; all.push({ bar, metric: id, a: x, b: y, delta: null, score: w, text: `bar ${bar}: ${id} ${x ?? "-"} to ${y ?? "-"}` }); }
    }
    if (Object.keys(deltas).length) bars.push({ bar, deltas });
  }
  all.sort((x, y) => y.score - x.score || x.bar - y.bar);
  return {
    schema: "listen.diff/v1", a: a.source, b: b.source, summaryDelta, bars, biggest: all.slice(0, 10),
    alignment: { compared: common.length, onlyInA: [...ta.keys()].filter((k) => !tb.has(k)), onlyInB: [...tb.keys()].filter((k) => !ta.has(k)) },
    units: UNITS, scales: SCALES,
  };
}

/** Listen to both (with the per-bar timeline) and diff them. */
export async function listenDiffOf(a: ListenInput, b: ListenInput): Promise<{ diff: ListenDiff; a: ListenReport; b: ListenReport }> {
  const { listen } = await import("../listen.ts");
  const ra = await listen(a, { detail: "bars" });
  const rb = await listen(b, { detail: "bars" });
  return { diff: listenDiff(ra, rb), a: ra, b: rb };
}

/** The diff as a few lines for a small model. */
export function diffToText(d: ListenDiff): string {
  const s = d.summaryDelta;
  const key = s.key as { a: string; b: string; changed: boolean };
  const head = `${d.schema} a=${d.a.kind}:${d.a.ref} b=${d.b.kind}:${d.b.ref} bars=${d.alignment.compared}${d.alignment.onlyInA.length || d.alignment.onlyInB.length ? ` (only a: ${d.alignment.onlyInA.length}, only b: ${d.alignment.onlyInB.length})` : ""} | b minus a: I ${s.lufsI ?? "-"} LU, LRA ${s.lraLu ?? "-"}, TP ${s.truePeakDb ?? "-"} dB, crest ${s.crestDb ?? "-"} dB, tempo ${s.tempoBpm ?? "-"} bpm, key ${key.changed ? `${key.a} to ${key.b}` : "same"}`;
  return [head, "biggest changes (score 1 = worth a look):", ...d.biggest.map((c, i) => `${String(i + 1).padStart(2)}. ${c.text}  [score ${c.score}]`)].join("\n");
}
