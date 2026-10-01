// The recorder, tap tempo and the MIDI message parser (A13): pure helpers for playing and recording.
import { describe, expect, it } from "vitest";
import { parseMidiMessage, Recorder, tapTempo } from "../src/index.ts";

describe("Recorder", () => {
  it("as played: strength 0 keeps the start and the length; a note-on after the off is a second note", () => {
    const r = new Recorder({ grid: 0.25, strength: 0 });
    r.noteOn(60, 0.8, 1.13); r.noteOff(60, 1.55);
    r.noteOn(64, 0.5, 2.07); r.noteOff(64, 2.2);
    const { add, remove } = r.stop(3);
    expect(remove).toEqual([]);
    expect(add.map((n) => [n.pitch, +n.start.toFixed(3), +n.duration.toFixed(3)])).toEqual([[60, 1.13, 0.42], [64, 2.07, 0.13]]);
    expect(add[0]).toMatchObject({ velocity: 0.8, slide: false, accent: false });
  });
  it("quantises toward the grid by the strength: 1 on it, 0.5 half way", () => {
    const at = (strength: number) => { const r = new Recorder({ grid: 0.25, strength }); r.noteOn(60, 1, 1.08); r.noteOff(60, 1.4); return r.stop(2).add[0]!.start; };
    expect(at(1)).toBeCloseTo(1, 6);
    expect(at(0.5)).toBeCloseTo(1.04, 3);
    expect(at(0)).toBeCloseTo(1.08, 3);
  });
  it("keeps the length played, never shorter than the minimum; the short gate gives every note the same length", () => {
    const r = new Recorder({ grid: 0.25, minLength: 0.1 });
    r.noteOn(60, 1, 0); r.noteOff(60, 0.01); r.noteOn(62, 1, 1); r.noteOff(62, 1.9);
    expect(r.result().add.map((n) => n.duration)).toEqual([0.1, 0.9]);
    const g = new Recorder({ grid: 0.25, fixedLength: 0.15 });
    g.noteOn(60, 1, 0); g.noteOff(60, 0.7); g.noteOn(62, 1, 1); g.noteOff(62, 1.2);
    expect(g.result().add.map((n) => n.duration)).toEqual([0.15, 0.15]);
  });
  it("takes the latency off every time (ms at the tempo): taps 100 ms late at 120 BPM are 0.2 beat late", () => {
    const r = new Recorder({ latencyMs: 100, bpm: 120 });
    r.noteOn(60, 1, 2.2); r.noteOff(60, 2.7);
    const n = r.stop(3).add[0]!;
    expect(n.start).toBeCloseTo(2, 3);
    expect(n.duration).toBeCloseTo(0.5, 3); // the length is untouched
  });
  it("a note held when the take stops ends at the stop; one left out without a stop beat", () => {
    const r = new Recorder({});
    r.noteOn(60, 1, 1);
    expect(r.result().add).toEqual([]);
    expect(r.heldCount).toBe(1);
    const n = r.stop(2.5).add[0]!;
    expect(n.start).toBe(1);
    expect(n.duration).toBe(1.5);
    expect(r.heldCount).toBe(0);
  });
  it("the loop: playback beats past the loop end fold into it; a note held across the loop end is cut there, not wrapped", () => {
    const loop = { enabled: true, start: 0, end: 4 };
    const r = new Recorder({ loop, lengthBeats: 4 });
    r.noteOn(60, 1, 5.5); r.noteOff(60, 5.9); // the second pass: beat 1.5
    r.noteOn(62, 1, 7.5); r.noteOff(62, 8.5); // starts at 3.5, runs one beat past the loop end: cut at 4
    const a = r.result().add;
    expect(a.map((n) => [n.pitch, n.start, n.duration])).toEqual([[60, 1.5, 0.4], [62, 3.5, 0.5]]);
  });
  it("a loop that does not start at 0 folds into the song, and the pattern origin is taken off", () => {
    const r = new Recorder({ loop: { enabled: true, start: 4, end: 8 }, origin: 4, lengthBeats: 4 });
    r.noteOn(60, 1, 9.25); r.noteOff(60, 9.5); // playback 9.25 is song 5.25 (the loop 4..8), pattern beat 1.25
    expect(r.result().add[0]!.start).toBeCloseTo(1.25, 6);
  });
  it("overdub: a new note replaces an existing one of the same pitch within half a grid step; other pitches and farther starts stay", () => {
    const existing = [{ id: "a", pitch: 60, start: 1 }, { id: "b", pitch: 62, start: 1 }, { id: "c", pitch: 60, start: 1.5 }, { id: "d", pitch: 60, start: 2 }];
    const r = new Recorder({ grid: 0.5, strength: 0, existing });
    r.noteOn(60, 1, 1.2); r.noteOff(60, 1.3); // within 0.25 of 1 -> replaces a
    r.noteOn(60, 1, 1.9); r.noteOff(60, 2); // within 0.25 of 2 -> replaces d
    const res = r.stop(3);
    expect(res.remove.sort()).toEqual(["a", "d"]);
    expect(res.add).toHaveLength(2);
    expect(res.add.every((n) => !existing.some((e) => e.id === n.id))).toBe(true); // new ids never collide
  });
  it("a second pass over the loop replaces the first pass's note at the same place (overdub within the take)", () => {
    const r = new Recorder({ loop: { enabled: true, start: 0, end: 4 }, lengthBeats: 4, grid: 0.25 });
    r.noteOn(60, 0.4, 1.02); r.noteOff(60, 1.2);
    r.noteOn(60, 0.9, 5.01); r.noteOff(60, 5.2);
    const a = r.stop(6).add;
    expect(a).toHaveLength(1);
    expect(a[0]!.velocity).toBe(0.9);
  });
  it("a start that rounds up to the end of the pattern is the first beat of the pattern", () => {
    const r = new Recorder({ grid: 0.25, lengthBeats: 4 });
    r.noteOn(60, 1, 3.95); r.noteOff(60, 4.1);
    const n = r.stop(5).add[0]!;
    expect(n.start).toBe(0);
    expect(n.duration).toBeLessThanOrEqual(4);
  });
  it("the result can be read mid-take and again at the end", () => {
    const r = new Recorder({});
    r.noteOn(60, 1, 0); r.noteOff(60, 1);
    expect(r.result().add).toHaveLength(1);
    r.noteOn(62, 1, 2); r.noteOff(62, 3);
    expect(r.result().add).toHaveLength(2);
    expect(r.stop(4).add).toHaveLength(2);
    expect(r.result().add).toHaveLength(0);
  });
});

