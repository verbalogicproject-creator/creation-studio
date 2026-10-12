// The studio bridge's extras for the instrument faces: audition, the read-only pattern context, the note actions and the Drum Kit's pad actions.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { moduleSpec, type NodeAddress } from "@creation-studio/synth";
import { bridgeContract, mockBridge } from "@creation-studio/plugin-ui";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { headNode } from "./params.ts";
import { acidRiff, addTrackCommands } from "./addtrack.ts";
import { padsOf } from "./drumkit.ts";
import { studioBridge, type BridgeEngine } from "./pluginbridge.ts";

const spec = (id: string) => moduleSpec(id, JSON.parse(readFileSync(new URL(`../../../public/wam/${id}/descriptor.json`, import.meta.url), "utf8")));

function setup(moduleId: string, add?: "acid") {
  const store = createSynthStore(psyTemplate());
  if (add) expect(store.getState().edit("add", addTrackCommands(store.getState().song, add)!)).toBe(true);
  const channel = store.getState().song.channels.find((c) => headNode(c)?.module.id === moduleId)!;
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: headNode(channel)!.id };
  const calls: string[] = [];
  const engine: BridgeEngine = {
    live: () => undefined, touch: () => undefined, applied: async () => undefined, ready: () => true,
    noteOn: (c, n, v, a) => calls.push(`on ${c} ${n} ${v} ${a}`), noteOff: (c, n) => calls.push(`off ${c} ${n}`),
  };
  const { bridge } = studioBridge(address, spec(moduleId), { store, engine });
  return { store, channel, bridge, calls, undo: () => store.getState().undoStack.length };
}

describe("audition", () => {
  it("reaches the engine for the channel and leaves no undo step", () => {
    const { bridge, calls, undo } = setup("psybass");
    expect(bridge.capabilities.audition).toBe(true);
    const before = undo();
    bridge.audition!.noteOn(40, 90, true);
    bridge.audition!.noteOff(40);
    expect(calls).toEqual(["on bass 40 90 true", "off bass 40"]);
    expect(undo()).toBe(before);
  });
  it("is absent for an insert, and the mock records calls", () => {
    const store = createSynthStore(psyTemplate());
    const ch = store.getState().song.channels[0]!;
    expect(store.getState().edit("add", [{ op: "add_insert", owner: { kind: "channel", id: ch.id }, patch: "inserts", node: { id: "fx1", module: { id: "comp", version: spec("comp").version }, params: {} } }])).toBe(true);
    const { bridge } = studioBridge({ owner: { kind: "channel", id: ch.id }, patch: "inserts", node: "fx1" }, spec("comp"), { store, engine: { live() {}, touch() {}, applied: async () => undefined, ready: () => true, noteOn() {}, noteOff() {} } });
    expect(bridge.audition).toBeUndefined();
    expect(bridge.capabilities.audition).toBe(false);
    const m = mockBridge(spec("comp"));
    m.bridge.audition!.noteOn(60);
    m.bridge.audition!.noteOff(60);
    expect(m.auditions).toEqual([{ kind: "on", note: 60 }, { kind: "off", note: 60 }]);
  });
  it("passes the contract with audition present", async () => {
    expect(await bridgeContract(() => mockBridge(spec("comp")))).toEqual([]);
    const fails = await bridgeContract(() => {
      const store = createSynthStore(psyTemplate());
      const ch = store.getState().song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
      const s = spec("psybass");
      const address: NodeAddress = { owner: { kind: "channel", id: ch.id }, patch: "instrument", node: headNode(ch)!.id };
      const first = s.params.find((p) => p.caps.editable && p.control === "continuous")!;
      store.getState().edit("reset", [{ op: "set_params", address, params: { [first.name]: first.default } }]);
      const b0 = store.getState().undoStack.length;
      const engine: BridgeEngine = { live() {}, touch() {}, applied: async () => undefined, ready: () => true, noteOn() {}, noteOff() {} };
      const b = studioBridge(address, s, { store, engine });
      expect(b.bridge.audition).toBeDefined();
      return { bridge: b.bridge, undoSteps: () => store.getState().undoStack.length - b0, moveApplied: b.moveApplied };
    });
    expect(fails).toEqual([]);
  });
});

