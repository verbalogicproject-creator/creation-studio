// Writing a syllable: one shape and two cables, in one envelope; a second Write updates them; undo restores the previous word; Remove takes all
// three away. The store's undo is checked too, as the picker uses it. No test pins a measured number.
import { applyEnvelope, curveAt, validateSong, type Command, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { VOWEL_NODE, addVowelCommand, parseWord, removeWordCommands, syllableIds, syllableShapeOf, trackHasNotes, vowelNodeOf, writeWordCommands, type Word } from "./vowel.ts";
import { STEP_BEATS, pointHz } from "./syllable.ts";
import { VOWEL_FIXTURE, vowelPort } from "./vowelseam.ts";

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `vowel-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const base = apply(psyTemplate(), addVowelCommand(psyTemplate(), "bass")!).song;
const ids = syllableIds("bass", VOWEL_NODE);
const yaw: Word = { start: "y", vowel: "a", ending: "w", step: "1/16" };
const wow: Word = { start: "w", vowel: "o", ending: "w", step: "1/8" };
const OPTS = { table: "bass", glide: "pitch" } as const;
const write = (s: Song, w: Word, o: { table: "bass" | "tenor"; glide: "hz" | "pitch" } = OPTS) => {
  const r = writeWordCommands(s, "bass", VOWEL_NODE, w, o);
  if (r.commands === undefined) throw new Error(r.problem);
  return apply(s, ...r.commands);
};

describe("adding the Vowel effect", () => {
  it("is one command that adds a node with the id vowel to the track's inserts, not bypassed; a second add is refused", () => {
    const cmd = addVowelCommand(psyTemplate(), "bass")!;
    const s = apply(psyTemplate(), cmd).song;
    expect(vowelNodeOf(s, "bass")).toMatchObject({ id: "vowel", module: { id: "vowel" }, bypass: false });
    expect(s.channels.find((c) => c.id === "bass")!.inserts.nodes.at(-1)!.id).toBe("vowel");
    expect(addVowelCommand(s, "bass")).toBeUndefined();
    expect(addVowelCommand(s, "nope")).toBeUndefined();
  });
});

describe("Write", () => {
  it("makes exactly one shape and two cables, in ONE envelope, named after the word", () => {
    const r = write(base, yaw);
    expect(r.changes).toHaveLength(3);
    expect(r.song.shapes).toHaveLength(1);
    expect(r.song.connections).toHaveLength(2);
    const shape = syllableShapeOf(r.song, "bass", VOWEL_NODE)!;
    expect(shape).toMatchObject({ id: ids.shape, name: "yaw", lengthBeats: STEP_BEATS["1/16"], clock: { kind: "note", channel: "bass" } });
    expect(shape.layers).toHaveLength(1);
    expect(shape.layers[0]!.points.length).toBeGreaterThan(1);
    expect(shape.layers[0]!.z!.length).toBeGreaterThan(1);
    const f1 = r.song.connections.find((c) => c.id === ids.f1)!, f2 = r.song.connections.find((c) => c.id === ids.f2)!;
    expect(f1).toMatchObject({ source: { kind: "shape", ref: ids.shape, layer: "l1", axis: "y" }, target: { kind: "insert", owner: "bass", node: "vowel", param: "f1" }, mode: "set", on: true });
    expect(f2).toMatchObject({ source: { kind: "shape", ref: ids.shape, layer: "l1", axis: "z" }, target: { kind: "insert", owner: "bass", node: "vowel", param: "f2" }, mode: "set" });
    expect([f1.min, f1.max]).toEqual([vowelPort("f1", VOWEL_FIXTURE).min, vowelPort("f1", VOWEL_FIXTURE).max]);
    expect([f2.min, f2.max]).toEqual([vowelPort("f2", VOWEL_FIXTURE).min, vowelPort("f2", VOWEL_FIXTURE).max]);
    expect(f1.name).toBe("yaw F1");
    expect(validateSong(r.song).problems.filter((p) => p.severity === "error")).toEqual([]);
  });
  it("reads back as the word: the shape reads, through the cable's track, the table's Hz at the vowel point", () => {
    const r = write(base, yaw);
    const shape = syllableShapeOf(r.song, "bass", VOWEL_NODE)!;
    const f1 = vowelPort("f1", VOWEL_FIXTURE);
    const at = (beat: number) => pointHz(curveAt(shape.layers[0]!.points, beat, shape.lengthBeats, false), f1);
    expect(Math.round(at(0))).toBe(250);
    expect(Math.round(at(0.125))).toBe(600);
    expect(Math.round(at(shape.lengthBeats))).toBe(350);
  });
  it("a second Write with other letters updates the same shape and cables: no duplicates, and the step changes the length", () => {
    const first = write(base, yaw);
    const second = write(first.song, wow);
    expect(second.changes).toHaveLength(3);
    expect(second.song.shapes).toHaveLength(1);
    expect(second.song.connections).toHaveLength(2);
    const shape = syllableShapeOf(second.song, "bass", VOWEL_NODE)!;
    expect(shape).toMatchObject({ name: "wow", lengthBeats: STEP_BEATS["1/8"] });
    expect(shape.layers).toHaveLength(1);
    expect(second.song.connections.map((c) => c.id).sort()).toEqual([ids.f1, ids.f2].sort());
    expect(second.song.connections.find((c) => c.id === ids.f1)!.name).toBe("wow F1");
    expect(validateSong(second.song).problems.filter((p) => p.severity === "error")).toEqual([]);
  });
  it("a cable the user deleted by hand comes back on the next Write, without a second shape", () => {
    const first = write(base, yaw);
    const cut = apply(first.song, { op: "remove", coll: "connections", id: ids.f2 }).song;
    const again = write(cut, yaw);
    expect(again.song.connections.map((c) => c.id).sort()).toEqual([ids.f1, ids.f2].sort());
    expect(again.song.shapes).toHaveLength(1);
  });
  it("undo restores the previous word (and undoing the first Write takes all three away)", () => {
    const store = createSynthStore(base);
    const run = (w: Word) => {
      const r = writeWordCommands(store.getState().song, "bass", VOWEL_NODE, w, OPTS);
      expect(store.getState().edit(`Write ${w.vowel}`, r.commands!)).toBe(true);
    };
    run(yaw);
    run(wow);
    expect(syllableShapeOf(store.getState().song, "bass", VOWEL_NODE)!.name).toBe("wow");
    store.getState().undo();
    const back = syllableShapeOf(store.getState().song, "bass", VOWEL_NODE)!;
    expect(back.name).toBe("yaw");
    expect(back.lengthBeats).toBe(STEP_BEATS["1/16"]);
    expect(store.getState().song.connections.find((c) => c.id === ids.f1)!.name).toBe("yaw F1");
    store.getState().undo();
    expect(store.getState().song.shapes).toEqual([]);
    expect(store.getState().song.connections).toEqual([]);
  });
  it("table and glide reach the points", () => {
    const a = syllableShapeOf(write(base, yaw, { table: "bass", glide: "pitch" }).song, "bass", VOWEL_NODE)!.layers[0]!;
    const b = syllableShapeOf(write(base, yaw, { table: "tenor", glide: "pitch" }).song, "bass", VOWEL_NODE)!.layers[0]!;
    const c = syllableShapeOf(write(base, yaw, { table: "bass", glide: "hz" }).song, "bass", VOWEL_NODE)!.layers[0]!;
    expect(a.points).not.toEqual(b.points);
    expect(c.points.length).toBeGreaterThan(a.points.length);
  });
  it("refuses with a sentence when the track has no Vowel effect", () => {
    const r = writeWordCommands(psyTemplate(), "bass", VOWEL_NODE, yaw, OPTS);
    expect(r.commands).toBeUndefined();
    expect(r.problem).toMatch(/not on this track/);
  });
  it("the picker can read the word back from what was written", () => {
    const shape = syllableShapeOf(write(base, wow).song, "bass", VOWEL_NODE)!;
    expect(parseWord(shape)).toEqual(wow);
    expect(parseWord({ name: "Wobble", lengthBeats: 4 })).toBeUndefined();
  });
});

describe("Remove", () => {
  it("takes the shape and both cables away in ONE envelope, and undoes", () => {
    const written = write(base, yaw);
    const cmds = removeWordCommands(written.song, "bass", VOWEL_NODE);
    expect(cmds).toHaveLength(3);
    const gone = apply(written.song, ...cmds);
    expect(gone.changes).toHaveLength(3);
    expect(gone.song.shapes).toEqual([]);
    expect(gone.song.connections).toEqual([]);
    expect(vowelNodeOf(gone.song, "bass")).toBeDefined();
    expect(apply(gone.song, ...gone.inverse).song.shapes).toHaveLength(1);
  });
  it("is empty when there is nothing to remove", () => {
    expect(removeWordCommands(base, "bass", VOWEL_NODE)).toEqual([]);
  });
});

describe("the hint", () => {
  it("a track with notes has them; a track without notes has none", () => {
    expect(trackHasNotes(base, "bass")).toBe(true);
    expect(trackHasNotes(base, "nope")).toBe(false);
  });
});
