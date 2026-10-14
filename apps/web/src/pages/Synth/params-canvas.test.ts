// Live knob moves on an effect inside a Chain Canvas: the page must see the inner effect's engine unit (`cc1:eq`), or a
// drag only reaches the engine on release (the user, 2026-10-13: "only when I drop... no live modulation").
import { describe, expect, it } from "vitest";
import { Song } from "@creation-studio/synth";
import { baseValue, targetExists } from "./params.ts";

const song = Song.parse({ schemaVersion: 2, id: "s", title: "t", created: "x", updated: "x",
  channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [{ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { data: { graph: {
    nodes: [{ id: "eq", module: { id: "proeq", version: "0.2.0" }, state: { params: { b1_freq: 300 } }, bypass: true }],
    edges: [{ id: "a", kind: "audio", from: { node: "in", port: "out" }, to: { node: "eq", port: "in" } }, { id: "b", kind: "audio", from: { node: "eq", port: "out" }, to: { node: "out", port: "in" } }] } } } }], edges: [] } }] });

describe("live parameters of a Chain Canvas's inner effects", () => {
  it("finds the inner unit (even bypassed: the hybrid keeps it and blends it out) and its current value", () => {
    expect(targetExists(song, { kind: "insert", owner: "lead", node: "cc1:eq", param: "b1_freq" })).toBe(true);
    expect(baseValue(song, { kind: "insert", owner: "lead", node: "cc1:eq", param: "b1_freq" })).toBe(300);
    expect(targetExists(song, { kind: "insert", owner: "lead", node: "cc1:ghost", param: "b1_freq" })).toBe(false);
    expect(targetExists(song, { kind: "insert", owner: "lead", node: "nope:eq", param: "b1_freq" })).toBe(false);
  });
});
