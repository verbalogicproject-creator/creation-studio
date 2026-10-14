// The Oracle's pure planners (Oracle C2, lane G2a): the warm-up plan (which empty cells to fill first) and the refill policy (variations of what is
// playing). Pure functions over the song and the play state: no network, no engine, no clock. Lyria is never planned (it costs money and is only
// asked for on the user's own click); `own` is the user's audio, not a generation. The engine lane turns a plan into queued cells and GPU jobs.
import { bpmAt, type Command, type Song } from "@creation-studio/synth";
import type { OraclePlayView } from "@creation-studio/plugin-ui/instruments/oracle";

type Grid = Song["oracle"][number];
export type OracleRecipeOut = NonNullable<Grid["cells"][number]["recipe"]>;
type Engine = OracleRecipeOut["engine"];
type Role = Grid["rows"][number]["role"];

/** One cell a plan wants made: where it goes and the recipe to make it with. */
export type PlannedCell = { id: string; row: string; col: number; recipe: OracleRecipeOut };
export type SkippedRow = { row: string; reason: string };
export type WarmUpPlan = { cells: PlannedCell[]; skipped: SkippedRow[] };

/** Engines a plan may use: the local ones ($0). Lyria is paid and never automatic; `own` is not generated. */
// The C2 server (apps/server/src/oracle.ts) refuses ace-base: the broker cannot select it for text/cover.
export const FREE_ENGINES: readonly Engine[] = ["ace-turbo", "minimax"];
export const isFreeEngine = (e: Engine): boolean => FREE_ENGINES.includes(e);

/** The bars of a cell a plan asks for when nothing says otherwise. */
export const DEFAULT_BARS = 8;
export const DEFAULT_WARM_PER_ROW = 4;
export const DEFAULT_WARM_LIMIT = 24;
export const DEFAULT_REFILL_QUEUE = 2;
const DEFAULT_COLS = 8;

/** What a row with an empty prompt asks for, by its role (the words the engine hears next to the song's tempo and key). */
export const ROLE_PROMPTS: Record<Role, string> = {
  drums: "a steady drum loop, tight and punchy, no melody",
  bass: "a rolling bass line, deep and simple, no drums",
  lead: "a catchy lead melody, expressive, no drums",
  atmos: "a slow evolving atmosphere, pads and texture, no drums",
  vox: "short wordless vocal phrases, airy, no drums",
  fx: "risers, sweeps and impacts, sound design, no melody",
  other: "an instrumental loop",
};

/** A small stable hash (FNV-1a) so a cell's seed is the same every time the plan is made. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

const cellId = (taken: ReadonlySet<string>, row: string, col: number, stem = "w"): string => {
  let id = `${stem}-${row}-${col + 1}`, n = 2;
  while (taken.has(id)) id = `${stem}-${row}-${col + 1}-${n++}`;
  return id;
};

/** The columns the grid shows: its scenes and cells, at least the default eight. */
export const gridColumns = (grid: Grid): number => Math.min(16, Math.max(DEFAULT_COLS, grid.scenes.reduce((m, s) => Math.max(m, s.col + 1), 0), grid.cells.reduce((m, c) => Math.max(m, c.col + 1), 0)));

const songBpm = (song: Song): number | undefined => { try { return bpmAt(song.tempo, 0); } catch { return undefined; } };
const songKey = (song: Song): OracleRecipeOut["key"] => (song.key ? { tonic: song.key.tonic, mode: song.key.mode } : undefined);

/**
 * The warm-up: which empty cells to fill, row by row (the first `perRow` columns of each row, in grid order), up to `limit` cells in all. A row is
 * skipped when its engine is not free (Lyria: never automatic; own: nothing to generate), with the reason. An occupied place (any cell, including a
 * failed one: that is the user's to retry) is left alone. The recipe is the row's prompt (or its role's words) and engine, the song's tempo and key,
 * and a stable seed; `bars` is 8 unless given.
 */
export function planWarmUp(song: Song, channel: string, opts: { perRow?: number; limit?: number; bars?: OracleRecipeOut["bars"] } = {}): WarmUpPlan {
  const grid = song.oracle.find((o) => o.id === channel);
  if (!grid) return { cells: [], skipped: [] };
  const perRow = Math.max(0, Math.min(opts.perRow ?? DEFAULT_WARM_PER_ROW, gridColumns(grid))), limit = Math.max(0, opts.limit ?? DEFAULT_WARM_LIMIT), bars = opts.bars ?? DEFAULT_BARS;
  const occupied = new Set(grid.cells.map((c) => `${c.row}/${c.col}`)), taken = new Set(grid.cells.map((c) => c.id));
  const bpm = songBpm(song), key = songKey(song);
  const plan: WarmUpPlan = { cells: [], skipped: [] };
  for (const row of grid.rows) {
    if (!isFreeEngine(row.engine)) { plan.skipped.push({ row: row.id, reason: row.engine === "lyria" ? "Lyria costs money, so it is only asked for on your click." : "This row plays your own audio; there is nothing to generate." }); continue; }
    for (let col = 0; col < perRow && plan.cells.length < limit; col++) {
      if (occupied.has(`${row.id}/${col}`)) continue;
      const id = cellId(taken, row.id, col);
      taken.add(id);
      plan.cells.push({
        id, row: row.id, col,
        recipe: { engine: row.engine, task: "text2music", prompt: row.prompt.trim() || ROLE_PROMPTS[row.role], knobs: {}, seed: hash(`${channel}/${row.id}/${col}`) % 2_000_000_000, bars, ...(bpm !== undefined ? { bpm } : {}), ...(key ? { key } : {}) },
      });
    }
  }
  return plan;
}

