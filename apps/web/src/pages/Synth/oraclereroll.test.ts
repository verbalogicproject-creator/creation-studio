import { bpmAt, OracleCell } from "@creation-studio/synth";
import { describe, expect, it, vi } from "vitest";
import { addOracleTrackCommands } from "./addtrack.ts";
import { gridView } from "./oracle.ts";
import type { OracleApi } from "./oracleApi.ts";
import { createOracleReroll, planOracleReroll } from "./oraclereroll.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

function fixture() {
  const store = createSynthStore(psyTemplate());
  store.getState().edit("Add Oracle", addOracleTrackCommands(store.getState().song));
  store.getState().commitQuiet("Cell", [{ op: "add", coll: "oracle/oracle1/cells", item: {
    id: "c1", row: "bass", col: 2, status: "ready", asset: { id: "old", provider: "ace-step" }, raw: { id: "old-raw", provider: "ace-step" },
    lengthBeats: 16, srcOut: 8, gate: { bpm: 143.2, key: "A minor", verdict: "stretched", sourceBpm: 143.2, conformedAt: { bpm: 145 } },
    recipe: { engine: "lyria", task: "text2music", prompt: "a melody", bars: 4, seed: 40, knobs: { energy: .6 } },
  } }]);
  return store;
}
const cellOf = (store: ReturnType<typeof fixture>) => store.getState().song.oracle[0]!.cells[0]!;

describe("Oracle measured face facts", () => {
  it("shows gate measurements, never the recipe or conformed target; absent measurements stay absent", () => {
    const store = fixture(), grid = store.getState().song.oracle[0]!;
    expect(gridView(grid).cells[0]).toMatchObject({ bpm: 143.2, key: "A minor" });
    grid.cells[0]!.gate = { bpm: null, key: null, verdict: "skipped", semitones: 0 };
    const view = gridView(grid).cells[0]!;
    expect(view).not.toHaveProperty("bpm"); expect(view).not.toHaveProperty("key");
  });
});

