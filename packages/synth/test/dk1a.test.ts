// DK1a contracts (docs/reviews/how-it-works-2026-10-11.md §7.3, §7.5): the module spec from the real
// descriptors, node addresses, the workspace and its id remapping, and the reference walker.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addressKey, allNodes, danglingRefs, instrumentRoot, moduleSpec, parseAddressKey, portsOf, pruneWorkspace, REF_KINDS,
  refsTo, refsToOwner, remapWorkspace, reservedCollisions, Song, walkRefs, Workspace, type NodeAddress,
} from "../src/index.ts";

const wam = path.resolve(import.meta.dirname, "../../../apps/web/public/wam");
const modules = fs.readdirSync(wam).filter((d) => fs.existsSync(path.join(wam, d, "descriptor.json")));
const specOf = (id: string) => {
  const desc = JSON.parse(fs.readFileSync(path.join(wam, id, "descriptor.json"), "utf8"));
  const metaFile = path.join(wam, id, "dsp-meta.json");
  const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, "utf8")) : undefined;
  return moduleSpec(id, desc, meta === undefined ? undefined : { inputs: meta.inputs, outputs: meta.outputs });
};

describe("the module spec", () => {
  it("reads every shipped descriptor into one shape with a category, ports and parameters", () => {
    expect(modules.length).toBeGreaterThanOrEqual(20);
    for (const id of modules) {
      const s = specOf(id);
      expect(s.params.length, id).toBeGreaterThan(0);
      expect(s.ports.length, id).toBeGreaterThan(0);
      expect(new Set(s.params.map((p) => p.name)).size, `${id}: parameter names are unique`).toBe(s.params.length);
    }
  });

  it("gives instruments notes in and audio out, effects audio in and out, and modulators a mod output", () => {
    for (const id of modules) {
      const s = specOf(id);
      if (s.category === "instrument") {
        expect(portsOf(s, "in", "event").length, id).toBe(1);
        expect(portsOf(s, "in", "audio"), id).toEqual([]);
        expect(portsOf(s, "out", "audio")[0]?.channels, id).toBe(2);
      } else if (s.category === "effect" || s.category === "utility") {
        expect(portsOf(s, "in", "audio")[0]?.role, id).toBe("main");
        expect(portsOf(s, "out", "audio").length, id).toBeGreaterThanOrEqual(1);
      } else {
        expect(s.category, id).toBe("modulator");
        expect(portsOf(s, "out", "mod").length, id).toBe(1);
      }
    }
    expect(["lfo", "envfollow", "random"].every((m) => specOf(m).category === "modulator")).toBe(true);
    expect(["drumkit", "samplesynth"].every((m) => specOf(m).runtime === "native")).toBe(true);
  });

  it("turns audio inputs beyond the main pair into an optional key port", () => {
    const s = moduleSpec("x", { parameters: [] }, { inputs: 4, outputs: 6 });
    expect(portsOf(s, "in")).toEqual([
      { name: "in", kind: "audio", direction: "in", channels: 2, role: "main", optional: false },
      { name: "key", kind: "audio", direction: "in", channels: 2, role: "key", optional: true },
    ]);
    expect(portsOf(s, "out").map((p) => p.name)).toEqual(["out", "out2", "out3"]);
  });

  it("lets a descriptor's own ports win", () => {
    const s = moduleSpec("x", { parameters: [], ports: [{ name: "a", kind: "audio", direction: "in", channels: 1, role: "key" }] });
    expect(s.ports).toEqual([{ name: "a", kind: "audio", direction: "in", channels: 1, role: "key", optional: true }]);
  });

  it("marks meters read-only, host-written and note parameters not cablable, and an effect's gain as a real control", () => {
    const comp = specOf("comp").params.find((p) => p.name === "reduction")!;
    expect(comp.caps).toMatchObject({ readOnly: true, cablable: false, editable: false });
    const acid = specOf("acid");
    expect(acid.params.find((p) => p.name === "bpm")!.caps).toMatchObject({ hostOwned: true, cablable: false });
    expect(acid.params.find((p) => p.name === "gate")!.caps).toMatchObject({ noteDriven: true, cablable: false });
    expect(acid.params.find((p) => p.name === "cutoff")!.caps).toMatchObject({ editable: true, cablable: true, automatable: true });
    expect(specOf("kick").params.find((p) => p.name === "accent_on")!.caps.hostOwned).toBe(true);
    // An LFO's retrigger is the user's switch; on an instrument it is written by the host on a slide.
    expect(specOf("lfo").params.find((p) => p.name === "retrig")!.caps.editable).toBe(true);
    expect(specOf("psybass").params.find((p) => p.name === "retrig")!.caps.hostOwned).toBe(true);
    const fx = moduleSpec("util", { parameters: [{ name: "gain", type: "hslider", min: -24, max: 24, default: 0 }] });
    expect(fx.params[0]!.caps.cablable).toBe(true);
  });

  it("keeps the Drum Kit's per-pad names intact (they are plugin parameter ids)", () => {
    const names = specOf("drumkit").params.map((p) => p.name);
    expect(names).toContain("pad3/tune");
  });
});

