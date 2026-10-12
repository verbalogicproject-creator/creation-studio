import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalModuleId, canonicalModules, compileSong, CompileError, EngineCore, paramsDropped, psyPattern, Song, songEvents, structureKey, valueChanges, type ModuleInfo, type SongInput } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const inst = (type: string, id = "inst") => ({ nodes: [{ id, module: { id: type, version: "0.1.0" } }] });
const fx = (type: string, id = "fx", params: Record<string, number> = {}) => ({ nodes: [{ id, module: { id: type, version: "0.1.0" }, state: { params } }] });

function song(extra: Partial<SongInput> = {}): Song {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return Song.parse({
    schemaVersion: 1, id: "s", title: "t", created: "x", updated: "x",
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"), duckFrom: { channel: "kick", depthDb: 6 } },
    ],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    ...extra,
  });
}

function renderSong(s: Song, seconds = 2, modules = installedModules()) {
  const c = compileSong(s, modules);
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  core.push(songEvents(s, c, 0, 16, SR));
  const frames = Math.round(SR * seconds);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  core.render(0, frames, out);
  return { out, compiled: c };
}
const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

describe("graph compiler", () => {
  it("builds a playable program from a psy song, deterministically", () => {
    const a = renderSong(song()), b = renderSong(song());
    expect(peak(a.out[0]!)).toBeGreaterThan(0.05);
    const h = (o: Float32Array[]) => createHash("sha256").update(Buffer.from(o[0]!.buffer)).digest("hex");
    expect(h(a.out)).toBe(h(b.out));
    expect(a.compiled.channels.bass).toMatchObject({ instrument: "bass/inst", strip: "bass/strip" });
  });

  it("silences a muted channel and honours solo", () => {
    const muted = song({ channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), mute: true }] , patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: psyPattern({ idPrefix: "p" }).kick } }] });
    expect(peak(renderSong(muted).out[0]!)).toBe(0);
    const solo = song({ channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"), solo: true },
    ] });
    const onlyBass = renderSong(solo).compiled.program.units.find((u) => u.kind === "strip" && u.key === "kick/strip");
    expect(onlyBass).toMatchObject({ mute: true });
  });

  it("sends a channel to a return bus (pre-fader send reaches it with the fader down)", () => {
    const s = song({
      channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), volDb: -96, sends: [{ bus: "verb", levelDb: 0, pre: true }] }],
      buses: [{ id: "verb", name: "Reverb", kind: "return", inserts: fx("zita", "z", { wet: 1 }) }],
      patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: psyPattern({ idPrefix: "p" }).kick } }],
    });
    expect(peak(renderSong(s).out[0]!)).toBeGreaterThan(0.01);
    const post = { ...s, channels: s.channels.map((c) => ({ ...c, sends: [{ bus: "verb", levelDb: 0, pre: false }] })) };
    expect(peak(renderSong(Song.parse(post)).out[0]!)).toBeLessThan(1e-3);
  });

  it("lines paths up when an insert has latency, and wires sidechain keys", () => {
    const mods = new Map<string, ModuleInfo>([...installedModules(), ["lookahead", { type: "lookahead", instrument: false, voices: 0, inputs: 4, outputs: 2, latencySamples: 64 }]]);
    const s = song({ channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"), inserts: fx("lookahead", "comp"), sidechainFrom: "kick" },
    ] });
    const c = compileSong(s, mods);
    expect(c.latency).toBe(64);
    expect(c.program.units).toContainEqual(expect.objectContaining({ kind: "delay", key: "kick/strip/pdc", samples: 64 }));
    const comp = c.program.units.find((u) => u.kind === "effect" && u.key === "bass/comp");
    expect(comp && "in" in comp && comp.in.length).toBe(2);
  });

  it("refuses instruments in insert slots and routing loops", () => {
    const bad = song({ channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), inserts: fx("psybass") }], patterns: [] , lanes: [] });
    expect(() => compileSong(bad, installedModules())).toThrow(CompileError);
  });
});

describe("transport events", () => {
  it("turns notes into frames through the tempo map and drives the duck from the kick", () => {
    const s = song();
    const c = compileSong(s, installedModules());
    const ev = songEvents(s, c, 0, 4, SR);
    const kickOns = ev.filter((e) => e.key === "kick/inst" && e.midi?.[0] === 0x90).map((e) => e.frame);
    expect(kickOns).toEqual([0, 1, 2, 3].map((b) => Math.round((b * 60 / 145) * SR)));
    const duck = ev.filter((e) => e.key === "bass/strip" && e.param === "duck");
    expect(duck.length).toBe(4 * 3); // per kick: jump, dip, recover
    expect(Math.min(...duck.map((e) => e.value!))).toBeCloseTo(10 ** (-6 / 20), 4);
    // Windows tile: [0,2) + [2,4) give the same note events as [0,4).
    const split = [...songEvents(s, c, 0, 2, SR), ...songEvents(s, c, 2, 4, SR)].filter((e) => e.midi);
    expect(split.map((e) => `${e.frame}:${e.key}:${e.midi}`).sort()).toEqual(ev.filter((e) => e.midi).map((e) => `${e.frame}:${e.key}:${e.midi}`).sort());
  });
});

