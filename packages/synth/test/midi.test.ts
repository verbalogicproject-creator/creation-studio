import { describe, expect, it } from "vitest";
import { readMidi, writeMidi, type MidiTrack } from "../src/midi.ts";

const g = (n: number) => n / 960;

const lead: MidiTrack = {
  name: "Lead", channel: 3, program: 81,
  notes: [
    { id: "n2", pitch: 64, start: g(960 * 2), duration: g(480), velocity: 0.5 },
    { id: "n1", pitch: 60, start: g(17), duration: g(23), velocity: 1 },
    { id: "n3", pitch: 67, start: 1.2345, duration: 0.5, velocity: 0.01 },
  ],
};
const bass: MidiTrack = { name: "Bass", notes: [{ id: "b1", pitch: 36, start: 0, duration: 1, velocity: 0.8 }] };

const be32 = (b: Uint8Array, p: number) => ((b[p]! << 24) | (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!) >>> 0;
const tempo120 = [{ beat: 0, bpm: 120 }];

describe("midi round trip", () => {
  const { bytes, sidecar } = writeMidi({ tracks: [lead, bass], tempos: tempo120, title: "Song" });
  const back = readMidi(bytes, sidecar);

  it("keeps names, channel, program, title, ppq", () => {
    expect(back.title).toBe("Song");
    expect(back.ppq).toBe(960);
    expect(back.tracks.map((t) => t.name)).toEqual(["Lead", "Bass"]);
    expect(back.tracks[0]!.channel).toBe(3);
    expect(back.tracks[0]!.program).toBe(81);
    expect(back.tracks[1]!.program).toBeUndefined();
  });

  it("keeps pitch, position and duration exactly on the 1/960 grid", () => {
    const n1 = back.tracks[0]!.notes.find((n) => n.id === "n1")!;
    expect(n1.pitch).toBe(60);
    expect(n1.start).toBe(17 / 960);
    expect(n1.duration).toBe(23 / 960);
    const n2 = back.tracks[0]!.notes.find((n) => n.id === "n2")!;
    expect(n2.start).toBe(2);
    expect(n2.duration).toBe(0.5);
    // Off-grid input snaps to the nearest 1/960.
    const n3 = back.tracks[0]!.notes.find((n) => n.id === "n3")!;
    expect(n3.start).toBe(Math.round(1.2345 * 960) / 960);
  });

  it("keeps velocity within 1/127 and never writes a zero note-on", () => {
    for (const orig of lead.notes) {
      const n = back.tracks[0]!.notes.find((x) => x.id === orig.id)!;
      expect(Math.abs(n.velocity - orig.velocity)).toBeLessThanOrEqual(1 / 127);
      expect(n.velocity).toBeGreaterThan(0);
    }
  });

  it("restores ids from the sidecar in note-on order, else generates them", () => {
    expect(sidecar.Lead).toEqual(["n1", "n3", "n2"]);
    expect(back.tracks[0]!.notes.map((n) => n.id)).toEqual(["n1", "n3", "n2"]);
    expect(readMidi(bytes).tracks[1]!.notes[0]!.id).toBe("Bass-0");
  });

  it("is deterministic", () => {
    const again = writeMidi({ tracks: [lead, bass], tempos: tempo120, title: "Song" });
    expect(Array.from(again.bytes)).toEqual(Array.from(bytes));
  });
});

describe("tempo and meter", () => {
  it("survives two tempo changes and 7/8", () => {
    const { bytes } = writeMidi({
      tracks: [bass],
      tempos: [{ beat: 0, bpm: 128 }, { beat: 16, bpm: 140 }, { beat: 32.5, bpm: 90 }],
      meters: [{ beat: 0, numerator: 4, denominator: 4 }, { beat: 16, numerator: 7, denominator: 8 }],
    });
    const back = readMidi(bytes);
    expect(back.tempos.map((t) => t.beat)).toEqual([0, 16, 32.5]);
    expect(back.tempos[0]!.bpm).toBe(128);
    expect(back.tempos[1]!.bpm).toBeCloseTo(140, 3);
    expect(back.tempos[2]!.bpm).toBeCloseTo(90, 3);
    expect(back.meters).toEqual([
      { beat: 0, numerator: 4, denominator: 4 },
      { beat: 16, numerator: 7, denominator: 8 },
    ]);
  });
});

describe("ordering", () => {
  it("writes note-off before the same pitch's note-on at one tick", () => {
    const t: MidiTrack = {
      name: "Bass",
      notes: [
        { id: "a", pitch: 40, start: 0, duration: 1, velocity: 0.8 },
        { id: "b", pitch: 40, start: 1, duration: 1, velocity: 0.8 },
      ],
    };
    const { bytes, sidecar } = writeMidi({ tracks: [t], tempos: tempo120 });
    const back = readMidi(bytes, sidecar);
    expect(back.tracks[0]!.notes).toEqual([
      expect.objectContaining({ id: "a", start: 0, duration: 1 }),
      expect.objectContaining({ id: "b", start: 1, duration: 1 }),
    ]);
    // Byte order: note-on, note-off, note-on, note-off for pitch 40.
    const kinds = Array.from(bytes)
      .map((v, i, arr) => (arr[i + 1] === 40 && (v === 0x90 || v === 0x80) ? v : 0))
      .filter(Boolean);
    expect(kinds).toEqual([0x90, 0x80, 0x90, 0x80]);
  });

  it("pairs overlapping same-pitch notes first in, first out", () => {
    const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x03, 0xc0];
    const ev = [
      0, 0x90, 60, 100,
      0x60, 0x90, 60, 90, // second on at tick 96 while the first still sounds
      0x60, 0x80, 60, 0, // off at 192: ends the first note
      0x60, 0x80, 60, 0, // off at 288: ends the second
      0, 0xff, 0x2f, 0,
    ];
    const bytes = Uint8Array.from([...header, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, ev.length, ...ev]);
    const notes = readMidi(bytes).tracks[0]!.notes;
    expect(notes.map((n) => [n.start, n.duration])).toEqual([[0, 192 / 960], [96 / 960, 192 / 960]]);
  });
});

