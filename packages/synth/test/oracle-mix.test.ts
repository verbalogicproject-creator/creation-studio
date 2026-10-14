import { describe, expect, it } from "vitest";
import { EngineCore, type EngineEvent, type Program } from "../src/engine/core.ts";
import { Oracle, type OracleCell } from "../src/schema/oracle.ts";
import type { OracleOperation, OraclePlan } from "../src/engine/oracle.ts";

const sr = 48000, key = "orc/inst";
const cell = (id: string, asset: string, row = "r1"): OracleCell => ({ id, row, col: 0, status: "ready", asset: { id: asset, provider: "test" }, srcIn: 0, view: "full", oneShot: false });
function program(): Program {
  const grid = Oracle.parse({ id: "orc", rows: [{ id: "r1", name: "One" }, { id: "r2", name: "Two" }], cells: [cell("c1", "a"), cell("c2", "b"), cell("c3", "c"), cell("c4", "d"), cell("other", "e", "r2")] });
  return { modules: {}, buffers: 1, output: 0, units: [{ kind: "oracle", key, type: "oracle", out: 0 }], params: { [key]: { xfade: 10 } },
    oraclePlans: { [key]: { grid, tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: false, start: 0, end: 4 } } },
    samples: Object.fromEntries(["a", "b", "c", "d", "e"].map((id) => [id, { rate: sr, channels: [new Float32Array(4096).fill(1)] }])) };
}
const op = (frame: number, operation: OracleOperation, requestedFrame = frame): EngineEvent => ({ frame, key, oracle: { operation, requestedFrame } });
const param = (frame: number, name: string, value: number): EngineEvent => ({ frame, key, param: name, value });
function render(core: EngineCore, n = 3000, chunk = 128) {
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let at = 0; at < n; at += chunk) core.render(at, Math.min(chunk, n - at), out, at);
  return out;
}

