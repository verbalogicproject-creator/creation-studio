import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { Song } from "../src/schema/song.ts";
import { Sound } from "../src/schema/sound.ts";
import { applyCommands } from "../src/commands.ts";
import { compileSong, structureKey } from "../src/engine/compile.ts";
import { installedModules } from "../src/node/faust.ts";
import { RenderAhead } from "../src/host/render-ahead.ts";
import { createShared, views, load, store, RING, FLAG, writeParam } from "../src/host/ring.ts";
import { WT_SIZE, buildMips, factoryFrames, prepareWarp, readyWarp, requestWarp, setWarpCacheBudget, stepWarpPreparation, warpCacheState, warpPreparationStats, WT_WARP_CACHE_BYTES, WtVoice } from "../src/engine/wt.ts";
import { loadWavetable, warmWavetableProgram } from "../src/engine/wavetable.ts";
import { warmHash } from "./wt-w5-fixture.ts";

const SR = 48000;
const songOf = (params = {}, extra = {}) => Song.parse({ schemaVersion: 2, id: "w5", title: "W5", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }], channels: [{ id: "wt", name: "WT", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.5.0" }, state: { params, data: { osc1Table: { kind: "factory", id: "sine" }, osc2Table: { kind: "factory", id: "sine" } } } }] } }], ...extra });
const bankTable = () => buildMips([factoryFrames("analog")[0]!], SR);
const drain = () => { for (let i = 0; i < 10000 && warpCacheState().pending; i++) stepWarpPreparation(Infinity, 32); expect(warpCacheState().pending).toBe(0); };
afterEach(() => { setWarpCacheBudget(WT_WARP_CACHE_BYTES); drain(); });

describe("W5 warp preparation", () => {
  it("keeps the sounding bank until ready, performs bounded slices, and fades at the next block", () => {
    const table = bankTable(), old = new WtVoice(table, { warp: "asymmetric", warpAmount: .7, slicedPreparation: true });
    drain(); old.beginBlock();
    const current = new WtVoice(table, { warp: "asymmetric", warpAmount: .7, slicedPreparation: true });
    const control = new WtVoice(table, { warp: "asymmetric", warpAmount: .7 });
    current.setWarp("harmonic-shift", -.6);
    const builds = warpPreparationStats.synchronousBuilds;
    const a = new Float32Array(128), b = new Float32Array(128), c = new Float32Array(128), d = new Float32Array(128);
    current.render(128, a, b); control.render(128, c, d);
    expect(a).toEqual(c); expect(b).toEqual(d);
    expect(current.preparingWarp).toBe(true);
    let steps = 0;
    while (!readyWarp(table, "harmonic-shift") && steps < 32) { expect(stepWarpPreparation(Infinity, 8)).toBeLessThanOrEqual(8); steps++; }
    expect(steps).toBeLessThan(32);
    expect(warpPreparationStats.synchronousBuilds).toBe(builds);
    expect(current.currentWarp).toBe("asymmetric");
    setWarpCacheBudget(0); // completed requests stay held even if the ring has no room to render
    expect(readyWarp(table, "harmonic-shift")).toBeDefined();
    current.beginBlock();
    expect(current.currentWarp).toBe("harmonic-shift"); expect(current.preparingWarp).toBe(false);
    a.fill(0); b.fill(0); c.fill(0); d.fill(0);
    current.render(1024, new Float32Array(1024), new Float32Array(1024));
    control.render(1024, new Float32Array(1024), new Float32Array(1024));
    current.render(128, a, b); control.render(128, c, d);
    expect(a).not.toEqual(c);
    old.releaseBanks(); current.releaseBanks(); control.releaseBanks();
  });

  it("a live render-ahead parameter event and cold note-on never synchronously build", () => {
    setWarpCacheBudget(0); // force a cold factory bank independently of other tests
    const v = views(createShared(2048)), song = songOf({ amp_sustain: 1, osc1_warp_amt: .7 });
    Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 128); Atomics.store(v.flags, FLAG.STATE, 2);
    const ahead = new RenderAhead(v, { song, infos: installedModules(), modules: {}, sampleRate: SR, chunk: 128, floor: { minMs: 0, maxMs: 0 } });
    ahead.bind(0, "wt/inst", "osc1_warp"); ahead.note("wt/inst", [0x90, 60, 100]); ahead.step();
    const builds = warpPreparationStats.synchronousBuilds;
    writeParam(v, 0, 16); store(v, RING.READ, load(v, RING.WRITTEN)); ahead.step();
    expect(warpPreparationStats.synchronousBuilds).toBe(builds);
    expect(ahead.appliedValue("wt/inst", "preparing_warp")).toBe(1);
    ahead.note("wt/inst", [0x90, 64, 100]); // constructor must use the queue too
    let steps = 0;
    do { store(v, RING.READ, load(v, RING.WRITTEN)); ahead.step(); steps++; } while (ahead.appliedValue("wt/inst", "preparing_warp") && steps < 1000);
    expect(steps).toBeLessThan(1000); expect(ahead.appliedValue("wt/inst", "preparing_warp")).toBe(0);
    expect(warpPreparationStats.synchronousBuilds).toBe(builds);
  });

  it("load covers saved Sound values, y/z automation and intermediate modes without changing structure identity", () => {
    const song = songOf({ osc1_warp: 7, osc2_warp: 16 }, {
      shapes: [{ id: "s", layers: [{ id: "l", points: [{ beat: 0, value: 0 }, { beat: 4, value: 1 }], z: [{ beat: 0, value: .5 }] }] }],
      connections: [{ id: "y", source: { kind: "shape", ref: "s", layer: "l", axis: "y" }, target: { kind: "instrument", channel: "wt", param: "osc1_warp" }, mode: "set", min: 12, max: 14 }, { id: "z", source: { kind: "shape", ref: "s", layer: "l", axis: "z" }, target: { kind: "instrument", channel: "wt", param: "osc2_warp" }, mode: "set", min: 14, max: 16 }],
    });
    const compiled = compileSong(song, installedModules()), key = structureKey(compiled);
    const unit = compiled.program.units.find((u) => u.kind === "wavetable")!;
    if (unit.kind !== "wavetable") throw new Error("Wavetable not found");
    expect(unit.data.warmWarps).toEqual([[7, 12, 13, 14], [15, 16]]);
    warmWavetableProgram(compiled.program, SR, {}, true);
    const table = loadWavetable(unit.data.osc1Table, SR);
    for (const mode of ["asymmetric", "phase-distortion", "harmonic-stretch", "harmonic-shift", "spectral-lowpass", "spectral-highpass"] as const) expect(readyWarp(table, mode)).toBeDefined();
    expect(structureKey(compiled)).toBe(key);
    const edited = structuredClone(song); edited.channels[0]!.instrument!.nodes[0]!.state.params.osc1_warp = 9;
    expect(structureKey(compileSong(edited, installedModules()))).toBe(key);
  });


  it("late table assets trigger Wavetable warm-up and sliced banks on rebuild", () => {
    const song = songOf({ osc1_warp: 14, osc1_warp_amt: .5 });
    song.channels[0]!.instrument!.nodes[0]!.state.data.osc1Table = { kind: "asset", id: "late" };
    const v = views(createShared(2048)), ahead = new RenderAhead(v, { song, infos: installedModules(), modules: {}, sampleRate: SR, chunk: 128, floor: { minMs: 0, maxMs: 0 } });
    Atomics.store(v.flags, FLAG.STATE, 2);
    const samples = { late: { sampleRate: SR, channels: [Float32Array.from({ length: WT_SIZE }, (_, i) => Math.sin(i * 2 * Math.PI / WT_SIZE))] } };
    expect(ahead.keys.missingSamples).toEqual(["late"]);
    expect(ahead.addSamples(samples)).toBe(true);
    const builds = warpPreparationStats.synchronousBuilds;
    ahead.step();
    expect(warpPreparationStats.synchronousBuilds).toBe(builds);
    expect(ahead.keys.missingSamples).toEqual([]);
    const table = loadWavetable({ kind: "asset", id: "late" }, SR, samples);
    drain(); expect(readyWarp(table, "harmonic-shift")).toBeDefined();
  });

  it("a macro/cable target stays lazy and live Sound edits queue preparation", () => {
    const song = songOf({ osc1_warp: 8 }, { connections: [{ id: "macro", source: { kind: "macro", channel: "wt", ref: "m" }, target: { kind: "instrument", channel: "wt", param: "osc1_warp" }, min: 0, max: 16 }] });
    const compiled = compileSong(song, installedModules()), unit = compiled.program.units.find((u) => u.kind === "wavetable")!;
    if (unit.kind !== "wavetable") throw new Error("Wavetable not found");
    expect(unit.data.warmWarps).toEqual([[8], [0]]);
    warmWavetableProgram(compiled.program, SR, {}, false);
    expect(unit.data.slicedPreparation).toBe(true);
    const table = bankTable(), before = warpPreparationStats.synchronousBuilds;
    requestWarp(table, "remap"); expect(readyWarp(table, "remap")).toBeUndefined();
    drain(); expect(readyWarp(table, "remap")).toBeDefined(); expect(warpPreparationStats.synchronousBuilds).toBe(before);
    const initial = songOf({ amp_sustain: 1, osc1_warp_amt: .7 });
    const v = views(createShared(2048)); Atomics.store(v.flags, FLAG.STATE, 2);
    const ahead = new RenderAhead(v, { song: initial, infos: installedModules(), modules: {}, sampleRate: SR });
    const sound = Sound.parse({ id: "cold", name: "Cold", created: "x", module: { id: "wavetable", version: "0.5.0" }, params: { amp_sustain: 1, osc1_warp_amt: .7, osc1_warp: 12 }, data: initial.channels[0]!.instrument!.nodes[0]!.state.data });
    const changed = applyCommands(initial, [{ op: "apply_sound", channel: "wt", sound }]).song;
    const builds = warpPreparationStats.synchronousBuilds;
    expect(ahead.setSong(changed).rebuild).toBe(false);
    expect(warpPreparationStats.synchronousBuilds).toBe(builds);
    const saved = compileSong(changed, installedModules()).program.units.find((u) => u.kind === "wavetable")!;
    if (saved.kind !== "wavetable") throw new Error("Wavetable not found");
    expect(saved.data.warmWarps?.[0]).toEqual([12]);
  });

  it("LRU eviction keeps current and fading banks held by voices, then releases them", () => {
    setWarpCacheBudget(0);
    const table = bankTable(), voice = new WtVoice(table, { warp: "remap", warpAmount: .7 });
    const remap = readyWarp(table, "remap")!;
    voice.setWarp("harmonic-shift", -.4);
    const shift = readyWarp(table, "harmonic-shift")!;
    prepareWarp(table, "flip"); // pressure: both voice-held banks survive
    expect(readyWarp(table, "remap")).toBe(remap); expect(readyWarp(table, "harmonic-shift")).toBe(shift);
    voice.render(256, new Float32Array(256), new Float32Array(256));
    setWarpCacheBudget(0);
    expect(readyWarp(table, "remap")).toBeUndefined(); expect(readyWarp(table, "harmonic-shift")).toBe(shift);
    voice.releaseBanks(); setWarpCacheBudget(0);
    expect(readyWarp(table, "harmonic-shift")).toBeUndefined();
  });

  it("evicts the least recently used unheld bank by bytes across tables", () => {
    setWarpCacheBudget(0);
    const a = bankTable(), b = bankTable();
    prepareWarp(a, "flip"); const size = warpCacheState().bytes - warpCacheState().heldBytes;
    setWarpCacheBudget(warpCacheState().heldBytes + size * 2 + 1);
    prepareWarp(b, "remap"); readyWarp(a, "flip");
    prepareWarp(a, "spectral-lowpass");
    expect(readyWarp(b, "remap")).toBeUndefined(); expect(readyWarp(a, "flip")).toBeDefined();
    expect(warpCacheState().bytes).toBeLessThanOrEqual(warpCacheState().budget);
  });

  const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/wavetable-w5-warm.json", import.meta.url), "utf8"));
  it.each(fixture.fixtures)("offline warm render matches the captured pre-W5 fixture $sha256", (f) => {
    expect(warmHash(f.params)).toBe(f.sha256);
    expect(warmHash(f.params, 511)).toBe(f.sha256);
  });
});
