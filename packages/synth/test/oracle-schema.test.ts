// Oracle C2 foundation (2026-10-14): the grid lives in `song.oracle`, edited through the collection commands (cells arrive as their own
// items), validated (rows, places, ready ⇔ audio, an Oracle head), packed with projects, removed with its track, recorded by
// `commit_oracle_take` as audio blocks on per-row tracks, and compiled as a silent unit until the engine lane.
import { describe, expect, it } from "vitest";
import { Song, applyCommands, validateSong } from "../src/index.ts";
import { compileSong } from "../src/engine/compile.ts";
import { mediaOf } from "../src/project.ts";
import { installedModules } from "../src/node/index.ts";

const asset = (id: string) => ({ id, provider: "ace-step" });
const song = () => Song.parse({
  schemaVersion: 2, id: "o", title: "Oracle", created: "x", updated: "x",
  channels: [{ id: "orc", name: "Oracle", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "oracle", version: "0.1.0" } }] } }],
});
const grid = { id: "orc", rows: [{ id: "drums", name: "Drums", role: "drums" }, { id: "bass", name: "Bass", role: "bass" }] };
const cell = (id: string, row: string, col: number, extra: Record<string, unknown> = {}) =>
  ({ id, row, col, status: "ready", asset: asset(`a-${id}`), lengthBeats: 32, srcOut: 13.24, ...extra });
const withGrid = (...cells: Record<string, unknown>[]) => applyCommands(song(), [{ op: "add", coll: "oracle", item: grid }, ...cells.map((c) => ({ op: "add" as const, coll: "oracle/orc/cells", item: c }))]).song;

describe("the Oracle grid in the song", () => {
  it("adds a grid and cells through the collection commands; each cell is its own undo step", () => {
    const s = withGrid();
    const r = applyCommands(s, [{ op: "add", coll: "oracle/orc/cells", item: cell("c1", "drums", 0) }]);
    expect(r.song.oracle[0]!.cells[0]).toMatchObject({ id: "c1", view: "full", oneShot: false, srcIn: 0 });
    expect(applyCommands(r.song, r.inverse).song).toEqual(s);
    const u = applyCommands(r.song, [{ op: "update", coll: "oracle/orc/cells", id: "c1", patch: { view: "full", status: "ready" } }]);
    expect(u.song.oracle[0]!.quantize).toBe("bar");
  });
  it("refuses blocks on a grid and cells on a lane", () => {
    expect(() => applyCommands(withGrid(), [{ op: "add", coll: "oracle/orc/blocks", item: { id: "b", pattern: "p", start: 0, length: 4 } }])).toThrow(/have no blocks/);
    const s = applyCommands(withGrid(), [{ op: "add", coll: "lanes", item: { id: "L1" } }]).song;
    expect(() => applyCommands(s, [{ op: "add", coll: "lanes/L1/cells", item: cell("c1", "drums", 0) }])).toThrow(/have no cells/);
  });
  it("validates rows, places, ready ⇔ audio, stems for a stem view, the keys cell and the Oracle head", () => {
    expect(() => withGrid(cell("c1", "lead", 0))).toThrow(/row lead/);
    expect(() => withGrid(cell("c1", "drums", 0), cell("c2", "drums", 0))).toThrow(/share row drums, column 1/);
    expect(() => withGrid({ id: "c1", row: "drums", col: 0, status: "ready" })).toThrow(/ready but has no audio/);
    expect(() => withGrid({ id: "c1", row: "drums", col: 0, status: "queued", asset: asset("x") })).toThrow(/says it is queued/);
    expect(() => withGrid(cell("c1", "drums", 0, { view: "drums" }))).toThrow(/no stems/);
    expect(() => applyCommands(withGrid(), [{ op: "update", coll: "oracle", id: "orc", patch: { keys: { cell: "ghost" } } }])).toThrow(/cell ghost/);
    const plain = Song.parse({ ...song(), channels: [{ id: "orc", name: "Lead", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "litesynth", version: "0.1.0" } }] } }] });
    expect(() => applyCommands(plain, [{ op: "add", coll: "oracle", item: grid }])).toThrow(/isn't Oracle/);
    expect(validateSong(withGrid(cell("c1", "drums", 0), { id: "c2", row: "bass", col: 0, status: "generating", job: "j1" })).problems.filter((p) => p.severity === "error")).toEqual([]);
  });
  it("packs every cell's audio, raw generation, stems and cover source with the project", () => {
    const stems = Object.fromEntries(["drums", "bass", "other", "vocals", "nodrums"].map((k) => [k, asset(`s-${k}`)]));
    const ids = mediaOf(withGrid(cell("c1", "drums", 0, { raw: asset("raw1"), stems, recipe: { engine: "ace-turbo", task: "cover", source: asset("src1") } }))).map((m) => m.id);
    expect(ids.sort()).toEqual(["a-c1", "raw1", "s-bass", "s-drums", "s-nodrums", "s-other", "s-vocals", "src1"]);
  });
  it("removing the Oracle track removes its grid, and the undo brings the cells back", () => {
    const s = withGrid(cell("c1", "drums", 0));
    const r = applyCommands(s, [{ op: "remove_track", channel: "orc" }]);
    expect(r.song.oracle).toEqual([]);
    expect(applyCommands(r.song, r.inverse).song.oracle[0]!.cells).toHaveLength(1);
  });
  it("compiles an Oracle track as a silent unit", () => {
    const p = compileSong(withGrid(cell("c1", "drums", 0)), installedModules()).program;
    expect(p.units.some((u) => u.kind === "oracle" && u.key === "orc/inst")).toBe(true);
  });
});