describe("pattern context and note actions", () => {
  it("shows the Acid riff after adding an Acid track, and the template bass", () => {
    const { bridge, channel } = setup("acid", "acid");
    const v = bridge.context!.pattern()!;
    expect(v.steps).toBe(16);
    expect(v.notes.map((n) => [n.id, n.pitch, n.start, n.slide, n.accent])).toEqual(acidRiff().map((n) => [n.id, n.pitch, n.start, n.slide, n.accent]));
    expect(channel.id).toMatch(/^acid/);
    const bass = setup("psybass").bridge.context!.pattern()!;
    expect(bass.notes.length).toBeGreaterThan(0);
    expect(bass.steps).toBe(bass.lengthBeats * 4);
  });
  it("re-emits on song changes", () => {
    const { bridge, store } = setup("acid", "acid");
    let n = 0;
    const off = bridge.context!.subscribe(() => n++);
    bridge.action("note-accent", { id: "n2", on: true });
    expect(n).toBeGreaterThan(0);
    off();
    const seen = n;
    store.getState().undo();
    expect(n).toBe(seen);
  });
  const one = async (act: string, payload: unknown, check: (b: ReturnType<typeof setup>["bridge"]) => void, checkBack: (b: ReturnType<typeof setup>["bridge"]) => void) => {
    const { bridge, store, undo } = setup("acid", "acid");
    const before = undo();
    const was = JSON.stringify(bridge.context!.pattern());
    expect(await bridge.action(act, payload)).toBe(true);
    expect(undo()).toBe(before + 1);
    check(bridge);
    store.getState().undo();
    expect(JSON.stringify(bridge.context!.pattern())).toBe(was);
    checkBack(bridge);
  };
  const note = (b: ReturnType<typeof setup>["bridge"], id: string) => b.context!.pattern()!.notes.find((n) => n.id === id)!;
  it("note-toggle adds then removes a 1/16 note, each one step", async () => {
    await one("note-toggle", { step: 1, pitch: 61 }, (b) => expect(b.context!.pattern()!.notes.some((n) => n.pitch === 61 && n.start === 0.25)).toBe(true), (b) => expect(b.context!.pattern()!.notes.some((n) => n.pitch === 61)).toBe(false));
    await one("note-toggle", { step: 0, pitch: 57 }, (b) => expect(b.context!.pattern()!.notes.some((n) => n.id === "n1")).toBe(false), (b) => expect(note(b, "n1").pitch).toBe(57));
  });
  it("note-accent, note-slide and note-pitch are one step each", async () => {
    await one("note-accent", { id: "n2", on: true }, (b) => expect(note(b, "n2").accent).toBe(true), (b) => expect(note(b, "n2").accent).toBe(false));
    await one("note-slide", { id: "n2", on: true }, (b) => expect(note(b, "n2").slide).toBe(true), (b) => expect(note(b, "n2").slide).toBe(false));
    await one("note-pitch", { id: "n2", pitch: 64 }, (b) => expect(note(b, "n2").pitch).toBe(64), (b) => expect(note(b, "n2").pitch).toBe(57));
  });
  it("refuses bad payloads and unknown actions without an undo step", async () => {
    const { bridge, undo } = setup("acid", "acid");
    const before = undo();
    for (const [a, p] of [["note-toggle", { step: 99, pitch: 60 }], ["note-toggle", { step: 0.5, pitch: 60 }], ["note-accent", { id: "zzz", on: true }], ["note-pitch", { id: "n1", pitch: 200 }], ["note-slide", null], ["no-such-action", {}], ["pad-name", { pad: 1, name: "x" }], ["pad-recipe", { pad: 1 }], ["pad-clear", { pad: 1 }]] as const) {
      expect(await bridge.action(a, p)).toBe(false);
    }
    expect(undo()).toBe(before);
  });
});

describe("Drum Kit pad actions", () => {
  const kit = () => setup("drumkit");
  it("pad-sample, pad-copy and pad-clear are one undo step each and undo restores", async () => {
    const { bridge, store, channel, undo } = kit();
    const pads = () => padsOf(store.getState().song, channel.id);
    const start = JSON.stringify(pads());
    let n = undo();
    expect(await bridge.action("pad-sample", { pad: 2, asset: { id: "lib:abc", provider: "library" }, name: "Mine" })).toBe(true);
    expect(undo()).toBe(++n);
    expect(pads()[1]!.asset.id).toBe("lib:abc");
    expect(await bridge.action("pad-copy", { from: 2, to: 5 })).toBe(true);
    expect(undo()).toBe(++n);
    expect(pads()[4]!.asset.id).toBe("lib:abc");
    expect(await bridge.action("pad-clear", { pad: 2 })).toBe(true);
    expect(undo()).toBe(++n);
    expect(pads()[1]).toBeNull();
    expect(await bridge.action("pad-sample", { pad: 3, asset: "lib:str" })).toBe(true);
    expect(pads()[2]!.asset.id).toBe("lib:str");
    for (let i = 0; i < 4; i++) store.getState().undo();
    expect(JSON.stringify(pads())).toBe(start);
  });
  it("refuses bad pads, a copy onto itself, and pad actions on a non-drumkit", async () => {
    const { bridge, undo } = kit();
    const before = undo();
    for (const [a, p] of [["pad-sample", { pad: 9, asset: "x" }], ["pad-sample", { pad: 1 }], ["pad-copy", { from: 1, to: 1 }], ["pad-clear", { pad: 0 }]] as const) expect(await bridge.action(a, p)).toBe(false);
    expect(undo()).toBe(before);
    expect(await setup("psybass").bridge.action("pad-clear", { pad: 1 })).toBe(false);
  });
});
