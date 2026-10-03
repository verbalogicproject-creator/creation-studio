import { describe, expect, it } from "vitest";
import { Song } from "@creation-studio/synth";
import { MASTER, insertBypassCommand, insertParamsCommand, type Owner } from "./fx.ts";
import { addHqFx, hqNodes, hqOwners, hqPatch, moveHqFx, removeHqFx } from "./hqfx.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

describe("HQ insert command envelopes", () => {
  const bass: Owner = { kind: "channel", id: "bass" };
  for (const owner of [bass, { kind: "bus", id: "verb" } as Owner, MASTER]) {
    it(`adds and undoes on ${owner.kind}`, () => {
      const store = createSynthStore(psyTemplate());
      const before = hqPatch(store.getState().song, owner);
      const added = addHqFx(store.getState().song, owner, "proeq")!;
      expect(store.getState().edit("Add EQ", added.commands)).toBe(true);
      expect(hqNodes(store.getState().song, owner).map((n) => n.id)).toEqual([added.node]);
      expect(store.getState().undoStack).toHaveLength(1);
      store.getState().undo();
      expect(hqPatch(store.getState().song, owner)).toEqual(before);
    });
  }
  it("offers all channels, return buses and master; rejects invalid additions", () => {
    const song = psyTemplate();
    expect(hqOwners(song).map((o) => o.owner.id)).toEqual([...song.channels.map((c) => c.id), ...song.buses.filter((b) => b.kind === "return").map((b) => b.id), "master"]);
    expect(addHqFx(song, bass, "eq3")).toBeUndefined();
    expect(addHqFx(song, { kind: "channel", id: "missing" }, "proeq")).toBeUndefined();
  });
  it("removes dependent cables, edges and macro targets atomically and restores them with one undo", () => {
    const song = psyTemplate();
    const inserts = hqPatch(song, bass)!;
    inserts.nodes.push({ id: "proeq", module: { id: "proeq", version: "0.1.0" }, state: { params: { b1_gain: 6 }, data: {} }, bypass: false });
    inserts.edges.push({ id: "eq-link", kind: "audio", from: { node: "eq", port: "out" }, to: { node: "proeq", port: "in" }, delaySamples: 0 });
    inserts.macros.push({ id: "tone", name: "Tone", value: 0.5, targets: [{ target: { node: "proeq", param: "b1_gain" }, min: -6, max: 6, curve: "linear", mode: "add", depth: 1, invert: false }, { target: { node: "eq", param: "mid_gain" }, min: -6, max: 6, curve: "linear", mode: "add", depth: 1, invert: false }] });
    const connection = (id: string, node: string) => ({ id, source: { kind: "song" as const, ref: "bar" as const }, target: { kind: "insert" as const, owner: "bass", node, param: "b1_gain" }, min: -6, max: 6 });
    song.connections = Song.parse({ ...song, connections: [connection("gone", "proeq"), { ...connection("kept", "eq"), target: { kind: "insert", owner: "bass", node: "eq", param: "mid_gain" } }] }).connections;
    const store = createSynthStore(Song.parse(song));
    const before = store.getState().song;
    expect(store.getState().edit("Remove EQ", removeHqFx(before, bass, "proeq"))).toBe(true);
    const after = store.getState().song;
    expect(after.connections.map((c) => c.id)).toEqual(["kept"]);
    expect(hqPatch(after, bass)!.edges).toEqual([]);
    expect(hqPatch(after, bass)!.macros[0]!.targets.map((t) => t.target.node)).toEqual(["eq"]);
    expect(hqPatch(after, bass)!.nodes).toEqual(inserts.nodes.filter((n) => n.id !== "proeq"));
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(hqPatch(store.getState().song, bass)).toEqual(hqPatch(before, bass));
    expect(store.getState().song.connections).toEqual(before.connections);
  });
  it("reorders HQ slots without changing Lite slots, node states or graph references", () => {
    const store = createSynthStore(psyTemplate());
    for (let i = 0; i < 2; i++) store.getState().edit("Add EQ", addHqFx(store.getState().song, bass, "proeq")!.commands);
    const before = hqPatch(store.getState().song, bass)!;
    expect(store.getState().edit("Move EQ", moveHqFx(store.getState().song, bass, "proeq2", -1))).toBe(true);
    const after = hqPatch(store.getState().song, bass)!;
    expect(after.nodes.slice(0, -2)).toEqual(before.nodes.slice(0, -2));
    expect(after.nodes.slice(-2)).toEqual(before.nodes.slice(-2).reverse());
    expect(after.edges).toEqual(before.edges);
    expect(after.macros).toEqual(before.macros);
    expect(moveHqFx(store.getState().song, bass, "proeq2", -1)).toEqual([]);
    store.getState().undo();
    expect(hqPatch(store.getState().song, bass)).toEqual(before);
  });
  it("engine off and dry DSP bypass are separate, reversible settings", () => {
    const store = createSynthStore(psyTemplate());
    store.getState().edit("Add EQ", addHqFx(store.getState().song, bass, "proeq")!.commands);
    store.getState().edit("Dry EQ", [insertParamsCommand(store.getState().song, bass, "proeq", { bypass: 1, b1_gain: 9 })!]);
    store.getState().edit("Off EQ", [insertBypassCommand(store.getState().song, bass, "proeq", true)!]);
    expect(hqNodes(store.getState().song, bass)[0]).toMatchObject({ bypass: true, state: { params: { bypass: 1, b1_gain: 9 } } });
    store.getState().undo();
    expect(hqNodes(store.getState().song, bass)[0]).toMatchObject({ bypass: false, state: { params: { bypass: 1, b1_gain: 9 } } });
  });
});
