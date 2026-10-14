import { rng } from "@creation-studio/synth";
import { EMPTY_PLAY } from "@creation-studio/plugin-ui/instruments/oracle";
import { describe, expect, it, vi } from "vitest";
import { addOracleTrackCommands } from "./addtrack.ts";
import type { OracleApi, OracleRequestCell } from "./oracleApi.ts";
import { createOracleRefill } from "./oraclerefill.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

function fixture(chance = 1) {
  const store = createSynthStore(psyTemplate());
  store.getState().edit("Add", addOracleTrackCommands(store.getState().song));
  for (const row of ["drums", "bass", "lead"]) store.getState().commitQuiet("Ready", [{ op: "add", coll: "oracle/oracle1/cells", item: {
    id: row, row, col: 0, status: "ready", asset: { id: `a-${row}` }, lengthBeats: 32, recipe: { engine: "ace-turbo", bars: 8 },
  } }]);
  const cancel = vi.fn(), launch = vi.fn((_cell: string) => true);
  const submit = vi.fn<OracleApi["submit"]>(() => ({ done: Promise.resolve(), cancel }));
  const refill = createOracleRefill("oracle1", { store, api: { submit }, launch, random: rng(42) });
  const play = { ...EMPTY_PLAY, playing: ["drums", "bass", "lead"].map((row, i) => ({ row, cell: row, progress: 0.9 - i * 0.1 })) };
  const input = { open: true, running: true, play, chance, boundary: 1 };
  const ready = (cells: readonly OracleRequestCell[]) => {
    const commands = cells.map((c) => ({ op: "update" as const, coll: "oracle/oracle1/cells", id: c.id, patch: { status: "ready", asset: { id: `a-${c.id}` }, lengthBeats: 32 } }));
    expect(store.getState().commitQuiet("Arrive", commands)).toBe(true);
  };
  return { store, cancel, launch, submit, refill, input, ready };
}

// Submission waits at least one microtask, just as persistence does in the session.
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
describe("Oracle refill", () => {
  it("respects the planner queue, including ready variations waiting to swap", async () => {
    const f = fixture(0), undo = f.store.getState().undoStack;
    f.refill.start(); f.refill.tick(f.input); await flush();
    const cells = f.submit.mock.calls[0]![2];
    expect(cells).toHaveLength(2);
    expect(cells.map((c) => c.row)).toEqual(["drums", "bass"]);
    expect(cells.every((c) => c.recipe.task === "cover")).toBe(true);
    f.refill.tick(f.input); await flush(); expect(f.submit).toHaveBeenCalledTimes(1);
    f.ready(cells);
    for (let boundary = 2; boundary < 20; boundary++) f.refill.tick({ ...f.input, boundary });
    await flush(); expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.store.getState().undoStack).toBe(undo);
  });
  it("does no work after stop, transport stop, or window close", async () => {
    for (const event of ["explicit", "transport", "window"] as const) {
      const f = fixture(); f.refill.start();
      if (event === "explicit") f.refill.stop();
      else f.refill.tick({ ...f.input, running: event !== "transport", open: event !== "window" });
      f.refill.tick(f.input); await flush();
      expect(f.submit).not.toHaveBeenCalled(); expect(f.launch).not.toHaveBeenCalled();
    }
  });
  it("cancels active polling and suppresses submissions waiting for persistence", async () => {
    const f = fixture();
    const submit = vi.fn<OracleApi["submit"]>(() => ({ done: new Promise<void>(() => {}), cancel: f.cancel }));
    const refill = createOracleRefill("oracle1", { store: f.store, api: { submit }, launch: f.launch });
    refill.start(); refill.tick(f.input); await flush(); refill.stop();
    expect(f.cancel).toHaveBeenCalledTimes(1);
    const delayed = fixture();
    let finish!: () => void;
    const other = createOracleRefill("oracle1", { store: delayed.store, api: { submit: delayed.submit }, launch: delayed.launch, beforeSubmit: () => new Promise<void>((resolve) => { finish = resolve; }) });
    other.start(); other.tick(delayed.input); other.stop(); finish(); await flush();
    expect(delayed.submit).not.toHaveBeenCalled();
  });
  it.each([0, 1])("chance %s decides ready swaps, once per interval, using a seeded random", async (chance) => {
    const f = fixture(chance); f.refill.start(); f.refill.tick(f.input); await flush();
    const cells = f.submit.mock.calls[0]![2]; f.ready(cells);
    f.refill.tick({ ...f.input, boundary: 2 });
    f.refill.tick({ ...f.input, boundary: 2 });
    expect(f.launch.mock.calls.map(([id]) => id)).toEqual(chance ? cells.map((c) => c.id) : []);
  });
  it("uses the seeded probability once per candidate per interval", async () => {
    const f = fixture(0.5); f.refill.start(); f.refill.tick(f.input); await flush();
    const cells = f.submit.mock.calls[0]![2]; f.ready(cells);
    const random = rng(42), expected = cells.filter(() => random() < 0.5).map((c) => c.id);
    f.refill.tick({ ...f.input, boundary: 2 }); f.refill.tick({ ...f.input, boundary: 2 });
    expect(f.launch.mock.calls.map(([id]) => id)).toEqual(expected);
  });
  it("retries an unconfirmed launch on the next interval and follows the audible replacement", async () => {
    const f = fixture(); f.refill.start(); f.refill.tick(f.input); await flush();
    const cells = f.submit.mock.calls[0]![2]; f.ready(cells);
    f.refill.tick({ ...f.input, boundary: 2 });
    f.refill.tick({ ...f.input, boundary: 3 });
    expect(f.launch).toHaveBeenCalledTimes(4);
    const play = { ...f.input.play, playing: cells.map((c) => ({ row: c.row, cell: c.id, progress: 0 })) };
    f.refill.tick({ ...f.input, play, boundary: 4 }); await flush();
    expect(f.launch).toHaveBeenCalledTimes(4);
    expect(f.submit).toHaveBeenCalledTimes(2);
    expect(f.submit.mock.calls[1]![2].every((c) => cells.some((source) => c.recipe.source?.id === `a-${source.id}`))).toBe(true);
  });
});
