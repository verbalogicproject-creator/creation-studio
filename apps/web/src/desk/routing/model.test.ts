import { describe, expect, it } from "vitest";
import { applyEnvelope, patchAt, type Song } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { actionCommands, keyChoices, outputChoices, sendChoices } from "../mixer/model.ts";
import { specOf } from "../catalog.ts";
import { fitViewport, nodeKey, placedNode, planRoutingAction, portPoint, routingCommands, routingGraph, wirePath, worldPoint, zoomViewport, type RoutingAction } from "./model.ts";

const owner = { kind: "channel", id: "bass" } as const;
const bus = { kind: "bus", id: "delay" } as const;
const address = { owner, patch: "inserts", node: "comp" } as const;
const end = (node: string, port: string, patch: "instrument" | "inserts" = "inserts") => ({ node: nodeKey(owner, patch, node), port });
const apply = (song: Song, action: RoutingAction) => {
  const plan = planRoutingAction(song, action);
  expect(plan.problem).toBeUndefined();
  expect(plan.commands.length).toBeGreaterThan(0);
  return applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "routing-test", commands: plan.commands });
};

describe("song audio graph", () => {
  it("puts channels, instrument graphs, insert graphs, buses and master in columns", () => {
    const song = psyTemplate(), graph = routingGraph(song);
    expect(graph.columns.map((c) => c.id)).toEqual(["channel:kick", "channel:bass", "channel:drums", "bus:verb", "bus:delay", "master"]);
    const real = graph.nodes.filter((n) => n.address);
    expect(real).toHaveLength(song.channels.reduce((sum, c) => sum + c.instrument!.nodes.length + c.inserts.nodes.length, 0) + song.buses.reduce((sum, b) => sum + b.inserts.nodes.length, 0) + song.master.inserts.nodes.length);
    expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length);
    expect(new Set(graph.wires.map((w) => w.id)).size).toBe(graph.wires.length);
    for (const node of real) expect(node.ports).toEqual(specOf(patchAt(song, node.address!.owner, node.patch)!.nodes.find((n) => n.id === node.node)!.module.id)!.ports);
    const bass = graph.nodes.filter((n) => n.owner.kind === "channel" && n.owner.id === "bass");
    expect(bass.find((n) => n.patch === "instrument" && n.node === "inst")!.y).toBeLessThan(bass.find((n) => n.patch === "inserts" && n.node === "eq")!.y);
    const comp = bass.find((n) => n.node === "comp")!;
    expect(comp.ports.find((p) => p.name === "key")?.role).toBe("key");
    expect(graph.wires.filter((w) => w.kind === "output")).toHaveLength(5);
    expect(graph.wires.filter((w) => w.kind === "send")).toHaveLength(song.channels.reduce((sum, c) => sum + c.sends.length, 0));
    for (const wire of graph.wires) for (const endpoint of [wire.from, wire.to]) expect(graph.nodes.some((n) => n.id === endpoint.node)).toBe(true);
  });

  it("shows disabled sends, group outputs and both key taps using the shared choices", () => {
    let song = psyTemplate();
    song = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "routing-group", commands: actionCommands(song, { type: "add-bus", kind: "group", name: "Drum group" }) }).song;
    song = apply(song, { type: "output", owner, to: "group" }).song;
    song = apply(song, { type: "send", owner: bus, bus: "verb", change: { on: false } }).song;
    song = apply(song, { type: "key", address, from: { kind: "channel", id: "kick" }, tap: "post" }).song;
    const graph = routingGraph(song);
    expect(graph.wires.find((w) => w.id === "channel:bass/output")!.to.node).toBe("bus:group/inserts/in");
    expect(graph.wires.find((w) => w.id === "bus:delay/send/verb")!.on).toBe(false);
    expect(graph.wires.find((w) => w.kind === "key")!.name).toContain("after fader");
    expect(keyChoices(song, address).find((c) => c.id === "bus:verb:pre")!.reason).toMatch(/loop/i);
    expect(outputChoices(song, { kind: "bus", id: "group" }).find((c) => c.id === "group")!.reason).toMatch(/itself/i);
    expect(sendChoices(song, { kind: "bus", id: "verb" }).find((c) => c.id === "delay")!.reason).toMatch(/loop/i);
  });

  it("keeps empty patches, unknown nodes, multi-output ports and pad-source wires visible", () => {
    let song = psyTemplate();
    song = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "routing-pad", commands: actionCommands(song, { type: "pad", kit: "drums", pad: 2 }) }).song;
    song = apply(song, { type: "insert", owner: bus, patch: "inserts", module: "crossover" }).song;
    const graph = routingGraph(song);
    expect(graph.wires.find((w) => w.id === "channel:drums-pad2/pad")?.name).toContain("Pad 2");
    expect(graph.wires.find((w) => w.id === "channel:drums-pad2/inserts/implicit")).toBeDefined();
    expect(graph.nodes.find((n) => n.node === "crossover")!.ports.filter((p) => p.direction === "out")).toHaveLength(3);
    song.master.inserts.nodes[0]!.module.id = "missing-module";
    expect(routingGraph(song).nodes.find((n) => n.node === song.master.inserts.nodes[0]!.id)!.name).toBe("missing-module");
  });

  it("shows an explicit instrument in end and a root with modulators but no effect chain", () => {
    const song = psyTemplate(), patch = song.channels[1]!.instrument!;
    patch.edges = [{ id: "signal", kind: "audio", from: { node: "in", port: "out" }, to: { node: "out", port: "in" }, delaySamples: 0 }];
    expect(routingGraph(song).nodes.find((n) => n.id === "channel:bass/instrument/in")).toBeDefined();
    patch.edges = [];
    patch.nodes.push({ id: "motion", module: { id: "lfo", version: specOf("lfo")!.version }, state: { params: {}, data: {} }, bypass: false });
    const graph = routingGraph(song);
    expect(graph.wires.find((w) => w.id === "channel:bass/instrument/implicit")?.from.node).toBe("channel:bass/instrument/inst");
    expect(graph.nodes.find((n) => n.node === "motion")!.ports[0]!.kind).toBe("mod");
    expect(planRoutingAction(song, { type: "connect", from: end("motion", "out", "instrument"), to: end("out", "in", "instrument") }).problem).toContain("mod");
  });
});

