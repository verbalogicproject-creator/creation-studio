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
  it("a painted shape is a source: layers by id, y always, z only when painted; its clock names a real channel", () => {
    const s = base() as ReturnType<typeof base> & { shapes: unknown[] };
    s.shapes = [{ id: "sh1", name: "Wobble", lengthBeats: 4, layers: [
      { id: "red", colour: "red", points: [{ beat: 0, value: 0 }, { beat: 2, value: 1, tension: 0.5 }, { beat: 4, value: 0 }], z: [{ beat: 0, value: 0.2 }, { beat: 4, value: 0.9 }] },
      { id: "blue", colour: "blue", points: [{ beat: 0, value: 0.5, curve: "hold" }, { beat: 1, value: 1, curve: "hold" }] },
    ] }];
    s.connections = [
      { id: "c1", source: { kind: "shape", ref: "sh1", layer: "red" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 200, max: 4000 },
      { id: "c2", source: { kind: "shape", ref: "sh1", layer: "red", axis: "z" }, target: { kind: "instrument", channel: "bass", param: "reso" }, min: 0, max: 0.8 },
    ];
    const ok = validateSong(s);
    expect(errors(s)).toEqual([]);
    expect(ok.song!.shapes[0]!.clock).toEqual({ kind: "song", mode: "loop", start: 0 });
    expect(ok.song!.connections[0]!.source).toMatchObject({ kind: "shape", axis: "y" });
    s.connections = [{ id: "c3", source: { kind: "shape", ref: "sh1", layer: "blue", axis: "z" }, target: { kind: "instrument", channel: "bass", param: "reso" }, min: 0, max: 0.8 }];
    expect(errors(s).some((m) => /has none painted/.test(m))).toBe(true);
    s.connections = [{ id: "c4", source: { kind: "shape", ref: "sh1", layer: "green" }, target: { kind: "instrument", channel: "bass", param: "reso" }, min: 0, max: 0.8 }];
    expect(errors(s).some((m) => /layer green/.test(m))).toBe(true);
    s.connections = [];
    (s.shapes[0] as { clock: unknown }).clock = { kind: "note", channel: "nope" };
    expect(errors(s).some((m) => /restarts on the notes of nope/.test(m))).toBe(true);
    (s.shapes[0] as { clock: unknown }).clock = { kind: "note", channel: "bass" };
    (s.shapes[0] as { layers: { points: unknown[] }[] }).layers[0]!.points.push({ beat: 9, value: 1 });
    expect(errors(s).some((m) => /past the shape's end/.test(m))).toBe(true);
  });
  it("shapes are a collection: added, repainted and removed through commands", () => {
    const song = Song.parse(base());
    const r = applyCommands(song, [
      { op: "add", coll: "shapes", item: { id: "sh1", name: "Ramp", lengthBeats: 2, layers: [{ id: "a", points: [{ beat: 0, value: 0 }, { beat: 2, value: 1 }] }] } },
      { op: "add", coll: "surface/controls", item: { id: "t1", type: "shape", shape: "sh1", x: 0, y: 2, w: 2 } },
    ]);
    expect(r.song.shapes[0]!.layers[0]!.colour).toBe("amber");
    const repaint = applyCommands(r.song, [{ op: "update", coll: "shapes", id: "sh1", patch: { layers: [{ id: "a", points: [{ beat: 0, value: 1 }, { beat: 2, value: 0 }] }] } }]);
    expect(repaint.song.shapes[0]!.layers[0]!.points[0]!.value).toBe(1);
    expect(applyCommands(repaint.song, repaint.inverse).song.shapes[0]!.layers[0]!.points[0]!.value).toBe(0);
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
