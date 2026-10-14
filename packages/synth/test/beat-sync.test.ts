// The FX wave's host write (2026-10-12): modules in BEAT_SYNCED receive the song position in a hidden `beat` parameter beside
// `bpm`, at each window start and tempo point, so an auto-pan or a delay orbit can lock to the bar after a seek or a loop.
// Shipped modules never receive it: their event stream is unchanged.
import { describe, expect, it } from "vitest";
import { EngineCore, Song, psyPattern } from "../src/index.ts";
import { compileSong } from "../src/engine/compile.ts";
import { BEAT_SYNCED, TEMPO_SYNCED, songEvents } from "../src/engine/events.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const inst = (type: string) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, state: { params: {} } }] });
const fxNode = (id: string, type: string) => ({ id, module: { id: type, version: "0.1.0" }, state: { params: {} } });
function song(tempo: { beat: number; bpm: number }[]) {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return Song.parse({
    schemaVersion: 1, id: "beat", title: "Beat", created: "x", updated: "x", tempo,
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass"),
      inserts: { nodes: [fxNode("pan", "autopan"), fxNode("d3", "delay3d")] }, sends: [{ bus: "echo", levelDb: -8 }] }],
    buses: [{ id: "echo", name: "Delay", kind: "return", inserts: { nodes: [fxNode("d", "delay")] } }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16 }] }],
  });
}

describe("the beat write (BEAT_SYNCED)", () => {
  it("covers the FX wave's tempo-locked modules and the Wavetable (its bar-anchored LFOs, W4), all of which also take bpm", () => {
    expect([...BEAT_SYNCED].sort()).toEqual(["autopan", "delay3d", "wavetable"]);
    for (const t of BEAT_SYNCED) expect(TEMPO_SYNCED.has(t)).toBe(true);
  });
  it("writes beat beside bpm at the window start and each tempo point, to the new modules only", () => {
    const s = song([{ beat: 0, bpm: 145 }, { beat: 2, bpm: 100 }]);
    const ev = songEvents(s, compileSong(s, installedModules()), 0, 4, SR);
    const beats = ev.filter((e) => e.param === "beat");
    expect(beats.map((e) => [e.key, e.value])).toEqual([["bass/pan", 0], ["bass/d3", 0], ["bass/pan", 2], ["bass/d3", 2]]);
    for (const b of beats) {
      expect(b.rampFrames).toBe(0);
      expect(ev.some((e) => e.param === "bpm" && e.key === b.key && e.frame === b.frame)).toBe(true);
    }
    expect(ev.some((e) => e.param === "beat" && e.key === "echo/d")).toBe(false); // the shipped delay is untouched
  });
  it("after a seek, the first write is the window's own start beat", () => {
    const s = song([{ beat: 0, bpm: 145 }]);
    const ev = songEvents(s, compileSong(s, installedModules()), 13.5, 14, SR).filter((e) => e.param === "beat");
    expect(ev.map((e) => e.value)).toEqual([13.5, 13.5]);
  });
  it("the engine accepts the write (the stubs declare the hidden beat parameter) and renders finite audio", () => {
    const s = song([{ beat: 0, bpm: 145 }]);
    const compiled = compileSong(s, installedModules());
    const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
    core.push(songEvents(s, compiled, 0, 4, SR));
    const out = [new Float32Array(4096), new Float32Array(4096)];
    for (let at = 0; at < 4096; at += 512) core.render(at, 512, out, at);
    expect(out[0]!.every(Number.isFinite)).toBe(true);
    expect(core.readParam("bass/pan", "beat")).toBe(0);
  });
});
