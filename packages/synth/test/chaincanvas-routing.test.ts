// Chain Canvas foundation: inner nodes are addressed through the canvas, the routing verbs edit the inner graph in one
// undo step, and validation guards the canvas data (no nesting, loops below unity, references that exist).
import { describe, expect, it } from "vitest";
import { Song, addressKey, applyCommands, canvasNodeId, nodeAt, parseAddressKey, splitCanvasId, type NodeAddress } from "../src/index.ts";

const canvas = (graph: unknown = { nodes: [], edges: [] }, more: Record<string, unknown> = {}) =>
  ({ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { params: { mix: 1 }, data: { graph, ...more } } });
const song = (data?: unknown, more?: Record<string, unknown>) => Song.parse({
  schemaVersion: 2, id: "cc", title: "Canvas", created: "x", updated: "x",
  channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [canvas(data, more)], edges: [{ id: "a", kind: "audio", from: { node: "in", port: "out" }, to: { node: "cc1", port: "in" } }, { id: "b", kind: "audio", from: { node: "cc1", port: "out" }, to: { node: "out", port: "in" } }] } }],
});
const owner = { kind: "channel" as const, id: "lead" };
const at = (node: string): NodeAddress => ({ owner, patch: "inserts", canvas: "cc1", node });
const node = (id: string, module = "drive") => ({ id, module: { id: module, version: "0.1.0" }, params: {} });

describe("Chain Canvas addressing", () => {
  it("joins and splits the flattened id, and round-trips the address key", () => {
    expect(canvasNodeId("cc1", "eq")).toBe("cc1:eq");
    expect(splitCanvasId("cc1:eq")).toEqual({ canvas: "cc1", node: "eq" });
    expect(splitCanvasId("plain")).toBeUndefined();
    expect(addressKey(at("eq"))).toBe("channel:lead/inserts/cc1:eq");
    expect(parseAddressKey("channel:lead/inserts/cc1:eq")).toEqual(at("eq"));
    expect(parseAddressKey("channel:lead/inserts/cc1")).toEqual({ owner, patch: "inserts", node: "cc1" });
  });
});

