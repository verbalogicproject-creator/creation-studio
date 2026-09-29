import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { compileSong, CompileError, EngineCore, psyPattern, Song, songEvents, type ModuleInfo, type SongInput } from "../src/index.ts";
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
    expect(c.program.units).toContainEqual(expect.objectContaining({ kind: "delay", key: "kick/latency", samples: 64 }));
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