describe("commit_oracle_take", () => {
  const s = () => withGrid(cell("c1", "drums", 0), cell("c2", "drums", 1), cell("c3", "bass", 0, { oneShot: true }));
  it("records launches as audio blocks on per-row tracks, one undo step", () => {
    const before = s();
    const r = applyCommands(before, [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t1", launches: [
      { cell: "c1", start: 0, length: 32 }, { cell: "c2", start: 32, length: 32, offset: 4 }, { cell: "c3", start: 0, length: 8 },
    ] }]);
    const song = r.song;
    expect(song.channels.map((c) => c.id)).toEqual(["orc", "orc-drums", "orc-bass"]);
    expect(song.channels[1]).toMatchObject({ kind: "audio", name: "Oracle · Drums" });
    const pats = song.patterns.filter((p) => p.kind === "audio");
    expect(pats.map((p) => [p.channel, p.asset.id, p.loop])).toEqual([["orc-drums", "a-c1", true], ["orc-drums", "a-c2", true], ["orc-bass", "a-c3", false]]);
    // c1 then c2 follow each other on one lane; the bass gets its own.
    expect(song.lanes.map((l) => l.blocks.map((b) => [b.start, b.length, b.offset]))).toEqual([[[0, 32, 0], [32, 32, 4]], [[0, 8, 0]]]);
    expect(applyCommands(song, r.inverse).song).toEqual(before);
  });
  it("reuses the pattern for the same audio, opens a new lane on overlap, transposes in the keys mode", () => {
    const one = applyCommands(s(), [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t1", launches: [{ cell: "c1", start: 0, length: 32 }] }]).song;
    const two = applyCommands(one, [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t2", launches: [{ cell: "c1", start: 16, length: 32 }, { cell: "c1", start: 64, length: 8, semitones: 3 }] }]).song;
    const pats = two.patterns.filter((p) => p.kind === "audio");
    expect(pats).toHaveLength(2);
    expect(pats[1]).toMatchObject({ id: "t2-p1", stretch: { semitones: 3, mode: "stretch" } });
    expect(two.lanes.map((l) => l.id)).toEqual(["t1-l1", "t2-l1"]);
    expect(two.lanes[0]!.blocks.map((b) => b.start)).toEqual([0, 64]);
  });
  it("refuses a cell with no audio yet, and a track with no grid", () => {
    const queued = withGrid({ id: "q", row: "drums", col: 0, status: "queued" });
    expect(() => applyCommands(queued, [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t", launches: [{ cell: "q", start: 0, length: 4 }] }])).toThrow(/no audio to record/);
    expect(() => applyCommands(song(), [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t", launches: [{ cell: "q", start: 0, length: 4 }] }])).toThrow(/No Oracle/);
  });
});

describe("the keys mode", () => {
  it("turns off with null, and the off state survives a JSON round trip (an envelope sent to the server)", () => {
    const on = applyCommands(withGrid(cell("c1", "drums", 0)), [{ op: "update", coll: "oracle", id: "orc", patch: { keys: { cell: "c1" } } }]).song;
    const cmd = JSON.parse(JSON.stringify([{ op: "update", coll: "oracle", id: "orc", patch: { keys: null } }]));
    expect(applyCommands(on, cmd).song.oracle[0]!.keys).toBeNull();
  });
});

describe("commit_oracle_take after the Grok review (2026-10-14)", () => {
  it("never reuses a pattern of another length, and stretches when the song's tempo moved since the conform", () => {
    const g = { ...grid, rows: grid.rows };
    const s = applyCommands(song(), [{ op: "add", coll: "oracle", item: g },
      { op: "add", coll: "oracle/orc/cells", item: cell("c1", "drums", 0, { lengthBeats: 4, gate: { bpm: 120, key: null, verdict: "stretched", conformedAt: { bpm: 145 } } }) },
      { op: "add", coll: "oracle/orc/cells", item: cell("c2", "drums", 1, { asset: asset("a-c1"), lengthBeats: 8, gate: { bpm: 120, key: null, verdict: "stretched", conformedAt: { bpm: 145 } } }) }]).song;
    const r = applyCommands(s, [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t", launches: [{ cell: "c1", start: 0, length: 4 }, { cell: "c2", start: 4, length: 8, offset: 6 }] }]).song;
    expect(r.patterns.filter((p) => p.kind === "audio").map((p) => p.lengthBeats)).toEqual([4, 8]);
    expect(r.patterns.every((p) => p.kind !== "audio" || p.stretch === undefined)).toBe(true); // conformed at the song's 145
    const moved = applyCommands(s, [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 150 }] }]).song;
    const t = applyCommands(moved, [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t", launches: [{ cell: "c1", start: 0, length: 4 }] }]).song;
    expect(t.patterns.find((p) => p.kind === "audio")).toMatchObject({ stretch: { sourceBpm: 145, semitones: 0, mode: "stretch" } });
  });
  it("gives the row a numbered audio track when its id is taken by another track, and skips muted lanes", () => {
    const taken = applyCommands(withGrid(cell("c1", "drums", 0)), [{ op: "add", coll: "channels", item: { id: "orc-drums", name: "Mine", kind: "instrument" } }]).song;
    const r = applyCommands(taken, [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "t", launches: [{ cell: "c1", start: 0, length: 32 }] }]).song;
    expect(r.patterns.find((p) => p.kind === "audio")).toMatchObject({ channel: "orc-drums-2" });
    const once = applyCommands(withGrid(cell("c1", "drums", 0)), [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "a", launches: [{ cell: "c1", start: 0, length: 32 }] }]).song;
    const muted = applyCommands(once, [{ op: "update", coll: "lanes", id: "a-l1", patch: { muted: true } }]).song;
    const again = applyCommands(muted, [{ op: "commit_oracle_take", oracle: "orc", idPrefix: "b", launches: [{ cell: "c1", start: 64, length: 32 }] }]).song;
    expect(again.lanes.map((l) => l.id)).toEqual(["a-l1", "b-l1"]);
  });
});
