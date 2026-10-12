// A pack's MIDI file as a drum pattern (P3.2): the file is generated here (a tiny General MIDI drum loop, never a real pack's file), read through a fake fetch, mapped, loaded as
// ONE new pattern that undoes, and heard on the kit without touching the song.
import { describe, expect, it } from "vitest";
import { drumPatternPlan, loadDrumPatternCommands, patternName, previewHits, previewPattern, readPackMidi } from "./packmidi.ts";
import { packMidiUrl } from "./packs.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { padNote } from "./drumkit.ts";

const vlq = (n: number) => { const out = [n & 0x7f]; while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80); return out; };
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const str = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** One bar of 4/4 at ppq 96 on channel 10: kick on 1 and 3 (36), snare on 2 and 4 (38), closed hats on every 8th (42), a tom (45, played as perc) and a note outside the drum range (20). */
function fixtureBytes(): Uint8Array {
  const hits: [number, number][] = [[0, 36], [96, 38], [192, 36], [288, 38], [0, 42], [48, 42], [96, 42], [144, 42], [192, 42], [240, 42], [288, 42], [336, 42], [96, 45], [48, 20]];
  const events = hits.flatMap(([t, n]) => [[t, [0x99, n, 100]], [t + 12, [0x89, n, 0]]] as [number, number[]][]).sort((a, b) => a[0] - b[0]);
  let last = 0;
  const body = events.flatMap(([t, b]) => { const d = t - last; last = t; return [...vlq(d), ...b]; }).concat([...vlq(384 - last), 0xff, 0x2f, 0]);
  return new Uint8Array([...str("MThd"), ...u32(6), ...u16(0), ...u16(1), ...u16(96), ...str("MTrk"), ...u32(body.length), ...body]);
}
const packFetch = (bytes: Uint8Array, status = 200) => {
  const urls: string[] = [];
  return { urls, f: (u: string) => (urls.push(u), Promise.resolve(new Response(status === 200 ? (bytes as BodyInit) : "{}", { status }))) };
};

describe("a pack's MIDI file as a drum pattern", () => {
  it("is read in place through the pack's MIDI route (a GET that reads), and a bad file or answer is a plain error", async () => {
    const a = packFetch(fixtureBytes());
    const m = await readPackMidi("p1", "HAT PATTERNS/pattern 1.mid", a.f);
    expect(a.urls).toEqual([packMidiUrl("p1", "HAT PATTERNS/pattern 1.mid")]);
    expect(m.tracks[0]!.notes.length).toBe(14);
    await expect(readPackMidi("p1", "x.mid", packFetch(new Uint8Array([1, 2, 3])).f)).rejects.toThrow(/not a MIDI file/);
    await expect(readPackMidi("p1", "x.mid", packFetch(new Uint8Array(), 404).f)).rejects.toThrow(/404/);
    expect(patternName("HAT PATTERNS/pattern 1.mid")).toBe("pattern 1");
  });

  it("maps the known notes onto the kick and the kit's pads, and lists the notes that are not drum notes", async () => {
    const song = createSynthStore(psyTemplate()).getState().song;
    const plan = drumPatternPlan(song, await readPackMidi("p1", "a.mid", packFetch(fixtureBytes()).f))!;
    expect(plan.pattern.lengthBeats).toBe(4);
    expect(plan.pattern.notes.kick.map((n) => n.start)).toEqual([0, 2]);
    const pads = (pad: number) => plan.pattern.notes.drums.filter((n) => n.pitch === padNote(pad)).map((n) => n.start);
    expect(pads(1)).toEqual([1, 3]); // snare
    expect(pads(3)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]); // closed hat
    expect(pads(8)).toEqual([0.5, 1]); // perc: the tom (45) and the stray note (20)
    expect(plan.unmappedText).toEqual([expect.stringContaining("note 20")]);
    expect(plan.hits).toBe(14);
  });

  it("loads as ONE new pattern placed after the last block (kick and kit notes), in one undo step", async () => {
    const s = createSynthStore(psyTemplate());
    const before = s.getState().song;
    const plan = drumPatternPlan(before, await readPackMidi("p1", "a.mid", packFetch(fixtureBytes()).f))!;
    const made = loadDrumPatternCommands(before, "drums", plan, "pattern 1")!;
    expect(s.getState().edit("Load the drum pattern pattern 1", made.commands)).toBe(true);
    const song = s.getState().song;
    const p = song.patterns.find((x) => x.id === made.id)!;
    expect(p.kind === "midi" && p.name).toBe("pattern 1");
    if (p.kind !== "midi") throw new Error("midi");
    expect(p.lengthBeats).toBe(4);
    expect(p.notes["drums"]!.length).toBe(plan.pattern.notes.drums.length);
    expect(Object.keys(p.notes).length).toBe(2);
    expect(song.lanes.some((l) => l.blocks.some((b) => b.pattern === made.id))).toBe(true);
    expect(song.patterns.length).toBe(before.patterns.length + 1);
    expect(s.getState().undoStack).toHaveLength(1);
    s.getState().undo();
    expect(s.getState().song.patterns.length).toBe(before.patterns.length);
    expect(loadDrumPatternCommands(before, "no-such", plan, "x")).toBeUndefined();
  });

  it("plays on the kit without changing the song, and stops what has not sounded yet", async () => {
    const s = createSynthStore(psyTemplate());
    const song = s.getState().song;
    const plan = drumPatternPlan(song, await readPackMidi("p1", "a.mid", packFetch(fixtureBytes()).f))!;
    const hits = previewHits(song, "drums", plan);
    expect(hits.length).toBe(14);
    const timers: { fn: () => void; ms: number; live: boolean }[] = [];
    const played: number[] = [];
    let done = 0;
    const stop = previewPattern(hits, 120, 4, (h) => played.push(h.start), { set: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; }, clear: (h) => { (h as { live: boolean }).live = false; } }, () => done++);
    expect(timers.find((t) => t.ms === 0)).toBeDefined();
    expect(Math.max(...timers.map((t) => t.ms))).toBe(2000); // 4 beats at 120 bpm
    for (const t of timers.slice(0, 3)) t.fn();
    stop();
    expect(timers.filter((t) => t.live)).toHaveLength(0);
    expect(played).toHaveLength(3);
    expect(done).toBe(0);
    expect(s.getState().song).toBe(song);
    expect(s.getState().undoStack).toHaveLength(0);
  });
});
