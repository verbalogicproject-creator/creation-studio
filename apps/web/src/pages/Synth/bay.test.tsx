// The patch bay on the page: the migration of old macro targets (once, in one envelope), evaluation over the table (add and set, invert,
// summing, chains, the cycle refusal through the validator, the cap on the master and returns), suggestions per kind of source, the
// crossfade recipe and what the rings and "What moves this?" read. No test pins a measured number.
import { applyEnvelope, Song, type Command } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import eqRaw from "../../../public/wam/eq3/descriptor.json?raw";
import zitaRaw from "../../../public/wam/zita/descriptor.json?raw";
import limiterRaw from "../../../public/wam/limiter/descriptor.json?raw";
import { MACRO_SPEC, resolve, specOf } from "@creation-studio/synth";
import {
  addCable, bayParamTargets, cablesOn, capRow, commandsProblem, connectionsFrom, crossfadeCommands, evaluateBay, affectedTargets, migrationCommands, needsMigration, optionGroups, paramTargetsOf, reachCap, removeCable, setCable, sourceName, suggestedEntries, targetCatalog,
  type TargetEntry,
} from "./bay.ts";
import { macroSource, macrosOf, macroValueCommand } from "./macros.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { paramValue } from "./params.ts";
import { PSY_BASS_PARAMS, psyTemplate } from "./template.ts";

