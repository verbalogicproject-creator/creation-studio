// INV-047: the sections row's commands (each one undo step), the loop handle arithmetic, the adaptive snap grid and the pattern search. Fixtures, no measured numbers.
import { songEndBeat, validateSong, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { AUTO_GRID, FREE_STEP, autoGrid, gridOf, snapStep, songLength, stripPatterns } from "./playlist.ts";
import {
  addSectionCommands, arrangementEnd, defaultSectionSpan, deleteSectionCommand, dragLoopHandle, nextSectionName, renameSectionCommand, resetSongEndCommand, resizeSectionCommand, roleOfName, setSongEndCommand, sectionEnd, sectionsInOrder,
} from "./playlistsections.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const t = psyTemplate();
const errors = (s: Song) => validateSong(s).problems.filter((p) => p.severity === "error");
const fresh = () => createSynthStore(psyTemplate());

describe("sections", () => {
  it("adds a named section after the last one, four bars long, with the role its name means; ONE undo step", () => {
    const store = fresh();
    const a = addSectionCommands(store.getState().song, { name: "Intro", step: 4 });
    expect(a.commands).toHaveLength(1);
    store.getState().edit("Add section", a.commands);
    const b = addSectionCommands(store.getState().song, { step: 4 });
    store.getState().edit("Add section", b.commands);
    const s = store.getState().song;
    expect(s.sections.map((x) => [x.name, x.role, x.start, x.length])).toEqual([["Intro", "intro", 0, 16], ["Build", "build", 16, 16]]);
    expect(errors(s)).toEqual([]);
    store.getState().undo();
    expect(store.getState().song.sections).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().song.sections).toHaveLength(0);
  });
  it("names run Intro, Build, Drop, Break, Outro and then number; any name is allowed", () => {
    let song = psyTemplate();
    const names: string[] = [];
    const store = createSynthStore(song);
    for (let i = 0; i < 6; i++) {
      const r = addSectionCommands(store.getState().song, { step: 4 });
      store.getState().edit("Add section", r.commands);
      names.push(store.getState().song.sections.at(-1)!.name);
    }
    song = store.getState().song;
    expect(names).toEqual(["Intro", "Build", "Drop", "Break", "Outro", "Section 6"]);
    expect(nextSectionName(song)).toBe("Section 7");
    expect(roleOfName("Drop 2")).toBe("drop");
    expect(roleOfName("Weird part")).toBe("other");
  });
  it("renames (the role follows an obvious name), resizes and deletes, each ONE undo step", () => {
    const store = fresh();
    store.getState().edit("Add section", addSectionCommands(store.getState().song, { name: "Part", step: 4 }).commands);
    const id = store.getState().song.sections[0]!.id;
    expect(store.getState().song.sections[0]!.role).toBe("other");
    store.getState().edit("Rename section", [renameSectionCommand(store.getState().song, id, "  Drop  ")!]);
    expect(store.getState().song.sections[0]).toMatchObject({ name: "Drop", role: "drop" });
    store.getState().edit("Resize section", [resizeSectionCommand(store.getState().song, id, 8, 40, 4)!]);
    expect(store.getState().song.sections[0]).toMatchObject({ start: 8, length: 32 });
    store.getState().edit("Delete section", [deleteSectionCommand(store.getState().song, id)!]);
    expect(store.getState().song.sections).toEqual([]);
    store.getState().undo();
    expect(store.getState().song.sections[0]).toMatchObject({ start: 8, length: 32 });
    store.getState().undo();
    expect(store.getState().song.sections[0]).toMatchObject({ start: 0, length: 16, name: "Drop" });
    store.getState().undo();
    expect(store.getState().song.sections[0]!.name).toBe("Part");
  });
  it("resize snaps, keeps at least one step, never goes before 0, and does nothing when nothing changes", () => {
    const store = fresh();
    store.getState().edit("Add section", addSectionCommands(store.getState().song, { name: "Intro", step: 4 }).commands);
    const song = store.getState().song, id = song.sections[0]!.id;
    expect(resizeSectionCommand(song, id, -5, 21, 4)).toMatchObject({ patch: { start: 0, length: 20 } });
    expect(resizeSectionCommand(song, id, 8, 8, 4)).toMatchObject({ patch: { start: 8, length: 4 } });
    expect(resizeSectionCommand(song, id, 0, 16, 4)).toBeUndefined();
    expect(resizeSectionCommand(song, "nope", 0, 16, 4)).toBeUndefined();
    expect(renameSectionCommand(song, id, "   ")).toBeUndefined();
    expect(deleteSectionCommand(song, "nope")).toBeUndefined();
  });
  it("orders sections in time and finds the free bar after them", () => {
    const store = fresh();
    store.getState().edit("Add", addSectionCommands(store.getState().song, { name: "B", start: 16, length: 8, step: 4 }).commands);
    store.getState().edit("Add", addSectionCommands(store.getState().song, { name: "A", start: 0, length: 16, step: 4 }).commands);
    const song = store.getState().song;
    expect(sectionsInOrder(song).map((x) => x.name)).toEqual(["A", "B"]);
    expect(defaultSectionSpan(song)).toEqual({ start: 24, length: 16 });
    expect(sectionEnd(song.sections.find((x) => x.name === "B")!)).toBe(24);
  });
});

