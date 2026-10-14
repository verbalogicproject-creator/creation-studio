import { applyCommands, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { addOracleTrackCommands } from "./addtrack.ts";
import { DEFAULT_REFILL_QUEUE, FREE_ENGINES, ROLE_PROMPTS, planCommands, planRefill, planWarmUp } from "./oracleplan.ts";
import { psyTemplate } from "./template.ts";

const base = () => { const s = psyTemplate(() => "2026-10-14T00:00:00.000Z"); return applyCommands(s, addOracleTrackCommands(s)).song; };
const asset = (id: string) => ({ id, provider: "ace-step" });
const ready = (id: string, row: string, col: number, extra: Record<string, unknown> = {}) => ({ id, row, col, status: "ready", asset: asset(`a-${id}`), lengthBeats: 32, recipe: { engine: "ace-turbo", task: "text2music", prompt: `p-${id}`, bars: 8 }, ...extra });
type Cell = Record<string, unknown> & { id: string };
const withCells = (song: Song, ...cells: Cell[]) => applyCommands(song, cells.map((c) => ({ op: "add" as const, coll: "oracle/oracle1/cells", item: c }))).song;
const setRow = (song: Song, row: string, patch: Record<string, unknown>) => applyCommands(song, [{ op: "update", coll: "oracle/oracle1/rows", id: row, patch }]).song;
const idle = { playing: [] as { row: string; cell: string; progress: number }[], warming: false };

describe("planWarmUp", () => {
  it("fills row by row, the first four columns of each row, in grid order, capped at the limit", () => {
    const plan = planWarmUp(base(), "oracle1");
    expect(plan.skipped).toEqual([]);
    expect(plan.cells).toHaveLength(24);
    expect(plan.cells.slice(0, 5).map((c) => `${c.row}/${c.col}`)).toEqual(["drums/0", "drums/1", "drums/2", "drums/3", "bass/0"]);
    expect(planWarmUp(base(), "oracle1", { limit: 6 }).cells).toHaveLength(6);
    expect(planWarmUp(base(), "oracle1", { perRow: 2 }).cells).toHaveLength(12);
  });
  it("takes the recipe from the row and the song, 8 bars, a stable seed, only free engines", () => {
    let song = setRow(base(), "bass", { prompt: "dark rolling sub", engine: "ace-turbo" });
    song = applyCommands(song, [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 128 }] }, { op: "set", field: "key", value: { tonic: "A", mode: "minor", origin: "user", uncertainty: 0 } }]).song;
    const plan = planWarmUp(song, "oracle1");
    const bass = plan.cells.find((c) => c.row === "bass" && c.col === 0)!;
    expect(bass.recipe).toMatchObject({ engine: "ace-turbo", task: "text2music", prompt: "dark rolling sub", bars: 8, bpm: 128, key: { tonic: "A", mode: "minor" } });
    expect(plan.cells.find((c) => c.row === "drums")!.recipe.prompt).toBe(ROLE_PROMPTS.drums);
    for (const c of plan.cells) { expect(FREE_ENGINES).toContain(c.recipe.engine); expect(c.recipe.engine).not.toBe("lyria"); }
    expect(planWarmUp(song, "oracle1").cells.map((c) => c.recipe.seed)).toEqual(plan.cells.map((c) => c.recipe.seed));
    expect(new Set(plan.cells.map((c) => c.recipe.seed)).size).toBe(plan.cells.length);
  });
  it("never plans Lyria or own rows and says why", () => {
    const song = setRow(setRow(base(), "lead", { engine: "lyria" }), "vox", { engine: "own" });
    const plan = planWarmUp(song, "oracle1");
    expect(plan.cells.some((c) => c.row === "lead" || c.row === "vox")).toBe(false);
    expect(plan.skipped.map((s) => s.row)).toEqual(["lead", "vox"]);
    expect(plan.skipped[0]!.reason).toMatch(/Lyria/);
  });
  it("never offers ACE base to the C2 route, for either warm-up or refill", () => {
    const song = setRow(withCells(base(), ready("c1", "drums", 0)), "drums", { engine: "ace-base" });
    expect(FREE_ENGINES).toEqual(["ace-turbo", "minimax"]);
    expect(planWarmUp(song, "oracle1").cells.some((c) => c.row === "drums")).toBe(false);
    expect(planRefill(song, "oracle1", { playing: [{ row: "drums", cell: "c1", progress: 0.5 }], warming: false }).cells).toEqual([]);
  });
  it("leaves occupied places alone (a failed cell too) and fills the rest", () => {
    const song = withCells(base(), ready("c1", "drums", 0), { id: "c2", row: "drums", col: 1, status: "failed", error: "x" });
    const plan = planWarmUp(song, "oracle1");
    expect(plan.cells.filter((c) => c.row === "drums").map((c) => c.col)).toEqual([2, 3]);
  });
  it("makes valid queued cells, with unique ids, and is empty for an unknown channel", () => {
    const song = base(), plan = planWarmUp(song, "oracle1");
    const made = applyCommands(song, planCommands("oracle1", plan)).song;
    expect(made.oracle[0]!.cells).toHaveLength(24);
    expect(made.oracle[0]!.cells.every((c) => c.status === "queued")).toBe(true);
    expect(planWarmUp(made, "oracle1").cells).toEqual([]);
    expect(planWarmUp(song, "nope")).toEqual({ cells: [], skipped: [] });
  });
});