describe("parsing hand-built bytes", () => {
  it("handles running status, velocity-0 note-off, sysex and meta events", () => {
    const ev = [
      0, 0xff, 0x03, 2, 0x41, 0x42, // track name "AB"
      0, 0xf0, 2, 0x7d, 0xf7, // sysex
      0, 0x91, 60, 100, // note on ch 1
      0x10, 62, 90, // running status: second note on
      0x10, 60, 0, // running status, velocity 0: note-off for 60
      0x10, 62, 0, // note-off for 62
      0, 0xff, 0x2f, 0,
    ];
    const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0]; // format 0, ppq 480
    const bytes = Uint8Array.from([...header, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, ev.length, ...ev]);
    const back = readMidi(bytes);
    expect(back.ppq).toBe(480);
    expect(back.tracks).toHaveLength(1);
    const t = back.tracks[0]!;
    expect(t.name).toBe("AB");
    expect(t.channel).toBe(1);
    expect(t.notes.map((n) => [n.pitch, n.start, n.duration])).toEqual([
      [60, 0, 32 / 480],
      [62, 16 / 480, 32 / 480],
    ]);
    expect(t.notes[0]!.velocity).toBeCloseTo(100 / 127, 6);
  });
});

describe("file structure", () => {
  it("has a valid header and consistent track chunk lengths", () => {
    const { bytes } = writeMidi({
      tracks: [lead, bass], tempos: tempo120, meters: [{ beat: 0, numerator: 7, denominator: 8 }], ppq: 480,
    });
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("MThd");
    expect(be32(bytes, 4)).toBe(6);
    expect((bytes[8]! << 8) | bytes[9]!).toBe(1);
    const ntrks = (bytes[10]! << 8) | bytes[11]!;
    expect(ntrks).toBe(3);
    expect((bytes[12]! << 8) | bytes[13]!).toBe(480);
    let p = 14;
    let count = 0;
    while (p < bytes.length) {
      expect(String.fromCharCode(...bytes.subarray(p, p + 4))).toBe("MTrk");
      const len = be32(bytes, p + 4);
      // Every track ends with the end-of-track meta event.
      expect(Array.from(bytes.subarray(p + 8 + len - 3, p + 8 + len))).toEqual([0xff, 0x2f, 0]);
      p += 8 + len;
      count++;
    }
    expect(p).toBe(bytes.length);
    expect(count).toBe(ntrks);
  });

  it("encodes long delta times as variable-length quantities", () => {
    const t: MidiTrack = { name: "T", notes: [{ id: "x", pitch: 60, start: 1000, duration: 1, velocity: 1 }] };
    const back = readMidi(writeMidi({ tracks: [t], tempos: [] }).bytes);
    expect(back.tracks[0]!.notes[0]!.start).toBe(1000);
    expect(back.tempos).toEqual([{ beat: 0, bpm: 120 }]);
  });
});