const song = () => Song.parse({
  schemaVersion: 1, id: "s", title: "S", created: "x", updated: "x",
  patterns: [
    { id: "pm", kind: "midi", name: "M", lengthBeats: 4, notes: { bass: [], kick: [] } },
    { id: "pa", kind: "audio", name: "A", lengthBeats: 4, asset: { id: "a1" }, channel: "vox" },
    { id: "pz", kind: "automation", name: "Z", lengthBeats: 4, shape: "sh2" },
  ],
  lanes: [{ id: "L", blocks: [{ id: "b1", pattern: "pm", start: 0, length: 4 }, { id: "b2", pattern: "pz", start: 0, length: 4 }] }],
  channels: [
    { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "1" } }] } },
    { id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "drumkit", version: "1" } }] } },
    { id: "snare", name: "Snare", kind: "instrument", source: { channel: "drums", pad: 2 } },
    {
      id: "bass", name: "Bass", kind: "instrument",
      instrument: {
        nodes: [
          { id: "lfo1", module: { id: "lfo", version: "1" } },
          { id: "inst", module: { id: "psybass", version: "1" } },
          { id: "env1", module: { id: "envfollow", version: "1" }, state: { data: { source_channel: "kick" } } },
        ],
        macros: [{ id: "m1", name: "M1", targets: [{ target: { node: "inst", param: "cutoff" }, min: 0, max: 1 }] }],
      },
      inserts: { nodes: [{ id: "eq", module: { id: "eq3", version: "1" } }, { id: "comp", module: { id: "comp", version: "1" } }], edges: [{ id: "e1", kind: "audio", from: { node: "eq", port: "out" }, to: { node: "comp", port: "in" } }] },
      sends: [{ bus: "verb" }], output: "grp", duckFrom: { channel: "kick" }, sidechainFrom: "kick",
    },
    { id: "vox", name: "Vox", kind: "audio" },
  ],
  buses: [{ id: "verb", name: "Verb", kind: "return", output: "grp", inserts: { nodes: [{ id: "room", module: { id: "room", version: "1" } }] } }, { id: "grp", name: "Grp", kind: "group" }, { id: "dly", name: "Dly", kind: "return", output: "grp", sends: [{ bus: "verb" }] }],
  master: { inserts: { nodes: [{ id: "lim", module: { id: "limiter", version: "1" } }] } },
  shapes: [{ id: "sh1", clock: { kind: "note", channel: "bass" } }, { id: "sh2", clock: { kind: "blocks" } }],
  surface: { controls: [{ id: "c1", type: "slider", x: 0, y: 0 }, { id: "t1", type: "shape", shape: "sh1", x: 1, y: 0 }] },
  connections: [
    { id: "k1", source: { kind: "control", ref: "c1" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 0, max: 1 },
    { id: "k2", source: { kind: "macro", channel: "bass", ref: "m1" }, target: { kind: "insert", owner: "verb", node: "room", param: "size" }, min: 0, max: 1 },
    { id: "k3", source: { kind: "modulator", channel: "bass", ref: "lfo1" }, target: { kind: "strip", owner: "bass", param: "sendLevel", bus: "verb" }, min: 0, max: 1 },
    { id: "k4", source: { kind: "meter", channel: "kick", ref: "level" }, target: { kind: "insert", owner: "master", node: "lim", param: "ceiling" }, min: 0, max: 1 },
    { id: "k5", source: { kind: "shape", ref: "sh1", layer: "l1" }, target: { kind: "macro", channel: "bass", ref: "m1" }, min: 0, max: 1 },
    { id: "k6", source: { kind: "note", channel: "bass", ref: "velocity" }, target: { kind: "control", ref: "c1" }, min: 0, max: 1 },
    { id: "k7", source: { kind: "song", ref: "bar" }, target: { kind: "insert", owner: "bass", node: "comp", param: "ratio" }, min: 0, max: 1 },
  ],
});