describe("Oracle row mix and launch envelopes", () => {
  it("renders equal-power sine/cosine coefficients over exactly xfade ms", () => {
    const p = program();
    p.samples!.a!.channels = [new Float32Array(4096).fill(1), new Float32Array(4096)];
    p.samples!.b!.channels = [new Float32Array(4096), new Float32Array(4096).fill(1)];
    const c = new EngineCore(p, sr); c.push([op(0, { kind: "launch", cell: "c1" }), op(1000, { kind: "launch", cell: "c2" })]);
    const [l, r] = render(c);
    for (let i = 1000; i < 1480; i++) expect(l![i]! ** 2 + r![i]! ** 2).toBeCloseTo(1, 6);
    expect(l![999]).toBe(1); expect(r![1000]).toBeGreaterThan(0);
    expect(l![1239]).toBeCloseTo(Math.SQRT1_2, 6); expect(r![1239]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(l![1480]).toBe(0); expect(r![1480]).toBe(1); expect(c.stats.activeVoices).toBe(1); c.releaseAudio();
  });
  it("repeated interrupted launches preserve total coefficient power and release every tail", () => {
    const components: Float32Array[] = [];
    for (const source of ["a", "b", "c", "d"]) {
      const p = program(); for (const [id, sample] of Object.entries(p.samples!)) sample.channels[0]!.fill(id === source ? 1 : 0);
      const c = new EngineCore(p, sr);
      c.push([op(0, { kind: "launch", cell: "c1" }), op(1000, { kind: "launch", cell: "c2" }), op(1100, { kind: "launch", cell: "c3" }), op(1200, { kind: "launch", cell: "c4" })]);
      components.push(render(c)[0]!); expect(c.stats.activeVoices).toBe(1); c.releaseAudio();
    }
    for (let i = 1000; i < 2000; i++) expect(components.reduce((sum, x) => sum + x[i]! ** 2, 0)).toBeCloseTo(1, 6);
  });
  it("zero xfade replaces immediately with no overlapping cut tail", () => {
    const p = program(); p.params![key]!.xfade = 0; p.samples!.b!.channels[0]!.fill(0.25);
    const c = new EngineCore(p, sr); c.push([op(0, { kind: "launch", cell: "c1" }), op(1000, { kind: "launch", cell: "c2" })]);
    const out = render(c)[0]!; expect(out[999]).toBe(1); expect(out[1000]).toBe(0.25); expect(out[1001]).toBe(0.25); expect(c.stats.activeVoices).toBe(1); c.releaseAudio();
  });
  it("a late stem switch keeps phase without stacking the AudioPlayer entry fade on the crossfade", () => {
    const p = program(), grid = p.oraclePlans![key]!.grid;
    grid.cells[0]!.stems = Object.fromEntries(["drums", "bass", "other", "vocals", "nodrums"].map((stem) => [stem, { id: "b", provider: "test" }])) as OracleCell["stems"];
    p.samples!.a!.channels = [new Float32Array(4096).fill(1), new Float32Array(4096)];
    p.samples!.b!.channels = [new Float32Array(4096), new Float32Array(4096).fill(1)];
    const c = new EngineCore(p, sr); c.push([op(0, { kind: "launch", cell: "c1" }), op(1000, { kind: "view", cell: "c1", view: "drums" }, 800)]);
    const [l, r] = render(c); for (let i = 1000; i < 1480; i++) expect(l![i]! ** 2 + r![i]! ** 2).toBeCloseTo(1, 6); c.releaseAudio();
  });
  it.each(Array.from({ length: 8 }, (_, i) => i))("row%d level -inf silences only its row, and gain -inf silences all rows", (index) => {
    const p = program(), grid = p.oraclePlans![key]!.grid;
    grid.rows = Array.from({ length: 8 }, (_, i) => ({ id: `r${i + 1}`, name: `Row ${i + 1}`, role: "other", engine: "own", prompt: "" }));
    grid.cells = grid.rows.map((r, i) => cell(`cell${i}`, "a", r.id)); p.samples!.a!.channels[0]!.fill(0.125);
    const c = new EngineCore(p, sr);
    c.push([op(0, { kind: "scene", col: 0 }), param(500, `row${index + 1}_level`, -Infinity), param(1000, "gain", -Infinity), param(1500, "gain", -6)]);
    const out = render(c)[0]!;
    expect(out[499]).toBe(1); expect(out[500]).toBe(0.875); expect(out[999]).toBe(0.875);
    expect(out.slice(1000, 1500).every((v) => v === 0)).toBe(true); expect(out[1500]).toBeCloseTo(0.875 * 10 ** (-6 / 20), 6);
    expect(c.appliedValue(key, `row${index + 1}_level`)).toBe(-Infinity); expect(out.every(Number.isFinite)).toBe(true); c.releaseAudio();
  });
  it("level edits and row reorder affect the entire sounding row including crossfade tails", () => {
    const p = program(), c = new EngineCore(p, sr);
    c.push([op(0, { kind: "launch", cell: "c1" }), op(1000, { kind: "launch", cell: "c2" }), param(1100, "row1_level", -Infinity)]);
    const out = render(c, 1500)[0]!; expect(out[1099]).toBeGreaterThan(1); expect(out.slice(1100).every((v) => v === 0)).toBe(true);
    const updated: OraclePlan = { ...p.oraclePlans![key]!, grid: { ...p.oraclePlans![key]!.grid, rows: [...p.oraclePlans![key]!.grid.rows].reverse() } };
    c.updateOracle(key, updated); const next = [new Float32Array(512), new Float32Array(512)]; c.render(1500, 512, next);
    expect(next[0]![0]).toBe(1); c.releaseAudio();
  });
  it("stop cuts every interrupted-launch tail while another row stays at its own level", () => {
    const p = program(); p.samples!.e!.channels[0]!.fill(0.25);
    const c = new EngineCore(p, sr);
    c.push([op(0, { kind: "launch", cell: "c1" }), op(0, { kind: "launch", cell: "other" }), op(1000, { kind: "launch", cell: "c2" }), op(1100, { kind: "launch", cell: "c3" }), op(1200, { kind: "stop", row: "r1" })]);
    const out = render(c)[0]!; expect(out.slice(1440).every((v) => v === 0.25)).toBe(true); expect(c.stats.activeVoices).toBe(1); c.releaseAudio();
  });
  it("crossfade chunks and invalid controls produce finite, deterministic output", () => {
    const a = new EngineCore(program(), sr), b = new EngineCore(program(), sr);
    const events = [op(97, { kind: "launch", cell: "c1" }), op(713, { kind: "launch", cell: "c2" }), op(809, { kind: "launch", cell: "c3" }), param(900, "gain", NaN), param(901, "xfade", Infinity), param(903, "row1_level", -6), op(1207, { kind: "launch", cell: "c4" })];
    a.push(events); b.push(events); const out = render(a), other = render(b, 3000, 173);
    expect(other).toEqual(out); expect(out[0]!.every(Number.isFinite)).toBe(true); a.releaseAudio(); b.releaseAudio();
  });
});