describe("loop handles and the arrangement end", () => {
  it("the loop handles snap to the step, keep a minimum length and never cross", () => {
    const loop = { start: 8, end: 24 };
    expect(dragLoopHandle(loop, "end", 30.7, 4, 4)).toEqual({ start: 8, end: 32 });
    expect(dragLoopHandle(loop, "end", 2, 4, 4)).toEqual({ start: 8, end: 12 });
    expect(dragLoopHandle(loop, "start", 30, 4, 4)).toEqual({ start: 20, end: 24 });
    expect(dragLoopHandle(loop, "start", -9, 4, 4)).toEqual({ start: 0, end: 24 });
    expect(dragLoopHandle(loop, "end", 30.3, FREE_STEP, FREE_STEP).end).toBeCloseTo(30.3, 2);
  });
  it("the arrangement ends at the last block's end, rounded up to a bar; none for an empty song", () => {
    const end = arrangementEnd(t)!;
    expect(end % 4).toBe(0);
    expect(end).toBeGreaterThanOrEqual(Math.max(...t.lanes.flatMap((l) => l.blocks.map((b) => b.start + b.length))));
    expect(arrangementEnd({ ...t, lanes: [] } as Song)).toBeUndefined();
  });
});

describe("adaptive snap", () => {
  it("the grid follows the zoom: bar, beat, 1/8, 1/16 as it gets closer", () => {
    expect([4, 20, 30, 50, 80, 120, 160].map(autoGrid)).toEqual(["bar", "bar", "beat", "beat", "1/8", "1/16", "1/16"]);
    expect(AUTO_GRID.map((g) => g.id)).toEqual(["bar", "beat", "1/8", "1/16"]);
  });
  it("auto resolves by zoom; a fixed setting ignores it; the step is in beats", () => {
    expect(gridOf("auto", 10)).toBe("bar");
    expect(gridOf("auto", 140)).toBe("1/16");
    expect(gridOf("beat", 140)).toBe("beat");
    expect(gridOf("auto")).toBe("bar");
    expect(snapStep(t, "auto", 10)).toBe(4);
    expect(snapStep(t, "auto", 30)).toBe(1);
    expect(snapStep(t, "auto", 80)).toBe(0.5);
    expect(snapStep(t, "auto", 140)).toBe(0.25);
    expect(snapStep(t, "1/16", 10)).toBe(0.25);
  });
  it("Alt (the free step) is finer than any grid", () => {
    expect(FREE_STEP).toBeLessThan(snapStep(t, "1/16"));
  });
});

describe("pattern search", () => {
  const songWith = (): Song => {
    const base = psyTemplate();
    return {
      ...base,
      patterns: [
        { ...base.patterns[0]!, id: "p1", name: "Kick four" },
        { ...base.patterns[0]!, id: "p2", name: "Bass roll" },
        { ...base.patterns[0]!, id: "p3", name: "Kick fill" },
        { id: "m1", kind: "automation", name: "Kick sweep", lengthBeats: 4, shape: "x" },
      ],
    } as Song;
  };
  it("filters by name, case aside", () => {
    expect(stripPatterns(songWith(), "all", "kick").map((p) => p.id)).toEqual(["p1", "p3", "m1"]);
    expect(stripPatterns(songWith(), "all", "KICK fi").map((p) => p.id)).toEqual(["p3"]);
    expect(stripPatterns(songWith(), "all", "").length).toBe(4);
  });
  it("filters by kind together with the name, in the words or the kind buttons", () => {
    expect(stripPatterns(songWith(), "notes", "kick").map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(stripPatterns(songWith(), "all", "kick modulation").map((p) => p.id)).toEqual(["m1"]);
    expect(stripPatterns(songWith(), "modulation", "bass")).toEqual([]);
  });
});

describe("the song's end handle", () => {
  it("the shared helper reads lengthBeats when set and the last block when absent", () => {
    const last = Math.max(...t.lanes.flatMap((l) => l.blocks.map((b) => b.start + b.length)));
    expect(songEndBeat(t)).toBe(last);
    expect(songEndBeat({ ...t, lengthBeats: 12 })).toBe(12);
    expect(arrangementEnd({ ...t, lengthBeats: 12 })).toBe(12);
    expect(arrangementEnd({ ...t, lanes: [], lengthBeats: 12 } as Song)).toBe(12);
    expect(songLength({ ...t, lengthBeats: 4 })).toBeGreaterThanOrEqual(last);
    expect(songLength({ ...t, lengthBeats: last + 64 })).toBe(last + 64);
  });
  it("a drag is ONE undo step, snapped to the step and at least a bar; reset returns to absent in one step", () => {
    const store = fresh();
    const cmd = setSongEndCommand(store.getState().song, 33.4, 4)!;
    expect(cmd).toBeDefined();
    store.getState().edit("Song end", [cmd]);
    expect(store.getState().song.lengthBeats).toBe(32);
    expect(setSongEndCommand(store.getState().song, 32, 4)).toBeUndefined();
    expect(setSongEndCommand(store.getState().song, -10, 4)).toEqual({ op: "set", field: "lengthBeats", value: 4 });
    store.getState().edit("Song end follows the last block", [resetSongEndCommand(store.getState().song)!]);
    expect(store.getState().song.lengthBeats).toBeUndefined();
    expect(resetSongEndCommand(store.getState().song)).toBeUndefined();
    expect(errors(store.getState().song)).toEqual([]);
    store.getState().undo();
    expect(store.getState().song.lengthBeats).toBe(32);
    store.getState().undo();
    expect(store.getState().song.lengthBeats).toBeUndefined();
  });
});
