// Reading standard MIDI files (task A13) and turning General MIDI drums into a pattern. Fixtures are built here, byte by byte.
import { describe, expect, it } from "vitest";
import { midiToDrumPattern, parseMidi, MidiParseError } from "../src/index.ts";

const vlq = (n: number) => { if (n < 0) throw new Error("negative delta"); const out = [n & 0x7f]; while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80); return out; };
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const str = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** A track from (delta ticks, bytes) pairs. */
const track = (events: [number, number[]][], end = 0) => { const body = events.flatMap(([d, b]) => [...vlq(d), ...b]).concat([...vlq(end), 0xff, 0x2f, 0]); return [...str("MTrk"), ...u32(body.length), ...body]; };
const file = (format: number, ppq: number, tracks: number[][]) => new Uint8Array([...str("MThd"), ...u32(6), ...u16(format), ...u16(tracks.length), ...u16(ppq), ...tracks.flat()]);
const tempo = (bpm: number) => { const us = Math.round(60_000_000 / bpm); return [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]; };

describe("parseMidi", () => {
  it("reads format 1: tempo, time signature, a track name, notes in beats whatever the tempo", () => {
    const conductor = track([[0, tempo(120)], [0, [0xff, 0x58, 4, 3, 2, 24, 8]], [960, tempo(90)]]);
    const notes = track([[0, [0xff, 0x03, 4, ...str("Bass")]], [0, [0x90, 36, 100]], [480, [0x80, 36, 0]], [480, [0x90, 38, 64]], [240, [0x80, 38, 0]]]);
    const m = parseMidi(file(1, 480, [conductor, notes]));
    expect(m.format).toBe(1);
    expect(m.ppq).toBe(480);
    expect(m.tempo).toBeCloseTo(120, 3);
    expect(m.tempos.map((t) => [t.beat, Math.round(t.bpm)])).toEqual([[0, 120], [2, 90]]);
    expect(m.timeSignatures).toEqual([{ beat: 0, numerator: 3, denominator: 4 }]);
    expect(m.tracks[1]!.name).toBe("Bass");
    expect(m.tracks[1]!.notes).toEqual([
      { pitch: 36, start: 0, duration: 1, velocity: 100 / 127, channel: 0 },
      { pitch: 38, start: 2, duration: 0.5, velocity: 64 / 127, channel: 0 },
    ]);
  });
  it("reads format 0 with several channels, running status, and note-on with velocity 0 as the note-off", () => {
    // 0x90 once, then data bytes only (running status); a velocity-0 note-on ends the note
    const t = track([[0, [0x90, 36, 100]], [0, [38, 90]], [96, [36, 0]], [0, [38, 0]], [0, [0x99, 42, 80]], [48, [0x89, 42, 0]]]);
    const m = parseMidi(file(0, 96, [t]));
    expect(m.format).toBe(0);
    const n = m.tracks[0]!.notes;
    expect(n.map((x) => [x.pitch, x.start, x.duration, x.channel])).toEqual([[36, 0, 1, 0], [38, 0, 1, 0], [42, 1, 0.5, 9]].sort((a, b) => (a[1]! as number) - (b[1]! as number) || (a[0]! as number) - (b[0]! as number)));
  });
  it("overlapping notes of one pitch: each note-off closes the oldest open note; a note left open ends with the track", () => {
    const t = track([[0, [0x90, 40, 100]], [48, [0x90, 40, 80]], [48, [0x80, 40, 0]], [48, [0x80, 40, 0]], [0, [0x90, 41, 100]]], 48);
    const n = parseMidi(file(1, 96, [t])).tracks[0]!.notes;
    expect(n.filter((x) => x.pitch === 40).map((x) => [x.start, x.duration])).toEqual([[0, 1], [0.5, 1]]);
    expect(n.find((x) => x.pitch === 41)).toMatchObject({ start: 1.5, duration: 0.5 }); // open until the end of the track (beat 2)
  });
  it("skips sysex, unknown chunks and other events without losing the notes", () => {
    const t = track([[0, [0xf0, 3, 1, 2, 0xf7]], [0, [0xb0, 7, 100]], [0, [0xc0, 5]], [0, [0xe0, 0, 64]], [0, [0x90, 36, 100]], [96, [0x80, 36, 0]]]);
    const unknown = [...str("XXXX"), ...u32(2), 9, 9];
    const m = parseMidi(new Uint8Array([...file(1, 96, [unknown, t])]));
    expect(m.tracks).toHaveLength(1);
    expect(m.tracks[0]!.notes).toHaveLength(1);
  });
  it("refuses what is not a MIDI file or has no beats (SMPTE)", () => {
    expect(() => parseMidi(new Uint8Array([1, 2, 3]))).toThrow(MidiParseError);
    expect(() => parseMidi(new Uint8Array([...str("RIFF"), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toThrow(/Not a MIDI file/);
    const smpte = file(0, 0, [track([])]);
    smpte[12] = 0xe7; smpte[13] = 0x28;
    expect(() => parseMidi(smpte)).toThrow(/SMPTE/);
    expect(() => parseMidi(file(0, 0, [track([])]))).toThrow(/0 ticks/);
  });
  it("a truncated file gives the notes read so far, not a crash", () => {
    const whole = file(1, 96, [track([[0, [0x90, 36, 100]], [96, [0x80, 36, 0]], [0, [0x90, 38, 100]], [96, [0x80, 38, 0]]])]);
    expect(() => parseMidi(whole.subarray(0, whole.length - 9))).not.toThrow();
  });
});

describe("midiToDrumPattern", () => {
  // One bar at 96 ppq: kick on 1 and 3, snare on 2 and 4 (one loud), closed hats on eighths, an open hat, a crash, a tom and a note 90 outside the GM range.
  const hits: [number, number, number][] = [[0, 36, 100], [96, 38, 127], [192, 36, 100], [288, 40, 90], [0, 42, 70], [48, 42, 70], [144, 46, 80], [0, 49, 110], [240, 45, 90], [336, 90, 60], [0, 39, 100]];
  const bytes = () => {
    const abs: [number, number[]][] = hits.flatMap(([t, note, vel]) => [[t, [0x99, note, vel]], [t + 1, [0x89, note, 0]]] as [number, number[]][]).sort((x, y) => x[0] - y[0]);
    let last = 0;
    const ev: [number, number[]][] = abs.map(([t, b]) => { const d = t - last; last = t; return [d, b]; });
    return file(1, 96, [track(ev, 384 - last)]);
  };
  it("sends GM drums to the kick channel and the kit's pads, flags loud hits as accents, and rounds the length up to whole bars", () => {
    const p = midiToDrumPattern(parseMidi(bytes()));
    expect(p.lengthBeats).toBe(4);
    expect(p.notes.kick.map((n) => n.start)).toEqual([0, 2]);
    const pad = (n: number) => p.notes.drums.filter((x) => x.pitch === 35 + n).map((x) => x.start);
    expect(pad(1)).toEqual([1, 3]); // 38 and 40: the snare
    expect(pad(2)).toEqual([0]); // 39: the clap
    expect(pad(3)).toEqual([0, 0.5]); // 42: closed hat
    expect(pad(4)).toEqual([1.5]); // 46: open hat
    expect(pad(5)).toEqual([0]); // 49: crash
    expect(pad(8).sort()).toEqual([2.5, 3.5]); // 45 (a tom) and 90 go to perc
    expect(p.unmapped).toEqual({ 90: 1 }); // the tom is General MIDI percussion (perc, not counted); 90 is outside the range
    expect(p.notes.drums.filter((n) => n.accent).map((n) => [n.pitch, n.start])).toEqual([[36, 1]]); // only the 127 snare reaches the accent threshold
    expect(p.notes.drums.every((n) => n.velocity > 0 && n.velocity <= 1 && n.duration >= 0.05 && !n.slide)).toBe(true);
  });
  it("a hit on the bar line is not enough to make a second bar; a hit after it is", () => {
    const f = parseMidi(file(1, 96, [track([[0, [0x99, 36, 100]], [1, [0x89, 36, 0]], [383, [0x99, 36, 100]], [1, [0x89, 36, 0]], [0, [0x99, 38, 100]], [5, [0x89, 38, 0]]], 0)]));
    expect(midiToDrumPattern(f).lengthBeats).toBe(8);
    const g = parseMidi(file(1, 96, [track([[0, [0x99, 36, 100]], [96, [0x89, 36, 0]]], 288)]));
    expect(midiToDrumPattern(g).lengthBeats).toBe(4); // the file's own end (3 beats of rest) counts, rounded up
    expect(midiToDrumPattern(parseMidi(file(1, 96, [track([[0, [0x99, 36, 100]], [96, [0x89, 36, 0]]], 480)]))).lengthBeats).toBe(8);
  });
  it("two hits of one pad at one time keep the louder; only: sends every note to one pad (a hat loop on C4 and its variations)", () => {
    const f = parseMidi(file(1, 96, [track([[0, [0x90, 60, 50]], [0, [0x90, 60, 100]], [48, [0x80, 60, 0]], [0, [0x80, 60, 0]], [0, [0x90, 56, 90]], [0, [0x80, 56, 0]]], 0)]));
    const p = midiToDrumPattern(f, { only: { pad: 3 } });
    expect(p.notes.drums.map((n) => [n.pitch, n.start])).toEqual([[38, 0], [38, 0.5]]); // the two note-ons of 60 at beat 0 are one hit, the loudest; 56 at beat 0.5 is another
    expect(p.notes.drums[0]!.velocity).toBeCloseTo(100 / 127, 5);
    expect(p.notes.drums[0]!.duration).toBeGreaterThanOrEqual(0.05); // a zero-length note still gets a length
  });
  it("the map and the accent threshold can be changed", () => {
    const p = midiToDrumPattern(parseMidi(bytes()), { map: { 38: { pad: 2 } }, accentAt: 0.5, kickPitch: 36 });
    expect(p.notes.drums.filter((n) => n.pitch === 37).map((n) => n.start)).toContain(1); // 38 now goes to pad 2
    expect(p.notes.kick.every((n) => n.pitch === 36)).toBe(true);
    expect(p.notes.kick.every((n) => n.accent)).toBe(true); // velocity 100/127 = 0.79 >= 0.5
  });
});
