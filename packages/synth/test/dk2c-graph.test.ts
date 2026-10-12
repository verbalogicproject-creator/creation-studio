// DK2 C: the graph engine (`compile.ts` graph(), `graph.ts` plans, `core.ts` rings): parallel branches sum exactly,
// merges are lined up, feedback stays bounded, keys read taps that run first, bus paths are latency-compensated (P2.5),
// and an edge's level is a value (no rebuild). Golden renders compare against separate renders, never pinned numbers.
import { describe, expect, it } from "vitest";
import { EngineCore, Song, songEvents, structureKey, valueChanges, type ModuleInfo } from "../src/index.ts";
import { compileSong, CompileError } from "../src/engine/compile.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const mods = installedModules();
const node = (id: string, module: string, extra: Record<string, unknown> = {}) => ({ id, module: { id: module, version: "0.1.0" }, ...extra });
const edge = (id: string, from: string, to: string, extra: Record<string, unknown> = {}) => {
  const [fn, fp = "out"] = from.split("."), [tn, tp = "in"] = to.split(".");
  return { id, kind: "audio", from: { node: fn, port: fp }, to: { node: tn, port: tp }, delaySamples: 0, ...extra };
};
const notes = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, pitch: 36, start: i, duration: 0.5, velocity: 0.9 }));
/** One kick channel whose inserts are `inserts` (nodes + edges), playing four-on-the-floor for two bars. */
const song = (inserts: { nodes: unknown[]; edges: unknown[] }, more: Record<string, unknown> = {}) => Song.parse({
  schemaVersion: 2, id: "g", title: "G", created: "x", updated: "x",
  channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")], edges: [edge("e-inst-out", "inst", "out")] }, inserts }],
  patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 8, notes: { kick: notes } }],
  lanes: [{ id: "l", name: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 8 }] }],
  ...more,
});
function render(s: Song, seconds = 1.5, modules: Map<string, ModuleInfo> = mods) {
  const c = compileSong(s, modules);
  const core = new EngineCore({ ...c.program, modules: loadModules(c.types) }, SR);
  core.push(songEvents(s, c, 0, 16, SR));
  const n = Math.round(SR * seconds), out = [new Float32Array(n), new Float32Array(n)];
  core.render(0, n, out);
  return { out, c };
}
const maxDiff = (a: Float32Array, b: Float32Array) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!)), 0);
const peak = (a: Float32Array, from = 0, to = a.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(a[k]!)); return m; };
const eqA = { params: { low: 6, mid: -3, high: 2 } }, eqB = { params: { low: -8, mid: 4, high: -2 } };

describe("parallel branches", () => {
  it("sum exactly what the two branches render apart (with an edge level on one)", () => {
    const both = render(song({ nodes: [node("a", "eq3", { state: eqA }), node("b", "eq3", { state: eqB })], edges: [edge("1", "in", "a"), edge("2", "a", "out"), edge("3", "in", "b"), edge("4", "b", "out", { gain: 0.5 })] }));
    const onlyA = render(song({ nodes: [node("a", "eq3", { state: eqA })], edges: [edge("1", "in", "a"), edge("2", "a", "out")] }));
    const onlyB = render(song({ nodes: [node("b", "eq3", { state: eqB })], edges: [edge("3", "in", "b"), edge("4", "b", "out", { gain: 0.5 })] }));
    expect(peak(both.out[0]!)).toBeGreaterThan(0.05);
    for (const ch of [0, 1]) expect(maxDiff(both.out[ch]!, Float32Array.from(onlyA.out[ch]!, (x, i) => x + onlyB.out[ch]![i]!))).toBeLessThan(1e-5);
  });

  it("line up at a merge: the dry branch waits for the limiter's latency", () => {
    const lim = mods.get("limiter")!.latencySamples;
    expect(lim).toBeGreaterThan(0);
    const { c } = render(song({ nodes: [node("lim", "limiter")], edges: [edge("1", "in", "lim"), edge("2", "lim", "out"), edge("3", "in", "out")] }), 0.1);
    expect(c.program.units).toContainEqual(expect.objectContaining({ kind: "delay", key: "kick/edge/3/delay", samples: lim }));
    expect(c.channels.kick!.latency).toBe(lim);
  });

  it("keep a straight chain free of extra units (one plain edge passes its buffer on)", () => {
    const { c } = render(song({ nodes: [node("a", "eq3")], edges: [edge("1", "in", "a"), edge("2", "a", "out")] }), 0.05);
    expect(c.program.units.filter((u) => u.kind === "strip").map((u) => (u as { key: string }).key)).toEqual(["kick/strip", "master/strip"]);
  });
});