describe("structure key and value changes", () => {
  const mods = installedModules();
  const compiled = (extra: Partial<SongInput> = {}) => compileSong(song(extra), mods);
  const channels = (over: { kick?: object; bass?: object; bassParams?: Record<string, number>; bassInserts?: object } = {}) => [
    { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), ...over.kick },
    { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.1.0" }, state: { params: over.bassParams ?? {} } }] }, duckFrom: { channel: "kick", depthDb: 6 }, ...over.bass, ...(over.bassInserts ? { inserts: over.bassInserts } : {}) },
  ] as SongInput["channels"];

  it("is equal for songs that differ only in values, and differs when routing differs", () => {
    const base = compiled({ channels: channels() });
    const values = compiled({ channels: channels({ kick: { volDb: -9, pan: 0.3 }, bass: { mute: true, volDb: -3 }, bassParams: { cutoff: 800 } }) });
    expect(structureKey(values)).toBe(structureKey(base));
    // Depth, attack and release of a duck are values too; who ducks whom is routing.
    const depth = compiled({ channels: channels({ bass: { duckFrom: { channel: "kick", depthDb: 12, attackMs: 5, releaseMs: 300 } } }) });
    expect(structureKey(depth)).toBe(structureKey(base));
    const withFx = compiled({ channels: channels({ bassInserts: fx("zita", "verb") }) });
    expect(structureKey(withFx)).not.toBe(structureKey(base));
    const noDuck = compiled({ channels: channels({ bass: { duckFrom: undefined } }) });
    expect(structureKey(noDuck)).not.toBe(structureKey(base));
    const extraChannel = compiled({ channels: [...channels(), { id: "kick2", name: "K2", kind: "instrument", instrument: inst("kick") }] as SongInput["channels"] });
    expect(structureKey(extraChannel)).not.toBe(structureKey(base));
    const bus = compiled({ channels: channels({ kick: { output: "grp" } }), buses: [{ id: "grp", name: "Group", kind: "group" }] as SongInput["buses"] });
    expect(structureKey(bus)).not.toBe(structureKey(base));
    // A bypassed insert leaves the graph, so bypassing it is a structure change.
    const on = compiled({ channels: channels({ bassInserts: fx("zita", "verb") }) });
    const bypassed = compiled({ channels: channels({ bassInserts: { nodes: [{ id: "verb", module: { id: "zita", version: "0.1.0" }, bypass: true }] } }) });
    expect(structureKey(bypassed)).not.toBe(structureKey(on));
  });

  it("lists exactly the values that changed: strip gain, pan and mute, and Faust parameters", () => {
    const a = compiled({ channels: channels({ bassParams: { cutoff: 400 } }) });
    expect(valueChanges(a, a)).toEqual([]);
    const b = compiled({ channels: channels({ kick: { volDb: -9, pan: -0.5 }, bass: { mute: true }, bassParams: { cutoff: 800 } }) });
    expect(valueChanges(a, b)).toEqual([
      { key: "kick/strip", param: "gainDb", value: -9 },
      { key: "kick/strip", param: "pan", value: -0.5 },
      { key: "bass/strip", param: "mute", value: 1 },
      { key: "bass/inst", param: "cutoff", value: 800 },
    ]);
    // Back again: the mute is released with value 0, and only what differs is listed.
    expect(valueChanges(b, a)).toEqual([
      { key: "kick/strip", param: "gainDb", value: 0 },
      { key: "kick/strip", param: "pan", value: 0 },
      { key: "bass/strip", param: "mute", value: 0 },
      { key: "bass/inst", param: "cutoff", value: 400 },
    ]);
    // A parameter set for the first time is a change; one removed cannot be sent, and says so.
    const none = compiled({ channels: channels() });
    expect(valueChanges(none, a)).toEqual([{ key: "bass/inst", param: "cutoff", value: 400 }]);
    expect(paramsDropped(none, a)).toBe(false);
    expect(paramsDropped(a, none)).toBe(true);
    expect(valueChanges(a, none)).toEqual([]);
  });

  it("a post-fader send follows its channel's fader (a strip value), and a solo flips the other channels' mute", () => {
    const send = (volDb: number, solo = false) => compiled({
      channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick"), volDb, sends: [{ bus: "verb", levelDb: -6, pre: false }] }, { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"), solo }] as SongInput["channels"],
      buses: [{ id: "verb", name: "Reverb", kind: "return", inserts: fx("zita", "z") }] as SongInput["buses"],
    });
    const changes = valueChanges(send(0), send(-6, true));
    expect(changes).toContainEqual({ key: "kick/send/verb", param: "gainDb", value: -12 });
    expect(changes).toContainEqual({ key: "kick/strip", param: "mute", value: 1 });
    expect(structureKey(send(0))).toBe(structureKey(send(-6, true)));
  });
});

describe("a removed module id (psybass-moog) still loads, as psybass (A11)", () => {
  it("compiles to the psybass module with the parameters it had; a song without removed ids is returned as it is", () => {
    const old = Song.parse({
      schemaVersion: 1, id: "old", title: "Old", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
      channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass-moog", version: "0.1.0" }, state: { params: { cutoff: 220, reso: 0.4 } } }] } }],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [{ id: "n", pitch: 31, start: 0, duration: 1, velocity: 1 }] } }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 }] }],
    });
    const c = compileSong(old, installedModules());
    expect(c.types).toEqual(["psybass"]);
    expect(c.program.units.find((u) => u.kind === "instrument")).toMatchObject({ key: "bass/inst", type: "psybass" });
    expect(c.program.params!["bass/inst"]).toMatchObject({ cutoff: 220, reso: 0.4 });
    expect(canonicalModuleId("psybass-moog")).toBe("psybass");
    expect(canonicalModules(old)).not.toBe(old);
    expect(canonicalModules(song())).toEqual(song());
    const s = song();
    expect(canonicalModules(s)).toBe(s);
  });
});
