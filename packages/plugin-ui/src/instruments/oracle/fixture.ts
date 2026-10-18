// A grid for the tests and the faces gallery: six rows by eight columns with every cell state (the data is invented, not a song).
import type { OracleCellView, OracleGridView, OraclePlayView } from "./model.ts";

const rows = [
  { id: "drums", name: "Drums", role: "drums" }, { id: "bass", name: "Bass", role: "bass" }, { id: "lead", name: "Lead", role: "lead" },
  { id: "atmos", name: "Atmos", role: "atmos" }, { id: "vox", name: "Vox", role: "vox" }, { id: "fx", name: "FX", role: "fx" },
] as const;
const cell = (row: string, col: number, status: OracleCellView["status"], extra: Partial<OracleCellView> = {}): OracleCellView =>
  ({ id: `${row}-${col}`, row, col, status, view: "full", hasStems: status === "ready", bars: 8, note: "8 bars", ...extra });

export const ORACLE_FIXTURE: OracleGridView = {
  rows,
  scenes: [{ id: "s0", col: 0, name: "Intro" }, { id: "s1", col: 1, name: "Build" }, { id: "s2", col: 2, name: "Drop" }],
  cells: [
    cell("drums", 0, "ready"), cell("drums", 1, "ready", { view: "drums" }), cell("drums", 2, "generating"), cell("drums", 3, "queued"),
    cell("bass", 0, "ready", { bpm: 145.1, key: "A minor", note: "ace-turbo, 8 bars" }), cell("bass", 1, "ready", { hasStems: false }), cell("bass", 2, "failed", { hasStems: false, error: "The model ran out of memory. Try again with fewer bars." }),
    cell("lead", 1, "ready"), cell("atmos", 0, "ready"), cell("atmos", 1, "ready"), cell("vox", 2, "queued"), cell("fx", 3, "ready", { hasStems: false }),
  ],
  quantize: "bar",
  cols: 8,
};

/** Drums 0 is playing a quarter of the way round, Bass 0 is waiting for the bar line, and the GPU is busy. */
export const ORACLE_FIXTURE_PLAY: OraclePlayView = {
  playing: [{ row: "drums", cell: "drums-0", progress: 0.25 }, { row: "atmos", cell: "atmos-0", progress: 0.7 }],
  pending: ["bass-0"], generating: true, warming: false, armed: false,
};

/** A full 8 by 16 grid shell (rows only, no cells) for the size limits. */
export const ORACLE_FULL: OracleGridView = {
  rows: Array.from({ length: 8 }, (_, i) => ({ id: `r${i + 1}`, name: `Row ${i + 1}`, role: "other" as const })),
  scenes: [], cells: [], quantize: "bar", cols: 16,
};