describe("gesture commands apply in one envelope", () => {
  const cases: { label: string; action: RoutingAction; op: string }[] = [
    { label: "insert on channel wire", action: { type: "insert", owner, patch: "inserts", edge: "e-in-eq", module: "utility" }, op: "add_insert" },
    { label: "insert on bus", action: { type: "insert", owner: bus, patch: "inserts", module: "comp" }, op: "add_insert" },
    { label: "insert on master", action: { type: "insert", owner: { kind: "master", id: "master" }, patch: "inserts", module: "proeq" }, op: "add_insert" },
    { label: "insert after instrument", action: { type: "insert", owner, patch: "instrument", module: "utility" }, op: "add_insert" },
    { label: "parallel branch", action: { type: "branch", owner, patch: "inserts", edge: "e-in-eq", module: "comp" }, op: "add_branch" },
    { label: "bypass", action: { type: "bypass", address, on: false }, op: "set_bypass" },
    { label: "remove", action: { type: "remove-insert", address }, op: "remove_insert" },
    { label: "move to wire", action: { type: "move", address, edge: "e-in-eq" }, op: "move_insert" },
    { label: "connect", action: { type: "connect", from: end("in", "out"), to: end("comp", "in") }, op: "connect_audio" },
    { label: "disconnect", action: { type: "disconnect", owner, patch: "inserts", edge: "e-in-eq" }, op: "disconnect_audio" },
    { label: "wire level and delay", action: { type: "edge", owner, patch: "inserts", edge: "e-in-eq", gain: 0.5, delaySamples: 256 }, op: "set_edge" },
    { label: "external key", action: { type: "key", address, from: { kind: "channel", id: "kick" }, tap: "pre" }, op: "set_key" },
    { label: "own signal key", action: { type: "key", address, from: null, tap: "pre" }, op: "set_key" },
    { label: "output", action: { type: "output", owner, to: null }, op: "set_output" },
    { label: "new send", action: { type: "send", owner: bus, bus: "verb", change: {} }, op: "add_send" },
    { label: "remove send", action: { type: "remove-send", owner, bus: "verb" }, op: "remove_send" },
  ];
  it.each(cases)("$label", ({ action, op }) => {
    const song = psyTemplate(), commands = routingCommands(song, action);
    expect(commands).toHaveLength(1); expect(commands[0]!.op).toBe(op);
    const result = apply(song, action);
    expect(result.song.revision).toBe(song.revision + 1);
    expect(applyEnvelope(result.song, { baseRevision: result.song.revision, idempotencyKey: "routing-inverse", commands: result.inverse }).song.channels).toEqual(song.channels);
  });

  it("adds exactly the requested effect and one Blend, replacing one edge with four", () => {
    const song = psyTemplate(), before = song.channels[1]!.inserts;
    const after = apply(song, { type: "branch", owner, patch: "inserts", edge: "e-in-eq", module: "utility" }).song.channels[1]!.inserts;
    expect(after.nodes.filter((n) => !before.nodes.some((old) => old.id === n.id)).map((n) => n.module.id)).toEqual(["utility", "blend"]);
    expect(after.nodes.find((n) => n.module.id === "blend")!.state.params.mix).toBe(0.5);
    expect(after.edges).toHaveLength(before.edges.length + 3);
    expect(after.edges.filter((e) => !before.edges.some((old) => old.id === e.id))).toHaveLength(4);
    expect(after.edges.filter((e) => e.to.node === "blend")).toHaveLength(2);
    expect(after.edges.some((e) => e.id === "e-in-eq")).toBe(false);
  });

  it.each(["instrument", "inserts"] as const)("branches on an implicit %s wire in one undo step", (patch) => {
    const song = psyTemplate();
    if (patch === "inserts") song.channels[1]!.inserts = { nodes: [], edges: [], macros: [] };
    else song.channels[1]!.instrument!.edges = [];
    const plan = planRoutingAction(song, { type: "branch", owner, patch, module: "utility" });
    expect(plan.problem).toBeUndefined(); expect(plan.commands.map((c) => c.op)).toEqual(["connect_audio", "add_branch"]);
    const result = apply(song, { type: "branch", owner, patch, module: "utility" });
    expect(patchAt(result.song, owner, patch)!.edges).toHaveLength(4);
    expect(result.song.revision).toBe(song.revision + 1);
  });

  it("scopes ids to the instrument patch and wires its spec key port", () => {
    let song = apply(psyTemplate(), { type: "insert", owner, patch: "instrument", module: "comp" }).song;
    song = apply(song, { type: "insert", owner, patch: "instrument", module: "comp" }).song;
    expect(song.channels[1]!.instrument!.nodes.map((n) => n.id)).toEqual(["inst", "comp", "comp-2"]);
    song = apply(song, { type: "connect", from: end("inst", "out", "instrument"), to: end("comp", "key", "instrument") }).song;
    expect(song.channels[1]!.instrument!.edges.some((e) => "port" in e.to && e.to.port === "key")).toBe(true);
  });

  it("orders instrument effects by their graph after moving them", () => {
    let song = apply(psyTemplate(), { type: "insert", owner, patch: "instrument", module: "utility" }).song;
    song = apply(song, { type: "insert", owner, patch: "instrument", module: "comp" }).song;
    const edge = song.channels[1]!.instrument!.edges.find((e) => e.to.node === "utility")!;
    song = apply(song, { type: "move", address: { owner, patch: "instrument", node: "comp" }, edge: edge.id }).song;
    const nodes = routingGraph(song).nodes;
    expect(nodes.find((n) => n.id === "channel:bass/instrument/comp")!.y).toBeLessThan(nodes.find((n) => n.id === "channel:bass/instrument/utility")!.y);
  });
});

