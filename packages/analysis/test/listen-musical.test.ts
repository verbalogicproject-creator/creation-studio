// AL1: the musical layer, on material whose ground truth we wrote: songs rendered by the real engine from known notes.
// Tolerances, never pinned measured numbers.
import { beforeAll, describe, expect, it } from "vitest";
import { listen, toText, TEXT_COLUMNS, type ListenReport } from "../src/listen.ts";
import { chordOf } from "../src/listen/musical.ts";
import { chordNotes, MAJOR, MINOR, psyPattern, storedPsySong, storedSong, type FxNote } from "./fixtures.ts";

const PROG = [{ root: 60, shape: MAJOR }, { root: 67, shape: MAJOR }, { root: 69, shape: MINOR }, { root: 65, shape: MAJOR }]; // C G Am F: I-V-vi-IV in C
let chords: ListenReport, straight: ListenReport, triplet: ListenReport, psy: ListenReport, shared: ListenReport, form: ListenReport;

/** 1/16 hits on a high note, every off-beat 1/16 pushed late by `swing` of a 1/16. */
const hats = (bars: number, swing: number): FxNote[] => Array.from({ length: bars * 16 }, (_, i) => ({ start: i * 0.25 + (i % 2 ? swing * 0.25 : 0), duration: 0.08, pitch: 84, velocity: 0.9 }));

beforeAll(async () => {
  storedSong("song-al1-chords", 120, 12, [{ id: "keys", module: "litesynth", notes: chordNotes([...PROG, ...PROG, ...PROG]) }]);
  storedSong("song-al1-straight", 120, 8, [{ id: "hat", module: "litesynth", notes: hats(8, 0) }]);
  storedSong("song-al1-triplet", 120, 8, [{ id: "hat", module: "litesynth", notes: hats(8, 0.33) }]);
  storedPsySong("song-al1-psy", 16);
  // A kick on every beat with a bass note held under it: they share the sub.
  storedSong("song-al1-shared", 145, 4, [
    { id: "kick", module: "kick", notes: Array.from({ length: 16 }, (_, i) => ({ start: i, duration: 0.25, pitch: 48, velocity: 0.9 })) },
    { id: "bass", module: "psybass", notes: Array.from({ length: 4 }, (_, b) => ({ start: b * 4, duration: 3.9, pitch: 31, velocity: 0.9 })) },
  ]);
  // 16 bars: a quiet intro (high ticks only), the groove from bar 5, a breakdown in bars 9-12, the groove back in bar 13.
  const p = psyPattern({ idPrefix: "q", bars: 1 });
  const part = (ch: string) => [4, 12].flatMap((from) => [0, 1, 2, 3].flatMap((k) => (ch === "kick" ? p.kick : p.bass).map((x) => ({ start: x.start + (from + k) * 4, duration: x.duration, pitch: x.pitch, velocity: x.velocity }))));
  storedSong("song-al1-form", 145, 16, [
    { id: "tick", module: "litesynth", notes: Array.from({ length: 16 * 2 }, (_, i) => ({ start: i * 2, duration: 0.1, pitch: 90, velocity: 0.5 })) },
    { id: "kick", module: "kick", notes: part("kick") },
    { id: "bass", module: "psybass", notes: part("bass") },
  ]);
  [chords, straight, triplet, psy, shared, form] = await Promise.all(["chords", "straight", "triplet", "psy", "shared", "form"].map((n) => listen({ song: `song-al1-${n}` })));
}, 300_000);