describe("feedback", () => {
  it("runs through a ring at least a block long, stays bounded and decays", () => {
    const s = song({ nodes: [node("a", "eq3")], edges: [edge("1", "in", "a"), edge("2", "a", "out"), edge("fb", "a", "a", { delaySamples: 2400, gain: 0.7 })] });
    const { out, c } = render(s, 3);
    expect(c.program.units.map((u) => u.kind)).toEqual(expect.arrayContaining(["ringread", "ringwrite"]));
    const reads = c.program.units.findIndex((u) => u.kind === "ringread"), node_ = c.program.units.findIndex((u) => u.kind === "effect"), writes = c.program.units.findIndex((u) => u.kind === "ringwrite");
    expect(reads).toBeLessThan(node_);
    expect(node_).toBeLessThan(writes);
    expect(out[0]!.every(Number.isFinite)).toBe(true);
    expect(peak(out[0]!)).toBeLessThan(4);
    // Notes stop at 2 s (two bars at 120 BPM): the echoes die away after that.
    expect(peak(out[0]!, Math.round(2.6 * SR))).toBeLessThan(peak(out[0]!, Math.round(2.0 * SR), Math.round(2.2 * SR)));
  });

  it("refuses a loop shorter than a block, or without a delay, in words", () => {
    const short = song({ nodes: [node("a", "eq3")], edges: [edge("1", "in", "a"), edge("2", "a", "out"), edge("fb", "a", "a", { delaySamples: 64 })] });
    expect(() => compileSong(short, mods)).toThrow(/feedback needs at least 128/);
    const none = song({ nodes: [node("a", "eq3"), node("b", "eq3")], edges: [edge("1", "in", "a"), edge("2", "a", "b"), edge("3", "b", "a"), edge("4", "b", "out")] });
    expect(() => compileSong(none, mods)).toThrow(CompileError);
  });
});

describe("what runs", () => {
  it("skips nodes off the in-to-out path, and lets a modulator on the path pass audio through", () => {
    const s = song({ nodes: [node("a", "eq3"), node("dead", "comp"), node("lfo1", "lfo")], edges: [edge("1", "in", "lfo1"), edge("2", "lfo1", "a"), edge("3", "a", "out"), edge("4", "in", "dead")] });
    const { c, out } = render(s, 0.5);
    expect(c.program.units.filter((u) => u.kind === "effect").map((u) => (u as { key: string }).key)).toEqual(["kick/a"]);
    expect(peak(out[0]!)).toBeGreaterThan(0.05);
  });

  it("treats an edge's level as a value: same structure, one strip change", () => {
    const at = (gain: number) => compileSong(song({ nodes: [node("a", "eq3"), node("b", "eq3")], edges: [edge("1", "in", "a"), edge("2", "a", "out"), edge("3", "in", "b"), edge("4", "b", "out", { gain })] }), mods);
    const x = at(0.5), y = at(0.25);
    expect(structureKey(x)).toBe(structureKey(y));
    expect(valueChanges(x, y)).toEqual([{ key: "kick/edge/4", param: "gainDb", value: 20 * Math.log10(0.25) }]);
  });
});

describe("keys and multi-output modules (fixture modules)", () => {
  const keyed: ModuleInfo = { type: "keyed", instrument: false, voices: 0, inputs: 4, outputs: 2, latencySamples: 0 };
  const split: ModuleInfo = { type: "split", instrument: false, voices: 0, inputs: 2, outputs: 4, latencySamples: 0 };
  const fx = new Map<string, ModuleInfo>([...mods, ["keyed", keyed], ["split", split]]);
  const twoTracks = (key: Record<string, unknown>, buses: unknown[] = []) => Song.parse({
    ...song({ nodes: [], edges: [edge("0", "in", "out")] }),
    channels: [
      { id: "pad", name: "Pad", kind: "instrument", instrument: { nodes: [node("inst", "litesynth")], edges: [edge("e", "inst", "out")] }, inserts: { nodes: [node("sc", "keyed", { key })], edges: [edge("1", "in", "sc"), edge("2", "sc", "out")] } },
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")], edges: [edge("e", "inst", "out")] } },
    ],
    buses,
  });

  it("feeds a key port from the source's pre-fader tap, filled before the reader runs", () => {
    const c = compileSong(twoTracks({ from: { kind: "channel", id: "kick" }, tap: "pre" }), fx);
    const units = c.program.units;
    const sc = units.findIndex((u) => u.kind === "effect" && u.key === "pad/sc"), tap = units.findIndex((u) => u.kind === "strip" && u.key === "ch:kick/tap/pre");
    expect(tap).toBeGreaterThan(-1);
    expect(tap).toBeLessThan(sc);
    expect((units[sc] as { in: number[] }).in[1]).toBe((units[tap] as { out: number }).out);
  });

  it("takes a post-fader tap through a copy of the source's strip, and a bus's tap after the bus", () => {
    const post = compileSong(twoTracks({ from: { kind: "channel", id: "kick" }, tap: "post" }), fx);
    expect(post.program.units.find((u) => u.kind === "strip" && u.key === "ch:kick/tap/post")).toMatchObject({ gainDb: 0, pan: 0 });
    const s = twoTracks({ from: { kind: "bus", id: "drums" }, tap: "pre" }, [{ id: "drums", name: "Drums", kind: "group" }]);
    s.channels[1]!.output = "drums";
    const viaBus = compileSong(s, fx);
    const keys = viaBus.program.units.map((u) => ("key" in u ? u.key : u.kind));
    expect(keys.indexOf("drums/strip")).toBeLessThan(keys.indexOf("pad/sc"));
    expect(keys.indexOf("bus:drums/tap/pre")).toBeLessThan(keys.indexOf("pad/sc"));
  });

  it("gives a module's further outputs their own buffers, readable by edges", () => {
    const c = compileSong(song({ nodes: [node("x", "split"), node("a", "eq3")], edges: [edge("1", "in", "x"), edge("2", "x.out2", "a"), edge("3", "a", "out")] }), fx);
    const x = c.program.units.find((u) => u.kind === "effect" && u.key === "kick/x") as { outs?: number[] };
    const a = c.program.units.find((u) => u.kind === "effect" && u.key === "kick/a") as { in: number[] };
    expect(x.outs).toHaveLength(1);
    expect(a.in[0]).toBe(x.outs![0]);
  });
});