for (const [id, raw] of [["psybass", bassRaw], ["eq3", eqRaw], ["zita", zitaRaw], ["limiter", limiterRaw]] as const) setModuleFacts(parseDescriptor(id, JSON.parse(raw)));

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `bay-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const t = psyTemplate();
const cutoff = { kind: "instrument", channel: "bass", param: "cutoff" } as const;
const bassCutoff = { kind: "instrument", channel: "bass", param: "cutoff" } as const;
const slider = { kind: "control", ref: "s1" } as const;
const control = (id: string, type: "slider" | "knob" | "xy" | "pad" | "toggle", value = 0, extra: Record<string, unknown> = {}): Command => ({ op: "add", coll: "surface/controls", item: { id, type, name: "", x: 0, y: 0, w: 1, h: 2, value, latch: false, ...extra } });
const withSlider = (value = 0): Song => apply(t, control("s1", "slider", value)).song;
const entryOf = (param: string): Pick<TargetEntry, "target" | "param"> => ({ target: { kind: "instrument", channel: "bass", param }, param: parseDescriptor("psybass", JSON.parse(bassRaw)).parameters.find((p) => p.name === param)! });
const add = (s: Song, source: Parameters<typeof addCable>[1], e: Parameters<typeof addCable>[2], draft: Parameters<typeof addCable>[3] = {}) => {
  const r = addCable(s, source, e, draft);
  if (r.commands === undefined) throw new Error(r.problem);
  return apply(s, ...r.commands).song;
};
const setControl = (s: Song, id: string, value: number, value2?: number) => apply(s, { op: "update", coll: "surface/controls", id, patch: { value, ...(value2 === undefined ? {} : { value2 }) } }).song;

describe("migration: macro targets and colours move onto the table, once, in ONE envelope", () => {
  const old = (): Song => {
    const s = structuredClone(t) as Song;
    const bass = s.channels.find((c) => c.id === "bass")!;
    bass.instrument!.macros = [
      { id: "m1", name: "Wobble", value: 0.5, targets: [{ target: { node: "inst", param: "cutoff" }, min: 40, max: 8000, curve: "linear", mode: "add", depth: 1, invert: false }, { target: { node: "macro", param: "m2" }, min: 0, max: 1, curve: "linear", mode: "add", depth: 1, invert: false }, { target: { node: "gone", param: "x" }, min: 0, max: 1, curve: "linear", mode: "add", depth: 1, invert: false }] },
      { id: "m2", name: "Macro 2", value: 0, targets: [{ target: { node: "inst", param: "reso" }, min: 0, max: 0.9, curve: "exponential", mode: "add", depth: 1, invert: false }] },
    ];
    bass.instrument!.nodes[0]!.state.data = { connectionExtras: { "m1/cutoff": { mode: "set", depth: 0.4, invert: true } }, colour: "green", other: 1 };
    return s;
  };
  it("a song with old targets needs it; a fresh one does not", () => {
    expect(needsMigration(t)).toBe(false);
    expect(migrationCommands(t)).toEqual([]);
    expect(needsMigration(old())).toBe(true);
  });
  it("turns each target into a row from its macro, takes the extras, drops a target whose node is gone, and keeps the macros' names and values", () => {
    const r = apply(old(), ...migrationCommands(old()));
    expect(r.song.connections.map((c) => [c.source, c.target])).toEqual([
      [{ kind: "macro", channel: "bass", ref: "m1" }, { kind: "instrument", channel: "bass", param: "cutoff" }],
      [{ kind: "macro", channel: "bass", ref: "m1" }, { kind: "macro", channel: "bass", ref: "m2" }],
      [{ kind: "macro", channel: "bass", ref: "m2" }, { kind: "instrument", channel: "bass", param: "reso" }],
    ]);
    expect(r.song.connections[0]).toMatchObject({ min: 40, max: 8000, curve: "linear", mode: "set", depth: 0.4, invert: true, on: true });
    expect(r.song.connections[2]).toMatchObject({ curve: "exponential", mode: "add", depth: 1, invert: false });
    const inst = r.song.channels.find((c) => c.id === "bass")!.instrument!;
    expect(inst.macros.map((m) => [m.id, m.name, m.value, m.targets])).toEqual([["m1", "Wobble", 0.5, []], ["m2", "Macro 2", 0, []]]);
    expect(inst.nodes[0]!.state.data).toEqual({ other: 1 });
  });
  it("moves the colour onto the channel (and never over one the channel already has)", () => {
    const r = apply(old(), ...migrationCommands(old()));
    expect(r.song.channels.find((c) => c.id === "bass")!.colour).toBe("green");
    const again = old();
    again.channels.find((c) => c.id === "bass")!.colour = "blue";
    expect(apply(again, ...migrationCommands(again)).song.channels.find((c) => c.id === "bass")!.colour).toBe("blue");
  });
  it("is ONE envelope, and once: after it nothing is left to move", () => {
    const r = apply(old(), ...migrationCommands(old()));
    expect(r.song.revision).toBe(old().revision + 1);
    expect(needsMigration(r.song)).toBe(false);
    expect(migrationCommands(r.song)).toEqual([]);
  });
  it("a moved song sounds the same: the parameter's value with the macro at 0.5 is what it was", () => {
    const moved = apply(old(), ...migrationCommands(old())).song;
    const v = paramValue(moved, cutoff)!;
    // Set mode, 0.4 depth is ignored for sets, inverted: 0.5 lands mid-way along the log track between 40 and 8000 Hz.
    expect(v).toBeGreaterThan(40);
    expect(v).toBeLessThan(8000);
    const r = apply(moved, macroValueCommand(moved, "bass", "m1", 0)!).song;
    expect(paramValue(r, cutoff)).toBeGreaterThan(paramValue(moved, cutoff)!);
  });
});

describe("evaluation over the table", () => {
  it("a slider sets or adds around the knob, from min to max along the parameter's track; the stored value is untouched", () => {
    let s = add(withSlider(), slider, entryOf("cutoff"), { mode: "set", min: 200, max: 3200 });
    expect(paramValue(s, cutoff)).toBe(200);
    s = setControl(s, "s1", 1);
    expect(paramValue(s, cutoff)).toBe(3200);
    expect(s.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params.cutoff).toBe(PSY_BASS_PARAMS.cutoff);
    // Add: the knob's own value at 0.
    let a = add(withSlider(), slider, entryOf("cutoff"), { mode: "add", min: 40, max: 8000 });
    expect(paramValue(a, cutoff)).toBe(PSY_BASS_PARAMS.cutoff);
    a = setControl(a, "s1", 1);
    expect(paramValue(a, cutoff)).toBe(8000);
  });
  it("invert runs the slider backwards; a parameter with no cable is its base", () => {
    let s = add(withSlider(), slider, entryOf("cutoff"), { mode: "set", min: 200, max: 3200, invert: true });
    expect(paramValue(s, cutoff)).toBe(3200);
    s = setControl(s, "s1", 1);
    expect(paramValue(s, cutoff)).toBe(200);
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "reso" })).toBe(PSY_BASS_PARAMS.reso);
  });
  it("two cables on one parameter sum in unit space, clamped", () => {
    let s = apply(t, control("s1", "slider", 1), control("s2", "slider", 1)).song;
    s = add(s, slider, entryOf("reso"), { min: 0, max: 0.95, depth: 0.5 });
    s = add(s, { kind: "control", ref: "s2" }, entryOf("reso"), { min: 0, max: 0.95, depth: 0.5 });
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "reso" })).toBe(0.95);
    expect(bayParamTargets(s)).toEqual([{ kind: "instrument", channel: "bass", param: "reso" }]);
  });
  it("an off cable does nothing; a cable from the engine's sources is shown but not evaluated by the page", () => {
    let s = add(withSlider(1), slider, entryOf("cutoff"), { mode: "set", min: 200, max: 3200 });
    const id = s.connections[0]!.id;
    s = apply(s, setCable(s, id, { on: false }).commands![0]!).song;
    expect(paramValue(s, cutoff)).toBe(PSY_BASS_PARAMS.cutoff);
    s = apply(s, { op: "add", coll: "connections", item: { id: "e1", source: { kind: "note", channel: "bass", ref: "velocity" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 300, max: 2000, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 0, on: true } }).song;
    expect(paramValue(s, cutoff)).toBe(PSY_BASS_PARAMS.cutoff);
    const on = cablesOn(s, cutoff);
    expect(on.map((c) => [c.name, c.engine])).toEqual([["Slider 1", false], ["Bass note velocity", true]]);
    expect(evaluateBay(s).driven.has("instrument:bass/cutoff")).toBe(false);
  });
  it("a macro is a source like a control: its cables move the parameter, and chains go through", () => {
    let s = add(t, macroSource("bass", "m1"), entryOf("cutoff"), { mode: "set", min: 200, max: 3200 });
    s = apply(s, macroValueCommand(s, "bass", "m1", 1)!).song;
    expect(paramValue(s, cutoff)).toBe(3200);
    // control -> macro -> parameter
    let c = apply(t, control("s1", "slider", 0.5)).song;
    c = add(c, slider, { target: { kind: "macro", channel: "bass", ref: "m2" }, param: { ...entryOf("cutoff").param, min: 0, max: 1 } }, { mode: "set", min: 0, max: 1 });
    c = add(c, macroSource("bass", "m2"), entryOf("reso"), { mode: "set", min: 0, max: 0.9 });
    expect(evaluateBay(c).nodes.get("macro:bass/m2")).toBeCloseTo(0.5, 9);
    expect(paramValue(c, { kind: "instrument", channel: "bass", param: "reso" })).toBeCloseTo(0.45, 6);
  });
  it("a cable into a macro needs the macros in the patch: the same envelope writes them", () => {
    expect(t.channels.find((c) => c.id === "bass")!.instrument!.macros).toEqual([]);
    const r = addCable(withSlider(), slider, { target: { kind: "macro", channel: "bass", ref: "m1" }, param: entryOf("cutoff").param });
    expect(r.commands).toHaveLength(2);
    const s = apply(withSlider(), ...r.commands!).song;
    expect(s.channels.find((c) => c.id === "bass")!.instrument!.macros.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4"]);
  });
  it("live values for a drag come from the same maths: the targets a control reaches, through chains, with the dragged value", () => {
    let s = add(withSlider(), slider, entryOf("cutoff"), { mode: "set", min: 200, max: 3200 });
    s = add(s, slider, entryOf("reso"), { mode: "set", min: 0.2, max: 0.8 });
    expect(affectedTargets(s, [slider]).map((x) => (x.kind === "instrument" ? x.param : ""))).toEqual(["cutoff", "reso"]);
    const ev = evaluateBay(s, [{ source: slider, value: 0.5 }]);
    expect(paramValue(s, cutoff, ev)).toBeCloseTo(800, 0);
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "reso" }, ev)).toBeCloseTo(0.5, 6);
    expect(affectedTargets(s, [{ kind: "control", ref: "other" }])).toEqual([]);
  });
  it("an XY pad is two sources, one per axis", () => {
    let s = apply(t, control("xy", "xy", 0.25, { w: 2, h: 2, value2: 0.75 })).song;
    s = add(s, { kind: "control", ref: "xy" }, entryOf("cutoff"), { mode: "set", min: 200, max: 3200 });
    s = add(s, { kind: "control", ref: "xy", axis: "y" }, entryOf("reso"), { mode: "set", min: 0, max: 1 });
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "reso" })).toBeCloseTo(0.71, 2); // 75 % of 0 to 0.95, on the 0.01 step
    expect(sourceName(s, { kind: "control", ref: "xy", axis: "y" })).toBe("XY pad 1 Y");
    expect(connectionsFrom(s, { kind: "control", ref: "xy" })).toHaveLength(1);
  });
  it("a volume cable reaches the strip and the sends that follow the fader", () => {
    let s = withSlider(1);
    s = add(s, slider, { target: { kind: "strip", owner: "bass", param: "volDb" }, param: { name: "volDb", address: "volDb", type: "slider", min: -96, max: 6, default: 0, step: 0.5, unit: "dB", curve: "lin" } }, { mode: "set", min: -24, max: 0 });
    expect(paramValue(s, { kind: "strip", channel: "bass", param: "gainDb" })).toBe(0);
    expect(paramTargetsOf(s, s.connections[0]!.target).map((p) => p.kind)).toEqual(["strip", "send", "send"]);
    s = setControl(s, "s1", 0);
    expect(paramValue(s, { kind: "strip", channel: "bass", param: "gainDb" })).toBe(-24);
    const bass = s.channels.find((c) => c.id === "bass")!;
    s = apply(s, { op: "update", coll: "channels", id: "bass", patch: { sends: bass.sends.map((x) => ({ ...x, on: true })) } }).song;
    const send = s.channels.find((c) => c.id === "bass")!.sends[0]!;
    expect(paramValue(s, { kind: "send", channel: "bass", bus: send.bus, param: "gainDb" })).toBe(-24 + send.levelDb);
  });
});

describe("the validator's rules reach the editor", () => {
  it("refuses a cable that would loop, with the validator's sentence and names instead of ids", () => {
    let s = add(withSlider(), slider, { target: { kind: "macro", channel: "bass", ref: "m1" }, param: entryOf("cutoff").param });
    const back = addCable(s, macroSource("bass", "m1"), { target: { kind: "control", ref: "s1" }, param: entryOf("cutoff").param });
    expect(back.problem).toMatch(/loop/i);
    expect(back.problem).toContain("Slider 1");
    expect(back.problem).toContain("Bass Macro 1");
    expect(back.problem).not.toContain("control:");
  });
  it("refuses a cable into its own source, and the same cable twice", () => {
    const s = withSlider();
    const self = addCable(s, slider, { target: { kind: "control", ref: "s1" }, param: entryOf("cutoff").param });
    expect(self.problem).toMatch(/its own source|loop/);
    const once = add(s, slider, entryOf("cutoff"));
    expect(addCable(once, slider, entryOf("cutoff")).problem).toBe("Slider 1 already drives that.");
    expect(commandsProblem(s, [removeCable("nope")])).toBeDefined();
  });
  it("re-pointing a cable goes through the validator too", () => {
    let s = apply(t, control("s1", "slider"), control("s2", "knob", 0, { x: 1, h: 1 })).song;
    s = add(s, slider, { target: { kind: "control", ref: "s2" }, param: entryOf("cutoff").param });
    s = add(s, { kind: "control", ref: "s2" }, entryOf("cutoff"));
    const second = s.connections[1]!;
    expect(setCable(s, second.id, { target: slider }).problem).toBeDefined();
    expect(setCable(s, second.id, { target: { kind: "instrument", channel: "bass", param: "reso" } }).commands).toHaveLength(1);
  });
});

describe("returns and the master are capped", () => {
  const vol = { name: "volDb", address: "volDb", type: "slider" as const, min: -96, max: 6, default: 0, step: 0.5, unit: "dB", curve: "lin" as const };
  it("a cable to the master level keeps its reach to 6 dB, and to a return level too", () => {
    const master = { kind: "strip", owner: "master", param: "volDb" } as const;
    expect(reachCap(t, master)).toBeCloseTo(6 / 102, 9);
    const s = add(withSlider(), slider, { target: master, param: vol });
    const row = s.connections[0]!;
    expect(Math.abs(row.max - row.min)).toBeLessThanOrEqual(6.001);
    expect(reachCap(t, { kind: "strip", owner: "verb", param: "volDb" })).toBeDefined();
    expect(reachCap(t, { kind: "strip", owner: "bass", param: "volDb" })).toBeUndefined();
    expect(capRow(t, { target: master, min: -30, max: 0 }).max).toBeCloseTo(-24, 6);
    // A cap also holds when the row is edited to reach further.
    const wider = setCable(s, row.id, { min: -60, max: 0 });
    expect(Math.abs(apply(s, ...wider.commands!).song.connections[0]!.max - -60)).toBeLessThanOrEqual(6.001);
  });
  it("other parameters on a return or the master are capped to 20 % of their range", () => {
    const limiter = parseDescriptor("limiter", JSON.parse(limiterRaw)).parameters.find((p) => p.name === "release")!;
    const target = { kind: "insert", owner: "master", node: "limiter", param: "release" } as const;
    expect(reachCap(t, target)).toBeCloseTo(0.2, 9);
    const s = add(withSlider(), slider, { target, param: limiter });
    const spec = specOf(limiter);
    const row = s.connections[0]!;
    expect(Math.abs(spec.track.toPos(row.max) - spec.track.toPos(row.min))).toBeLessThanOrEqual(0.2001);
  });
  it("the catalog marks them, and the evaluation applies the cap even to a row written by hand", () => {
    const entries = targetCatalog(t, "bass");
    expect(entries.filter((e) => e.capped).every((e) => e.scope === "returns" || e.scope === "master")).toBe(true);
    expect(entries.some((e) => e.capped)).toBe(true);
    let s = withSlider(1);
    s = apply(s, { op: "add", coll: "connections", item: { id: "h1", source: slider, target: { kind: "strip", owner: "master", param: "volDb" }, min: -40, max: 0, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 0, on: true } }).song;
    const v = paramValue(s, { kind: "master", param: "gainDb" })!;
    expect(v).toBeLessThanOrEqual(-40 + 6.001);
  });
});

describe("suggested targets, first, per kind of source", () => {
  const entries = targetCatalog(t, "bass");
  const labels = (list: TargetEntry[]) => list.map((e) => `${e.group}/${e.label}`);
  it("for a control or a macro: the Quick parameters of instruments, send levels, each effect's main knobs", () => {
    const s = suggestedEntries(entries, "control");
    expect(entries.some((e) => e.role === "quick")).toBe(true);
    expect(labels(s)).toContain("Bass/Cutoff");
    expect(labels(s)).toContain("Bass/Send to Reverb");
    expect(labels(s)).toContain("Bass/EQ3 · Low");
    const roles = s.map((e) => e.role);
    expect(roles.indexOf("quick")).toBeLessThan(roles.indexOf("send"));
    expect(roles.indexOf("send")).toBeLessThan(roles.indexOf("fx"));
    expect(labels(s)).not.toContain("Bass/Volume");
    expect(s.every((e) => e.scope !== "controls")).toBe(true);
  });
  it("for a note: the Quick parameters of its own track; for a meter: effects and sends", () => {
    const note = suggestedEntries(entries, "note", "bass");
    expect(note.length).toBeGreaterThan(0);
    expect(note.every((e) => e.role === "quick" && e.group === "Bass")).toBe(true);
    const meter = suggestedEntries(entries, "meter", "bass");
    expect(meter.every((e) => e.role === "fx" || e.role === "send")).toBe(true);
    expect(meter[0]!.role).toBe("fx");
  });
  it("the groups: Suggested, then the scopes, with what is suggested left out of the rest; a macro's own track is 'This track'", () => {
    const groups = optionGroups(entries, "macro", "bass");
    expect(groups.map((g) => g.label)).toEqual(["Suggested", "This track", "Other tracks", "Returns", "Master", "Controls & macros"]);
    const all = groups.flatMap((g) => g.entries.map((e) => e.id));
    expect(new Set(all).size).toBe(all.length);
    expect(groups.find((g) => g.id === "this")!.entries.every((e) => e.group === "Bass")).toBe(true);
    expect(optionGroups(entries, "control").map((g) => g.label)).toContain("Tracks");
  });
  it("lists controls and macros as targets (never the source itself is excluded by the picker, the validator refuses it)", () => {
    const s = withSlider();
    const c = targetCatalog(s).filter((e) => e.scope === "controls").map((e) => e.label);
    expect(c).toContain("Slider 1");
    expect(c).toContain("Bass · Macro 1");
  });
});

describe("the crossfade recipe", () => {
  it("adds two cables named Crossfade A→B: A's volume top to floor, B's the other way", () => {
    const r = crossfadeCommands(withSlider(), slider, "kick", "bass");
    expect(r.commands).toHaveLength(2);
    const s = apply(withSlider(), ...r.commands!).song;
    expect(s.connections).toHaveLength(2);
    expect(s.connections.map((c) => c.name)).toEqual(["Crossfade Kick→Bass", "Crossfade Kick→Bass"]);
    expect(s.connections.map((c) => c.target)).toEqual([{ kind: "strip", owner: "kick", param: "volDb" }, { kind: "strip", owner: "bass", param: "volDb" }]);
    expect(s.connections.map((c) => [c.mode, c.curve, c.invert])).toEqual([["set", "exponential", false], ["set", "exponential", true]]);
    const vol = (song: Song, ch: string) => paramValue(song, { kind: "strip", channel: ch, param: "gainDb" })!;
    const at = (v: number) => setControl(s, "s1", v);
    expect(vol(at(0), "kick")).toBeCloseTo(0, 6);
    expect(vol(at(0), "bass")).toBeLessThan(-10);
    expect(vol(at(1), "kick")).toBeLessThan(-10);
    expect(vol(at(1), "bass")).toBeCloseTo(0, 6);
  });
  it("is equal power within 1 dB in the middle: both tracks are 3 dB down, so two of them sum to the level of one", () => {
    const s = apply(withSlider(0.5), ...crossfadeCommands(withSlider(0.5), slider, "kick", "bass").commands!).song;
    const a = paramValue(s, { kind: "strip", channel: "kick", param: "gainDb" })!;
    const b = paramValue(s, { kind: "strip", channel: "bass", param: "gainDb" })!;
    const power = 10 * Math.log10(10 ** (a / 10) + 10 ** (b / 10));
    expect(Math.abs(power - 0)).toBeLessThan(1);
    expect(Math.abs(a - b)).toBeLessThan(1);
    expect(Math.abs(a - -3.01)).toBeLessThan(1);
  });
  it("refuses the same track twice, and a slider that already drives that volume; works from a macro too", () => {
    expect(crossfadeCommands(withSlider(), slider, "kick", "kick").problem).toMatch(/two different tracks/);
    const s = apply(withSlider(), ...crossfadeCommands(withSlider(), slider, "kick", "bass").commands!).song;
    expect(crossfadeCommands(s, slider, "kick", "drums").problem).toMatch(/already drives the volume of Kick/);
    const m = crossfadeCommands(t, macroSource("bass", "m1"), "kick", "drums");
    expect(m.commands).toHaveLength(3); // the macros are written into the patch first
    expect(apply(t, ...m.commands!).song.connections).toHaveLength(2);
  });
  it("one undo takes both cables back", () => {
    const s = withSlider();
    const r = apply(s, ...crossfadeCommands(s, slider, "kick", "bass").commands!);
    expect(apply(r.song, ...r.inverse).song.connections).toEqual([]);
  });
});

describe("the converter as a library", () => {
  it("a macro target spec is 0..1 straight", () => {
    expect(resolve(MACRO_SPEC, 0.25, [])).toBe(0.25);
    expect(macrosOf(t, "bass")).toHaveLength(4);
    expect(connectionsFrom(t, slider)).toEqual([]);
  });
});