describe("local Oracle re-roll", () => {
  it("forces ACE, changes seed, keeps prompt/knobs/bars and identity, and updates tempo/key from the song", () => {
    const store = fixture(), song = store.getState().song, plan = planOracleReroll(song, "oracle1", "c1")!;
    expect(plan.cell).toMatchObject({ id: "c1", row: "bass", col: 2, recipe: { engine: "ace-turbo", task: "text2music", prompt: "a melody", bars: 4, seed: 41, knobs: { energy: .6 }, bpm: bpmAt(song.tempo, 0) } });
    expect(plan.cell.recipe.source).toBeUndefined();
    expect(plan.cell.recipe.key).toEqual(song.key);
    expect(store.getState().song).toBe(song);
  });
  it("replaces all stale fields in one edit and undo restores the complete old cell over JSON", () => {
    const store = fixture(), before = JSON.parse(JSON.stringify(cellOf(store))), steps = store.getState().undoStack.length;
    store.getState().commitQuiet("Neighbour", [{ op: "add", coll: "oracle/oracle1/cells", item: { id: "c2", row: "bass", col: 3, status: "failed", error: "No audio" } }]);
    const cellsBefore = JSON.parse(JSON.stringify(store.getState().song.oracle[0]!.cells));
    const plan = planOracleReroll(store.getState().song, "oracle1", "c1")!;
    expect(store.getState().edit("Oracle re-roll", JSON.parse(JSON.stringify(plan.commands)))).toBe(true);
    expect(store.getState().undoStack).toHaveLength(steps + 1);
    expect(cellOf(store)).toMatchObject({ id: "c1", status: "queued", view: "full" });
    expect(store.getState().song.oracle[0]!.cells.map((c) => c.id)).toEqual(["c1", "c2"]);
    for (const field of ["asset", "raw", "stems", "gate", "error", "job"]) expect(cellOf(store)).not.toHaveProperty(field);
    store.getState().undo(); expect(cellOf(store)).toEqual(before);
    expect(store.getState().song.oracle[0]!.cells).toEqual(cellsBefore);
  });
  it("refuses missing and busy cells; even own/MiniMax/unsupported recipes re-roll with ACE", () => {
    const store = fixture(), song = store.getState().song;
    expect(planOracleReroll(song, "missing", "c1")).toBeUndefined();
    expect(planOracleReroll(song, "oracle1", "missing")).toBeUndefined();
    for (const engine of ["own", "minimax", "ace-base", "lyria"] as const) {
      const cell = cellOf(store); cell.recipe!.engine = engine; cell.recipe!.task = "quote"; cell.recipe!.source = { id: "source", provider: "own", sensitive: false, retention: "keep" };
      expect(planOracleReroll(song, "oracle1", "c1")!.cell.recipe).toMatchObject({ engine: "ace-turbo", task: "text2music" });
      expect(planOracleReroll(song, "oracle1", "c1")!.cell.recipe.source).toBeUndefined();
    }
    for (const status of ["queued", "generating"] as const) { cellOf(store).status = status; expect(planOracleReroll(song, "oracle1", "c1")).toBeUndefined(); }
  });
  it("keeps the source only for a cover recipe", () => {
    const store = fixture(), cell = cellOf(store);
    cell.recipe!.task = "cover"; cell.recipe!.source = { id: "cover-source", provider: "own", sensitive: false, retention: "keep" };
    expect(planOracleReroll(store.getState().song, "oracle1", "c1")!.cell.recipe).toMatchObject({ engine: "ace-turbo", task: "cover", source: cell.recipe!.source });
  });
  it("waits for the save barrier, submits one interactive cell, and quietly accepts the result", async () => {
    const store = fixture(); let saved!: () => void;
    const barrier = new Promise<void>((resolve) => { saved = resolve; });
    const submit = vi.fn<OracleApi["submit"]>((song, channel, cells) => {
      const c = cells[0]!;
      store.getState().commitQuiet("arrived", [{ op: "update", coll: `oracle/${channel}/cells`, id: c.id, patch: OracleCell.parse({ ...c, status: "ready", asset: { id: "new", provider: "ace-step" }, lengthBeats: 16 }) }]);
      return { done: Promise.resolve(), cancel: vi.fn() };
    });
    const reroll = createOracleReroll({ store, api: { submit }, beforeSubmit: () => barrier }), steps = store.getState().undoStack.length;
    const result = reroll("oracle1", "c1");
    expect(submit).not.toHaveBeenCalled(); expect(cellOf(store).status).toBe("queued");
    expect(await reroll("oracle1", "c1")).toBe(false);
    saved(); expect(await result).toBe(true);
    expect(submit).toHaveBeenCalledTimes(1); expect(submit.mock.calls[0]![3]).toBe("interactive");
    expect(submit.mock.calls[0]![2]).toHaveLength(1); expect(cellOf(store).asset!.id).toBe("new");
    expect(store.getState().undoStack).toHaveLength(steps + 1);
    store.getState().undo(); expect(cellOf(store).asset!.id).toBe("old");
  });
  it("does not submit if undo or a song switch occurs while waiting for save", async () => {
    for (const switchSong of [false, true]) {
      const store = fixture(), submit = vi.fn<OracleApi["submit"]>(); let saved!: () => void;
      const reroll = createOracleReroll({ store, api: { submit }, beforeSubmit: () => new Promise<void>((resolve) => { saved = resolve; }) });
      const result = reroll("oracle1", "c1");
      if (switchSong) { const song = psyTemplate(); song.id = "other-song"; store.getState().loadSong(song, { sync: "memory" }); } else store.getState().undo();
      saved(); expect(await result).toBe(false); expect(submit).not.toHaveBeenCalled();
    }
  });
  it("reports save/submission failure on the queued cell, without another undo step", async () => {
    const store = fixture(), submit = vi.fn<OracleApi["submit"]>(), beforeSubmit = vi.fn().mockRejectedValue(new Error("Save failed"));
    const reroll = createOracleReroll({ store, api: { submit }, beforeSubmit }), steps = store.getState().undoStack.length;
    await expect(reroll("oracle1", "c1")).rejects.toThrow("Save failed");
    expect(submit).not.toHaveBeenCalled(); expect(cellOf(store)).toMatchObject({ status: "failed", error: "Save failed" });
    expect(store.getState().undoStack).toHaveLength(steps + 1);
    store.getState().undo(); expect(cellOf(store).asset!.id).toBe("old");
  });
  it("an undo during the job keeps the restored cell; a redo gets the result that arrived meanwhile (Grok, Wave 3 review)", async () => {
    const store = fixture(), cancel = vi.fn(); let done!: () => void;
    let unwritten: ((request: never, cell: never) => void) | undefined, sent: { id: string } | undefined;
    const submit = vi.fn<OracleApi["submit"]>((_song, _channel, cells, _priority, options) => {
      sent = cells[0]; unwritten = options?.onUnwritten as never;
      expect(options?.follow).toBe(true);
      return { done: new Promise<void>((resolve) => { done = resolve; }), cancel };
    });
    const reroll = createOracleReroll({ store, api: { submit }, beforeSubmit: async () => {} });
    const result = reroll("oracle1", "c1"); await Promise.resolve(); await Promise.resolve();
    store.getState().undo();
    expect(cancel).not.toHaveBeenCalled(); expect(cellOf(store).asset!.id).toBe("old");
    // The local job finishes while the cell is undone: the poller hands the result back instead of writing it.
    unwritten!(sent as never, OracleCell.parse({ ...sent, status: "ready", asset: { id: "new", provider: "ace-step" }, lengthBeats: 16 }) as never);
    done(); expect(await result).toBe(false);
    expect(cellOf(store).asset!.id).toBe("old");
    store.getState().redo();
    expect(cellOf(store)).toMatchObject({ status: "ready", asset: { id: "new" } });
  });
});
