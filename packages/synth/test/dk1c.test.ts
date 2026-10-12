// DK1c (docs/reviews/how-it-works-2026-10-11.md §7.2–§7.5, §7.11): song format 2, the upgrade from 1, the
// compiler on explicit chains, the new validation rules, and the routing and preset commands with exact undo.
import { describe, expect, it } from "vitest";
import {
  applyCommands, danglingRefs, migrateSong, Song, SONG_SCHEMA_VERSION, validateSong, type Command,
} from "../src/index.ts";
import { compileSong, CompileError } from "../src/engine/compile.ts";
import { installedModules } from "../src/node/faust.ts";

const mods = installedModules();
const node = (id: string, module: string, extra: Record<string, unknown> = {}) => ({ id, module: { id: module, version: "0.1.0" }, ...extra });
const v1 = (patch: Record<string, unknown> = {}) => ({
  schemaVersion: 1, id: "s", title: "S", created: "x", updated: "x",
  channels: [
    { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] } },
    { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("lfo1", "lfo"), node("inst", "psybass")] }, inserts: { nodes: [node("eq", "eq3"), node("comp", "comp")] }, sends: [{ bus: "verb" }], sidechainFrom: "kick" },
  ],
  buses: [{ id: "verb", name: "Verb", kind: "return", inserts: { nodes: [node("room", "room")] } }],
  master: { inserts: { nodes: [node("lim", "limiter")] } },
  ...patch,
});
const edges = (p: { edges: { from: { node: string }; to: { node: string } }[] }) => p.edges.map((e) => `${e.from.node}>${e.to.node}`);

describe("song format 2", () => {
  it("upgrades a v1 song to explicit chains, exactly as the old engine ran it", () => {
    const s = Song.parse(v1());
    expect(s.schemaVersion).toBe(2);
    expect(SONG_SCHEMA_VERSION).toBe(2);
    expect(edges(s.channels[1]!.inserts)).toEqual(["in>eq", "eq>comp", "comp>out"]);
    expect(edges(s.channels[1]!.instrument!)).toEqual(["inst>out"]); // the LFO stays out of the audio chain
    expect(edges(s.master.inserts)).toEqual(["in>lim", "lim>out"]);
    expect(edges(s.channels[0]!.inserts)).toEqual(["in>out"]);
    expect(s.channels[1]!.sidechainFrom).toBeUndefined();
    expect(s.channels[1]!.inserts.nodes.map((n) => n.key?.from)).toEqual([{ kind: "channel", id: "kick" }, { kind: "channel", id: "kick" }]);
  });

  it("is idempotent and deterministic, and the stored-song path (migrateSong) upgrades too", () => {
    const once = Song.parse(v1());
    expect(Song.parse(JSON.parse(JSON.stringify(once)))).toEqual(once);
    const m = migrateSong(v1());
    expect(m.from).toBe(1);
    expect(m.song).toEqual(once);
  });

  it("keeps a v2 patch's own wiring, even when it leaves nodes disconnected", () => {
    const s = Song.parse({ ...Song.parse(v1()), channels: [{ id: "k", name: "K", kind: "instrument", instrument: { nodes: [node("inst", "kick")], edges: [] }, inserts: { nodes: [node("eq", "eq3")], edges: [] } }] });
    expect(s.channels[0]!.inserts.edges).toEqual([]);
    const c = compileSong(s, mods);
    // A patch with effects but no path to its output is silent: its strip reads a cleared buffer.
    const strip = c.program.units.find((u) => u.kind === "strip" && u.key === "k/strip") as { in: number };
    expect(c.program.units.some((u) => u.kind === "clear" && u.buf === strip.in)).toBe(true);
  });
});

