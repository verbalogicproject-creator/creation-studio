// A deliberate re-roll always asks local ACE. The existing POST pipeline owns generation and measured admission.
import { bpmAt, type Command, type Song } from "@creation-studio/synth";
import { oracleApi, type OracleApi, type OracleRequestCell, type OracleSubmission } from "./oracleApi.ts";
import { DEFAULT_BARS, ROLE_PROMPTS } from "./oracleplan.ts";
import { synthStore, type SynthStore } from "./store.ts";

export function planOracleReroll(song: Song, channel: string, id: string, seed = Math.floor(Math.random() * 2_000_000_000)): { cell: OracleRequestCell; commands: Command[] } | undefined {
  const grid = song.oracle.find((o) => o.id === channel), cell = grid?.cells.find((c) => c.id === id), row = grid?.rows.find((r) => r.id === cell?.row);
  if (!grid || !cell || !row || cell.status === "queued" || cell.status === "generating") return undefined;
  const base = cell.recipe, source = base?.task === "cover" ? base.source : undefined;
  const request: OracleRequestCell = { id: cell.id, row: cell.row, col: cell.col, oneShot: cell.oneShot, recipe: {
    engine: "ace-turbo", task: source ? "cover" : "text2music", prompt: base?.prompt || row.prompt.trim() || ROLE_PROMPTS[row.role],
    knobs: { ...(base?.knobs ?? {}) }, seed: base?.seed === undefined ? seed : (base.seed + 1) % 2_000_000_000,
    bars: base?.bars ?? DEFAULT_BARS, bpm: bpmAt(song.tempo, 0), ...(song.key ? { key: { tonic: song.key.tonic, mode: song.key.mode } } : {}), ...(source ? { source } : {}),
  } };
  // Replace the complete cell atomically: removes old audio, stems, gate, job and failure fields, and gives undo an exact snapshot over JSON.
  const coll = `oracle/${channel}/cells`;
  return { cell: request, commands: [{ op: "remove", coll, id }, { op: "add", coll, index: grid.cells.indexOf(cell), item: { ...request, status: "queued", view: "full" } }] };
}

export function createOracleReroll(opts: { store?: SynthStore; api?: OracleApi; beforeSubmit(song: string): Promise<void> }) {
  const store = opts.store ?? synthStore, api = opts.api ?? oracleApi;
  const flights = new Map<string, { batch?: OracleSubmission }>();
  return async (channel: string, id: string): Promise<boolean> => {
    const key = `${channel}/${id}`;
    if (flights.has(key)) return false;
    const song = store.getState().song, plan = planOracleReroll(song, channel, id);
    if (!plan || !store.getState().edit("Oracle re-roll", plan.commands)) return false;
    const flight: { batch?: OracleSubmission } = {};
    flights.set(key, flight);
    const current = () => {
      const s = store.getState().song, cell = s.oracle.find((o) => o.id === channel)?.cells.find((c) => c.id === id);
      return s.id === song.id && cell?.status === "queued" && JSON.stringify(cell.recipe) === JSON.stringify(plan.cell.recipe);
    };
    // Undo during the job does not stop it: the poll follows the local job to its end (Grok, Wave 3 review), so a redo gets
    // its result. A result that lands while the cell is undone waits here and is written if the redo brings the cell back.
    let parked: unknown;
    const offLater = () => { const stop = store.subscribe(() => { if (parked === undefined || store.getState().song.id !== song.id) { stop(); off(); } }); };
    const off = store.subscribe(() => {
      if (store.getState().song.id !== song.id) { flight.batch?.cancel(); return; }
      if (parked !== undefined && current()) { const cell = parked; parked = undefined; store.getState().commitQuiet("Oracle cell arrived", [{ op: "update", coll: `oracle/${channel}/cells`, id, patch: cell as Record<string, unknown> }]); }
    });
    try {
      await opts.beforeSubmit(song.id);
      if (!current()) return false;
      flight.batch = api.submit(song.id, channel, [plan.cell], "interactive", { follow: true, onUnwritten: (_r, cell) => { parked = cell; } });
      await flight.batch.done;
      if (parked !== undefined) { offLater(); return false; }
      const ready = store.getState().song.oracle.find((o) => o.id === channel)?.cells.find((c) => c.id === id);
      return store.getState().song.id === song.id && ready?.status === "ready" && JSON.stringify(ready.recipe) === JSON.stringify(plan.cell.recipe);
    } catch (e) {
      if (current()) store.getState().commitQuiet("Oracle re-roll failed", [{ op: "update", coll: `oracle/${channel}/cells`, id, patch: { status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 500) } }]);
      throw e;
    } finally { if (parked === undefined) off(); flights.delete(key); }
  };
}
