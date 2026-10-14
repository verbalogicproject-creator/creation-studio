// The piano roll's note model: snapping, the gestures as pure functions, the commands they make (applied through the real store, with undo), quantise,
// transpose, split and merge, chords and arps, scales and folding, scroll and zoom, hit-testing, and the pattern's length. No DOM, no pinned measurements.
import type { Note, Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import {
  GRIDS, LENGTH_CELLS, LENGTH_PRESETS_BARS, SHORT_SHARE, defaultDrawCells, lengthLabel, stepLength, MIDI_MAX, TICK, addNotes, arpNotes, arpOrder, barsOf, beatsPerBar, chordPitches, clampView, copyClip, defaultChannel, defaultPattern, deleteNotes, diffCommands, duplicateNotes, floorTo, ghostNotes, gridBeats,
  hitNote, initialView, inScale, isBlackKey, isC, kickMarks, lengthCommands, makeUniqueCommand, mergeCommand, midiPattern, moveNotes, newPatternCommands, nearestInScale, notesInBox, notesOf, nudgePitch, panView, pasteClip, patternBeatAt,
  pinchView, pitchByRows, pitchName, pruneSelection, quantizeCommand, resizeNotes, rowMap, scaleClasses, scaleVelocities, selectAll, setDurations, setFlag, setVelocity, snapTo, splitCommands, stepOf, tonicClass, toggleFlag, toggleId, transposeCommand,
  trimStarts, usesOf, velocityAt, midiVelocity, xOfBeat, beatAtX, rowAtY, yOfRow, zoomView, chordNotes, collOf, type NoteRef, type View,
} from "./roll.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const FIXED = "2026-09-29T12:00:00.000Z";
const fresh = () => {
  let n = 0, t = 1_000;
  return createSynthStore(psyTemplate(() => FIXED), { uid: () => `roll-key-${++n}`, now: () => (t += 10) });
};
const REF: NoteRef = { pattern: "roll", channel: "bass" };
const body = (song: Song) => {
  const { revision, updated, ...rest } = song;
  void revision;
  void updated;
  return rest;
};
const note = (id: string, over: Partial<Note> = {}): Note => ({ id, pitch: 40, start: 0, duration: 0.5, velocity: 0.8, slide: false, accent: false, ...over });
const SAMPLE: Note[] = [note("a", { start: 1, pitch: 38 }), note("b", { start: 2, pitch: 41, duration: 1 }), note("c", { start: 3, pitch: 45 })];

describe("the grid and snapping", () => {
  it("every grid is a whole number of ticks, so a position on it survives the song's 1/960 grid exactly", () => {
    for (const g of GRIDS) {
      expect(Number.isInteger(Math.round(g.beats * 960 * 1e6) / 1e6), g.id).toBe(true);
      for (let k = 0; k < 24; k++) expect(snapTo(k * g.beats, g.beats, { snap: true, fine: false })).toBe(Math.round(k * g.beats * 960) / 960);
    }
  });
  it("snaps to the nearest line, to a quarter of the step in fine mode, to a tick with snap off, and never below 0", () => {
    const g = gridBeats("1/16");
    expect(snapTo(0.37, g, { snap: true, fine: false })).toBe(0.25);
    expect(snapTo(0.4, g, { snap: true, fine: false })).toBe(0.5);
    expect(snapTo(0.4, g, { snap: true, fine: true })).toBe(0.375);
    expect(stepOf(g, { snap: false, fine: false })).toBe(TICK);
    expect(snapTo(0.4004, g, { snap: false, fine: false })).toBe(Math.round(0.4004 * 960) / 960);
    expect(snapTo(-3, g, { snap: true, fine: false })).toBe(0);
  });
  it("a tap inside a cell lands at the cell's start (floor), a triplet cell is a third of a beat", () => {
    expect(floorTo(0.49, 0.25, { snap: true, fine: false })).toBe(0.25);
    expect(floorTo(0.34, gridBeats("1/8T"), { snap: true, fine: false })).toBeCloseTo(1 / 3, 6);
  });
  it("names pitches the studio's way and knows black keys and C rows", () => {
    expect(pitchName(45)).toBe("A2");
    expect(isBlackKey(46)).toBe(true);
    expect(isBlackKey(45)).toBe(false);
    expect(isC(48)).toBe(true);
  });
  it("bars follow the meter", () => {
    expect(beatsPerBar(psyTemplate())).toBe(4);
  });
});

describe("move, resize, add, delete, duplicate, paste", () => {
  it("moves the group together and reports what really moved when it hits a wall", () => {
    const r = moveNotes(SAMPLE, ["a", "b", "c"], -5, 0, 8);
    expect(r.dBeat).toBe(-1); // the first note starts at 1, so the group stops at 0
    expect(r.notes.map((n) => n.start)).toEqual([0, 1, 2]);
    const right = moveNotes(SAMPLE, ["a", "b", "c"], 99, 0, 8);
    expect(right.dBeat).toBe(8 - 3.5); // the last note ends at 3.5
    const up = moveNotes(SAMPLE, ["a", "c"], 0, 99, 8);
    expect(up.dPitch).toBe(MIDI_MAX - 45);
    expect(moveNotes(SAMPLE, ["a"], 0, 0.4, 8).dPitch).toBe(0);
    expect(moveNotes(SAMPLE, [], 1, 1, 8).notes).toEqual(SAMPLE);
  });
  it("a note already past the end can still move earlier, not later", () => {
    const beyond = [note("z", { start: 7.8, duration: 0.5 })];
    expect(moveNotes(beyond, ["z"], 0.5, 0, 8).dBeat).toBe(0);
    expect(moveNotes(beyond, ["z"], -1, 0, 8).dBeat).toBe(-1);
  });
  it("resizes: never shorter than the minimum, never past the pattern's end", () => {
    expect(resizeNotes(SAMPLE, ["a"], -5, 0.25, 8)[0]!.duration).toBe(0.25);
    expect(resizeNotes(SAMPLE, ["c"], 99, 0.25, 8)[2]!.duration).toBe(5);
    const many = resizeNotes(SAMPLE, ["a", "b"], 0.25, 0.25, 8);
    expect(many.map((n) => n.duration)).toEqual([0.75, 1.25, 0.5]);
    expect(setDurations(SAMPLE, ["a", "b"], 0.25, 8).map((n) => n.duration)).toEqual([0.25, 0.25, 0.5]);
  });
  it("trimming the start keeps the end where it was", () => {
    const t = trimStarts(SAMPLE, ["b"], 0.5, 0.25)[1]!;
    expect([t.start, t.duration]).toEqual([2.5, 0.5]);
    expect(trimStarts(SAMPLE, ["b"], 5, 0.25)[1]!.duration).toBe(0.25);
  });
  it("adds notes with fresh ids and leaves out what begins past the end or off the keyboard", () => {
    const r = addNotes(SAMPLE, [{ pitch: 40, start: 4, duration: 0.5 }, { pitch: 40, start: 8, duration: 0.5 }, { pitch: 200, start: 1, duration: 1 }], 8);
    expect(r.ids).toEqual(["n1"]);
    expect(r.notes).toHaveLength(4);
    expect(addNotes(r.notes, [{ pitch: 41, start: 5, duration: 9 }], 8).notes.at(-1)).toMatchObject({ id: "n2", duration: 3 }); // cut to the pattern's end
  });
  it("deletes, and duplicates the selection just after itself, on the grid", () => {
    expect(deleteNotes(SAMPLE, ["b"]).map((n) => n.id)).toEqual(["a", "c"]);
    const d = duplicateNotes(SAMPLE, ["a", "b"], 16, 0.25);
    expect(d.ids).toHaveLength(2);
    const copies = d.notes.filter((n) => d.ids.includes(n.id));
    expect(copies.map((n) => n.start)).toEqual([3, 4]); // the selection spans 1..3, so the copies begin at 3
    expect(duplicateNotes(SAMPLE, ["c"], 3.2, 0.25).ids).toEqual([]); // a copy would begin past the end
  });
  it("copy and paste keep the notes' places against each other, and paste where asked", () => {
    const clip = copyClip(SAMPLE, ["b", "a"])!;
    expect(clip.notes.map((n) => n.start)).toEqual([0, 1]);
    expect(clip.span).toBe(2);
    const p = pasteClip(SAMPLE, clip, 5, 8);
    expect(p.notes.slice(3).map((n) => [n.start, n.pitch])).toEqual([[5, 38], [6, 41]]);
    expect(pasteClip(SAMPLE, clip, 7.5, 8).ids).toHaveLength(1); // the second note would begin past the end
    expect(copyClip(SAMPLE, [])).toBeUndefined();
  });
  it("nudges pitch as a group, clamped to MIDI", () => {
    expect(nudgePitch(SAMPLE, ["a", "c"], 2).map((n) => n.pitch)).toEqual([40, 41, 47]);
    expect(nudgePitch(SAMPLE, ["a"], -99)[0]!.pitch).toBe(0);
  });
});

describe("velocity, slide and accent", () => {
  it("sets a velocity and scales a selection together, inside 0.01 to 1", () => {
    expect(setVelocity(SAMPLE, ["a"], 2)[0]!.velocity).toBe(1);
    const half = scaleVelocities(SAMPLE, ["a", "b"], 0.5);
    expect(half.map((n) => n.velocity)).toEqual([0.4, 0.4, 0.8]);
    expect(scaleVelocities(SAMPLE, ["a"], 9)[0]!.velocity).toBe(1);
    expect(scaleVelocities(SAMPLE, ["a"], 0)[0]!.velocity).toBe(0.01);
  });
  it("the lane's y means a velocity: top is full, bottom nearly silent; display is MIDI 1 to 127", () => {
    expect(velocityAt(0, 100)).toBe(1);
    expect(velocityAt(100, 100)).toBeCloseTo(1 / 127, 6);
    expect(midiVelocity(0.8)).toBe(102);
    expect(midiVelocity(0)).toBe(1);
  });
  it("a flag toggles together: a mixed selection goes all on first, then all off", () => {
    const mixed = setFlag(SAMPLE, ["a"], "slide", true);
    const once = toggleFlag(mixed, ["a", "b"], "slide");
    expect(once.filter((n) => n.slide).map((n) => n.id)).toEqual(["a", "b"]);
    expect(toggleFlag(once, ["a", "b"], "slide").some((n) => n.slide)).toBe(false);
    expect(toggleFlag(SAMPLE, ["c"], "accent")[2]!.accent).toBe(true);
  });
});

describe("a gesture is ONE envelope, and undo puts everything back", () => {
  const start = () => {
    const store = fresh();
    const song = store.getState().song;
    return { store, before: notesOf(song, REF), song };
  };
  const apply = (store: ReturnType<typeof fresh>, label: string, commands: ReturnType<typeof diffCommands>) => store.getState().edit(label, commands);

  it("a multi-note move is update_notes in one batch, one undo step", () => {
    const { store, before } = start();
    const ids = before.slice(0, 3).map((n) => n.id);
    const moved = moveNotes(before, ids, 0.25, 2, 4).notes;
    const cmds = diffCommands(REF, before, moved);
    expect(cmds).toHaveLength(1);
    expect(cmds[0]!.op).toBe("update_notes");
    const old = body(store.getState().song);
    expect(apply(store, "Move notes", cmds)).toBe(true);
    expect(notesOf(store.getState().song, REF).slice(0, 3).map((n) => n.pitch)).toEqual(before.slice(0, 3).map((n) => n.pitch + 2));
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
  });
  it("adds and deletes through the same diff, and both undo", () => {
    const { store, before } = start();
    const old = body(store.getState().song);
    const added = addNotes(before, [{ pitch: 50, start: 3.75, duration: 0.25 }], 4);
    apply(store, "Add a note", diffCommands(REF, before, added.notes));
    expect(notesOf(store.getState().song, REF)).toHaveLength(before.length + 1);
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
    apply(store, "Delete", diffCommands(REF, before, deleteNotes(before, [before[0]!.id])));
    expect(notesOf(store.getState().song, REF)).toHaveLength(before.length - 1);
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
  });
  it("diffCommands writes only the fields that changed, nothing when nothing did, and nothing for notes that did not change", () => {
    expect(diffCommands(REF, SAMPLE, SAMPLE)).toEqual([]);
    const cmds = diffCommands(REF, SAMPLE, setVelocity(SAMPLE, ["a"], 0.5));
    expect(cmds).toEqual([{ op: "update_notes", pattern: "roll", channel: "bass", notes: [{ id: "a", velocity: 0.5 }] }]);
  });
  it("slide and accent edits are saved on the notes and undo", () => {
    const { store, before } = start();
    const old = body(store.getState().song);
    const id = before[2]!.id;
    apply(store, "Slide", diffCommands(REF, before, setFlag(before, [id], "slide", true)));
    apply(store, "Accent", diffCommands(REF, notesOf(store.getState().song, REF), setFlag(notesOf(store.getState().song, REF), [id], "accent", true)));
    const n = notesOf(store.getState().song, REF).find((x) => x.id === id)!;
    expect([n.slide, n.accent]).toEqual([true, true]);
    store.getState().undo();
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
  });
  it("quantise with strength moves a note part of the way to the grid, strength 1 all the way; both undo", () => {
    const { store, before } = start();
    const off = before.map((n, i) => (i === 0 ? { ...n, start: 0.1 } : n));
    apply(store, "Off the grid", diffCommands(REF, before, off));
    const old = body(store.getState().song);
    apply(store, "Quantise half", [quantizeCommand(REF, 0.25, 0.5, [off[0]!.id])]);
    expect(notesOf(store.getState().song, REF)[0]!.start).toBeCloseTo(0.05, 3); // 0.1 half-way to 0
    store.getState().undo();
    apply(store, "Quantise", [quantizeCommand(REF, 0.25, 1)]);
    expect(notesOf(store.getState().song, REF).every((n) => Math.abs(n.start / 0.25 - Math.round(n.start / 0.25)) < 1e-6)).toBe(true);
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
  });
  it("transpose is refused (undefined) when a note would leave MIDI, and otherwise moves every note and undoes", () => {
    const { store, before } = start();
    expect(transposeCommand(before, REF, 200)).toBeUndefined();
    expect(transposeCommand(before, REF, 0)).toBeUndefined();
    const old = body(store.getState().song);
    apply(store, "Octave up", [transposeCommand(before, REF, 12)!]);
    expect(notesOf(store.getState().song, REF).map((n) => n.pitch)).toEqual(before.map((n) => n.pitch + 12));
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
  });
  it("split cuts the notes that cross the playhead in two with fresh ids, merge joins them again, and each undoes", () => {
    const { store, before } = start();
    const long = before.map((n, i) => (i === 0 ? { ...n, duration: 1 } : n));
    apply(store, "Lengthen", diffCommands(REF, before, long));
    const old = body(store.getState().song);
    const notes = notesOf(store.getState().song, REF);
    const at = notes[0]!.start + 0.5;
    const cmds = splitCommands(notes, REF, at);
    expect(cmds).toHaveLength(1);
    apply(store, "Split", cmds);
    const after = notesOf(store.getState().song, REF);
    expect(after).toHaveLength(notes.length + 1);
    const [left, right] = [after.find((n) => n.id === notes[0]!.id)!, after.find((n) => !notes.some((o) => o.id === n.id))!];
    expect(left.duration).toBeCloseTo(0.5, 6);
    expect(right.duration).toBeCloseTo(0.5, 6);
    apply(store, "Merge", [mergeCommand(REF, [left.id, right.id])!]);
    expect(notesOf(store.getState().song, REF)).toHaveLength(notes.length);
    expect(notesOf(store.getState().song, REF)[0]!.duration).toBeCloseTo(1, 6);
    store.getState().undo();
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
    expect(splitCommands(notes, REF, 0.0001)).toEqual([]);
    expect(mergeCommand(REF, ["a"])).toBeUndefined();
  });
});

describe("chords and arps", () => {
  it("builds the common chords on a root, lowest first, and inverts them by lifting the lowest notes", () => {
    expect(chordPitches(60, "maj", 0)).toEqual([60, 64, 67]);
    expect(chordPitches(60, "min", 0)).toEqual([60, 63, 67]);
    expect(chordPitches(60, "maj", 1)).toEqual([64, 67, 72]);
    expect(chordPitches(60, "maj", 2)).toEqual([67, 72, 76]);
    expect(chordPitches(60, "maj", 3)).toEqual([72, 76, 79]);
    expect(chordPitches(60, "dom7", 0)).toEqual([60, 64, 67, 70]);
    expect(chordPitches(60, "nonsense", 0)).toEqual([60, 64, 67]); // an unknown quality is major
  });
  it("drops notes that would leave MIDI instead of wrapping", () => {
    expect(chordPitches(126, "maj", 0)).toEqual([126]);
  });
  it("a chord stamp is its notes at once", () => {
    expect(chordNotes([60, 64, 67], 1, 0.5).map((n) => [n.pitch, n.start, n.duration])).toEqual([[60, 1, 0.5], [64, 1, 0.5], [67, 1, 0.5]]);
  });
  it("arp order: up repeats low to high, down high to low, up and down turns without repeating the ends", () => {
    expect(arpOrder([60, 64, 67], "up", 7)).toEqual([60, 64, 67, 60, 64, 67, 60]);
    expect(arpOrder([60, 64, 67], "down", 4)).toEqual([67, 64, 60, 67]);
    expect(arpOrder([60, 64, 67], "updown", 8)).toEqual([60, 64, 67, 64, 60, 64, 67, 64]);
    expect(arpOrder([60, 67], "updown", 4)).toEqual([60, 67, 60, 67]);
    expect(arpOrder([], "up", 4)).toEqual([]);
  });
  it("an arp stamp spreads the chord over the span at the rate, each note as long as the step", () => {
    const a = arpNotes([60, 64, 67], "up", 0.25, 1, 2);
    expect(a.map((n) => [n.pitch, n.start, n.duration])).toEqual([[60, 2, 0.25], [64, 2.25, 0.25], [67, 2.5, 0.25], [60, 2.75, 0.25]]);
  });
  it("stamping goes through addNotes: a chord is one envelope and one undo", () => {
    const store = fresh();
    const before = notesOf(store.getState().song, REF);
    const stamp = addNotes(before, chordNotes(chordPitches(57, "min", 0), 3, 1), 4);
    store.getState().edit("Chord", diffCommands(REF, before, stamp.notes));
    expect(notesOf(store.getState().song, REF)).toHaveLength(before.length + 3);
    store.getState().undo();
    expect(notesOf(store.getState().song, REF)).toHaveLength(before.length);
  });
});

describe("scales, the lock and folding", () => {
  const fMinor = { tonic: "F", mode: "minor" as const, origin: "user" as const, uncertainty: 0 };
  it("reads the tonic's class, with sharps and flats, and the key's pitch classes", () => {
    expect(tonicClass("F")).toBe(5);
    expect(tonicClass("F#")).toBe(6);
    expect(tonicClass("Bb")).toBe(10);
    expect(tonicClass("??")).toBeUndefined();
    expect(scaleClasses(fMinor)).toEqual([5, 7, 8, 10, 0, 1, 3]);
    expect(scaleClasses({ tonic: "C", mode: "major", origin: "user", uncertainty: 0 })).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(scaleClasses(undefined)).toBeUndefined();
  });
  it("lock: a pitch off the scale lands on the nearest note in it, one in the scale stays, and without a key nothing changes", () => {
    const f = scaleClasses(fMinor)!;
    expect(inScale(53, f)).toBe(true); // F3
    expect(nearestInScale(53, f)).toBe(53);
    expect(inScale(54, f)).toBe(false); // F#3 is not in F minor
    expect([53, 55]).toContain(nearestInScale(54, f));
    expect(inScale(nearestInScale(61, f), f)).toBe(true);
    expect(nearestInScale(54, undefined)).toBe(54);
    for (let p = 0; p <= 127; p++) expect(inScale(nearestInScale(p, f), f)).toBe(true);
  });
  it("fold hides the rows outside the scale except where a note is, and rows move by index", () => {
    const f = scaleClasses(fMinor)!;
    const all = rowMap(f, false);
    expect(all.pitches).toHaveLength(128);
    expect(all.pitches[0]).toBe(127);
    const folded = rowMap(f, true, [54]);
    expect(folded.pitches.length).toBeLessThan(128);
    expect(folded.indexOf(54)).toBeGreaterThanOrEqual(0); // a note keeps its row
    expect(folded.indexOf(62)).toBe(-1); // D is not in F minor
    expect(pitchByRows(folded, 53, 1)).toBe(folded.pitches[folded.indexOf(53) + 1]);
    expect(pitchByRows(all, 53, -1)).toBe(54);
    expect(pitchByRows(all, 0, 5)).toBe(0);
  });
});

describe("the draw length: short notes like the starter's", () => {
  it("Short is read from the starter pattern's own gate, as a share of a grid step", () => {
    const bassNote = notesOf(psyTemplate(), { pattern: "roll", channel: "bass" })[0]!;
    expect(SHORT_SHARE * 0.25).toBeCloseTo(bassNote.duration, 6); // the first bass note's real length over a 1/16
    expect(SHORT_SHARE).toBeLessThan(1);
    expect(SHORT_SHARE).toBeGreaterThan(0.5);
  });
  it("the list has a half cell and Short below one cell, then whole cells, smallest first", () => {
    expect(LENGTH_CELLS[0]).toBe(0.5);
    expect(LENGTH_CELLS[1]).toBe(SHORT_SHARE);
    expect(LENGTH_CELLS[2]).toBe(1);
    expect([...LENGTH_CELLS]).toEqual([...LENGTH_CELLS].sort((a, b) => a - b));
  });
  it("stepping goes through the list, and from a length that is not on it to the nearest listed one beyond it", () => {
    expect(stepLength(1, -1)).toBe(SHORT_SHARE);
    expect(stepLength(SHORT_SHARE, -1)).toBe(0.5);
    expect(stepLength(0.5, -1)).toBe(0.5); // the bottom
    expect(stepLength(2, 1)).toBe(3);
    expect(stepLength(16, 1)).toBe(16); // the top
    expect(stepLength(1.4, 1)).toBe(2);
    expect(stepLength(1.4, -1)).toBe(1);
  });
  it("the read-out says Short, a half, whole cells, or beats for a touched note's own length", () => {
    expect(lengthLabel(SHORT_SHARE, "1/16", 0.25)).toBe("Short");
    expect(lengthLabel(0.5, "1/16", 0.25)).toBe("½ × 1/16");
    expect(lengthLabel(1, "1/16", 0.25)).toBe("1 × 1/16");
    expect(lengthLabel(2, "1/8", 0.5)).toBe("2 × 1/8");
    expect(lengthLabel(0.15 / 0.5, "1/8", 0.5)).toBe("0.15 beats");
  });
  it("a note touched at one grid becomes cells of that grid: 0.15 beat is Short on a 1/16", () => {
    expect(lengthLabel(0.15 / 0.25, "1/16", 0.25)).toBe("Short");
  });
  it("a track opens on Short when its pattern holds notes of that length, else on two cells", () => {
    const s = psyTemplate();
    expect(defaultDrawCells(notesOf(s, { pattern: "roll", channel: "bass" }), 0.25)).toBe(SHORT_SHARE);
    expect(defaultDrawCells([], 0.25)).toBe(2);
    expect(defaultDrawCells([{ duration: 0.5 }], 0.25)).toBe(2);
    expect(defaultDrawCells([{ duration: SHORT_SHARE * 0.5 }], 0.5)).toBe(SHORT_SHARE); // it follows the grid
  });
  it("a note under 44 px wide has no grips, one over keeps them", () => {
    const map = rowMap(undefined, false);
    const v: View = { x: 0, y: map.indexOf(50), ppb: 100, rowPx: 40 };
    const at = (beat: number) => ({ x: xOfBeat(v, beat), y: yOfRow(v, map.indexOf(48)) + 20 });
    expect(hitNote([note("n", { pitch: 48, start: 1, duration: 0.43 })], v, map, at(1.42))!.part).toBe("body");
    expect(hitNote([note("w", { pitch: 48, start: 1, duration: 0.45 })], v, map, at(1.44))!.part).toBe("end");
  });
});

describe("the song's key from the Pattern sheet", () => {
  it("sets the key in one envelope, lights the scale, clears again, and undoes", () => {
    const store = fresh();
    expect(store.getState().song.key).toBeUndefined();
    store.getState().edit("Song key", [{ op: "set", field: "key", value: { tonic: "F", mode: "minor", origin: "user", uncertainty: 0 } }]);
    expect(scaleClasses(store.getState().song.key)).toEqual([5, 7, 8, 10, 0, 1, 3]);
    store.getState().edit("Song key", [{ op: "set", field: "key", value: undefined }]);
    expect(store.getState().song.key).toBeUndefined();
    store.getState().undo();
    expect(store.getState().song.key?.tonic).toBe("F");
    store.getState().undo();
    expect(store.getState().song.key).toBeUndefined();
  });
});

describe("scroll and zoom", () => {
  const v0: View = { x: 0, y: 40, ppb: 88, rowPx: 44 };
  it("pinch keeps the point between the fingers under the fingers", () => {
    const a0 = { x: 100, y: 200 }, b0 = { x: 200, y: 300 };
    const a1 = { x: 60, y: 160 }, b1 = { x: 260, y: 340 };
    const v1 = pinchView(v0, a0, b0, a1, b1);
    const m0 = { x: 150, y: 250 }, m1 = { x: 160, y: 250 };
    const beat0 = beatAtX(v0, m0.x), row0 = v0.y + m0.y / v0.rowPx;
    expect(beatAtX(v1, m1.x)).toBeCloseTo(beat0, 6);
    expect(v1.y + m1.y / v1.rowPx).toBeCloseTo(row0, 6);
    expect(v1.ppb).toBeGreaterThan(v0.ppb);
    expect(v1.rowPx).toBeGreaterThan(v0.rowPx);
  });
  it("a sideways pinch zooms time only", () => {
    const v = pinchView(v0, { x: 100, y: 200 }, { x: 200, y: 204 }, { x: 60, y: 200 }, { x: 240, y: 204 });
    expect(v.ppb).toBeGreaterThan(v0.ppb);
    expect(v.rowPx).toBeCloseTo(v0.rowPx, 0);
  });
  it("zoom stays inside its limits, and zooming about a point keeps that point still", () => {
    const z = zoomView(v0, 1.5, 1, { x: 176, y: 100 });
    expect(beatAtX(z, 176)).toBeCloseTo(beatAtX(v0, 176), 6);
    expect(zoomView(v0, 1000, 1000, { x: 0, y: 0 }).ppb).toBeLessThanOrEqual(480);
    expect(zoomView(v0, 0.0001, 0.0001, { x: 0, y: 0 }).rowPx).toBeGreaterThanOrEqual(22);
  });
  it("clamps the view into the pattern and the rows, and pans by pixels", () => {
    const c = clampView({ x: -5, y: -3, ppb: 88, rowPx: 44 }, { width: 352, height: 300, lengthBeats: 4, rows: 128 });
    expect([c.x, c.y]).toEqual([0, 0]);
    const far = clampView({ x: 99, y: 999, ppb: 88, rowPx: 44 }, { width: 352, height: 300, lengthBeats: 4, rows: 128 });
    expect(far.x).toBeLessThanOrEqual(1.01);
    expect(far.y).toBeCloseTo(128 - 300 / 44, 6);
    const p = panView(v0, 88, 44);
    expect([p.x, p.y]).toEqual([1, 41]);
  });
  it("starts with the notes' range in the middle of the rows", () => {
    const map = rowMap(undefined, false);
    const v = initialView([note("a", { pitch: 45 }), note("b", { pitch: 52 })], map, 352, 352);
    const top = map.pitches[Math.floor(v.y)]!, bottom = map.pitches[Math.min(127, Math.floor(v.y + 352 / v.rowPx))]!;
    expect(top).toBeGreaterThanOrEqual(52);
    expect(bottom).toBeLessThanOrEqual(45);
  });
});

describe("hit-testing", () => {
  const map = rowMap(undefined, false);
  const v: View = { x: 0, y: map.indexOf(50), ppb: 100, rowPx: 40 };
  const n1 = note("a", { pitch: 48, start: 1, duration: 1 });
  const at = (beat: number, pitch: number): { x: number; y: number } => ({ x: xOfBeat(v, beat), y: yOfRow(v, map.indexOf(pitch)) + 20 });
  it("finds the note under a point, with its end grip, start grip and body", () => {
    expect(hitNote([n1], v, map, at(1.5, 48))).toEqual({ id: "a", part: "body" });
    expect(hitNote([n1], v, map, at(1.95, 48))).toEqual({ id: "a", part: "end" });
    expect(hitNote([n1], v, map, at(1.05, 48))).toEqual({ id: "a", part: "start" });
    expect(hitNote([n1], v, map, at(1.5, 47))).toBeUndefined();
    expect(hitNote([n1], v, map, at(2.5, 48))).toBeUndefined();
  });
  it("a short note is grabbed by its body: the grip never takes more than a third", () => {
    const short = note("s", { pitch: 48, start: 1, duration: 0.2 }); // 20 px wide
    expect(hitNote([short], v, map, at(1.1, 48))!.part).toBe("body");
  });
  it("the note drawn last wins where two overlap", () => {
    const b = note("b", { pitch: 48, start: 1.2, duration: 1 });
    expect(hitNote([n1, b], v, map, at(1.5, 48))!.id).toBe("b");
  });
  it("box select takes every note the box touches, and rows and beats convert both ways", () => {
    const other = note("o", { pitch: 52, start: 3, duration: 0.5 });
    const ids = notesInBox([n1, other], v, map, { x: xOfBeat(v, 0.5), y: yOfRow(v, map.indexOf(49)) }, { x: xOfBeat(v, 1.2), y: yOfRow(v, map.indexOf(47)) });
    expect(ids).toEqual(["a"]);
    expect(rowAtY(v, yOfRow(v, 77) + 3)).toBe(77);
    expect(beatAtX(v, xOfBeat(v, 2.5))).toBeCloseTo(2.5, 9);
  });
  it("selection helpers: toggle, select all, and prune what no longer exists", () => {
    expect(toggleId(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleId(["a", "b"], "a")).toEqual(["b"]);
    expect(selectAll(SAMPLE)).toEqual(["a", "b", "c"]);
    expect(pruneSelection(["a", "gone"], SAMPLE)).toEqual(["a"]);
  });
});

describe("the playhead, the other tracks, the kick", () => {
  const song = psyTemplate(() => FIXED);
  it("maps the song position into the pattern through the block that plays it, repeating", () => {
    expect(patternBeatAt(song, "roll", 0)).toBe(0);
    expect(patternBeatAt(song, "roll", 5.5)).toBe(1.5); // the block repeats the 4-beat pattern
    expect(patternBeatAt(song, "roll", 63.9)).toBeCloseTo(3.9, 6);
    expect(patternBeatAt(song, "roll", 64)).toBeUndefined(); // past the block
    expect(patternBeatAt(song, "no-such", 1)).toBeUndefined();
  });
  it("lists the other tracks' notes as ghosts and the kick's hits as ruler marks", () => {
    const g = ghostNotes(song, "roll", "bass");
    expect(new Set(g.map((x) => x.channel))).toEqual(new Set(["kick", "drums"]));
    expect(g.every((x) => x.channel !== "bass")).toBe(true);
    const marks = kickMarks(song, "roll");
    expect(marks.length).toBeGreaterThan(0);
    expect(marks).toEqual([...marks].sort((a, b) => a - b));
    expect(kickMarks(song, "no-such")).toEqual([]);
  });
  it("opens on the first block's pattern and on the melodic track with notes", () => {
    expect(defaultPattern(song)).toBe("roll");
    expect(defaultChannel(song, "roll")).toBe("bass");
    expect(defaultChannel(song, "no-such")).toBe("kick");
    expect(midiPattern(song, "roll")?.id).toBe("roll");
    expect(collOf(REF)).toBe("patterns/roll/notes/bass");
  });
});

describe("pattern length, new pattern, make unique", () => {
  const song = psyTemplate(() => FIXED);
  it("length presets are bars, and the template's pattern is one bar", () => {
    expect(LENGTH_PRESETS_BARS).toEqual([1, 2, 4, 8]);
    expect(barsOf(song, "roll")).toBe(1);
  });
  it("a new length is one envelope; a block that repeats the pattern keeps its own length", () => {
    const cmds = lengthCommands(song, "roll", 8)!;
    expect(cmds).toEqual([{ op: "update", coll: "patterns", id: "roll", patch: { lengthBeats: 8 } }]);
    expect(lengthCommands(song, "roll", 4)).toBeUndefined();
  });
  it("a block that played exactly one pass follows the new length, and everything undoes together", () => {
    const store = fresh();
    store.getState().edit("One pass", [{ op: "update", coll: "lanes/L1/blocks", id: "b1", patch: { length: 4 } }]);
    const old = body(store.getState().song);
    store.getState().edit("Length", lengthCommands(store.getState().song, "roll", 8)!);
    const s = store.getState().song;
    expect(s.patterns.find((p) => p.id === "roll")!.lengthBeats).toBe(8);
    expect(s.lanes[0]!.blocks[0]!.length).toBe(8);
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
  });
  it("notes past a shorter end are kept, so the length can grow again", () => {
    const store = fresh();
    store.getState().edit("Grow", lengthCommands(store.getState().song, "roll", 8)!);
    const before = notesOf(store.getState().song, REF);
    const added = addNotes(before, [{ pitch: 40, start: 6, duration: 1 }], 8);
    store.getState().edit("Note", diffCommands(REF, before, added.notes));
    store.getState().edit("Shrink", lengthCommands(store.getState().song, "roll", 4)!);
    expect(notesOf(store.getState().song, REF).some((n) => n.start === 6)).toBe(true);
  });
  it("a new clip is one envelope on its home lane at the requested bar; undo removes both", () => {
    const store = fresh();
    const old = body(store.getState().song);
    const { commands, id, lane } = newPatternCommands(store.getState().song, 2, { channel: "bass", start: 18 });
    store.getState().edit("New pattern", commands);
    const s = store.getState().song;
    expect(s.patterns.some((p) => p.id === id && p.kind === "midi" && p.lengthBeats === 8)).toBe(true);
    const block = s.lanes.find((l) => l.id === lane)!.blocks.find((b) => b.pattern === id)!;
    expect(block.start).toBe(16);
    expect(block.length).toBe(8);
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
  });
  it("make unique gives the first block its own copy, and says how many blocks play a pattern", () => {
    const store = fresh();
    expect(usesOf(store.getState().song, "roll")).toBe(1);
    const m = makeUniqueCommand(store.getState().song, "roll")!;
    const old = body(store.getState().song);
    store.getState().edit("Make unique", [m.command]);
    expect(store.getState().song.lanes[0]!.blocks[0]!.pattern).toBe(m.id);
    expect(notesOf(store.getState().song, { pattern: m.id, channel: "bass" })).toHaveLength(notesOf(store.getState().song, REF).length);
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(old);
    expect(makeUniqueCommand(store.getState().song, "no-such")).toBeUndefined();
  });
});
