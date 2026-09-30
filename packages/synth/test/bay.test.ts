// The patch bay: cables live in the song, name real things, never target themselves, and never loop.
import { describe, expect, it } from "vitest";
import { applyCommands, Song, validateSong, psyPattern } from "../src/index.ts";

const inst = (type: string, macros: unknown[] = []) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, state: { params: {}, data: {} } }], macros });
const base = () => {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return {
    schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass", [{ id: "m1", name: "Macro 1", value: 0, targets: [] }]), inserts: { nodes: [{ id: "eq", module: { id: "eq3", version: "0.1.0" } }] }, sends: [{ bus: "verb", levelDb: -12 }] },
    ],
    buses: [{ id: "verb", name: "Reverb", kind: "return" }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16 }] }],
    surface: { controls: [{ id: "s1", type: "slider", x: 0, y: 0 }, { id: "xy", type: "xy", x: 1, y: 0, w: 2, h: 2 }] },
    connections: [] as unknown[],
  };
};
const errors = (song: unknown) => validateSong(song).problems.filter((p) => p.severity === "error").map((p) => p.message);

describe("the patch bay", () => {
  it("accepts cables from a control, a macro, a note, a meter and the song to instruments, inserts, strips and sends", () => {
    const s = base();
    s.connections = [
      { id: "c1", source: { kind: "control", ref: "s1" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 200, max: 4000 },
      { id: "c2", source: { kind: "control", ref: "xy", axis: "y" }, target: { kind: "insert", owner: "bass", node: "eq", param: "high_gain" }, min: -6, max: 6, mode: "set" },
      { id: "c3", source: { kind: "note", channel: "bass", ref: "velocity" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 0, max: 1500 },
      { id: "c4", source: { kind: "meter", channel: "kick", ref: "level" }, target: { kind: "strip", owner: "bass", param: "volDb" }, min: 0, max: -6, smoothMs: 20 },
      { id: "c5", source: { kind: "song", ref: "section" }, target: { kind: "strip", owner: "bass", param: "sendLevel", bus: "verb" }, min: -30, max: -6 },
      { id: "c6", source: { kind: "control", ref: "s1" }, target: { kind: "macro", channel: "bass", ref: "m1" }, min: 0, max: 1 },
    ];
    const r = validateSong(s);
    expect(errors(s)).toEqual([]);
    expect(r.song!.connections[0]!.mode).toBe("add");
    expect(r.song!.connections[0]!.depth).toBe(1);
  });
  it("refuses cables to things that don't exist", () => {
    const s = base();
    s.connections = [
      { id: "c1", source: { kind: "control", ref: "nope" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 0, max: 1 },
      { id: "c2", source: { kind: "control", ref: "s1" }, target: { kind: "insert", owner: "bass", node: "comp", param: "mix" }, min: 0, max: 1 },
      { id: "c3", source: { kind: "control", ref: "s1" }, target: { kind: "strip", owner: "bass", param: "sendLevel" }, min: 0, max: 1 },
    ];
    const e = errors(s);
    expect(e.some((m) => /control nope/.test(m))).toBe(true);
    expect(e.some((m) => /insert comp/.test(m))).toBe(true);
    expect(e.some((m) => /names no bus/.test(m))).toBe(true);
  });
  it("refuses a cable that targets its own source, and a loop through a macro", () => {
    const s = base();
    s.connections = [{ id: "self", source: { kind: "control", ref: "s1" }, target: { kind: "control", ref: "s1" }, min: 0, max: 1 }];
    expect(errors(s).some((m) => /its own source/.test(m))).toBe(true);
    const loop = base();
    loop.connections = [
      { id: "a", source: { kind: "control", ref: "s1" }, target: { kind: "macro", channel: "bass", ref: "m1" }, min: 0, max: 1 },
      { id: "b", source: { kind: "macro", channel: "bass", ref: "m1" }, target: { kind: "control", ref: "s1" }, min: 0, max: 1 },
    ];
    expect(errors(loop).some((m) => /loop/.test(m))).toBe(true);
  });
  it("the schema refuses structural targets: there is no way to cable the tempo, a sample or a pattern", () => {
    const s = base();
    s.connections = [{ id: "x", source: { kind: "control", ref: "s1" }, target: { kind: "tempo" }, min: 100, max: 160 }];
    expect(validateSong(s).song).toBeNull();
  });
  it("cables and surface controls are edited through commands like everything else", () => {
    const song = Song.parse(base());
    const r = applyCommands(song, [
      { op: "add", coll: "surface/controls", item: { id: "k1", type: "knob", x: 0, y: 1 } },
      { op: "add", coll: "connections", item: { id: "c1", source: { kind: "control", ref: "k1" }, target: { kind: "instrument", channel: "bass", param: "reso" }, min: 0, max: 0.8 } },
    ]);
    expect(r.song.surface.controls.map((c) => c.id)).toEqual(["s1", "xy", "k1"]);
    expect(r.song.connections).toHaveLength(1);
    const back = applyCommands(r.song, r.inverse);
    expect(back.song.connections).toHaveLength(0);
    expect(back.song.surface.controls).toHaveLength(2);
  });
});
