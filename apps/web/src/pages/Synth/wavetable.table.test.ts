// WT2 in the page: choosing a table is one command and one undo step (also through the bridge's `table` action), `wt:` ids resolve to
// the shipped files, and the page's calls to the wavetable routes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { moduleSpec, type NodeAddress } from "@creation-studio/synth";
import { addTrackCommands } from "./addtrack.ts";
import { headNode } from "./params.ts";
import { studioBridge, type BridgeEngine } from "./pluginbridge.ts";
import { resolveSampleWav, sampleUrl, WT_ASSET } from "./samples.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { parseLfoShape, parseTableRef, setLfoShapeCommand, setTableCommand, tableOf, wavetableChannels } from "./wavetable.ts";
import { LFO_PRESETS, lfoPreset, moveLfoPoint, paintLfoPoint, paintLfoStroke, removeLfoPoint } from "@creation-studio/plugin-ui/instruments/wavetable";
import { fetchFrames, fetchMyTables, importTable, makeTable } from "./wavetablesApi.ts";

const spec = moduleSpec("wavetable", JSON.parse(readFileSync(new URL("../../../public/wam/wavetable/descriptor.json", import.meta.url), "utf8")));
function setup() {
  const store = createSynthStore(psyTemplate());
  expect(store.getState().edit("add", addTrackCommands(store.getState().song, "wavetable")!)).toBe(true);
  const channel = wavetableChannels(store.getState().song)[0]!;
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: headNode(channel)!.id };
  const engine: BridgeEngine = { live: () => undefined, touch: () => undefined, applied: async () => undefined, ready: () => true, noteOn() {}, noteOff() {} };
  const { bridge } = studioBridge(address, spec, { store, engine });
  return { store, channel, bridge, undo: () => store.getState().undoStack.length };
}

describe("choosing a table", () => {
  it("is one command and one undo step, and undo restores the table", () => {
    const { store, channel, undo } = setup();
    const before = undo();
    const start = JSON.stringify(tableOf(store.getState().song, channel.id, 2));
    const cmd = setTableCommand(store.getState().song, channel.id, 2, { kind: "asset", id: "wt:akwf/fm-1" })!;
    expect(cmd).toBeDefined();
    expect(store.getState().edit("Oscillator 2 table", [cmd])).toBe(true);
    expect(undo()).toBe(before + 1);
    expect(tableOf(store.getState().song, channel.id, 2)).toEqual({ kind: "asset", id: "wt:akwf/fm-1" });
    expect(tableOf(store.getState().song, channel.id, 1)).toEqual({ kind: "factory", id: "analog" });
    store.getState().undo();
    expect(JSON.stringify(tableOf(store.getState().song, channel.id, 2))).toBe(start);
  });
  it("is refused for a bad reference, an unknown generated table, or a channel that is not a Wavetable", () => {
    const { store, channel } = setup();
    const song = store.getState().song;
    expect(setTableCommand(song, channel.id, 1, { kind: "factory", id: "nope" })).toBeUndefined();
    expect(setTableCommand(song, channel.id, 1, { kind: "asset", id: "" })).toBeUndefined();
    expect(setTableCommand(song, "drums", 1, { kind: "factory", id: "analog" })).toBeUndefined();
    expect(parseTableRef({ kind: "factory", id: "fm-r3" })).toEqual({ kind: "factory", id: "fm-r3" });
    expect(parseTableRef("analog")).toBeUndefined();
  });
  it("the bridge's table action does the same, one undo step", async () => {
    const { bridge, store, channel, undo } = setup();
    const before = undo();
    expect(await bridge.action("table", { osc: 1, ref: { kind: "factory", id: "bell-partials" } })).toBe(true);
    expect(undo()).toBe(before + 1);
    expect(tableOf(store.getState().song, channel.id, 1)).toEqual({ kind: "factory", id: "bell-partials" });
    expect(await bridge.action("table", { osc: 2, ref: { kind: "asset", id: "20261012-abc" } })).toBe(true);
    store.getState().undo(); store.getState().undo();
    expect(tableOf(store.getState().song, channel.id, 1)).toEqual({ kind: "factory", id: "analog" });
    const after = undo();
    for (const bad of [{ osc: 3, ref: { kind: "factory", id: "analog" } }, { osc: 1 }, { osc: 1, ref: { kind: "factory", id: "missing" } }, "x"]) expect(await bridge.action("table", bad)).toBe(false);
    expect(undo()).toBe(after);
  });
  it("is refused by a bridge for another module", async () => {
    const store = createSynthStore(psyTemplate());
    const ch = store.getState().song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
    const bassSpec = moduleSpec("psybass", JSON.parse(readFileSync(new URL("../../../public/wam/psybass/descriptor.json", import.meta.url), "utf8")));
    const { bridge } = studioBridge({ owner: { kind: "channel", id: ch.id }, patch: "instrument", node: headNode(ch)!.id }, bassSpec, { store, engine: { live: () => undefined, touch: () => undefined, applied: async () => undefined, ready: () => true, noteOn() {}, noteOff() {} } });
    expect(await bridge.action("table", { osc: 1, ref: { kind: "factory", id: "analog" } })).toBe(false);
  });
});

