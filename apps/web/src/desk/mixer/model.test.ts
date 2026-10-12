import { describe, expect, it } from "vitest";
import { applyEnvelope, type Command, type NodeAddress, type Song } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { MODULE_CATALOG, specOf } from "../catalog.ts";
import { actionCommands, planAction, mixerStrips, insertList, outputChoices, sendChoices, keyChoices, removeBusNotice, planDrop, stripTarget, sendTarget, mixLiveWrites, liveSendValue, type MixerAction } from "./model.ts";

const channel = { kind: "channel", id: "bass" } as const;
const bus = { kind: "bus", id: "delay" } as const;
const master = { kind: "master", id: "master" } as const;
const address: NodeAddress = { owner: channel, patch: "inserts", node: "comp" };
const apply = (song: Song, commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "mixer-test", commands });
const act = (song: Song, action: MixerAction) => {
  const plan = planAction(song, action);
  expect(plan.problem).toBeUndefined();
  expect(plan.commands.length).toBeGreaterThan(0);
  return apply(song, plan.commands).song;
};

describe("mixer strips and inventory", () => {
  it("orders every channel, returns, groups and master, preserving sends and keys", () => {
    let song = act(psyTemplate(), { type: "add-bus", kind: "group", name: "Drums group" });
    song = act(song, { type: "key", address, from: { kind: "channel", id: "kick" }, tap: "post" });
    const strips = mixerStrips(song);
    expect(strips.map((s) => s.id)).toEqual(["kick", "bass", "drums", "verb", "delay", "group", "master"]);
    expect(strips[1]!.sends).toEqual(song.channels[1]!.sends);
    expect(strips[1]!.slots.find((s) => s.node.id === "comp")?.node.key?.tap).toBe("post");
    expect(strips[1]!.slots.find((s) => s.node.id === "comp")?.hasKey).toBe(true);
    expect(strips.filter((s) => s.kind !== "channel").every((s) => s.solo === undefined)).toBe(true);
  });

  it("contains every shipped effect and utility, including all four utilities, and searches names", () => {
    const modules = insertList().flatMap((g) => g.modules);
    expect(modules.map((m) => m.id).sort()).toEqual(MODULE_CATALOG.filter((m) => m.category === "effect" || m.category === "utility" || m.category === "modulator").map((m) => m.id).sort());
    for (const id of ["blend", "crossover", "mix", "utility"]) expect(modules.map((m) => m.id)).toContain(id);
    expect(insertList("  pro eq ").flatMap((g) => g.modules).map((m) => m.id)).toContain("proeq");
    expect(insertList("no-such-effect")).toEqual([]);
  });

  it("uses graph order after reordering, and retains every parallel slot", () => {
    let song = act(psyTemplate(), { type: "move", address, edge: "e-in-eq" });
    expect(mixerStrips(song)[1]!.slots.map((s) => s.node.id)).toEqual(["comp", "eq"]);
    const wire = song.channels[1]!.inserts.edges.find((e) => e.to.node === "out")!;
    song = act(song, { type: "branch", owner: channel, module: "comp", edge: wire.id });
    const strip = mixerStrips(song)[1]!;
    expect(new Set(strip.slots.map((s) => s.node.id)).size).toBe(song.channels[1]!.inserts.nodes.length);
    expect(strip.slots.at(-1)!.node.module.id).toBe("blend");
    expect(strip.wires.length).toBe(song.channels[1]!.inserts.edges.length);
  });
});

