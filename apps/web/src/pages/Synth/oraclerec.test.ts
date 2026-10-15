import { applyCommands, type Song } from "@creation-studio/synth";
import type { OraclePlaying, OracleState } from "@creation-studio/synth/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addOracleTrackCommands } from "./addtrack.ts";
import { discardOracleTakes, foldOracleTake, recordOracleState, startOracleTake, stopOracleTake, type OracleTakeContext } from "./oraclerec.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const asset = (id: string) => ({ id, provider: "ace-step" });

function oracleSong({ tempo = [{ beat: 0, bpm: 60 }], loop = { enabled: false, start: 0, end: 4 } }: { tempo?: Song["tempo"]; loop?: Song["loop"] } = {}): Song {
  const base = psyTemplate(() => "2026-10-14T00:00:00.000Z");
  const added = applyCommands(base, addOracleTrackCommands(base)).song;
  return applyCommands(added, [
    { op: "set", field: "tempo", value: tempo },
    { op: "set", field: "loop", value: loop },
    ...["c1", "c2", "c3"].map((id, index) => ({
      op: "add" as const,
      coll: "oracle/oracle1/cells",
      item: { id, row: index === 1 ? "bass" : "drums", col: index, status: "ready" as const, asset: asset(`asset-${id}`), srcOut: 8, lengthBeats: 8, recipe: { engine: "ace-turbo" as const, task: "text2music" as const, prompt: "", bars: 2 }, gate: { bpm: 60, key: null, verdict: "ok" as const, conformedAt: { bpm: 60 } } },
    })),
  ]).song;
}

const playing = (row: string, cell: string, fromFrame: number, startFrame = fromFrame, semitones = 0): OraclePlaying => ({
  row, cell, asset: `asset-${cell}`, view: "full", startFrame, fromFrame, endFrame: null, srcIn: 0, srcOut: 8, rate: 1, semitones,
});

const state = (kind: OracleState["kind"], frame: number, rows: OraclePlaying[] = []): OracleState => ({
  type: "oracle-state", oracle: "oracle1", key: "oracle1/inst", kind, requestedFrame: frame, frame, playing: rows,
});

const context = (song: Song, endFrame?: number): OracleTakeContext => ({
  channel: "oracle1", sampleRate: 10, tempo: song.tempo, loop: song.loop, cells: song.oracle[0]!.cells,
  ...(endFrame === undefined ? {} : { endFrame }),
});