/** The commands that put a plan in the grid as queued cells (one `add` each; the engine lane sets the job and the arrival with quiet commits). */
export const planCommands = (channel: string, plan: { cells: readonly PlannedCell[] }): Command[] =>
  plan.cells.map((c) => ({ op: "add", coll: `oracle/${channel}/cells`, item: { id: c.id, row: c.row, col: c.col, status: "queued", recipe: c.recipe } }));

export type RefillPlan = { cells: PlannedCell[]; /** Why nothing (more) was planned, in plain words, when it is empty. */ reason?: string };

/**
 * The refill: while cells play, make ACE `cover` variations of them in the background, so the next launch has something new. Priority: the
 * playing cell nearest the end of its loop first (its variation is wanted soonest), ties in grid order. Each variation goes in the nearest empty column
 * of the source's row and asks the row's engine (ACE only: a cover is an ACE task) with the source cell's prompt and length. At most `maxQueued` cells
 * wait or generate in the whole grid, counting those already queued; a source whose variation is already in flight is not asked twice. Nothing is
 * planned while the user has no cell playing or while a warm-up runs.
 */
export function planRefill(song: Song, channel: string, play: Pick<OraclePlayView, "playing" | "warming">, opts: { maxQueued?: number } = {}): RefillPlan {
  const grid = song.oracle.find((o) => o.id === channel);
  if (!grid) return { cells: [] };
  if (play.warming) return { cells: [], reason: "A warm-up is running." };
  const inFlight = grid.cells.filter((c) => c.status === "queued" || c.status === "generating");
  const room = Math.max(0, (opts.maxQueued ?? DEFAULT_REFILL_QUEUE) - inFlight.length);
  if (room === 0) return { cells: [], reason: "The queue is full." };
  const cover = new Set(inFlight.flatMap((c) => (c.recipe?.task === "cover" && c.recipe.source ? [c.recipe.source.id] : [])));
  const occupied = new Set(grid.cells.map((c) => `${c.row}/${c.col}`)), taken = new Set(grid.cells.map((c) => c.id));
  const order = new Map(grid.rows.map((r, i) => [r.id, i]));
  const cols = gridColumns(grid), bpm = songBpm(song), key = songKey(song);
  const sources = play.playing
    .flatMap((p) => { const cell = grid.cells.find((c) => c.id === p.cell); return cell ? [{ cell, progress: p.progress }] : []; })
    .sort((a, b) => b.progress - a.progress || (order.get(a.cell.row) ?? 0) - (order.get(b.cell.row) ?? 0));
  const out: PlannedCell[] = [];
  for (const { cell } of sources) {
    if (out.length >= room) break;
    const row = grid.rows.find((r) => r.id === cell.row);
    if (!row || cell.status !== "ready" || !cell.asset || cell.oneShot) continue;
    if (row.engine !== "ace-turbo") continue; // Same C2 server rule as FREE_ENGINES above.
    if (cover.has(cell.asset.id)) continue;
    // The nearest empty column of the row: right of the source first, then left.
    let col: number | undefined;
    for (let d = 1; d < cols && col === undefined; d++) for (const c of [cell.col + d, cell.col - d]) if (c >= 0 && c < cols && !occupied.has(`${row.id}/${c}`)) { col = c; break; }
    if (col === undefined) continue;
    occupied.add(`${row.id}/${col}`);
    const id = cellId(taken, row.id, col, "r");
    taken.add(id);
    const base = cell.recipe;
    out.push({
      id, row: row.id, col,
      recipe: { engine: row.engine, task: "cover", prompt: base?.prompt || row.prompt.trim() || ROLE_PROMPTS[row.role], knobs: { ...(base?.knobs ?? {}) }, seed: hash(`${channel}/${id}/${cell.asset.id}`) % 2_000_000_000, bars: base?.bars ?? DEFAULT_BARS, ...(bpm !== undefined ? { bpm } : {}), ...(key ? { key } : {}), source: cell.asset },
    });
  }
  return out.length > 0 ? { cells: out } : { cells: [], reason: sources.length === 0 ? "Nothing is playing." : "Nothing playing can be varied right now." };
}