describe("node addresses", () => {
  it("round-trip through their string form, which never collides between a channel and a bus", () => {
    const a: NodeAddress = { owner: { kind: "channel", id: "x" }, patch: "inserts", node: "eq" };
    const b: NodeAddress = { owner: { kind: "bus", id: "x" }, patch: "inserts", node: "eq" };
    const m: NodeAddress = { owner: { kind: "master" }, patch: "inserts", node: "lim" };
    expect(addressKey(a)).not.toBe(addressKey(b));
    for (const x of [a, b, m]) expect(parseAddressKey(addressKey(x))).toEqual(x);
    expect(parseAddressKey("bus:x/instrument/eq")).toBeUndefined();
    expect(parseAddressKey("nonsense")).toBeUndefined();
  });

  it("list every node of the song, and find the instrument as the first non-modulator", () => {
    const s = song();
    expect([...allNodes(s)].map((n) => addressKey(n.address))).toEqual([
      "channel:kick/instrument/inst", "channel:drums/instrument/inst", "channel:bass/instrument/inst", "channel:bass/instrument/lfo1", "channel:bass/instrument/env1",
      "channel:bass/inserts/eq", "channel:bass/inserts/comp", "bus:verb/inserts/room", "master/inserts/lim",
    ]);
    expect(instrumentRoot(s.channels.find((c) => c.id === "bass")!.instrument)?.id).toBe("inst");
  });

  it("report reserved ids", () => {
    const s = song();
    expect(reservedCollisions(s)).toEqual([]);
    s.channels[0]!.inserts.nodes.push({ id: "out", module: { id: "eq3", version: "1" }, state: { params: {}, data: {} }, bypass: false });
    s.buses.push({ id: "master", name: "M", kind: "group", inserts: { nodes: [], edges: [], macros: [] }, volDb: 0, pan: 0, mute: false });
    expect(reservedCollisions(s)).toHaveLength(2);
  });
});

