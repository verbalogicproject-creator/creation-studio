// G01 (LABS §118, the production-readiness review): a MIDI control cabled into a frozen track changes what the freeze rendered,
// so its saved value is part of the freeze identity; its hardware mapping is not, and songs without such a cable keep their hash.
import { describe, expect, it } from "vitest";
import { Song, applyCommands } from "../src/index.ts";
import { channelFreezeHash } from "../src/freeze.ts";

const base = () => Song.parse({
  schemaVersion: 2, id: "f", title: "Freeze", created: "x", updated: "x",
  channels: [{ id: "lead", name: "Lead", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "litesynth", version: "0.1.0" } }] } }],
});
const control = { id: "k1", name: "Dial", device: "Box", channel: 0, cc: 74, value: 0.1 };
const cable = { id: "c1", source: { kind: "midi", ref: "k1" }, target: { kind: "instrument", channel: "lead", param: "cutoff" }, min: 0, max: 1 };

describe("freeze identity and MIDI sources", () => {
  it("a cabled control's value changes the hash; its device, channel and CC don't", () => {
    const s = applyCommands(base(), [{ op: "add", coll: "midi/controls", item: control }, { op: "add", coll: "connections", item: cable }]).song;
    const h = channelFreezeHash(s, "lead");
    const moved = applyCommands(s, [{ op: "update", coll: "midi/controls", id: "k1", patch: { value: 0.9 } }]).song;
    expect(channelFreezeHash(moved, "lead")).not.toBe(h);
    const remapped = applyCommands(s, [{ op: "update", coll: "midi/controls", id: "k1", patch: { device: "Other", cc: 20 } }]).song;
    expect(channelFreezeHash(remapped, "lead")).toBe(h);
  });
  it("a control no cable reads changes nothing", () => {
    const s = base(), h = channelFreezeHash(s, "lead");
    expect(channelFreezeHash(applyCommands(s, [{ op: "add", coll: "midi/controls", item: control }]).song, "lead")).toBe(h);
  });
});
