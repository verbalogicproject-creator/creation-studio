import { applyCommands, validateSong, instrumentRoot } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { ORACLE_COLUMNS, ORACLE_TRACK_DB, addOracleTrackCommands } from "./addtrack.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

describe("adding an Oracle track", () => {
  const song = psyTemplate(() => "2026-10-14T00:00:00.000Z");
  it("makes the channel and its grid in one valid envelope", () => {
    const made = applyCommands(song, addOracleTrackCommands(song)).song;
    const ch = made.channels.at(-1)!;
    expect(ch.id).toBe("oracle1");
    expect(ch.name).toBe("Oracle");
    expect(ch.volDb).toBe(ORACLE_TRACK_DB);
    expect(ORACLE_TRACK_DB).toBeLessThan(0);
    expect(instrumentRoot(ch.instrument!)?.module).toEqual({ id: "oracle", version: "0.1.0" });
    const grid = made.oracle.find((o) => o.id === ch.id)!;
    expect(grid.rows.map((r) => r.id)).toEqual(["drums", "bass", "lead", "atmos", "vox", "fx"]);
    expect(grid.scenes).toHaveLength(ORACLE_COLUMNS);
    expect(grid.quantize).toBe("bar");
    expect(grid.cells).toEqual([]);
    expect(validateSong(made).problems.filter((p) => p.severity === "error")).toEqual([]);
  });
  it("is one undo step, and a second Oracle gets its own id and name", () => {
    const store = createSynthStore(song);
    expect(store.getState().edit("Add Oracle track", addOracleTrackCommands(store.getState().song))).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().edit("Add Oracle track", addOracleTrackCommands(store.getState().song))).toBe(true);
    expect(store.getState().song.channels.slice(-2).map((c) => [c.id, c.name])).toEqual([["oracle1", "Oracle"], ["oracle2", "Oracle 2"]]);
    store.getState().undo();
    expect(store.getState().song.oracle.map((o) => o.id)).toEqual(["oracle1"]);
    store.getState().undo();
    expect(store.getState().song.oracle).toEqual([]);
    expect(store.getState().song.channels.some((c) => c.id.startsWith("oracle"))).toBe(false);
  });
});