describe("routing refusals", () => {
  it("refuses a cycle and short feedback delays, accepts feedback with a block delay", () => {
    const song = psyTemplate(), action = { type: "connect", from: end("comp", "out"), to: end("eq", "in") } as const;
    expect(planRoutingAction(song, action).problem).toMatch(/loop|cycle/i);
    expect(planRoutingAction(song, action).commands).toEqual([]);
    expect(planRoutingAction(song, { ...action, delaySamples: 1 }).problem).toMatch(/128|delay/i);
    const next = apply(song, { ...action, delaySamples: 128, gain: 0.25 }).song;
    expect(next.channels[1]!.inserts.edges.at(-1)).toMatchObject({ delaySamples: 128, gain: 0.25 });
  });
  it("refuses wrong kinds, direction, duplicate wires, missing nodes and cross-patch cables in words", () => {
    const song = psyTemplate();
    expect(planRoutingAction(song, { type: "connect", from: end("in", "out"), to: end("inst", "notes", "instrument") }).problem).toContain("one patch");
    expect(planRoutingAction(song, { type: "connect", from: end("inst", "out", "instrument"), to: end("inst", "notes", "instrument") }).problem).toContain("event");
    expect(planRoutingAction(song, { type: "connect", from: end("comp", "in"), to: end("eq", "in") }).problem).toContain("no output");
    expect(planRoutingAction(song, { type: "connect", from: end("in", "out"), to: end("eq", "in") }).problem).toContain("already wired");
    expect(planRoutingAction(song, { type: "connect", from: end("gone", "out"), to: end("eq", "in") }).problem).toContain("no longer");
    expect(planRoutingAction(song, { type: "insert", owner, patch: "inserts", module: "acid" }).problem).toContain("effect, utility or modulator");
    expect(planRoutingAction(song, { type: "disconnect", owner, patch: "instrument" }).problem).toContain("implicit");
    expect(planRoutingAction(song, { type: "remove-insert", address: { owner, patch: "instrument", node: "inst" } }).problem).toContain("instrument itself");
    expect(planRoutingAction(song, { type: "move", address: { owner, patch: "instrument", node: "inst" }, edge: song.channels[1]!.instrument!.edges[0]!.id }).problem).toContain("instrument itself");
  });
  it("reuses the Mixer's mixed owner cycle refusals", () => {
    const song = apply(psyTemplate(), { type: "send", owner: bus, bus: "verb", change: {} }).song;
    expect(planRoutingAction(song, { type: "send", owner: { kind: "bus", id: "verb" }, bus: "delay", change: {} }).problem).toBe(sendChoices(song, { kind: "bus", id: "verb" }).find((c) => c.id === "delay")!.reason);
  });
});

