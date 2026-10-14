// MIDI controllers foundation (2026-10-13): hardware controls, "move" links and `midi` cable sources live in the song,
// are edited through the ordinary collection commands (one undo step each), and validation keeps their references real.
import { describe, expect, it } from "vitest";
import { Song, applyCommands } from "../src/index.ts";

const song = () => Song.parse({
  schemaVersion: 2, id: "m", title: "MIDI", created: "x", updated: "x",
  channels: [{ id: "lead", name: "Lead", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.4.0" } }] }, inserts: { nodes: [{ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { data: { graph: { nodes: [{ id: "drv", module: { id: "drive", version: "0.1.0" } }], edges: [] } } } }] } }],
});
const dial = { id: "k1", name: "Dial 1", device: "Slider box", channel: 0, cc: 74 };
const move = { id: "l1", control: "k1", target: { kind: "param", owner: { kind: "channel", id: "lead" }, patch: "instrument", node: "inst", param: "filter_cutoff" } };

describe("MIDI controls and links", () => {
  it("adds a control and a move link through the collection commands, one undo step", () => {
    const r = applyCommands(song(), [{ op: "add", coll: "midi/controls", item: dial }, { op: "add", coll: "midi/links", item: move }]);
    expect(r.song.midi.controls[0]).toMatchObject({ device: "Slider box", channel: 0, cc: 74, kind: "cc", encoder: "absolute", value: 0 });
    expect(r.song.midi.links[0]).toMatchObject({ control: "k1", min: 0, max: 1, pickup: true, invert: false });
    expect(applyCommands(r.song, r.inverse).song).toEqual(song());
  });
  it("links into a Chain Canvas's inner node", () => {
    const inner = { ...move, id: "l2", target: { kind: "param", owner: { kind: "channel", id: "lead" }, patch: "inserts", canvas: "cc1", node: "drv", param: "drive" } };
    expect(() => applyCommands(song(), [{ op: "add", coll: "midi/controls", item: dial }, { op: "add", coll: "midi/links", item: inner }])).not.toThrow();
  });
  it("takes a midi control as a cable source (a modulate link)", () => {
    const cable = { id: "c1", source: { kind: "midi", ref: "k1" }, target: { kind: "instrument", channel: "lead", param: "filter_cutoff" }, min: 0, max: 1 };
    const r = applyCommands(song(), [{ op: "add", coll: "midi/controls", item: dial }, { op: "add", coll: "connections", item: cable }]);
    expect(r.song.connections[0]!.source).toEqual({ kind: "midi", ref: "k1" });
  });
  it("refuses links and cables to controls or nodes that don't exist", () => {
    expect(() => applyCommands(song(), [{ op: "add", coll: "midi/links", item: move }])).toThrow(/uses control k1/);
    expect(() => applyCommands(song(), [{ op: "add", coll: "midi/controls", item: dial }, { op: "add", coll: "midi/links", item: { ...move, target: { ...move.target, node: "ghost" } } }])).toThrow(/isn't in the song/);
    expect(() => applyCommands(song(), [{ op: "add", coll: "connections", item: { id: "c1", source: { kind: "midi", ref: "nope" }, target: { kind: "instrument", channel: "lead", param: "filter_cutoff" }, min: 0, max: 1 } }])).toThrow(/MIDI control nope/);
  });
  it("moves a mixer fader, and refuses a strip that isn't there or a send with no bus", () => {
    const fader = { ...move, id: "l3", target: { kind: "strip", owner: "lead", param: "volDb" } };
    expect(() => applyCommands(song(), [{ op: "add", coll: "midi/controls", item: dial }, { op: "add", coll: "midi/links", item: fader }])).not.toThrow();
    expect(() => applyCommands(song(), [{ op: "add", coll: "midi/controls", item: dial }, { op: "add", coll: "midi/links", item: { ...fader, target: { kind: "strip", owner: "ghost", param: "volDb" } } }])).toThrow(/strip of ghost/);
    expect(() => applyCommands(song(), [{ op: "add", coll: "midi/controls", item: dial }, { op: "add", coll: "midi/links", item: { ...fader, target: { kind: "strip", owner: "lead", param: "sendLevel" } } }])).toThrow(/names no bus/);
  });
});