describe("foldOracleTake", () => {
  it("records two rows and a cell switch from the exact applied snapshots", () => {
    const song = oracleSong();
    const launches = foldOracleTake([
      state("launch", 0, [playing("drums", "c1", 0), playing("bass", "c2", 0)]),
      state("launch", 20, [playing("drums", "c3", 20), playing("bass", "c2", 0)]),
      state("stop", 40),
    ], context(song));
    expect(launches).toEqual([
      { cell: "c1", start: 0, length: 2, offset: 0, semitones: 0 },
      { cell: "c2", start: 0, length: 4, offset: 0, semitones: 0 },
      { cell: "c3", start: 2, length: 2, offset: 0, semitones: 0 },
    ]);
  });

  it("a seek's reset ends the take where it was last heard (heardFrame), not at the new position", () => {
    const song = oracleSong();
    const launches = foldOracleTake([
      state("launch", 0, [playing("drums", "c1", 0)]),
      { ...state("reset", 0), heardFrame: 30 }, // sought back to the start after 3 s of drums
    ], context(song));
    expect(launches).toEqual([{ cell: "c1", start: 0, length: 3, offset: 0, semitones: 0 }]);
  });

  it("splits a launch crossing the playlist loop and advances its pattern offset", () => {
    const song = oracleSong({ loop: { enabled: true, start: 0, end: 4 } });
    const launches = foldOracleTake([
      state("launch", 20, [playing("drums", "c1", 20)]),
      state("stop", 60),
    ], context(song));
    expect(launches).toEqual([
      { cell: "c1", start: 2, length: 2, offset: 0, semitones: 0 },
      { cell: "c1", start: 0, length: 2, offset: 2, semitones: 0 },
    ]);
  });

  it("closes every open row on a reset without recording after the rebuild", () => {
    const song = oracleSong();
    const launches = foldOracleTake([
      state("launch", 0, [playing("drums", "c1", 0), playing("bass", "c2", 0)]),
      state("reset", 30),
      state("launch", 40, [playing("drums", "c3", 40)]),
    ], context(song));
    expect(launches).toEqual([
      { cell: "c1", start: 0, length: 3, offset: 0, semitones: 0 },
      { cell: "c2", start: 0, length: 3, offset: 0, semitones: 0 },
    ]);
  });

  it("converts the full take through a tempo change", () => {
    const song = oracleSong({ tempo: [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }] });
    const launches = foldOracleTake([
      state("launch", 0, [playing("drums", "c1", 0)]),
      state("stop", 50),
    ], context(song));
    expect(launches).toEqual([{ cell: "c1", start: 0, length: 7, offset: 0, semitones: 0 }]);
  });

  it("keeps a late keys launch phase and semitone offset", () => {
    const song = oracleSong();
    const launches = foldOracleTake([
      state("key", 10, [playing("drums", "c1", 10, 0, 7)]),
      state("stop", 30),
    ], context(song));
    expect(launches).toEqual([{ cell: "c1", start: 1, length: 2, offset: 1, semitones: 7 }]);
  });
});

describe("Oracle take lifecycle", () => {
  beforeEach(() => {
    stopOracleTake("oracle1");
  });

  it("does not write an empty take", () => {
    const store = createSynthStore(oracleSong());
    expect(startOracleTake("oracle1", { store, sampleRate: 10, endFrame: () => 20 })).toBe(true);
    expect(stopOracleTake("oracle1")).toBe(false);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it("subscribes while armed and commits all launches in one undo envelope", () => {
    const store = createSynthStore(oracleSong());
    let listener: ((next: OracleState) => void) | undefined;
    const transport = {
      onOracleState: vi.fn((next: (event: OracleState) => void) => { listener = next; return () => { listener = undefined; }; }),
      audibleFrame: () => 40,
    };
    expect(startOracleTake("oracle1", { store, sampleRate: 10, transport, idPrefix: () => "take-a" })).toBe(true);
    expect(transport.onOracleState).toHaveBeenCalledOnce();
    listener?.(state("launch", 0, [playing("drums", "c1", 0)]));
    listener?.(state("stop", 40));
    expect(stopOracleTake("oracle1")).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0]).toMatchObject({ label: "Record Oracle take" });
    expect(store.getState().song.lanes.some((lane) => lane.name === "Oracle · Drums")).toBe(true);
    expect(stopOracleTake("oracle1")).toBe(false);
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it("accepts a session's shared state listener too", () => {
    const store = createSynthStore(oracleSong());
    startOracleTake("oracle1", { store, sampleRate: 10, endFrame: () => 20, idPrefix: () => "take-b" });
    recordOracleState(state("launch", 0, [playing("drums", "c1", 0)]));
    expect(stopOracleTake("oracle1")).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1);
  });
  it("a discarded take (a song switch) writes nothing, and the next arm starts a fresh take", () => {
    const store = createSynthStore(oracleSong());
    startOracleTake("oracle1", { store, sampleRate: 10, endFrame: () => 20 });
    recordOracleState(state("launch", 0, [playing("drums", "c1", 0)]));
    discardOracleTakes();
    expect(stopOracleTake("oracle1")).toBe(false);
    startOracleTake("oracle1", { store, sampleRate: 10, endFrame: () => 20 });
    expect(stopOracleTake("oracle1")).toBe(false); // the old launch did not travel into the new take
    expect(store.getState().undoStack).toHaveLength(0);
  });
});