describe("view geometry is independent of song data", () => {
  it("fits a wide song without clipping owners at a minimum zoom", () => {
    const song = psyTemplate();
    song.channels = Array.from({ length: 64 }, (_, i) => ({ ...song.channels[0]!, id: `track-${i}`, name: `Track ${i}`, sends: [] }));
    const graph = routingGraph(song), view = fitViewport(graph, {}, 1000, 500);
    expect(view.scale).toBeLessThan(0.15);
    for (const node of graph.nodes) {
      expect(node.x * view.scale + view.x).toBeGreaterThanOrEqual(0);
      expect((node.x + node.width) * view.scale + view.x).toBeLessThanOrEqual(1000);
    }
    expect(zoomViewport(view, { x: 500, y: 250 }, -100).scale).toBeGreaterThan(view.scale);
  });
  it("moves boxes and their port anchors, fits them, and zooms about the pointer", () => {
    const song = psyTemplate(), before = JSON.stringify(song), graph = routingGraph(song), original = graph.nodes[0]!;
    const positions = { [original.id]: { x: -100, y: -80 } }, moved = placedNode(original, positions);
    expect(moved.x).toBe(-100); expect(portPoint(moved, "out").x).toBe(-100 + moved.width);
    expect(wirePath({ x: 0, y: 0 }, { x: 200, y: 100 })).toContain("C");
    const view = fitViewport(graph, positions, 1100, 550), pointer = { x: 500, y: 250 }, world = worldPoint(pointer, view);
    const zoom = zoomViewport(view, pointer, -200);
    expect(worldPoint(pointer, zoom).x).toBeCloseTo(world.x); expect(worldPoint(pointer, zoom).y).toBeCloseTo(world.y);
    for (const n of graph.nodes.map((n) => placedNode(n, positions))) {
      expect(n.x * view.scale + view.x).toBeGreaterThanOrEqual(0);
      expect((n.x + n.width) * view.scale + view.x).toBeLessThanOrEqual(1100);
      expect(n.y * view.scale + view.y).toBeGreaterThanOrEqual(0);
      expect((n.y + n.height) * view.scale + view.y).toBeLessThanOrEqual(550);
    }
    expect(JSON.stringify(song)).toBe(before);
  });
});
