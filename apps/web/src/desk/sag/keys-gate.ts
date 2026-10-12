import type { Journey } from "../../debug/director.ts";
import { KEY_NOTES } from "../performance/model.ts";

export const NOTE_STAGES = ["input", "router", "track", "engine", "transport", "worklet"] as const;
export type GateSurface = { modules: readonly { id: string; name: string; category: string }[] };
export type GateKey = { source: "face" | "computer"; id: string; note: number; key?: string };
/** Declared instruments only; the drawn surface supplies exact strip pitches, never guessed octaves. */
export function instrumentKeys(surface: GateSurface, module: string, address: string, drawn: readonly { id: string; drawn: boolean }[], octave = 4): GateKey[] {
  if (!surface.modules.some((m) => m.id === module && m.category === "instrument")) return [];
  const prefix = `c:face.note:${address}#`;
  const face = [...new Set(drawn.filter((r) => r.drawn && r.id.startsWith(prefix)).map((r) => r.id))]
    .map((id) => ({ source: "face" as const, id, note: Number(id.slice(prefix.length)) }))
    .filter((k) => Number.isInteger(k.note) && k.note >= 0 && k.note <= 127).sort((a, b) => a.note - b.note);
  return [...face, ...Object.entries(KEY_NOTES).map(([key, offset]) => ({ source: "computer" as const, id: `w:plugin:${address}`, key, note: octave * 12 + offset }))];
}
/** Light mode presses every key. Shared mode (playing) presses one octave from each source's lowest key, plus that source's highest key. */
export function planKeys(keys: readonly GateKey[]): { light: GateKey[]; shared: GateKey[] } {
  const shared: GateKey[] = [];
  for (const source of ["face", "computer"] as const) {
    const own = keys.filter((k) => k.source === source);
    if (!own.length) continue;
    const lo = Math.min(...own.map((k) => k.note)), hi = Math.max(...own.map((k) => k.note));
    shared.push(...own.filter((k) => k.note < lo + 12 || k.note === hi));
  }
  return { light: [...keys], shared };
}
/** The per-instrument timeout grows with the presses, so a long strip is not cut off; the gate's total deadline still caps it. */
export const instrumentBudgetMs = (presses: number) => 20_000 + presses * 2_000;
/** Underruns are headless Chrome's, not a note's: counted per instrument, never a key failure. */
export const countUnderruns = (journeys: readonly { title: string }[]) => journeys.filter((j) => j.title === "Underrun").length;
export type Judgement = { complete: boolean; journey: string | null; brokenStage: string | null; detail: string | null; output: string | null; outputDbFS: number | "-Infinity" | null };
export function judgeJourney(journey?: Journey): Judgement {
  const output = journey?.stages.find((s) => s.name === "output")?.detail ?? null;
  const match = output?.match(/Master peak (-?\d+(?:\.\d+)?|-∞) dBFS/);
  const result: Judgement = { complete: true, journey: journey?.id ?? null, brokenStage: null, detail: null, output, outputDbFS: match ? match[1] === "-∞" ? "-Infinity" : Number(match[1]) : null };
  if (!journey || journey.kind !== "note") return { ...result, complete: false, brokenStage: "input", detail: "Missing note journey" };
  for (const name of NOTE_STAGES) {
    const stages = journey.stages.filter((s) => s.name === name);
    const broken = stages.find((s) => s.ok === false);
    if (!stages.length || broken || (name === "worklet" && !stages.some((s) => s.ok === true))) return { ...result, complete: false, brokenStage: name, detail: broken?.detail ?? (stages.length ? "Worklet not verified" : "Stage did not report") };
  }
  return result;
}
export type KeyResult = GateKey & Judgement & { mode: "light" | "shared"; collaborativeReport?: string };
/** `underruns` and `noKeyStrip` are informational: they never fail an instrument. */
export type InstrumentResult = { module: string; name: string; address: string | null; expected: number; keys: KeyResult[]; failures: string[]; underruns?: number; noKeyStrip?: boolean };
export function gateReport(url: string, song: string, instruments: InstrumentResult[], failures: string[]) {
  return { version: 1, url, song, instruments: instruments.map((i) => ({ ...i, summary: instrumentSummary(i) })), failures, passed: failures.length === 0 && instruments.length > 0 && instruments.every((i) => i.failures.length === 0 && i.keys.length === i.expected && i.expected > 0 && i.keys.every((k) => k.complete)) };
}
export function instrumentSummary(i: InstrumentResult) {
  const levels = i.keys.map((k) => k.outputDbFS).filter((v): v is number | "-Infinity" => v !== null);
  const finite = levels.filter((v): v is number => typeof v === "number");
  return { instrument: i.module, "keys pressed": `${i.keys.length}/${i.expected}`, "journeys complete": i.keys.filter((k) => k.complete).length,
    "underruns (environment)": i.underruns ?? 0, ...(i.noKeyStrip ? { "key strip": "no key strip (computer keys only)" } : {}),
    "first broken stage": i.keys.find((k) => !k.complete)?.brokenStage ?? i.failures[0] ?? "—",
    "output dBFS range": levels.length ? `${levels.includes("-Infinity") ? "-∞" : Math.min(...finite)} … ${finite.length ? Math.max(...finite) : "-∞"}` : "unavailable" };
}