describe("bus latency compensation (P2.5)", () => {
  const look: ModuleInfo = { type: "lookahead", instrument: false, voices: 0, inputs: 2, outputs: 2, latencySamples: 64 };
  const fx = new Map<string, ModuleInfo>([...mods, ["lookahead", look]]);
  it("delays the paths that skip a latent bus, so everything meets at the master on time", () => {
    const s = Song.parse({
      ...song({ nodes: [], edges: [edge("0", "in", "out")] }),
      channels: [
        { id: "a", name: "A", kind: "instrument", output: "grp", instrument: { nodes: [node("inst", "kick")], edges: [edge("e", "inst", "out")] } },
        { id: "b", name: "B", kind: "instrument", instrument: { nodes: [node("inst", "kick")], edges: [edge("e", "inst", "out")] } },
      ],
      buses: [{ id: "grp", name: "Group", kind: "group", inserts: { nodes: [node("la", "lookahead")], edges: [edge("1", "in", "la"), edge("2", "la", "out")] } }],
    });
    const c = compileSong(s, fx);
    expect(c.program.units).toContainEqual(expect.objectContaining({ kind: "delay", key: "b/strip/pdc", samples: 64 }));
    expect(c.program.units.some((u) => u.kind === "delay" && u.key === "a/strip/pdc")).toBe(false);
    expect(c.latency).toBe(64 + c.masterLatency);
  });
});

describe("the utility modules and comp 2.0 in a song", () => {
  it("Blend at 0 is the dry path exactly, whatever the branch does", () => {
    const blended = render(song({ nodes: [node("x", "eq3", { state: eqA }), node("bl", "blend", { state: { params: { mix: 0 } } })], edges: [edge("1", "in", "bl"), edge("2", "in", "x"), edge("3", "x", "bl.b"), edge("4", "bl", "out")] }));
    const dry = render(song({ nodes: [], edges: [edge("0", "in", "out")] }));
    expect(blended.c.program.units.find((u) => u.kind === "effect" && u.key === "kick/bl")).toMatchObject({ in: [expect.any(Number), expect.any(Number)] });
    expect(maxDiff(blended.out[0]!, dry.out[0]!)).toBeLessThan(1e-5);
  });

  it("a comp keyed from the kick turns a held pad down under each kick", () => {
    const pad = (key: boolean) => Song.parse({
      ...song({ nodes: [], edges: [edge("0", "in", "out")] }),
      channels: [
        { id: "kick", name: "Kick", kind: "instrument", mute: true, instrument: { nodes: [node("inst", "kick")], edges: [edge("e", "inst", "out")] } },
        { id: "pad", name: "Pad", kind: "instrument", instrument: { nodes: [node("inst", "litesynth")], edges: [edge("e", "inst", "out")] },
          inserts: { nodes: [node("sc", "comp", { state: { params: { threshold: -40, ratio: 12, attack: 1, release: 80 } }, ...(key ? { key: { from: { kind: "channel", id: "kick" }, tap: "pre" } } : {}) })], edges: [edge("1", "in", "sc"), edge("2", "sc", "out")] } },
      ],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 8, notes: { kick: notes, pad: [{ id: "h", pitch: 57, start: 0, duration: 8, velocity: 0.9 }] } }],
    });
    const keyed = render(pad(true)), plain = render(pad(false));
    expect(keyed.c.program.params!["pad/sc"]).toMatchObject({ key_on: 1 });
    expect(plain.c.program.params!["pad/sc"]!.key_on).toBeUndefined();
    // Under the second kick (beat 1 at 120 BPM = 0.5 s) against just before the third (1.0 s): the keyed pad dips, the plain one doesn't.
    const dip = (o: Float32Array) => peak(o, Math.round(0.52 * SR), Math.round(0.58 * SR)) / peak(o, Math.round(0.9 * SR), Math.round(0.99 * SR));
    expect(dip(keyed.out[0]!)).toBeLessThan(0.7 * dip(plain.out[0]!));
  });
});

