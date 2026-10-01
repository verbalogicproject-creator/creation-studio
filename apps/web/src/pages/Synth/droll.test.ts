// The drum roll's model and its one-finger gestures: the rows (the kick channel and the Drum Kit's pads), the three-state step, the helpers, the pattern from outside, and
// that every gesture is ONE envelope on the real store that undoes. No DOM, no pinned measurements.
import type { Note, Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import {
  KICK_PITCH, backbeat, cellNotes, cellState, channelNotes, clearRow, copyBarOne, drumRows, editCommands, fillEvery, fourOnTheFloor, nextState, offbeat, patternFromHits, rowNotes, setStep, setStepVelocity, setSteps,
  shiftRow, stepCount, type DrumEdit, type DrumRow, type StepState,
} from "./droll.ts";
import { cellAt, createDrollGesture, type DrollContext } from "./drollgesture.ts";
import { padNote } from "./drumkit.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const FIXED = "2026-09-29T12:00:00.000Z";
const fresh = () => {
  let n = 0;
  return createSynthStore(psyTemplate(() => FIXED), { uid: () => `dr-key-${++n}`, now: () => 1 });
};
const body = (song: Song) => {
  const { revision, updated, ...rest } = song;
  void revision;
  void updated;
  return rest;
};
const song0 = psyTemplate(() => FIXED);
const rows = drumRows(song0);
const kick = rows.find((r) => r.kind === "kick")!;
const snare = rows.find((r) => r.pad === 1)!;
const hat = rows.find((r) => r.pad === 3)!;
const note = (id: string, over: Partial<Note> = {}): Note => ({ id, pitch: padNote(1), start: 0, duration: 0.25, velocity: 0.8, slide: false, accent: false, ...over });
const S = 0.25; // a 1/16 step
const LEN = 4;

describe("the rows", () => {
  it("are the kick channel's row first, then the Drum Kit's eight pads named as the kit names them, each on its own pad pitch", () => {
    expect(rows.map((r) => r.id)).toEqual(["kick", "pad1", "pad2", "pad3", "pad4", "pad5", "pad6", "pad7", "pad8"]);
    expect(rows[0]).toMatchObject({ channel: "kick", kind: "kick", pitch: KICK_PITCH });
    expect(rows.slice(1).map((r) => r.channel)).toEqual(Array(8).fill("drums"));
    expect(rows.slice(1).map((r) => r.pitch)).toEqual([36, 37, 38, 39, 40, 41, 42, 43]);
    expect(rows[1]!.label).toBe("Snare"); // the starter kit's first pad
    expect(rows[3]!.label).toBe("Closed hat");
  });
  it("a song without a kick or without a Drum Kit has just the rows it has", () => {
    const noKit = { ...song0, channels: song0.channels.filter((c) => c.id !== "drums") } as Song;
    expect(drumRows(noKit).map((r) => r.id)).toEqual(["kick"]);
    expect(drumRows({ ...song0, channels: song0.channels.filter((c) => c.id !== "kick") } as Song)).toHaveLength(8);
    expect(drumRows({ ...song0, channels: [] } as Song)).toEqual([]);
  });
  it("a row's notes are the kick channel's all, or the drums channel's at the pad's pitch", () => {
    const drums = channelNotes(song0, "roll", "drums");
    expect(rowNotes(hat, drums).every((n) => n.pitch === padNote(3))).toBe(true);
    expect(rowNotes(hat, drums).length).toBeGreaterThan(0);
    expect(rowNotes(snare, drums).length).toBeGreaterThan(0);
    const k = channelNotes(song0, "roll", "kick");
    expect(rowNotes(kick, k)).toHaveLength(k.length);
  });
});

describe("a step is off, on or accent", () => {
  it("the cycle goes off, on, accent, off", () => {
    const seq: StepState[] = ["off"];
    for (let i = 0; i < 4; i++) seq.push(nextState(seq[i]!));
    expect(seq).toEqual(["off", "on", "accent", "off", "on"]);
  });
  it("reads a step from the notes that start in its window, accent winning", () => {
    const ns = [note("a", { start: 0.5 }), note("b", { start: 0.75, accent: true })];
    expect(cellState(snare, ns, 2, S)).toBe("on");
    expect(cellState(snare, ns, 3, S)).toBe("accent");
    expect(cellState(snare, ns, 0, S)).toBe("off");
    expect(cellNotes(snare, [note("c", { start: 0.4996 })], 2, S)).toHaveLength(1); // a hair early is still that step (the song's grid is 1/960)
    expect(cellState(hat, ns, 2, S)).toBe("off"); // another row's pitch
  });
  it("on adds one note at the step, one step long, at the pad's pitch; accent sets the flag on it; off removes it", () => {
    const on = setStep([], snare, 4, S, "on", LEN);
    expect(on).toHaveLength(1);
    expect(on[0]).toMatchObject({ pitch: padNote(1), start: 1, duration: S, accent: false });
    const acc = setStep(on, snare, 4, S, "accent", LEN);
    expect(acc).toHaveLength(1);
    expect(acc[0]!.accent).toBe(true);
    expect(acc[0]!.id).toBe(on[0]!.id);
    expect(setStep(acc, snare, 4, S, "off", LEN)).toEqual([]);
    expect(setStep(acc, snare, 4, S, "on", LEN)[0]!.accent).toBe(false);
  });
  it("the kick row writes the kick channel's notes at the pitch that channel's notes already have", () => {
    const k = channelNotes(song0, "roll", "kick");
    const after = setStep(k, kick, 3, S, "on", LEN);
    expect(after).toHaveLength(k.length + (cellNotes(kick, k, 3, S).length === 0 ? 1 : 0));
    const added = after.find((n) => !k.some((o) => o.id === n.id));
    if (added !== undefined) expect(added.pitch).toBe(k[0]!.pitch);
    expect(setStep([], kick, 0, S, "on", LEN)[0]!.pitch).toBe(KICK_PITCH);
  });
  it("two notes in one window become one on a state change, and a step past the pattern's end is left alone", () => {
    const two = [note("a", { start: 1 }), note("b", { start: 1.1 })];
    expect(setStep(two, snare, 4, S, "on", LEN)).toHaveLength(1);
    expect(setStep([], snare, 16, S, "on", LEN)).toEqual([]);
    expect(setStep([], snare, -1, S, "on", LEN)).toEqual([]);
  });
  it("other rows' notes are never touched", () => {
    const mixed = [note("a", { start: 1 }), note("h", { pitch: padNote(3), start: 1 })];
    const after = setStep(mixed, snare, 4, S, "off", LEN);
    expect(after.map((n) => n.id)).toEqual(["h"]);
  });
  it("sets velocity on a step's notes only", () => {
    const ns = [note("a", { start: 1 }), note("b", { start: 2 })];
    expect(setStepVelocity(ns, snare, 4, S, 0.3).map((n) => n.velocity)).toEqual([0.3, 0.8]);
    expect(setStepVelocity(ns, snare, 4, S, 5)[0]!.velocity).toBe(1);
  });
  it("counts the steps of a pattern at any grid, triplets included", () => {
    expect(stepCount(4, 0.25)).toBe(16);
    expect(stepCount(8, 0.5)).toBe(16);
    expect(stepCount(4, 1 / 3)).toBe(12);
    expect(stepCount(4, 0.125)).toBe(32);
  });
});

describe("the helpers, each one edit", () => {
  it("four on the floor: a step on every beat of the kick row", () => {
    const after = fourOnTheFloor([], kick, S, LEN);
    expect(after.map((n) => n.start)).toEqual([0, 1, 2, 3]);
    expect(after.every((n) => n.pitch === KICK_PITCH)).toBe(true);
  });
  it("offbeat: a step on the and of every beat; backbeat: beats 2 and 4 of every bar", () => {
    expect(offbeat([], hat, S, LEN).map((n) => n.start)).toEqual([0.5, 1.5, 2.5, 3.5]);
    expect(backbeat([], snare, S, 8, 4).map((n) => n.start)).toEqual([1, 3, 5, 7]);
  });
  it("a helper replaces what the row had on those steps and keeps the rest", () => {
    const had = [note("keep", { start: 0.25 }), note("old", { start: 1, accent: true })];
    const after = backbeat(had, snare, S, LEN, 4);
    expect(after.find((n) => n.id === "keep")).toBeDefined();
    expect(after.filter((n) => n.start === 1)).toHaveLength(1);
    expect(after.find((n) => n.start === 1)!.accent).toBe(false);
  });
  it("on a grid where the beat does not fall on a step (triplets) a beat helper still hits the beats it can", () => {
    expect(fourOnTheFloor([], kick, 1 / 3, LEN).map((n) => n.start)).toEqual([0, 1, 2, 3]);
    expect(offbeat([], hat, 1 / 3, LEN)).toEqual([]); // half a beat is not a third: nothing to put it on
  });
  it("fill every 2, 4 or 8 from a step's phase, across the pattern", () => {
    expect(fillEvery([], hat, 1, 4, S, LEN).map((n) => n.start)).toEqual([0.25, 1.25, 2.25, 3.25]);
    expect(fillEvery([], hat, 3, 8, S, LEN).map((n) => n.start)).toEqual([0.75, 2.75]);
    expect(fillEvery([], hat, 0, 2, S, LEN)).toHaveLength(8);
    expect(fillEvery([], hat, 0, 4, S, LEN, "accent").every((n) => n.accent)).toBe(true);
  });
  it("clear row removes that row only", () => {
    const ns = [note("a"), note("h", { pitch: padNote(3) })];
    expect(clearRow(ns, snare).map((n) => n.id)).toEqual(["h"]);
    expect(clearRow(channelNotes(song0, "roll", "kick"), kick)).toEqual([]);
  });
  it("shift moves a row by whole steps and wraps inside the pattern, both ways", () => {
    const ns = [note("a", { start: 0 }), note("b", { start: 3.75 }), note("h", { pitch: padNote(3), start: 1 })];
    const right = shiftRow(ns, snare, 1, S, LEN);
    expect(right.map((n) => n.start)).toEqual([0.25, 0, 1]);
    const left = shiftRow(ns, snare, -1, S, LEN);
    expect(left.map((n) => n.start)).toEqual([3.75, 3.5, 1]);
    expect(shiftRow(ns, snare, 16, S, LEN).map((n) => n.start)).toEqual([0, 3.75, 1]); // a whole turn
  });
  it("copy bar 1 puts the first bar's notes on every other bar, replacing theirs, with fresh ids", () => {
    const ns = [note("a", { start: 0 }), note("b", { start: 1 }), note("x", { start: 5 })];
    const after = copyBarOne(ns, 4, 12);
    expect(after.map((n) => n.start).sort((a, b) => a - b)).toEqual([0, 1, 4, 5, 8, 9]);
    expect(new Set(after.map((n) => n.id)).size).toBe(after.length);
    expect(after.some((n) => n.id === "x")).toBe(false); // bar 2's own note was replaced
    expect(copyBarOne(ns, 4, 4)).toEqual(ns); // one bar: nothing to copy to
  });
  it("copy bar 1 on chosen rows leaves the other rows alone", () => {
    const ns = [note("a", { start: 0 }), note("h", { pitch: padNote(3), start: 4.5 })];
    const after = copyBarOne(ns, 4, 8, [snare]);
    expect(after.some((n) => n.id === "h")).toBe(true);
    expect(after.filter((n) => n.pitch === padNote(1)).map((n) => n.start)).toEqual([0, 4]);
  });
});

describe("pattern length and the drum roll", () => {
  it("a shorter pattern shows fewer steps and keeps the notes it had past its end (silent, and back when the length grows); the grid's steps follow the length", async () => {
    const { lengthCommands } = await import("./roll.ts");
    const s = fresh();
    const doubled = s.getState();
    doubled.edit("Longer", lengthCommands(doubled.song, "roll", 8)!);
    const row = drumRows(s.getState().song).find((r) => r.pad === 1)!;
    const before = channelNotes(s.getState().song, "roll", "drums");
    const placed = setStep(before, row, 20, S, "on", 8); // bar 2, step 5
    s.getState().edit("A step in bar 2", editCommands("roll", [{ channel: "drums", before, after: placed }]));
    expect(stepCount(8, S)).toBe(32);
    s.getState().edit("Shorter", lengthCommands(s.getState().song, "roll", 4)!);
    expect(stepCount(4, S)).toBe(16);
    expect(cellState(row, channelNotes(s.getState().song, "roll", "drums"), 20, S)).toBe("on"); // still in the song
    expect(setStep(channelNotes(s.getState().song, "roll", "drums"), row, 20, S, "off", 4)).toEqual(channelNotes(s.getState().song, "roll", "drums")); // not editable while hidden
    s.getState().edit("Longer again", lengthCommands(s.getState().song, "roll", 8)!);
    expect(cellState(row, channelNotes(s.getState().song, "roll", "drums"), 20, S)).toBe("on");
  });
  it("a step written after the pattern was lengthened is inside it, on any grid", () => {
    expect(setStep([], hat, stepCount(8, 0.5) - 1, 0.5, "on", 8)[0]!.start).toBe(7.5);
    expect(setStep([], hat, stepCount(8, 0.5), 0.5, "on", 8)).toEqual([]);
  });
});

describe("the pattern from outside (the seam for the pack's MIDI patterns)", () => {
  it("replaces the drum rows' notes with the hits, in one envelope, leaving other channels alone, and undoes", () => {
    const s = fresh();
    const before = s.getState().song;
    const bassBefore = channelNotes(before, "roll", "bass");
    const r = patternFromHits(before, "roll", [{ target: "kick", start: 0, velocity: 1 }, { target: 1, start: 1, velocity: 0.9, accent: true }, { target: 3, start: 0.5, velocity: 0.5 }, { target: 3, start: 4, velocity: 1 }])!;
    expect(r.placed).toBe(3); // the one at the pattern's end is left out
    expect(s.getState().edit("Load a pattern", r.commands)).toBe(true);
    const song = s.getState().song;
    expect(channelNotes(song, "roll", "kick")).toHaveLength(1);
    expect(channelNotes(song, "roll", "drums")).toHaveLength(2);
    expect(channelNotes(song, "roll", "drums").find((n) => n.pitch === padNote(1))).toMatchObject({ start: 1, accent: true });
    expect(channelNotes(song, "roll", "bass")).toEqual(bassBefore);
    s.getState().undo();
    expect(body(s.getState().song)).toEqual(body(before));
  });
  it("is nothing for a pattern that does not exist or a song with no drums", () => {
    expect(patternFromHits(song0, "no-such", [])).toBeUndefined();
    expect(patternFromHits({ ...song0, channels: [] } as Song, "roll", [])).toBeUndefined();
  });
});

describe("the gesture machine", () => {
  const STEP_W = 40, ROW_H = 36;
  function rig(over: Partial<DrollContext> = {}, song = fresh()) {
    const pattern = "roll";
    const ctx: DrollContext = { rows, stepW: STEP_W, rowH: ROW_H, scrollX: 0, steps: 16, stepBeats: S, lengthBeats: LEN, notesOf: (ch) => channelNotes(song.getState().song, pattern, ch), ...over };
    const log = { drafts: [] as (DrumEdit[] | undefined)[], commits: [] as { label: string; edits: DrumEdit[] }[], sounds: [] as [string, boolean][], menus: [] as { row: string; step: number }[] };
    const g = createDrollGesture(
      () => ctx,
      {
        draft: (e) => void log.drafts.push(e),
        commit: (label, edits) => {
          log.commits.push({ label, edits });
          song.getState().edit(label, editCommands(pattern, edits));
        },
        sound: (row, accent) => void log.sounds.push([row.id, accent]),
        menu: (t) => void log.menus.push({ row: t.row.id, step: t.step }),
      },
    );
    return { ctx, log, g, song };
  }
  /** The centre of a cell. */
  const at = (row: number, step: number) => ({ x: step * STEP_W + STEP_W / 2, y: row * ROW_H + ROW_H / 2 });
  const tap = (r: ReturnType<typeof rig>, p: { x: number; y: number }) => {
    r.g.down(p);
    r.g.up(p);
  };
  const stateAt = (r: ReturnType<typeof rig>, row: DrumRow, step: number) => cellState(row, channelNotes(r.song.getState().song, "roll", row.channel), step, S);

  it("finds the cell under a point, with the scroll, and nothing outside the grid", () => {
    const c = { rows, stepW: STEP_W, rowH: ROW_H, scrollX: 0, steps: 16 };
    expect(cellAt(c, at(2, 5))).toEqual({ row: 2, step: 5 });
    expect(cellAt({ ...c, scrollX: 160 }, at(2, 1))).toEqual({ row: 2, step: 5 });
    expect(cellAt(c, { x: -1, y: 10 })).toBeUndefined();
    expect(cellAt(c, { x: 10, y: 9 * ROW_H + 1 })).toBeUndefined();
    expect(cellAt(c, { x: 16 * STEP_W + 1, y: 10 })).toBeUndefined();
  });
  it("a tap cycles a step: off to on to accent to off, each a change of its own, and sounds when it turns on", () => {
    const r = rig();
    const row = rows.findIndex((x) => x.id === "pad2"), clap = rows[row]!;
    tap(r, at(row, 5));
    expect([stateAt(r, clap, 5), r.log.commits.at(-1)!.label]).toEqual(["on", "Add a step"]);
    tap(r, at(row, 5));
    expect([stateAt(r, clap, 5), r.log.commits.at(-1)!.label]).toEqual(["accent", "Accent a step"]);
    tap(r, at(row, 5));
    expect([stateAt(r, clap, 5), r.log.commits.at(-1)!.label]).toEqual(["off", "Clear a step"]);
    expect(r.log.sounds).toEqual([["pad2", false], ["pad2", true]]); // not for the one that turned it off
  });
  it("each tap is one undo step, and undo puts the step back", () => {
    const r = rig();
    const before = body(r.song.getState().song);
    tap(r, at(rows.findIndex((x) => x.id === "pad4"), 7));
    expect(r.song.getState().undoStack).toHaveLength(1);
    r.song.getState().undo();
    expect(body(r.song.getState().song)).toEqual(before);
  });
  it("a drag along a row paints the first cell's new state on every cell it crosses, as ONE change", () => {
    const r = rig();
    const row = rows.findIndex((x) => x.id === "pad5"), crash = rows[row]!;
    r.g.down(at(row, 2));
    r.g.move(at(row, 3));
    r.g.move(at(row, 6));
    r.g.up(at(row, 6));
    expect([2, 3, 4, 5, 6].map((s) => stateAt(r, crash, s))).toEqual(Array(5).fill("on"));
    expect(stateAt(r, crash, 1)).toBe("off");
    expect(stateAt(r, crash, 7)).toBe("off");
    expect(r.log.commits).toHaveLength(1);
    expect(r.log.commits[0]!.label).toBe("Paint steps");
    expect(r.song.getState().undoStack).toHaveLength(1);
    r.song.getState().undo();
    expect([2, 3, 4, 5, 6].map((s) => stateAt(r, crash, s))).toEqual(Array(5).fill("off"));
  });
  it("the first cell decides what is painted: dragging from an on step paints accent, from an accent step paints off (a clear)", () => {
    const r = rig();
    const row = rows.findIndex((x) => x.id === "pad5"), crash = rows[row]!;
    tap(r, at(row, 1)); // on
    r.g.down(at(row, 1));
    r.g.move(at(row, 4));
    r.g.up(at(row, 4));
    expect([1, 2, 3, 4].map((s) => stateAt(r, crash, s))).toEqual(["accent", "accent", "accent", "accent"]);
    r.g.down(at(row, 2));
    r.g.move(at(row, 1));
    r.g.up(at(row, 1));
    expect([1, 2, 3].map((s) => stateAt(r, crash, s))).toEqual(["off", "off", "accent"]);
    expect(r.log.commits.at(-1)!.label).toBe("Clear steps");
  });
  it("a drag keeps to its row however the finger wanders up or down, and paints leftwards too", () => {
    const r = rig();
    const row = rows.findIndex((x) => x.id === "pad6"), ride = rows[row]!;
    r.g.down(at(row, 6));
    r.g.move({ x: at(row, 5).x, y: at(row - 2, 5).y });
    r.g.move({ x: at(row, 3).x, y: at(row + 2, 3).y });
    r.g.up(at(row, 3));
    expect([3, 4, 5, 6].map((s) => stateAt(r, ride, s))).toEqual(["on", "on", "on", "on"]);
    for (const other of rows.filter((x) => x.id !== "pad6" && x.id !== "kick" && x.id !== "pad1")) expect(cellNotes(other, channelNotes(r.song.getState().song, "roll", "drums"), 4, S).length, other.id).toBeLessThanOrEqual(cellNotes(other, channelNotes(fresh().getState().song, "roll", "drums"), 4, S).length);
  });
  it("a tiny movement is still a tap, and a drag past the last step stops at it", () => {
    const r = rig();
    const row = rows.findIndex((x) => x.id === "pad7"), perc = rows[row]!;
    r.g.down(at(row, 14));
    r.g.move({ x: at(row, 14).x + 3, y: at(row, 14).y + 2 });
    r.g.up(at(row, 14));
    expect(r.log.commits.at(-1)!.label).toBe("Add a step");
    r.g.down(at(row, 14));
    r.g.move(at(row, 15));
    r.g.move({ x: 16 * STEP_W + 200, y: at(row, 15).y });
    r.g.up({ x: 16 * STEP_W + 200, y: at(row, 15).y });
    expect([14, 15].map((s) => stateAt(r, perc, s))).toEqual(["accent", "accent"]);
  });
  it("the kick row writes the kick channel, a pad row the drums channel, each in the pattern, and nothing else changes", () => {
    const r = rig();
    const kickIx = 0, padIx = rows.findIndex((x) => x.id === "pad8");
    const kBefore = channelNotes(r.song.getState().song, "roll", "kick"), dBefore = channelNotes(r.song.getState().song, "roll", "drums"), bBefore = channelNotes(r.song.getState().song, "roll", "bass");
    const free = [1, 2, 3, 5].find((s) => cellNotes(kick, kBefore, s, S).length === 0)!;
    tap(r, at(kickIx, free));
    expect(r.log.commits.at(-1)!.edits.map((e) => e.channel)).toEqual(["kick"]);
    expect(channelNotes(r.song.getState().song, "roll", "kick")).toHaveLength(kBefore.length + 1);
    expect(channelNotes(r.song.getState().song, "roll", "drums")).toEqual(dBefore);
    tap(r, at(padIx, 9));
    expect(r.log.commits.at(-1)!.edits.map((e) => e.channel)).toEqual(["drums"]);
    expect(channelNotes(r.song.getState().song, "roll", "drums")).toHaveLength(dBefore.length + 1);
    expect(channelNotes(r.song.getState().song, "roll", "bass")).toEqual(bBefore);
  });
  it("a long press opens that step's sheet and changes nothing; the finger lifting then does nothing", () => {
    const r = rig();
    r.g.down(at(3, 4));
    expect(r.g.longPress()).toBe(true);
    r.g.up(at(3, 4));
    expect(r.log.menus).toEqual([{ row: "pad3", step: 4 }]);
    expect(r.log.commits).toEqual([]);
    expect(r.g.longPress()).toBe(false);
  });
  it("a long press that became a drag does not fire, and cancel (a second finger) commits nothing", () => {
    const r = rig();
    r.g.down(at(3, 4));
    r.g.move(at(3, 8));
    expect(r.g.longPress()).toBe(false);
    r.g.cancel();
    r.g.up(at(3, 8));
    expect(r.log.commits).toEqual([]);
    expect(r.log.drafts.at(-1)).toBeUndefined();
    expect(r.g.active).toBe(false);
  });
  it("works on a coarser or finer grid: 1/8 steps are half a beat, a tap on step 3 is beat 1.5", () => {
    const r = rig({ stepBeats: 0.5, steps: 8 });
    tap(r, at(1, 3));
    const n = channelNotes(r.song.getState().song, "roll", "drums").find((x) => x.start === 1.5 && x.pitch === padNote(1));
    expect(n).toMatchObject({ start: 1.5, duration: 0.5 });
  });
  it("a tap outside the grid does nothing", () => {
    const r = rig();
    tap(r, { x: 9999, y: 10 });
    expect(r.log.commits).toEqual([]);
  });
});