describe("the compiler on format 2", () => {
  it("runs chains, and splits now that the graph engine is here (dk2c-graph.test.ts covers it)", () => {
    const s = Song.parse(v1());
    expect(() => compileSong(s, mods)).not.toThrow();
    const split = structuredClone(s);
    split.channels[1]!.inserts.edges.push({ id: "x", kind: "audio", from: { node: "in", port: "out" }, to: { node: "comp", port: "in" }, delaySamples: 0 });
    const units = compileSong(split, mods).program.units;
    expect(units.filter((u) => u.kind === "strip" && u.key.startsWith("bass/edge/")).length).toBe(2);
    const bad = structuredClone(s);
    bad.channels[1]!.inserts.edges.push({ id: "y", kind: "audio", from: { node: "in", port: "out" }, to: { node: "nope", port: "in" }, delaySamples: 0 });
    expect(() => compileSong(bad, mods)).toThrow(CompileError);
  });

  it("compiles bus sends (a return feeding a return) and the master's mute", () => {
    const s = Song.parse({ ...v1(), buses: [{ id: "verb", name: "Verb", kind: "return" }, { id: "dly", name: "Delay", kind: "return", sends: [{ bus: "verb", levelDb: -6 }] }], master: { mute: true } });
    const c = compileSong(s, mods);
    const units = c.program.units.map((u) => ("key" in u ? u.key : u.kind));
    expect(units.indexOf("dly/send/verb")).toBeGreaterThan(-1);
    expect(units.indexOf("dly/strip")).toBeLessThan(units.indexOf("verb/strip"));
    expect(c.program.units.find((u) => u.kind === "strip" && u.key === "master/strip")).toMatchObject({ mute: true });
  });
});