describe("Recorder with note repeat", () => {
  it("a held note with repeat on is the press, ending where the first repeat falls, and one short note per grid line", () => {
    const r = new Recorder({});
    r.setRepeat(240); // 1/16
    r.noteOn(36, 0.8, 1.1); r.noteOff(36, 2.1);
    const a = r.stop(3).add;
    expect(a.map((n) => [+n.start.toFixed(3), +n.duration.toFixed(3)])).toEqual([[1.1, 0.15], [1.25, 0.125], [1.5, 0.125], [1.75, 0.125], [2, 0.125]]);
    expect(a.every((n) => n.velocity === 0.8)).toBe(true);
  });
  it("the pressure at each repeat gives its velocity; a note pressed before the repeat was switched on does not repeat", () => {
    const r = new Recorder({});
    r.noteOn(40, 0.3, 0); // no repeat
    r.setRepeat(240);
    r.noteOn(36, 0.3, 1.1);
    r.pressure(36, 0.9, 1.6);
    r.noteOff(36, 2.1); r.noteOff(40, 2.1);
    const a = r.stop(3).add;
    expect(a.filter((n) => n.pitch === 40)).toHaveLength(1);
    const at = (b: number) => a.find((n) => n.pitch === 36 && Math.abs(n.start - b) < 1e-6)!.velocity;
    expect(at(1.25)).toBe(0.3);
    expect(at(1.5)).toBe(0.3);
    expect(at(1.75)).toBe(0.9);
  });
  it("repeats land on the grid even when quantising is off, fold into the loop, and a released-too-early note makes no repeats", () => {
    const r = new Recorder({ loop: { enabled: true, start: 0, end: 4 }, lengthBeats: 4 });
    r.setRepeat(480);
    r.noteOn(36, 1, 4.9); r.noteOff(36, 5.1); // playback 4.9..5.1: a repeat at 5.0 (song 1.0)
    r.noteOn(38, 1, 6.1); r.noteOff(38, 6.2); // no grid line inside: a plain note
    const a = r.stop(7).add;
    expect(a.filter((n) => n.pitch === 36).map((n) => +n.start.toFixed(3))).toEqual([0.9, 1]);
    expect(a.filter((n) => n.pitch === 38)).toHaveLength(1);
  });
});