describe("routing verbs inside a canvas", () => {
  it("adds effects on a fresh inner path, then on its wire, as one undo step each", () => {
    let s = song();
    const r1 = applyCommands(s, [{ op: "add_insert", owner, patch: "inserts", canvas: "cc1", node: node("drv") }]);
    s = r1.song;
    expect(nodeAt(s, at("drv"))?.module.id).toBe("drive");
    const r2 = applyCommands(s, [{ op: "add_insert", owner, patch: "inserts", canvas: "cc1", node: node("flt", "profilter") }]);
    const inner = (r2.song.channels[0]!.inserts.nodes[0]!.state.data as { graph: { nodes: { id: string }[]; edges: { from: { node: string }; to: { node: string } }[] } }).graph;
    expect(inner.nodes.map((n) => n.id)).toEqual(["drv", "flt"]);
    expect(inner.edges.map((e) => `${e.from.node}>${e.to.node}`).sort()).toEqual(["drv>flt", "flt>out", "in>drv"]);
    // The outer patch is untouched apart from the canvas's data.
    expect(r2.song.channels[0]!.inserts.edges.map((e) => e.id)).toEqual(["a", "b"]);
    expect(applyCommands(r2.song, r2.inverse).song).toEqual(s);
  });

  it("sets parameters, bypass and presets on inner nodes, and removes them healing the wire", () => {
    let s = applyCommands(song(), [{ op: "add_insert", owner, patch: "inserts", canvas: "cc1", node: node("drv") }, { op: "add_insert", owner, patch: "inserts", canvas: "cc1", node: node("flt", "profilter") }]).song;
    s = applyCommands(s, [{ op: "set_params", address: at("drv"), params: { drive: 0.7 } }, { op: "set_bypass", address: at("flt"), on: true }]).song;
    expect(nodeAt(s, at("drv"))?.state.params.drive).toBe(0.7);
    expect(nodeAt(s, at("flt"))?.bypass).toBe(true);
    s = applyCommands(s, [{ op: "remove_insert", address: at("drv") }]).song;
    const inner = (s.channels[0]!.inserts.nodes[0]!.state.data as { graph: { nodes: { id: string }[]; edges: { from: { node: string }; to: { node: string } }[] } }).graph;
    expect(inner.nodes.map((n) => n.id)).toEqual(["flt"]);
    expect(inner.edges.map((e) => `${e.from.node}>${e.to.node}`).sort()).toEqual(["flt>out", "in>flt"]);
  });

  it("refuses a canvas that isn't one", () => {
    const s = Song.parse({ ...song(), channels: [{ ...song().channels[0]!, inserts: { nodes: [{ id: "d", module: { id: "drive", version: "0.1.0" } }], edges: [] } }] });
    expect(() => applyCommands(s, [{ op: "add_insert", owner, patch: "inserts", canvas: "d", node: node("x") }])).toThrow(/isn't a Chain Canvas/);
  });
});

describe("Chain Canvas validation", () => {
  const loop = { nodes: [{ id: "dly", module: { id: "delay", version: "0.1.0" } }], edges: [
    { id: "i", kind: "audio", from: { node: "in", port: "out" }, to: { node: "dly", port: "in" } },
    { id: "o", kind: "audio", from: { node: "dly", port: "out" }, to: { node: "out", port: "in" } },
    { id: "fb", kind: "audio", from: { node: "dly", port: "out" }, to: { node: "dly", port: "in" }, delaySamples: 256, gain: 0.9 },
  ] };
  it("allows a one-sample loop inside a canvas (Faust's ~), which a plain insert patch would refuse", () => {
    const tight = { ...loop, edges: loop.edges.map((e) => (e.id === "fb" ? { ...e, delaySamples: 1 } : e)) };
    expect(() => applyCommands(song(tight), [{ op: "set", field: "title", value: "ok" }])).not.toThrow();
  });
  it("accepts a feedback loop below unity, and refuses one above", () => {
    expect(() => applyCommands(song(loop), [{ op: "set", field: "title", value: "ok" }])).not.toThrow();
    const hot = { ...loop, edges: loop.edges.map((e) => (e.id === "fb" ? { ...e, gain: 1.2 } : e)) };
    expect(() => applyCommands(song(hot), [{ op: "set", field: "title", value: "x" }])).toThrow(/a loop stays at 0.95 or below/);
  });
  it("refuses nesting, a colon in a node id, and references to nodes that aren't there", () => {
    const nested = { nodes: [{ id: "inner", module: { id: "chaincanvas", version: "0.1.0" } }], edges: [] };
    expect(() => applyCommands(song(nested), [{ op: "set", field: "title", value: "x" }])).toThrow(/holds another Chain Canvas/);
    expect(() => applyCommands(song(loop, { macros: [{ slot: 1, targets: [{ node: "ghost", param: "time", min: 0, max: 1 }] }] }), [{ op: "set", field: "title", value: "x" }])).toThrow(/targets ghost/);
    expect(() => applyCommands(song(loop, { solo: "ghost" }), [{ op: "set", field: "title", value: "x" }])).toThrow(/solos ghost/);
    expect(() => applyCommands(song(), [{ op: "add_insert", owner, patch: "inserts", node: node("a:b") }])).toThrow(/contains ":"/);
  });
});

describe("set_canvas_compiled", () => {
  it("records the program on an outer canvas, keeping its graph, and refuses inner nodes and non-canvases", () => {
    const hash = "b".repeat(64);
    const r = applyCommands(song(), [{ op: "set_canvas_compiled", address: { owner, patch: "inserts", node: "cc1" }, hash, structure: "{}" }]);
    expect((r.song.channels[0]!.inserts.nodes[0]!.state.data as { compiled: unknown; graph: unknown }).compiled).toEqual({ hash, structure: "{}" });
    expect(applyCommands(r.song, r.inverse).song).toEqual(song());
    expect(() => applyCommands(song(), [{ op: "set_canvas_compiled", address: at("x"), hash, structure: "{}" }])).toThrow(/outer Chain Canvas/);
  });
});
