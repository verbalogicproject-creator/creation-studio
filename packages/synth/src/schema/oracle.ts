// Oracle (C2 foundation, 2026-10-14): a generative desk instrument. Its clip grid lives in the song's own collection
// `song.oracle`, one entry per Oracle channel, so cells arriving in the background are quiet per-cell commits and an undo of a
// knob never deletes them (a node edit replaces the whole instrument). Plan: docs/synth/plans/oracle-2026-10-13.md.
import { z } from "zod";
import { AssetRef, Duration, Id } from "./common.ts";

/** How the cell was asked for. Lyria is never generated automatically: only on the user's click, priced first. */
export const OracleRecipe = z.object({
  engine: z.enum(["ace-turbo", "ace-base", "minimax", "lyria", "own"]),
  /** `text2music` from the prompt; `cover` a variation of `source`; `continue` what follows `source`; `quote` speech (MiniMax, Demucs-cleaned); `import` your own audio. */
  task: z.enum(["text2music", "cover", "continue", "quote", "import"]).default("text2music"),
  prompt: z.string().max(2000).default(""),
  /** The prompt knobs (C3), 0..1, as they were when the recipe was made. */
  knobs: z.object({ energy: z.number().min(0).max(1), darkness: z.number().min(0).max(1), density: z.number().min(0).max(1) }).partial().default({}),
  seed: z.number().int().optional(),
  bars: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16)]).default(8),
  /** The song's tempo and key the cell was asked for (the gate conforms to the song's values at the time). */
  bpm: z.number().min(20).max(400).optional(),
  key: z.object({ tonic: z.string(), mode: z.enum(["major", "minor"]) }).optional(),
  /** The audio a cover, continue or import starts from. */
  source: AssetRef.optional(),
});
export type OracleRecipe = z.infer<typeof OracleRecipe>;

/** What the key/tempo gate measured (DSP, never a model) and did. A conform bakes against `conformedAt`; a different song tempo or key makes it stale. */
export const OracleGate = z.object({
  bpm: z.number().positive().nullable(),
  key: z.string().nullable(),
  verdict: z.enum(["ok", "stretched", "transposed", "rejected", "skipped"]),
  /** The transposition applied, within ±2 semitones (the gate rejects anything further). */
  semitones: z.number().int().min(-2).max(2).default(0),
  sourceBpm: z.number().positive().optional(),
  conformedAt: z.object({ bpm: z.number().positive(), key: z.string().optional() }).optional(),
});
export type OracleGate = z.infer<typeof OracleGate>;

export const ORACLE_STEMS = ["drums", "bass", "other", "vocals", "nodrums"] as const;
export const OracleStems = z.object({ drums: AssetRef, bass: AssetRef, other: AssetRef, vocals: AssetRef, nodrums: AssetRef });

/** One clip of the grid. `ready` ⇔ it has an asset (validated). */
export const OracleCell = z.object({
  id: Id,
  row: Id,
  col: z.number().int().min(0).max(15),
  status: z.enum(["queued", "generating", "ready", "failed"]),
  /** The GPU broker's job while queued or generating. */
  job: z.string().max(120).optional(),
  recipe: OracleRecipe.optional(),
  /** The conformed audio the cell plays (tape rate: already at the song's tempo and key). */
  asset: AssetRef.optional(),
  /** The generated audio before the conform. */
  raw: AssetRef.optional(),
  /** The loop inside `asset`, in seconds. */
  srcIn: z.number().min(0).default(0),
  srcOut: z.number().positive().optional(),
  lengthBeats: Duration.optional(),
  /** Plays once (a quote, a hit) instead of looping. */
  oneShot: z.boolean().default(false),
  /** The MIDI note the audio sounds at, for the keys mode (semitones = played note − root). */
  root: z.number().int().min(0).max(127).optional(),
  gate: OracleGate.optional(),
  stems: OracleStems.optional(),
  /** Which stem the cell plays: the stem switch. */
  view: z.enum(["full", ...ORACLE_STEMS]).default("full"),
  /** Why a failed cell failed, in plain words. */
  error: z.string().max(500).optional(),
});
export type OracleCell = z.infer<typeof OracleCell>;

export const OracleRow = z.object({
  id: Id,
  name: z.string().max(40),
  role: z.enum(["drums", "bass", "lead", "atmos", "vox", "fx", "other"]).default("other"),
  /** The engine a warm-up or refill uses for this row (Lyria is never chosen automatically). */
  engine: z.enum(["ace-turbo", "ace-base", "minimax", "lyria", "own"]).default("ace-turbo"),
  prompt: z.string().max(2000).default(""),
});
export type OracleRow = z.infer<typeof OracleRow>;

/** A column header: launching it launches the whole column (a scene). */
export const OracleScene = z.object({ id: Id, col: z.number().int().min(0).max(15), name: z.string().max(40) });

export const ORACLE_QUANTIZE = ["immediate", "beat", "bar", "2bars", "4bars"] as const;

/** One Oracle instrument's grid. `id` is its channel's id; the channel's instrument head is the `oracle` module. */
export const Oracle = z.object({
  id: Id,
  rows: z.array(OracleRow).max(8).default([]),
  cells: z.array(OracleCell).max(128).default([]),
  scenes: z.array(OracleScene).max(16).default([]),
  /** When a launch starts: at once, or the next beat, bar, 2 or 4 bars. */
  quantize: z.enum(ORACLE_QUANTIZE).default("bar"),
  /** The keys mode: the cell the keyboard plays as a phrase player. Null (not absent) when off, so turning it off survives JSON replay. */
  keys: z.object({ cell: Id }).nullable().default(null),
});
export type Oracle = z.infer<typeof Oracle>;

/** The rows a new Oracle starts with (renamable). */
export const ORACLE_DEFAULT_ROWS: readonly { id: string; name: string; role: OracleRow["role"] }[] = [
  { id: "drums", name: "Drums", role: "drums" }, { id: "bass", name: "Bass", role: "bass" }, { id: "lead", name: "Lead", role: "lead" },
  { id: "atmos", name: "Atmos", role: "atmos" }, { id: "vox", name: "Vox", role: "vox" }, { id: "fx", name: "FX", role: "fx" },
];
