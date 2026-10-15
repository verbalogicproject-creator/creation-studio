import { describe, expect, it } from "vitest";
import type { Note } from "@creation-studio/synth";
import { notesInRange, rollRangeCommands, rollRangeFromDrag, notesOf, type RollRangeAction } from "./roll.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
const ref = { pattern: "roll", channel: "bass" };
const note = (id: string, start: number): Note => ({ id, start, duration: 0.5, pitch: 40, velocity: 0.8, slide: false, accent: false });
const notes = [note("before", 0), note("left", 1), note("inside", 2.5), note("end", 3), note("after", 6)];
const range = { start: 1, end: 3 };
it("snaps a roll ruler drag in either direction and clamps to the clip", () => {
  expect(rollRangeFromDrag(3.1, 0.9, 0.25, 8)).toEqual(range);
  expect(rollRangeFromDrag(-2, 12, 1, 8)).toEqual({ start: 0, end: 8 });
  expect(rollRangeFromDrag(1, 1.1, 0.25, 8)).toBeUndefined();
  expect(notesInRange(notes, range)).toEqual(["left", "inside"]);
});
describe.each<RollRangeAction>(["duplicate", "clear", "shift"])("note range %s", (action) => {
  it("uses note primitives in one envelope, preserves outside notes, and undoes completely", () => {
    const song = psyTemplate(), pattern = song.patterns.find((p) => p.id === ref.pattern)!;
    if (pattern.kind !== "midi") throw new Error("Expected notes pattern");
    pattern.lengthBeats = 8; pattern.notes.bass = notes;
    const store = createSynthStore(song);
    const commands = rollRangeCommands(ref, notes, range, action, 8, 0.5);
    expect(commands).toHaveLength(2);
    expect(commands.every((c) => (c.op === "add" || c.op === "remove" || c.op === "update") && c.coll === "patterns/roll/notes/bass")).toBe(true);
    expect(commands.map((c) => c.op)).toEqual(action === "duplicate" ? ["add", "add"] : action === "clear" ? ["remove", "remove"] : ["update", "update"]);
    expect(store.getState().edit(`${action} range`, commands)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1);
    const after = notesOf(store.getState().song, ref);
    expect(after.filter((n) => ["before", "end", "after"].includes(n.id))).toEqual(notes.filter((n) => ["before", "end", "after"].includes(n.id)));
    if (action === "duplicate") expect(after.filter((n) => !notes.some((old) => old.id === n.id)).map((n) => n.start)).toEqual([3, 4.5]);
    if (action === "clear") expect(after.map((n) => n.id)).toEqual(["before", "end", "after"]);
    if (action === "shift") expect(after.filter((n) => ["left", "inside"].includes(n.id)).map((n) => n.start)).toEqual([1.5, 3]);
    store.getState().undo(); expect(notesOf(store.getState().song, ref)).toEqual(notes);
  });
});
it("bounds copies to the clip, clamps shifts as a group, and keeps replay ids deterministic", () => {
  expect(rollRangeCommands(ref, notes, { start: 6, end: 8 }, "duplicate", 8)).toEqual([]);
  expect(rollRangeCommands(ref, notes, range, "shift", 8, -50)).toEqual([
    { op: "update", coll: "patterns/roll/notes/bass", id: "left", patch: { start: 0 } },
    { op: "update", coll: "patterns/roll/notes/bass", id: "inside", patch: { start: 1.5 } },
  ]);
  expect(rollRangeCommands(ref, notes, range, "duplicate", 8)).toEqual(rollRangeCommands(ref, notes, range, "duplicate", 8));
});