describe("drawing an LFO", () => {
  it("stores a phase-axis painted shape in one update and rejects malformed drawings", () => {
    const { store, channel, undo } = setup(), before = undo();
    const shape = { points: [{ beat: 0, value: .1, curve: "linear" as const, tension: 0 }, { beat: 1, value: .9, curve: "hold" as const, tension: 0 }] };
    const command = setLfoShapeCommand(store.getState().song, channel.id, 3, shape)!;
    expect(store.getState().edit("LFO 3 shape", [command])).toBe(true);
    expect(undo()).toBe(before + 1);
    expect(store.getState().song.channels.find((c) => c.id === channel.id)!.instrument!.nodes[0]!.state.data.lfo3Shape).toEqual(shape);
    expect(store.getState().song.channels.find((c) => c.id === channel.id)!.instrument!.nodes[0]!.state.params.lfo3_shape).toBe(5);
    store.getState().undo();
    const restored = store.getState().song.channels.find((c) => c.id === channel.id)!.instrument!.nodes[0]!;
    expect(restored.state.data.lfo3Shape).toBeUndefined(); expect(restored.state.params.lfo3_shape).toBeUndefined();
    expect(setLfoShapeCommand(store.getState().song, channel.id, 1, { points: [{ beat: 2, value: 0 }] } as never)).toBeUndefined();
    expect(parseLfoShape({ points: [{ beat: .5, value: .5, curve: "no" }] })).toBeUndefined();
  });
  it("the table view reads a saved LFO drawing back, follows undo and notifies subscribers", async () => {
    const { bridge, store } = setup();
    const shape = { points: [{ beat: 0, value: .2, curve: "linear" as const, tension: 0 }, { beat: .75, value: .9, curve: "hold" as const, tension: 0 }] };
    let calls = 0;
    const off = bridge.table!.subscribe(() => { calls++; });
    expect(bridge.table!.lfoShape?.(4)).toBeUndefined();
    expect(await bridge.action("lfo-shape", { lfo: 4, shape })).toBe(true);
    expect(bridge.table!.lfoShape?.(4)).toEqual(shape);
    expect(calls).toBeGreaterThan(0);
    const seen = calls;
    store.getState().undo();
    expect(bridge.table!.lfoShape?.(4)).toBeUndefined();
    expect(calls).toBeGreaterThan(seen);
    off();
  });
  it("the bridge's lfo-shape action does the same, one undo step, and refuses bad payloads", async () => {
    const { bridge, store, channel, undo } = setup(), before = undo();
    const shape = { points: [{ beat: 0, value: 0, curve: "linear" as const, tension: 0 }, { beat: .5, value: 1, curve: "linear" as const, tension: 0 }] };
    expect(await bridge.action("lfo-shape", { lfo: 2, shape })).toBe(true);
    expect(undo()).toBe(before + 1);
    expect(store.getState().song.channels.find((c) => c.id === channel.id)!.instrument!.nodes[0]!.state.data.lfo2Shape).toEqual(shape);
    expect(store.getState().song.channels.find((c) => c.id === channel.id)!.instrument!.nodes[0]!.state.params.lfo2_shape).toBe(5);
    const after = undo();
    for (const bad of [{ lfo: 5, shape }, { lfo: 1 }, { lfo: 1, shape: { points: [{ beat: 2, value: 0 }] } }, "x"]) expect(await bridge.action("lfo-shape", bad)).toBe(false);
    expect(undo()).toBe(after);
  });
  it("accepts every editor preset and edit operation through the actual host parser", () => {
    for (const name of LFO_PRESETS) {
      const start = lfoPreset(name), painted = paintLfoPoint(start, .47, .7, 16, true), moved = moveLfoPoint(painted, 1, .62, .15, 8);
      for (const shape of [start, painted, moved, removeLfoPoint(moved, 0), paintLfoStroke(start, { phase: .1, value: .9 }, { phase: .7, value: .2 }, 32, true)]) {
        expect(parseLfoShape(shape), name).toEqual(shape);
      }
    }
  });
});

