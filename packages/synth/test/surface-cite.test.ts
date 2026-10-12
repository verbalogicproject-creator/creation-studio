import { describe, expect, it } from "vitest";
import { Song } from "../src/schema/song.ts";
import { Command } from "../src/commands.ts";
import { extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { deriveCites } from "../src/node/surface/cite.ts";
import { overlay } from "../src/node/surface/overlay.ts";

const fixture = () => Song.parse({
  schemaVersion: 2, id: "fixture", title: "SG3", created: "fixture", updated: "fixture",
  channels: [
    { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.1.0" } }] },
      inserts: { nodes: [{ id: "comp", module: { id: "comp", version: "0.1.0" } }], edges: [
        { id: "in-comp", kind: "audio", from: { node: "in", port: "out" }, to: { node: "comp", port: "in" } },
        { id: "comp-out", kind: "audio", from: { node: "comp", port: "out" }, to: { node: "out", port: "in" } },
      ] } },
    { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.1.0" } }] } },
  ],
});
const owner = { kind: "channel", id: "bass" }, address = { owner, patch: "inserts", node: "comp-new" };
const commands = (values: unknown[]) => values.map((c) => Command.parse(c));
describe("command-derived citations", () => {
  it("resolves new nodes in command order and sorts/deduplicates every command's cites", () => {
    const song = fixture(), graph = extractSurfaceGraph();
    const first = commands([
      { op: "add_insert", owner, node: { id: "comp-new", module: { id: "comp", version: "0.1.0" } } },
      { op: "set_params", address, params: { threshold: -24, ratio: 4 } },
      { op: "set_key", address, from: { kind: "channel", id: "kick" } },
    ]);
    const second = commands([{ ...first[0] }, { ...first[1], params: { ratio: 4, threshold: -24 } }, { ...first[2] }]);
    const before = JSON.stringify(song), result = deriveCites(song, first, graph);
    expect(deriveCites(song, second, graph).cites).toEqual(result.cites);
    expect(result.cites[1]).toEqual(expect.arrayContaining(["module::comp", "param::comp#ratio", "param::comp#threshold", "module::w:plugin:channel:bass/inserts/comp-new"]));
    expect(result.cites[2]).toEqual(expect.arrayContaining(["port::comp/key", "op::set_key", "track::channel:bass", "track::channel:kick"]));
    expect(Object.values(result.cites).every((ids) => JSON.stringify(ids) === JSON.stringify([...new Set(ids)].sort()))).toBe(true);
    expect(overlay(graph, result.snapshots.at(-1)!).nodes.some((n) => n.id === "module::w:plugin:channel:bass/inserts/comp-new")).toBe(true);
    expect(JSON.stringify(song)).toBe(before);
  });
  it("derives buses, cable endpoints and invented parameters without trusting model citations", () => {
    const song = fixture(), graph = extractSurfaceGraph();
    song.surface.controls.push({ id: "motion", name: "Motion", type: "knob", x: 0, y: 0, w: 1, h: 1, value: 0, latch: false });
    const result = deriveCites(song, commands([
      { op: "add_bus", bus: { id: "new-bus", name: "Space", kind: "return" } },
      { op: "add_send", owner, bus: "new-bus" },
      { op: "add", coll: "connections", item: { id: "motion-new", source: { kind: "control", ref: "motion" }, target: { kind: "insert", owner: "bass", node: "comp", param: "imaginary" }, min: 0, max: 1 } },
    ]), graph);
    expect(result.cites[1]).toContain("track::bus:new-bus");
    expect(result.cites[2]).toEqual(expect.arrayContaining(["module::w:control:motion/x", "param::comp#imaginary", "module::w:plugin:channel:bass/inserts/comp", "op::add"]));
    expect(overlay(graph, song).nodes.some((n) => n.id === "module::w:control:motion/x")).toBe(true);
  });
});