describe("tapTempo", () => {
  const taps = (bpm: number, n: number, jitter = 0, t0 = 1000) => { let seed = 5; return Array.from({ length: n }, (_, i) => { seed = (seed * 1664525 + 1013904223) >>> 0; return t0 + (i * 60000) / bpm + (seed / 4294967296 - 0.5) * 2 * jitter; }); };
  it("needs three taps", () => {
    expect(tapTempo([])).toBeUndefined();
    expect(tapTempo([0, 500])).toBeUndefined();
    expect(tapTempo([0, 500, 1000])).toBe(120);
  });
  it("finds the tempo of jittered taps (up to 30 ms) within 2 %, from 60 to 200 BPM", () => {
    for (const bpm of [60, 90, 120, 145, 174, 200]) {
      const t = tapTempo(taps(bpm, 8, 30))!;
      expect(Math.abs(t / bpm - 1)).toBeLessThan(0.02);
    }
  });
  it("the median shrugs off one wild tap", () => {
    const t = taps(120, 8);
    t[4] += 220;
    expect(Math.abs(tapTempo(t)! / 120 - 1)).toBeLessThan(0.02);
  });
  it("starts over after 2 s of silence: only the taps after the gap count", () => {
    const early = taps(100, 6, 0, 0), late = taps(150, 5, 0, 20000);
    expect(tapTempo([...early, ...late])).toBeCloseTo(150, 0);
    expect(tapTempo([...early, 30000, 30400])).toBeUndefined(); // two taps after the gap: not enough yet
  });
  it("answers only between 40 and 240 BPM", () => {
    expect(tapTempo([0, 2000, 4000])).toBeUndefined(); // 30 BPM
    expect(tapTempo([0, 200, 400])).toBeUndefined(); // 300 BPM
    expect(tapTempo([0, 1400, 2800])).toBeCloseTo(42.9, 1);
  });
});

describe("parseMidiMessage", () => {
  it("note-on, with velocity 0 as note-off, note-off, and the channel kept", () => {
    expect(parseMidiMessage([0x93, 60, 100])).toEqual({ type: "noteOn", channel: 3, note: 60, velocity: 100 });
    expect(parseMidiMessage([0x93, 60, 0])).toEqual({ type: "noteOff", channel: 3, note: 60, velocity: 0 });
    expect(parseMidiMessage([0x85, 61, 40])).toEqual({ type: "noteOff", channel: 5, note: 61, velocity: 40 });
    expect(parseMidiMessage(new Uint8Array([0x99, 36, 127]))).toMatchObject({ type: "noteOn", channel: 9 });
  });
  it("control change, pitch bend (centre 0, ends -1 and 1), aftertouch", () => {
    expect(parseMidiMessage([0xb0, 1, 64])).toEqual({ type: "cc", channel: 0, controller: 1, value: 64 });
    expect(parseMidiMessage([0xe0, 0, 64])).toMatchObject({ type: "pitchbend", raw: 8192, value: 0 });
    expect(parseMidiMessage([0xe2, 0, 0])).toMatchObject({ type: "pitchbend", channel: 2, raw: 0, value: -1 });
    expect((parseMidiMessage([0xe0, 127, 127]) as { value: number }).value).toBe(1);
    expect(parseMidiMessage([0xa0, 60, 33])).toEqual({ type: "aftertouch", channel: 0, note: 60, pressure: 33 });
    expect(parseMidiMessage([0xd1, 50])).toEqual({ type: "aftertouch", channel: 1, pressure: 50 });
  });
  it("realtime messages, other messages, and truncated ones", () => {
    expect(parseMidiMessage([0xf8])).toEqual({ type: "clock" });
    expect(parseMidiMessage([0xfa])).toEqual({ type: "start" });
    expect(parseMidiMessage([0xfb])).toEqual({ type: "continue" });
    expect(parseMidiMessage([0xfc])).toEqual({ type: "stop" });
    expect(parseMidiMessage([0xfe])).toEqual({ type: "other", status: 0xfe });
    expect(parseMidiMessage([0xc0, 5])).toEqual({ type: "other", status: 0xc0 });
    expect(parseMidiMessage([0x90, 60])).toEqual({ type: "other", status: 0x90 });
    expect(parseMidiMessage([])).toEqual({ type: "other", status: 0 });
  });
});