describe("pad outputs (Channel.source)", () => {
  const tone = (hz: number) => ({ rate: SR, channels: [Float32Array.from({ length: 24000 }, (_, k) => 0.5 * Math.sin((2 * Math.PI * hz * k) / SR))] });
  const kitSong = (route: boolean, childMute = false) => Song.parse({
    schemaVersion: 2, id: "k", title: "K", created: "x", updated: "x",
    channels: [
      { id: "kit", name: "Kit", kind: "instrument", instrument: { nodes: [node("inst", "drumkit", { state: { params: {}, data: { pads: [{ asset: { id: "t" } }, { asset: { id: "u" } }] } } })], edges: [edge("e", "inst", "out")] } },
      ...(route ? [{ id: "snare", name: "Snare", kind: "instrument", mute: childMute, source: { channel: "kit", pad: 2 } }] : []),
    ],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { kit: [{ id: "a", pitch: 36, start: 0, duration: 0.2, velocity: 0.8 }, { id: "b", pitch: 37, start: 0, duration: 0.2, velocity: 0.8 }] } }],
    lanes: [{ id: "L", name: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }],
  });
  const play = (s: Song) => {
    const c = compileSong(s, mods);
    const core = new EngineCore({ ...c.program, modules: loadModules(c.types), samples: { t: tone(220), u: tone(330) } }, SR);
    core.push(songEvents(s, c, 0, 4, SR));
    const out = [new Float32Array(12000), new Float32Array(12000)];
    core.render(0, 12000, out);
    return { out, c };
  };
  it("plays the pad on its own track: the mix is the same, and muting that track silences only the pad", () => {
    const whole = play(kitSong(false)), routed = play(kitSong(true)), muted = play(kitSong(true, true));
    expect(routed.c.program.units.find((u) => u.kind === "sampler")).toMatchObject({ padOuts: [null, expect.any(Number), null, null, null, null, null, null] });
    expect(maxDiff(routed.out[0]!, whole.out[0]!)).toBeLessThan(1e-6);
    const onlyPad1 = play(Song.parse({ ...kitSong(false), patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { kit: [{ id: "a", pitch: 36, start: 0, duration: 0.2, velocity: 0.8 }] } }] }));
    expect(maxDiff(muted.out[0]!, onlyPad1.out[0]!)).toBeLessThan(1e-6);
  });

  it("is set and cleared by one command with exact undo, refused twice for one pad, and cleaned up when the kit goes", async () => {
    const { applyCommands, validateSong } = await import("../src/index.ts");
    const base = Song.parse({ ...kitSong(false), channels: [...kitSong(false).channels, { id: "a", name: "A", kind: "instrument" }, { id: "b", name: "B", kind: "instrument" }] });
    const r = applyCommands(base, [{ op: "set_pad_output", channel: "a", source: { channel: "kit", pad: 2 } }]);
    expect(r.song.channels.find((c) => c.id === "a")!.source).toEqual({ channel: "kit", pad: 2 });
    expect(applyCommands(r.song, r.inverse).song).toEqual(base);
    expect(() => applyCommands(r.song, [{ op: "set_pad_output", channel: "b", source: { channel: "kit", pad: 2 } }])).toThrow(/already plays on A/);
    expect(validateSong(r.song).problems.filter((p) => p.severity === "error")).toEqual([]);
    const gone = applyCommands(r.song, [{ op: "remove_track", channel: "kit" }]).song;
    expect(gone.channels.find((c) => c.id === "a")!.source).toBeUndefined();
    const notKit = Song.parse({ ...base, channels: base.channels.map((c) => (c.id === "b" ? { ...c, source: { channel: "a", pad: 1 } } : c)) });
    expect(validateSong(notKit).problems.map((p) => p.message).join(" ")).toMatch(/isn't a Drum Kit/);
  });
});
