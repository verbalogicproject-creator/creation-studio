// Oracle's deterministic admission policy. Measurements are supplied by DSP, never a model.
export type GateKey = { tonic: string; mode: "major" | "minor" };
export type GateTarget = { bpm: number; key?: GateKey };
export type GateMeasurement = { bpm: number | null; key: string | null };
export type GateResult = GateMeasurement & {
  verdict: "ok" | "stretched" | "transposed" | "rejected" | "skipped";
  semitones: number;
  sourceBpm?: number;
  conformedAt?: { bpm: number; key?: string };
};
export const ORACLE_TEMPO_TOLERANCE = 0.1;
const notes: Record<string, number> = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, Fb: 4, "E#": 5, F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11, Cb: 11, "B#": 0 };
export function pitchClass(tonic: string): number | undefined {
  return notes[tonic.trim().replace(/♯/g, "#").replace(/♭/g, "b").replace(/^[a-g]/, (s) => s.toUpperCase())];
}
export const gateKeyName = (key?: GateKey): string | undefined => key ? `${key.tonic} ${key.mode}` : undefined;

/** Pitch correction wins the verdict when both tempo and pitch need correction; sourceBpm records tempo independently. */
export function oracleGate(measured: GateMeasurement, target: GateTarget, material: "pitched" | "unpitched" | "speech" = "pitched"): GateResult {
  const result: GateResult = { ...measured, verdict: "rejected", semitones: 0 };
  if (material === "speech") return { ...result, verdict: "skipped" };
  if (!(target.bpm > 0) || !Number.isFinite(target.bpm) || measured.bpm === null || !(measured.bpm > 0) || !Number.isFinite(measured.bpm)) return result;
  const sourceBpm = [measured.bpm / 2, measured.bpm, measured.bpm * 2].sort((a, b) => Math.abs(a - target.bpm) - Math.abs(b - target.bpm))[0]!;
  if (Math.abs(sourceBpm / target.bpm - 1) > ORACLE_TEMPO_TOLERANCE + 1e-12) return result;
  result.sourceBpm = sourceBpm;
  if (material === "pitched" && target.key) {
    const found = /^([A-Ga-g][#b♯♭]?)\s+(major|minor)$/.exec(measured.key ?? "");
    const from = found && pitchClass(found[1]!), to = pitchClass(target.key.tonic);
    if (!found || from === undefined || from === null || to === undefined || found[2] !== target.key.mode) return result;
    const distance = ((to - from + 18) % 12) - 6;
    if (Math.abs(distance) > 2) return result;
    result.semitones = distance;
  }
  result.verdict = result.semitones ? "transposed" : Math.abs(sourceBpm - target.bpm) > 1e-6 || sourceBpm !== measured.bpm ? "stretched" : "ok";
  return result;
}

/** A tempo/key edit invalidates a baked cell, including speech; missing bake metadata is stale. */
export function oracleConformStale(gate: Pick<GateResult, "conformedAt"> | undefined, target: GateTarget): boolean {
  return !gate?.conformedAt || gate.conformedAt.bpm !== target.bpm || gate.conformedAt.key !== gateKeyName(target.key);
}