describe("one-envelope mixer actions", () => {
  const cases: { name: string; action: MixerAction }[] = [
    { name: "channel fader, pan, mute and solo", action: { type: "mix", owner: channel, patch: { volDb: -8, pan: -0.2, mute: true, solo: true } } },
    { name: "bus fader, pan and mute", action: { type: "mix", owner: bus, patch: { volDb: -4, pan: 0.2, mute: true } } },
    { name: "master fader", action: { type: "mix", owner: master, patch: { volDb: -2 } } },
    { name: "master pan and mute", action: { type: "mix", owner: master, patch: { pan: 0.5, mute: true } } },
    { name: "master output", action: { type: "output", owner: channel, to: null } },
    { name: "existing send level, pre and enable", action: { type: "send", owner: channel, bus: "verb", change: { levelDb: -7, pre: true, on: true } } },
    { name: "new bus send", action: { type: "send", owner: bus, bus: "verb", change: { levelDb: -5, pre: false, on: true } } },
    { name: "remove send", action: { type: "remove-send", owner: channel, bus: "verb" } },
    { name: "channel insert", action: { type: "insert", owner: channel, module: "proeq" } },
    { name: "bus utility", action: { type: "insert", owner: bus, module: "utility" } },
    { name: "master utility", action: { type: "insert", owner: master, module: "mix" } },
    { name: "remove insert", action: { type: "remove-insert", address } },
    { name: "move insert", action: { type: "move", address, edge: "e-in-eq" } },
    { name: "bypass latch", action: { type: "bypass", address, on: false } },
    { name: "node parameters", action: { type: "params", address, params: { threshold: -18, ratio: 4 } } },
    { name: "pre-fader key", action: { type: "key", address, from: { kind: "channel", id: "kick" }, tap: "pre" } },
    { name: "own detector", action: { type: "key", address, from: null, tap: "pre" } },
    { name: "return creation", action: { type: "add-bus", kind: "return", name: "Echo" } },
    { name: "group creation", action: { type: "add-bus", kind: "group", name: "Drum group" } },
    { name: "bus deletion", action: { type: "remove-bus", id: "verb" } },
    { name: "pad output", action: { type: "pad", kit: "drums", pad: 2 } },
  ];
  it.each(cases)("$name applies and undoes", ({ action }) => {
    const song = psyTemplate();
    const commands = actionCommands(song, action);
    const result = apply(song, commands);
    expect(result.song.revision).toBe(song.revision + 1);
    const undone = apply(result.song, result.inverse).song;
    expect(undone.channels).toEqual(song.channels);
    expect(undone.buses).toEqual(song.buses);
    expect(undone.master).toEqual(song.master);
  });

  it("creates a Blend branch in one command and wires it", () => {
    const song = psyTemplate();
    const edge = song.channels[1]!.inserts.edges.find((e) => e.to.node === "out")!.id;
    const commands = actionCommands(song, { type: "branch", owner: channel, module: "comp", edge });
    expect(commands).toHaveLength(1);
    expect(commands[0]!.op).toBe("add_branch");
    const next = apply(song, commands).song.channels[1]!.inserts;
    expect(next.nodes.find((n) => n.module.id === "blend")?.state.params.mix).toBe(0.5);
    expect(next.nodes).toHaveLength(song.channels[1]!.inserts.nodes.length + 2);
  });

  it("adds then sets/removes a bus send using the domain commands", () => {
    let song = act(psyTemplate(), { type: "send", owner: bus, bus: "verb", change: {} });
    expect(actionCommands(song, { type: "send", owner: bus, bus: "verb", change: { pre: true } })[0]!.op).toBe("set_send");
    song = act(song, { type: "send", owner: bus, bus: "verb", change: { pre: true } });
    song = act(song, { type: "remove-send", owner: bus, bus: "verb" });
    expect(song.buses.find((b) => b.id === "delay")!.sends).toEqual([]);
  });

  it("sets group outputs and explains/removes a used bus, rerouting to master and clearing keys", () => {
    let song = act(psyTemplate(), { type: "add-bus", kind: "group", name: "Drum group" });
    song = act(song, { type: "output", owner: channel, to: "group" });
    song = act(song, { type: "output", owner: bus, to: "group" });
    song = act(song, { type: "send", owner: { kind: "channel", id: "kick" }, bus: "group", change: {} });
    song = act(song, { type: "insert", owner: master, module: "comp" });
    song = act(song, { type: "key", address: { owner: master, patch: "inserts", node: "comp" }, from: { kind: "bus", id: "group" }, tap: "post" });
    expect(removeBusNotice(song, "group")).toContain("Bass, Delay will output to Master");
    const next = act(song, { type: "remove-bus", id: "group" });
    expect(next.channels[1]!.output).toBeUndefined();
    expect(next.buses.find((b) => b.id === "delay")!.output).toBeUndefined();
    expect(next.channels[0]!.sends.some((s) => s.bus === "group")).toBe(false);
    expect(next.master.inserts.nodes.find((n) => n.id === "comp")!.key).toBeUndefined();
  });

  it("creates eight audio-less pad strips, refuses duplicates and removes one back to the kit", () => {
    let song = psyTemplate();
    for (let pad = 1; pad <= 8; pad++) song = act(song, { type: "pad", kit: "drums", pad });
    const pads = mixerStrips(song).filter((s) => s.source);
    expect(pads).toHaveLength(8);
    expect(pads.map((s) => s.source!.pad)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(song.channels.filter((c) => c.source).every((c) => c.kind === "audio" && c.instrument === undefined)).toBe(true);
    expect(planAction(song, { type: "pad", kit: "drums", pad: 1 }).problem).toContain("already");
    song = act(song, { type: "remove-pad", channel: pads[0]!.id });
    expect(mixerStrips(song).filter((s) => s.source)).toHaveLength(7);
  });
});

describe("routing refusals", () => {
  it("greys a bus-to-bus send cycle including an off send", () => {
    const song = act(psyTemplate(), { type: "send", owner: bus, bus: "verb", change: { on: false } });
    const choice = sendChoices(song, { kind: "bus", id: "verb" }).find((s) => s.id === "delay")!;
    expect(choice.reason).toMatch(/loop/i);
    expect(planAction(song, { type: "send", owner: { kind: "bus", id: "verb" }, bus: "delay", change: {} }).commands).toEqual([]);
  });

  it("greys self outputs and mixed send/output cycles", () => {
    let song = act(psyTemplate(), { type: "add-bus", kind: "group", name: "Group" });
    song = act(song, { type: "send", owner: { kind: "bus", id: "group" }, bus: "delay", change: {} });
    expect(outputChoices(song, bus).find((c) => c.id === "group")!.reason).toMatch(/loop/i);
    expect(outputChoices(song, { kind: "bus", id: "group" }).find((c) => c.id === "group")!.reason).toMatch(/itself/i);
    expect(planAction(song, { type: "output", owner: channel, to: "verb" }).problem).toContain("group");
  });

  it("refuses a key from the receiver's bus and offers both taps and own signal", () => {
    const song = psyTemplate();
    const choices = keyChoices(song, address);
    expect(choices.find((c) => c.id === "bus:verb:pre")!.reason).toMatch(/loop/i);
    expect(choices.find((c) => c.id === "channel:bass:pre")!.reason).toMatch(/itself/i);
    expect(choices.filter((c) => c.from?.id === "kick").map((c) => c.tap)).toEqual(["pre", "post"]);
    expect(choices[0]!.name).toBe("Own signal");
    expect(choices[0]!.reason).toBeUndefined();
  });

  it("never solos buses/master, accepts no instrument inserts and rejects bad pad numbers", () => {
    expect(planAction(psyTemplate(), { type: "mix", owner: master, patch: { solo: true } }).problem).toContain("channels");
    expect(planAction(psyTemplate(), { type: "mix", owner: bus, patch: { solo: true } }).problem).toContain("channels");
    expect(planAction(psyTemplate(), { type: "insert", owner: channel, module: "acid" }).problem).toContain("effect, utility or modulator");
    expect(planAction(psyTemplate(), { type: "pad", kit: "drums", pad: 9 }).problem).toBeDefined();
  });
});

describe("desk drops", () => {
  it("inserts a module on a slot's input wire and refuses presets in words", () => {
    const song = psyTemplate();
    const plan = planDrop(song, channel, "e-in-eq", { kind: "module", module: "utility", version: specOf("utility")!.version, category: "utility" });
    expect(plan.problem).toBeUndefined();
    expect(mixerStrips(apply(song, plan.commands).song)[1]!.slots[0]!.node.module.id).toBe("utility");
    expect(planDrop(song, channel, undefined, { kind: "preset", preset: "x", module: "comp" }).problem).toContain("lane P");
    expect(planDrop(song, channel, undefined, { kind: "sample", asset: "x" }).problem).toContain("effects, utilities or modulators");
    expect(planDrop(song, channel, undefined, undefined).problem).toContain("Drop");
  });

  it("moves on the same owner with move_insert, and makes adjacent drops a no-op", () => {
    const song = psyTemplate();
    const plan = planDrop(song, channel, "e-in-eq", { kind: "node", address });
    expect(plan.commands[0]!.op).toBe("move_insert");
    expect(mixerStrips(apply(song, plan.commands).song)[1]!.slots[0]!.node.id).toBe("comp");
    const ownWire = song.channels[1]!.inserts.edges.find((e) => e.to.node === "comp")!.id;
    expect(planDrop(song, channel, ownWire, { kind: "node", address }).commands).toEqual([]);
  });

  it.each([false, true])("cross-owner move/copy (%s) preserves values, data, bypass and key atomically", (copy) => {
    let song = act(psyTemplate(), { type: "params", address, params: { ratio: 4 } });
    song = act(song, { type: "key", address, from: { kind: "channel", id: "kick" }, tap: "post" });
    song.channels[1]!.inserts.nodes.find((n) => n.id === "comp")!.state.data = { label: "Keep this" };
    song = apply(song, [{ op: "add", coll: "connections", item: { id: "motion", source: { kind: "song", ref: "beat" }, target: { kind: "insert", owner: "bass", node: "comp", param: "ratio" }, min: 1, max: 8 } }]).song;
    const plan = planDrop(song, bus, undefined, { kind: "node", address }, copy);
    expect(plan.problem).toBeUndefined();
    const result = apply(song, plan.commands);
    const moved = result.song.buses.find((b) => b.id === "delay")!.inserts.nodes.find((n) => n.module.id === "comp")!;
    expect(moved.state.params.ratio).toBe(4);
    expect(moved.state.data.label).toBe("Keep this");
    expect(moved.bypass).toBe(true);
    expect(moved.key?.tap).toBe("post");
    expect(result.song.channels[1]!.inserts.nodes.some((n) => n.id === "comp")).toBe(copy);
    expect(result.song.connections.find((c) => c.id === (copy ? "motion-copy" : "motion"))!.target).toEqual({ kind: "insert", owner: "delay", node: moved.id, param: "ratio" });
    expect(result.song.connections).toHaveLength(copy ? 2 : 1);
    expect(apply(result.song, result.inverse).song.channels).toEqual(song.channels);
    expect(apply(result.song, result.inverse).song.connections).toEqual(song.connections);
  });

  it("copies on the same owner with a fresh node id and refuses a malformed address", () => {
    const song = psyTemplate();
    const plan = planDrop(song, channel, undefined, { kind: "node", address }, true);
    const next = apply(song, plan.commands).song.channels[1]!.inserts;
    expect(next.nodes.map((n) => n.id)).toContain("comp2");
    expect(planDrop(song, channel, undefined, { kind: "node", address: {} as NodeAddress }).problem).toContain("valid node address");
  });
});

describe("live targets", () => {
  it("fader gestures write post sends immediately, leave pre sends alone and keep off sends silent", () => {
    let song = act(psyTemplate(), { type: "send", owner: channel, bus: "verb", change: { on: true } });
    song = act(song, { type: "send", owner: channel, bus: "delay", change: { on: true, pre: true } });
    expect(mixLiveWrites(song, channel, "gainDb", -9)).toEqual([
      { target: { kind: "strip", channel: "bass", param: "gainDb" }, value: -9 },
      { target: { kind: "send", channel: "bass", bus: "verb", param: "gainDb" }, value: -21 },
    ]);
    song = act(song, { type: "send", owner: bus, bus: "verb", change: { on: false } });
    expect(mixLiveWrites(song, bus, "gainDb", -9)[1]!.value).toBe(-96);
    expect(mixLiveWrites(song, master, "gainDb", -3)).toHaveLength(1);
    expect(mixLiveWrites(song, channel, "pan", 0.2)).toHaveLength(1);
  });
  it("uses the coordinator's bus/master targets and accounts for pre/post/off send gain", () => {
    expect(stripTarget(bus, "pan")).toEqual({ kind: "bus", bus: "delay", param: "pan" });
    expect(stripTarget(master, "mute")).toEqual({ kind: "master", param: "mute" });
    expect(sendTarget(bus, "verb")).toEqual({ kind: "send", channel: "delay", bus: "verb", param: "gainDb" });
    let song = act(psyTemplate(), { type: "send", owner: channel, bus: "verb", change: { on: true } });
    let strip = mixerStrips(song)[1]!;
    expect(liveSendValue(strip, "verb", -12)).toBe(strip.volDb - 12);
    song = act(song, { type: "send", owner: channel, bus: "verb", change: { pre: true } });
    strip = mixerStrips(song)[1]!;
    expect(liveSendValue(strip, "verb", -12)).toBe(-12);
    song = act(song, { type: "send", owner: channel, bus: "verb", change: { on: false } });
    expect(liveSendValue(mixerStrips(song)[1]!, "verb", -12)).toBe(-96);
  });
});