describe("wt: ids and the wavetable calls", () => {
  const reply = (body: unknown, status = 200) => Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  it("a wt: id is served from /wavetables/ and is not asked of the library", async () => {
    expect(WT_ASSET.test("wt:akwf/fm-1")).toBe(true);
    expect(WT_ASSET.test("kit:psy-starter/zap")).toBe(false);
    expect(sampleUrl("wt:akwf/fm-1")).toBe("/wavetables/akwf/fm-1.wav");
    const urls: string[] = [];
    const bytes = await resolveSampleWav("wt:akwf/fm-1", (u) => { urls.push(u); return reply("RIFF"); });
    expect(bytes).toEqual(new Uint8Array([82, 73, 70, 70]));
    expect(urls).toEqual(["/wavetables/akwf/fm-1.wav"]);
  });
  it("sends the file to import and the slice settings to from-asset, and reads errors in words", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = (url: string, init?: RequestInit) => { calls.push({ url, init }); return reply({ asset: { id: "a1" }, frames: 4, ref: { kind: "asset", id: "a1" } }, 201); };
    await importTable(new Blob(["x"], { type: "audio/wav" }), "my table.wav", f);
    expect(calls[0]!.url).toBe("/api/wavetables/import");
    expect((calls[0]!.init!.headers as Record<string, string>)["x-filename"]).toBe("my%20table.wav");
    await makeTable("take1", 16, "cycle", f);
    expect(JSON.parse(calls[1]!.init!.body as string)).toEqual({ id: "take1", frames: 16, mode: "cycle" });
    await expect(makeTable("x", 8, "slice", () => reply({ error: "That audio is too short for that many frames." }, 400))).rejects.toThrow(/too short/);
    expect((await fetchMyTables(() => reply({ tables: [] }))).tables).toEqual([]);
    expect(await fetchFrames("wt:akwf/none", () => reply("no", 404))).toBeUndefined();
  });
});

it("W4's local host-clock stand-in uses the meter map, including 6/8 and a meter-origin change", async () => {
  const { wavetableClockAt } = await import("./wavetable.ts");
  const song = psyTemplate();
  song.meter = [{ beat: 0, numerator: 6, denominator: 8 }, { beat: 9, numerator: 5, denominator: 4 }];
  expect(wavetableClockAt(song, 8)).toEqual({ beat: 8, beats_per_bar: 3, bar_origin: 0 });
  expect(wavetableClockAt(song, 11)).toEqual({ beat: 11, beats_per_bar: 5, bar_origin: 9 });
});