describe("planRefill", () => {
  const song = () => withCells(base(), ready("c1", "drums", 0), ready("c2", "bass", 0), ready("c3", "lead", 0));
  const play = (...p: [string, string, number][]) => ({ playing: p.map(([row, cell, progress]) => ({ row, cell, progress })), warming: false });

  it("plans nothing while nothing plays or a warm-up runs", () => {
    expect(planRefill(song(), "oracle1", idle)).toEqual({ cells: [], reason: "Nothing is playing." });
    expect(planRefill(song(), "oracle1", { ...play(["drums", "c1", 0.5]), warming: true }).cells).toEqual([]);
  });
  it("makes an ACE cover of the playing cell in the nearest empty column of its row", () => {
    const plan = planRefill(song(), "oracle1", play(["drums", "c1", 0.5]));
    expect(plan.cells).toHaveLength(1);
    expect(plan.cells[0]).toMatchObject({ row: "drums", col: 1, recipe: { engine: "ace-turbo", task: "cover", prompt: "p-c1", bars: 8, source: { id: "a-c1" } } });
    const made = applyCommands(song(), planCommands("oracle1", plan)).song;
    expect(made.oracle[0]!.cells.find((c) => c.id === plan.cells[0]!.id)!.status).toBe("queued");
  });
  it("orders by how near the end of the loop, then grid order, and stops at the queue limit", () => {
    const plan = planRefill(song(), "oracle1", play(["drums", "c1", 0.2], ["bass", "c2", 0.9], ["lead", "c3", 0.9]));
    expect(DEFAULT_REFILL_QUEUE).toBe(2);
    expect(plan.cells.map((c) => c.row)).toEqual(["bass", "lead"]);
    expect(planRefill(song(), "oracle1", play(["drums", "c1", 0.2], ["bass", "c2", 0.9], ["lead", "c3", 0.9]), { maxQueued: 3 }).cells.map((c) => c.row)).toEqual(["bass", "lead", "drums"]);
  });
  it("counts what is already queued, and does not ask twice for the same source", () => {
    const busy = withCells(song(), { id: "q1", row: "drums", col: 1, status: "queued", recipe: { engine: "ace-turbo", task: "cover", prompt: "", bars: 8, source: asset("a-c1") } });
    const plan = planRefill(busy, "oracle1", play(["drums", "c1", 0.9], ["bass", "c2", 0.5], ["lead", "c3", 0.4]));
    expect(plan.cells.map((c) => c.row)).toEqual(["bass"]);
    const full = withCells(busy, { id: "q2", row: "bass", col: 3, status: "generating" });
    expect(planRefill(full, "oracle1", play(["bass", "c2", 0.5]))).toEqual({ cells: [], reason: "The queue is full." });
  });
  it("skips rows that are not ACE, one-shots, and rows with no free column", () => {
    const minimax = setRow(song(), "bass", { engine: "minimax" });
    expect(planRefill(minimax, "oracle1", play(["bass", "c2", 0.5]), { maxQueued: 5 }).cells).toEqual([]);
    const shot = withCells(base(), ready("c1", "drums", 0, { oneShot: true }));
    expect(planRefill(shot, "oracle1", play(["drums", "c1", 0.5])).cells).toEqual([]);
    const cols = Array.from({ length: 16 }, (_, i) => ready(`d${i}`, "drums", i));
    expect(planRefill(withCells(base(), ...cols), "oracle1", play(["drums", "d0", 0.5]), { maxQueued: 5 }).cells).toEqual([]);
  });
});