describe("the bar timeline grows", () => {
  it("names the chords of a I-V-vi-IV progression, bar by bar", () => {
    const names = chords.measured.timeline!.map((b) => b.chord?.name);
    expect(names).toEqual(Array.from({ length: 3 }, () => ["C", "G", "Am", "F"]).flat());
    expect(chords.measured.timeline!.every((b) => (b.chord?.confidence ?? 0) > 0.5)).toBe(true);
  });

  it("follows the key over time", () => {
    const keys = chords.measured.timeline!.slice(2).map((b) => b.key?.name);
    expect(keys.every((k) => k === "C major")).toBe(true);
    expect(chords.measured.timeline![5]!.key!.confidence).toBeGreaterThan(0.3);
  });

  it("scores chord templates: power, sus and minor", () => {
    const chroma = (pcs: number[]) => Array.from({ length: 12 }, (_, i) => (pcs.includes(i) ? 1 : 0));
    expect(chordOf(chroma([2, 9]))?.name).toBe("D5");
    expect(chordOf(chroma([0, 3, 7]))?.name).toBe("Cm");
    expect(chordOf(chroma([0, 2, 7]))?.name).toMatch(/sus/); // C D G is Csus2 or Gsus4: the same three notes
    expect(chordOf(chroma([]))).toBeNull();
  });

  it("finds the repeats of a 4-bar loop and labels them with the bar they repeat", () => {
    const rows = chords.measured.timeline!;
    for (const bar of [5, 6, 7, 8, 9, 10, 11]) {
      const rep = rows[bar - 1]!.repeatOf;
      expect(rep, `bar ${bar}`).not.toBeNull();
      expect((rep! - 1) % 4).toBe((bar - 1) % 4);
      expect(rep!).toBeLessThan(bar);
    }
    expect(rows.slice(0, 4).every((b) => b.repeatOf === null)).toBe(true);
  });

  it("measures swing close to the swing that was written", () => {
    expect(Math.abs(straight.measured.summary.groove!.swing!)).toBeLessThan(0.08);
    expect(Math.abs(triplet.measured.summary.groove!.swing! - 0.33)).toBeLessThan(0.08);
    const rows = triplet.measured.timeline!;
    expect(rows.every((b) => b.onsets >= 14 && b.onsets <= 17)).toBe(true);
    expect(rows[3]!.swing!).toBeGreaterThan(straight.measured.timeline![3]!.swing! + 0.15);
    // The grid offsets of a tight pattern are small once the detector's own latency is taken out.
    expect(Math.abs(straight.measured.timeline![3]!.timing!.meanMs)).toBeLessThan(6);
  });

  it("puts the energy in the bands where the instruments are", () => {
    const hat = straight.measured.timeline![2]!.bandsDb, groove = psy.measured.timeline![2]!.bandsDb;
    expect(hat.airDb! + hat.highMidDb!).toBeGreaterThan(hat.subDb! + hat.lowDb!);
    expect(groove.lowDb!).toBeGreaterThan(groove.airDb!);
    expect(psy.measured.timeline![2]!.crestDb!).toBeGreaterThan(0);
    expect(psy.measured.timeline![2]!.onsetsPerSecond!).toBeGreaterThan(6);
  });

  it("flags kick and bass sharing the sub, and not the psy roll that keeps them apart", () => {
    expect(shared.measured.timeline!.flatMap((b) => b.events).some((e) => e.kind === "overlap")).toBe(true);
    expect(psy.measured.timeline!.flatMap((b) => b.events).some((e) => e.kind === "overlap")).toBe(false);
  });

  it("finds the drop and the breakdown of a form", () => {
    const events = form.measured.timeline!.flatMap((b) => b.events);
    const drop = events.find((e) => e.kind === "bass-drop");
    expect(drop && (drop.bar === 5 || drop.bar === 13)).toBe(true);
    // The quiet intro is a breakdown too (low energy for 4 bars); the written one at 9-12 must be found beside it.
    expect(events.filter((e) => e.kind === "breakdown").map((e) => e.bar)).toContain(9);
  });
});

describe("toText", () => {
  it("writes the new columns in a fixed order, and lets the caller choose", () => {
    const lines = toText(chords).split("\n");
    const header = lines.find((l) => l.startsWith("bar"))!;
    const order = ["sub", "low", "lmid", "hmid", "air", "crest", "on", "on/s", "devMs", "sprMs", "swing", "chord", "cc", "key", "kc", "same", "events"].map((c) => header.indexOf(c));
    expect(order.every((v, i) => v > (order[i - 1] ?? -1))).toBe(true);
    const short = toText(chords, { columns: ["chord", "key"] }).split("\n");
    const sh = short.find((l) => l.startsWith("bar"))!;
    expect(sh.replace(/\s+/g, " ")).toBe("bar chord key events");
    expect(short.find((l) => /^ +1 /.test(l))).toMatch(/^ +1 +C +CM/);
    expect(() => toText(chords, { columns: ["nope"] })).toThrow(/Unknown column/);
    expect(TEXT_COLUMNS).toContain("swing");
  });

  it("fits 64 bars in 8k tokens", () => {
    const row = chords.measured.timeline![5]!;
    const rows = Array.from({ length: 64 }, (_, i) => ({ ...row, bar: i + 1, startSeconds: i * 2, events: i % 8 === 0 ? [{ kind: "drop" as const, bar: i + 1, atSeconds: i * 2, text: "drop at 12.0 s, +8 LU" }] : [] }));
    const text = toText({ ...chords, measured: { ...chords.measured, timeline: rows } });
    // About 3 characters a token for digits and short words: 8k tokens is 24k characters.
    expect(text.length / 3).toBeLessThan(8000);
  });
});