describe("format 2 validation", () => {
  const errs = (x: unknown) => validateSong(x).problems.filter((p) => p.severity === "error").map((p) => p.message).join(" | ");
  it("refuses a channel and a bus sharing an id, and the name master", () => {
    expect(errs(v1({ buses: [{ id: "kick", name: "K", kind: "return" }, { id: "verb", name: "V", kind: "return" }] }))).toMatch(/both called kick/);
    expect(errs(v1({ buses: [{ id: "master", name: "M", kind: "group" }, { id: "verb", name: "V", kind: "return" }] }))).toMatch(/master's name/);
  });
  it("refuses routing loops mixing outputs and bus sends, and keys from nowhere", () => {
    expect(errs(v1({ buses: [{ id: "verb", name: "V", kind: "return", output: "dly" }, { id: "dly", name: "D", kind: "return", sends: [{ bus: "verb" }] }] }))).toMatch(/Routing loops/);
    const s = Song.parse(v1());
    s.channels[1]!.inserts.nodes[1]!.key = { from: { kind: "bus", id: "nope" }, tap: "pre" };
    expect(errs(s)).toMatch(/takes its key from bus nope/);
  });
  it("refuses feedback shorter than a block", () => {
    const s = Song.parse(v1());
    s.channels[1]!.inserts.edges.push({ id: "fb", kind: "audio", from: { node: "comp", port: "out" }, to: { node: "eq", port: "in" }, delaySamples: 64 });
    expect(errs(s)).toMatch(/at least 128/);
  });
});

/** Apply, then undo with the inverse: the song must come back exactly. */
function roundTrip(song: Song, cmds: Command[]) {
  const r = applyCommands(song, cmds);
  const back = applyCommands(r.song, r.inverse);
  expect(back.song).toEqual(song);
  return r.song;
}
const bass = { kind: "channel" as const, id: "bass" };
const at = (owner: typeof bass | { kind: "master" } | { kind: "bus"; id: string }, n: string, patch: "inserts" | "instrument" = "inserts") => ({ owner, patch, node: n });

describe("routing commands", () => {
  it("add_insert puts an effect at the end of the chain or on a named wire, and undoes exactly", () => {
    const s = Song.parse(v1());
    const end = roundTrip(s, [{ op: "add_insert", owner: bass, node: { id: "pf", module: { id: "profilter", version: "0.1.0" } } }]);
    expect(edges(end.channels[1]!.inserts)).toEqual(["in>eq", "eq>comp", "comp>pf", "pf>out"]);
    const mid = roundTrip(s, [{ op: "add_insert", owner: bass, node: { id: "pf", module: { id: "profilter", version: "0.1.0" } }, onEdge: "e-eq-comp" }]);
    expect(edges(mid.channels[1]!.inserts)).toEqual(["in>eq", "comp>out", "eq>pf", "pf>comp"]);
    expect(() => compileSong(mid, mods)).not.toThrow();
    const fresh = roundTrip(s, [{ op: "add_insert", owner: { kind: "channel", id: "kick" }, node: { id: "eq", module: { id: "eq3", version: "0.1.0" } } }]);
    expect(edges(fresh.channels[0]!.inserts)).toEqual(["in>eq", "eq>out"]);
  });

  it("remove_insert heals the wire and takes the node's cables with it", () => {
    const s = Song.parse({ ...v1(), surface: { controls: [{ id: "c1", type: "slider", x: 0, y: 0 }] }, connections: [{ id: "k1", source: { kind: "control", ref: "c1" }, target: { kind: "insert", owner: "bass", node: "comp", param: "ratio" }, min: 1, max: 4 }] });
    const out = roundTrip(s, [{ op: "remove_insert", address: at(bass, "comp") }]);
    expect(edges(out.channels[1]!.inserts)).toEqual(["in>eq", "eq>out"]);
    expect(out.connections).toEqual([]);
    expect(() => applyCommands(s, [{ op: "remove_insert", address: at(bass, "inst", "instrument") }])).toThrow(/instrument itself/);
  });

  it("move_insert moves an effect to another wire", () => {
    const s = Song.parse(v1());
    const out = roundTrip(s, [{ op: "move_insert", address: at(bass, "comp"), onEdge: "e-in-eq" }]);
    expect(edges(out.channels[1]!.inserts).sort()).toEqual(["comp>eq", "eq>out", "in>comp"]);
  });

  it("add_branch builds a parallel branch into a Blend (A on its main input, the branch on B), and it runs", () => {
    const s = Song.parse(v1());
    const out = roundTrip(s, [{ op: "add_branch", owner: bass, edge: "e-comp-out", node: { id: "dist", module: { id: "comp", version: "0.1.0" } }, blend: { id: "bl", version: "0.1.0" } }]);
    expect(edges(out.channels[1]!.inserts).sort()).toEqual(["bl>out", "comp>bl", "comp>dist", "dist>bl", "eq>comp", "in>eq"]);
    const bl = out.channels[1]!.inserts.edges.filter((e) => e.to.node === "bl").map((e) => `${e.from.node}>${(e.to as { port: string }).port}`).sort();
    expect(bl).toEqual(["comp>in", "dist>b"]);
    expect(compileSong(out, mods).program.units.find((u) => u.kind === "effect" && u.key === "bass/bl")).toMatchObject({ type: "blend" });
  });

  it("set_params, set_bypass and set_key edit one node in one step", () => {
    const s = Song.parse(v1());
    const out = roundTrip(s, [
      { op: "set_params", address: at(bass, "eq"), params: { low: 3, high: -2 } },
      { op: "set_bypass", address: at(bass, "comp"), on: true },
      { op: "set_key", address: at(bass, "comp"), from: null },
    ]);
    const [eq, comp] = out.channels[1]!.inserts.nodes;
    expect(eq!.state.params).toMatchObject({ low: 3, high: -2 });
    expect(comp!.bypass).toBe(true);
    expect(comp!.key).toBeUndefined();
  });

  it("apply_preset replaces a node's parameters in one step, and refuses a newer major or another module", () => {
    const s = Song.parse(v1());
    const preset = { id: "p1", name: "Glue", module: { id: "comp", version: "0.1.0" }, params: { ratio: 2, threshold: -18 }, created: "x" };
    const out = roundTrip(s, [{ op: "apply_preset", address: at(bass, "comp"), preset }]);
    expect(out.channels[1]!.inserts.nodes[1]!.state.params).toEqual({ ratio: 2, threshold: -18 });
    expect(() => applyCommands(s, [{ op: "apply_preset", address: at(bass, "comp"), preset: { ...preset, module: { id: "comp", version: "2.0.0" } } }])).toThrow(/newer comp/);
    expect(() => applyCommands(s, [{ op: "apply_preset", address: at(bass, "eq"), preset }])).toThrow(/for comp, not eq3/);
  });

  it("sends: add, set and remove on tracks and buses; a send's cable goes with it", () => {
    const s = Song.parse({ ...v1(), buses: [{ id: "verb", name: "V", kind: "return" }, { id: "dly", name: "D", kind: "return" }], surface: { controls: [{ id: "c1", type: "slider", x: 0, y: 0 }] }, connections: [{ id: "k1", source: { kind: "control", ref: "c1" }, target: { kind: "strip", owner: "bass", param: "sendLevel", bus: "verb" }, min: -24, max: 0 }] });
    const out = roundTrip(s, [
      { op: "add_send", owner: { kind: "bus", id: "dly" }, bus: "verb", levelDb: -6 },
      { op: "set_send", owner: { kind: "bus", id: "dly" }, bus: "verb", on: false },
      { op: "remove_send", owner: bass, bus: "verb" },
    ]);
    expect(out.buses[1]!.sends).toEqual([{ bus: "verb", levelDb: -6, pre: false, on: false }]);
    expect(out.channels[1]!.sends).toEqual([]);
    expect(out.connections).toEqual([]);
    expect(() => applyCommands(s, [{ op: "add_send", owner: bass, bus: "verb" }])).toThrow(/already a send/);
  });

  it("remove_bus reroutes its users to the master and cleans sends, keys and cables", () => {
    const s = Song.parse({ ...v1(), buses: [{ id: "verb", name: "V", kind: "return" }, { id: "grp", name: "G", kind: "group", sends: [{ bus: "verb" }] }], channels: [{ id: "kick", name: "K", kind: "instrument", output: "grp", sends: [{ bus: "verb" }], instrument: { nodes: [node("inst", "kick")] } }, { id: "pad", name: "P", kind: "instrument", instrument: { nodes: [node("inst", "litesynth")] }, inserts: { nodes: [node("comp", "comp", { key: { from: { kind: "bus", id: "verb" }, tap: "pre" } })] } }], connections: [{ id: "k1", source: { kind: "song", ref: "bar" }, target: { kind: "strip", owner: "verb", param: "volDb" }, min: -6, max: 0 }] });
    const out = roundTrip(s, [{ op: "remove_bus", id: "verb" }, { op: "add_bus", bus: { id: "verb2", name: "Space", kind: "return" } }]);
    expect(out.buses.map((b) => b.id)).toEqual(["grp", "verb2"]);
    expect(out.buses[0]!.sends).toEqual([]);
    expect(out.channels[0]!.sends).toEqual([]);
    expect(out.channels[1]!.inserts.nodes[0]!.key).toBeUndefined();
    expect(out.connections).toEqual([]);
    expect(danglingRefs(out)).toEqual([]);
  });

  it("set_output routes a track into a group and back", () => {
    const s = Song.parse({ ...v1(), buses: [{ id: "verb", name: "V", kind: "return" }, { id: "grp", name: "G", kind: "group" }] });
    const out = roundTrip(s, [{ op: "set_output", owner: { kind: "channel", id: "kick" }, to: "grp" }]);
    expect(out.channels[0]!.output).toBe("grp");
    expect(applyCommands(out, [{ op: "set_output", owner: { kind: "channel", id: "kick" }, to: null }]).song.channels[0]!.output).toBeUndefined();
  });
});

describe("remove_track", () => {
  const rich = () => Song.parse({
    ...v1(),
    patterns: [
      { id: "pm", kind: "midi", name: "M", lengthBeats: 4, notes: { bass: [], kick: [] } },
      { id: "pa", kind: "audio", name: "A", lengthBeats: 4, asset: { id: "a1" }, channel: "kick" },
    ],
    lanes: [{ id: "L", blocks: [{ id: "b1", pattern: "pm", start: 0, length: 4 }, { id: "b2", pattern: "pa", start: 0, length: 4 }] }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")], macros: [{ id: "m1", name: "M1" }] } },
      { id: "bass", name: "Bass", kind: "instrument", duckFrom: { channel: "kick" }, sends: [{ bus: "verb" }],
        instrument: { nodes: [node("inst", "psybass"), node("env1", "envfollow", { state: { data: { source_channel: "kick" } } })] },
        inserts: { nodes: [node("comp", "comp", { key: { from: { kind: "channel", id: "kick" }, tap: "pre" } })] } },
    ],
    shapes: [{ id: "sh1", clock: { kind: "note", channel: "kick" }, layers: [{ id: "l1" }] }],
    surface: { controls: [{ id: "c1", type: "slider", x: 0, y: 0 }, { id: "t1", type: "shape", shape: "sh1", x: 1, y: 0 }] },
    connections: [
      { id: "k1", source: { kind: "meter", channel: "kick", ref: "level" }, target: { kind: "strip", owner: "bass", param: "volDb" }, min: 0, max: -6 },
      { id: "k2", source: { kind: "control", ref: "c1" }, target: { kind: "macro", channel: "kick", ref: "m1" }, min: 0, max: 1 },
      { id: "k3", source: { kind: "shape", ref: "sh1", layer: "l1" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 0, max: 1 },
      { id: "k4", source: { kind: "control", ref: "c1" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 0, max: 1 },
    ],
  });

  it("removes the track and everything that referred to it, in one step, leaving nothing dangling", () => {
    const s = rich();
    const out = roundTrip(s, [{ op: "remove_track", channel: "kick" }]);
    expect(out.channels.map((c) => c.id)).toEqual(["bass"]);
    expect(out.patterns.map((p) => p.id)).toEqual(["pm"]);
    expect(out.lanes[0]!.blocks.map((b) => b.id)).toEqual(["b1"]);
    expect(out.shapes).toEqual([]);
    expect(out.surface.controls.map((c) => c.id)).toEqual(["c1"]);
    expect(out.connections.map((k) => k.id)).toEqual(["k4"]);
    const bassCh = out.channels[0]!;
    expect(bassCh.duckFrom).toBeUndefined();
    expect(bassCh.inserts.nodes[0]!.key).toBeUndefined();
    expect(bassCh.instrument!.nodes[1]!.state.data.source_channel).toBeUndefined();
    expect(danglingRefs(out)).toEqual([]);
  });
});

describe("apply_sound on format 2", () => {
  it("wires the instrument to the output, chains the Sound's inserts, drops its keys and cables to inserts that went", () => {
    const s = Song.parse({ ...v1(), surface: { controls: [{ id: "c1", type: "slider", x: 0, y: 0 }] }, connections: [{ id: "k1", source: { kind: "control", ref: "c1" }, target: { kind: "insert", owner: "bass", node: "comp", param: "ratio" }, min: 1, max: 4 }] });
    const sound = { id: "snd", name: "S", module: { id: "psybass", version: "0.1.0" }, params: { cutoff: 900 }, inserts: { nodes: [node("eq", "eq3", { key: { from: { kind: "channel", id: "elsewhere" }, tap: "pre" } }), node("dly", "delay")] }, created: "x" };
    const out = roundTrip(s, [{ op: "apply_sound", channel: "bass", sound: sound as never }]);
    const ch = out.channels[1]!;
    expect(edges(ch.instrument!)).toEqual(["inst>out"]);
    expect(ch.instrument!.nodes.map((n) => n.id)).toEqual(["inst", "lfo1"]);
    expect(edges(ch.inserts)).toEqual(["in>eq", "eq>dly", "dly>out"]);
    expect(ch.inserts.nodes[0]!.key).toBeUndefined();
    expect(out.connections).toEqual([]);
    expect(() => compileSong(out, mods)).not.toThrow();
  });
});
