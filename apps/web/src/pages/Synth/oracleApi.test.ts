import { bpmAt, type OracleRecipe } from "@creation-studio/synth";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addOracleTrackCommands } from "./addtrack.ts";
import { createOracleApi } from "./oracleApi.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const recipe: OracleRecipe = { engine: "ace-turbo", task: "text2music", prompt: "drums", knobs: {}, bars: 8 };
const request = { id: "c1", row: "drums", col: 0, oneShot: false, recipe };
function fixture() {
  const store = createSynthStore(psyTemplate());
  store.getState().edit("Add Oracle", addOracleTrackCommands(store.getState().song));
  store.getState().commitQuiet("Queue", [{ op: "add", coll: "oracle/oracle1/cells", item: { ...request, status: "queued" } }]);
  const song = store.getState().song;
  const result = { ...request, status: "ready", asset: { id: "a1", provider: "ace-step" }, srcIn: 0, srcOut: 8, lengthBeats: 32, gate: { bpm: bpmAt(song.tempo, 0), key: null, verdict: "ok", conformedAt: { bpm: bpmAt(song.tempo, 0), ...(song.key ? { key: `${song.key.tonic} ${song.key.mode}` } : {}) } } };
  const job = { id: "oracle-job-1", song: song.id, oracle: "oracle1", cell: "c1" };
  const reply = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value });
  return { store, song, result, job, reply };
}
afterEach(() => vi.useRealTimers());

describe("Oracle pipeline API", () => {
  it("submits, polls at 250 ms, then quietly commits progress and the ready cell without undo steps", async () => {
    vi.useFakeTimers();
    const { store, song, result, job, reply } = fixture();
    const undo = store.getState().undoStack, quiet = vi.spyOn(store.getState(), "commitQuiet");
    const fetch = vi.fn().mockResolvedValueOnce(reply({ jobs: [{ id: job.id, cell: job.cell }] }, 202))
      .mockResolvedValueOnce(reply({ ...job, status: "running" }))
      .mockResolvedValueOnce(reply({ ...job, status: "done", result }));
    const batch = createOracleApi({ store, fetch }).submit(song.id, "oracle1", [request]);
    await vi.advanceTimersByTimeAsync(249);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(store.getState().song.oracle[0]!.cells[0]!.status).toBe("generating");
    await vi.advanceTimersByTimeAsync(250);
    await batch.done;
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([`/api/oracle/${song.id}/cells`, `/api/oracle/jobs/${job.id}`, `/api/oracle/jobs/${job.id}`]);
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({ oracle: "oracle1", priority: "interactive", cells: [request] });
    expect(quiet).toHaveBeenCalledTimes(2);
    expect(store.getState().song.oracle[0]!.cells[0]).toMatchObject({ status: "ready", asset: result.asset });
    expect(store.getState().undoStack).toBe(undo);
  });
  it("marks a failed job with the server's reason quietly", async () => {
    vi.useFakeTimers();
    const { store, song, job, reply } = fixture(), undo = store.getState().undoStack;
    const fetch = vi.fn().mockResolvedValueOnce(reply({ jobs: [{ id: job.id, cell: "c1" }] }, 202))
      .mockResolvedValueOnce(reply({ ...job, status: "failed", reason: "Tempo admission rejected." }));
    const batch = createOracleApi({ store, fetch }).submit(song.id, "oracle1", [request]);
    await vi.advanceTimersByTimeAsync(250); await batch.done;
    expect(store.getState().song.oracle[0]!.cells[0]).toMatchObject({ status: "failed", error: "Tempo admission rejected." });
    expect(store.getState().undoStack).toBe(undo);
  });
  it("cancel removes timers and prevents another poll", async () => {
    vi.useFakeTimers();
    const { store, song, job, reply } = fixture();
    const fetch = vi.fn().mockResolvedValueOnce(reply({ jobs: [{ id: job.id, cell: "c1" }] }, 202))
      .mockResolvedValue(reply({ ...job, status: "running" }));
    const quiet = vi.spyOn(store.getState(), "commitQuiet");
    const batch = createOracleApi({ store, fetch }).submit(song.id, "oracle1", [request]);
    await vi.advanceTimersByTimeAsync(250);
    batch.cancel(); await batch.done;
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2); expect(quiet).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("ignores a ready response already in flight when cancelled", async () => {
    vi.useFakeTimers();
    const { store, song, result, job, reply } = fixture();
    let finish!: (value: ReturnType<typeof reply>) => void;
    const fetch = vi.fn().mockResolvedValueOnce(reply({ jobs: [{ id: job.id, cell: "c1" }] }, 202))
      .mockImplementationOnce(() => new Promise<ReturnType<typeof reply>>((resolve) => { finish = resolve; }));
    const batch = createOracleApi({ store, fetch }).submit(song.id, "oracle1", [request]);
    await vi.advanceTimersByTimeAsync(250); batch.cancel(); finish(reply({ ...job, status: "done", result })); await batch.done;
    expect(store.getState().song.oracle[0]!.cells[0]!.status).toBe("queued");
  });
  it("does not commit into another song or accept a job for another cell", async () => {
    vi.useFakeTimers();
    const { store, song, job, reply } = fixture();
    const fetch = vi.fn().mockResolvedValueOnce(reply({ jobs: [{ id: job.id, cell: "c1" }] }, 202))
      .mockResolvedValueOnce(reply({ ...job, cell: "wrong", status: "done" }));
    const batch = createOracleApi({ store, fetch }).submit(song.id, "oracle1", [request]);
    const rejected = expect(batch.done).rejects.toThrow("different song or cell");
    await vi.advanceTimersByTimeAsync(250); await rejected;
    expect(store.getState().song.oracle[0]!.cells[0]!.status).toBe("failed");
    const secondFetch = vi.fn().mockResolvedValue(reply({ jobs: [{ id: job.id, cell: "c1" }] }, 202));
    const second = createOracleApi({ store, fetch: secondFetch }).submit(song.id, "oracle1", [request]);
    const other = psyTemplate(); other.id = "other-song";
    store.getState().loadSong(other, { sync: "memory" });
    await second.done;
    expect(store.getState().song.oracle).toEqual([]);
  });
  it("refuses a bake made stale by a tempo edit while generating", async () => {
    vi.useFakeTimers();
    const { store, song, result, job, reply } = fixture();
    const fetch = vi.fn().mockResolvedValueOnce(reply({ jobs: [{ id: job.id, cell: "c1" }] }, 202))
      .mockResolvedValueOnce(reply({ ...job, status: "done", result }));
    const batch = createOracleApi({ store, fetch }).submit(song.id, "oracle1", [request]);
    store.getState().edit("Tempo", [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 123 }] }]);
    await vi.advanceTimersByTimeAsync(250); await batch.done;
    expect(store.getState().song.oracle[0]!.cells[0]).toMatchObject({ status: "failed", error: expect.stringContaining("tempo or key changed") });
  });
});