describe("the workspace", () => {
  const ws = Workspace.parse({
    windows: [
      { id: "w1", type: "playlist", x: 0, y: 0, w: 800, h: 400 },
      { id: "w2", type: "plugin", ref: { kind: "node", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "eq" } }, x: 0, y: 0, w: 960, h: 600, scale: 1.5 },
      { id: "w3", type: "instrument", ref: { kind: "channel", id: "kick" }, x: 0, y: 0, w: 960, h: 600 },
    ],
    focused: "w3",
  });

  it("follows remapped ids", () => {
    const out = remapWorkspace(ws, { channels: new Map([["bass", "bass-2"], ["kick", "kick-2"]]), nodes: new Map([["channel:bass/inserts/eq", "eq-2"], ["channel:kick/inserts/eq", "wrong"]]) });
    expect(out.windows[1]!.ref).toEqual({ kind: "node", address: { owner: { kind: "channel", id: "bass-2" }, patch: "inserts", node: "eq-2" } });
    expect(out.windows[2]!.ref).toEqual({ kind: "channel", id: "kick-2" });
    expect(out.windows[0]!.ref).toEqual({ kind: "song" });
  });

  it("drops windows whose subject is gone, and their focus", () => {
    const s = song();
    expect(pruneWorkspace(ws, s).windows).toHaveLength(3);
    s.channels = s.channels.filter((c) => c.id !== "kick");
    const out = pruneWorkspace(ws, s);
    expect(out.windows.map((w) => w.id)).toEqual(["w1", "w2"]);
    expect(out.focused).toBeUndefined();
  });

  it("keeps the selection and keymap across a JSON round trip, remaps the selection, and prunes what is gone", () => {
    const sel = Workspace.parse({ ...ws, selection: { channel: "kick", pattern: "gone", lane: "nope" }, keymap: { "edit.duplicate": "Ctrl+D" } });
    expect(Workspace.parse(JSON.parse(JSON.stringify(sel)))).toEqual(sel);
    expect(Workspace.parse({}).selection).toEqual({});
    expect(remapWorkspace(sel, { channels: new Map([["kick", "kick-2"]]) }).selection.channel).toBe("kick-2");
    expect(pruneWorkspace(sel, song()).selection).toEqual({ channel: "kick" });
  });
});

describe("the reference walker", () => {
  it("finds every kind of reference in a song that has one of each", () => {
    const kinds = new Set(walkRefs(song()).map((r) => r.kind));
    expect([...REF_KINDS].filter((k) => !kinds.has(k))).toEqual([]);
  });

  it("finds nothing dangling in a whole song", () => {
    expect(danglingRefs(song())).toEqual([]);
  });

  it("answers what refers to a channel: notes, duck, sidechain, follower source, cable sources and the note clock", () => {
    const refs = refsTo(song(), { kind: "channel", id: "kick" });
    expect(refs.map((r) => r.kind).sort()).toEqual(["channel.duckFrom", "connection.source", "node.key", "node.key", "node.sourceChannel", "pattern.notes"]);
    const bass = refsTo(song(), { kind: "channel", id: "bass" }).map((r) => r.kind);
    expect(bass).toContain("shape.noteClock");
    expect(bass).toContain("connection.target");
  });

  it("answers what refers to a bus: sends, outputs, send-level cables and insert cables", () => {
    const verb = refsToOwner(song(), { kind: "bus", id: "verb" }).map((r) => `${r.kind} ${r.path.join("/")}`);
    expect(verb).toEqual([
      "channel.send channels/bass/sends/0",
      "patch.edge buses/verb/inserts/edges/e-in-room/to",
      "patch.edge buses/verb/inserts/edges/e-room-out/from",
      "bus.send buses/dly/sends/0",
      "connection.target connections/k2/target",
      "connection.target connections/k2/target",
      "connection.targetBus connections/k3/target",
    ]);
    expect(refsTo(song(), { kind: "bus", id: "grp" }).map((r) => r.kind)).toEqual(["channel.output", "bus.output", "bus.output"]);
  });

  it("names insert targets by full address, so a node's cables are found when the node goes", () => {
    const refs = refsTo(song(), { kind: "node", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" } });
    // The cable, and the two chain edges the v2 upgrade drew through it (eq → comp, comp → out).
    expect(refs.map((r) => r.kind).sort()).toEqual(["connection.target", "patch.edge", "patch.edge"]);
  });

  it("reports what a delete would leave dangling", () => {
    const s = song();
    s.channels = s.channels.filter((c) => c.id !== "kick");
    const left = danglingRefs(s).map((r) => r.kind).sort();
    expect(left).toEqual(["channel.duckFrom", "connection.source", "node.key", "node.key", "node.sourceChannel", "pattern.notes"]);
  });
});
