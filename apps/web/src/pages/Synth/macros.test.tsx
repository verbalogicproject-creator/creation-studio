// Macros as connections: storage (the schema's fields plus the extras in the node's data), where derived values
// apply (paramValue), chaining and cycles, commands and their inverses, and the row and the panel as markup.
import { applyEnvelope, Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import { toUnit, specOf } from "./connections.ts";
import { buildPanel } from "./layouts.ts";
import { MACRO_COUNT, MACRO_NODE, addTargetCommand, addTargetProblem, connectedValue, connectionsOn, evaluateChannel, liveValues, macroTargetList, macroValueCommand, macrosOf, paramChoices, removeTargetCommand, renameMacroCommand, setTargetCommand } from "./macros.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { paramValue } from "./params.ts";
import { ConnectionsContent, MacroRow } from "./parts/MacroRow.tsx";
import { psyTemplate } from "./template.ts";

const bass = parseDescriptor("psybass", JSON.parse(bassRaw));
setModuleFacts(bass);
const apply = (song: Song, ...commands: Parameters<typeof applyEnvelope>[1]["commands"]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `macro-key-${Math.random().toString(36).slice(2, 10)}`, commands });
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const choices = paramChoices(buildPanel(bass));
const cutoffSpec = specOf(bass.parameters.find((p) => p.name === "cutoff")!);
const t = psyTemplate();
const cutoff = { kind: "instrument", channel: "bass", param: "cutoff" } as const;
const add = (s: Song, macro: string, o: Parameters<typeof addTargetCommand>[3]) => apply(s, addTargetCommand(s, "bass", macro, o)!).song;
const value = (s: Song, macro: string, v: number) => apply(s, macroValueCommand(s, "bass", macro, v)!).song;

describe("four macros per channel", () => {
  it("are made up when the song has none: Macro 1 to 4, value 0, no targets", () => {
    const m = macrosOf(t, "bass");
    expect(MACRO_COUNT).toBe(4);
    expect(m.map((x) => x.name)).toEqual(["Macro 1", "Macro 2", "Macro 3", "Macro 4"]);
    expect(m.every((x) => x.value === 0 && x.targets.length === 0)).toBe(true);
    expect(macrosOf(t, "nope")).toHaveLength(4);
    expect(paramValue(t, cutoff)).toBe(300);
  });
  it("adding a target is ONE command that stores all four macros; the knob's own value is untouched; undo restores the patch", () => {
    const r = apply(t, addTargetCommand(t, "bass", "m1", { param: "cutoff", min: 40, max: 8000 })!);
    expect(r.changes).toHaveLength(1);
    const inst = r.song.channels.find((c) => c.id === "bass")!.instrument!;
    expect(inst.macros.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4"]);
    expect(inst.macros[0]!.targets).toEqual([{ target: { node: "inst", param: "cutoff" }, min: 40, max: 8000, curve: "linear", mode: "add", depth: 1, invert: false }]);
    expect(inst.nodes[0]!.state.params.cutoff).toBe(300);
    expect(apply(r.song, ...r.inverse).song.channels.find((c) => c.id === "bass")!.instrument!.macros).toEqual([]);
  });
});

describe("the extras (mode, depth, invert) travel in the patch", () => {
  it("survive the schema, which drops keys it does not know, because they ride in the node's data; defaults store nothing", () => {
    let s = add(t, "m1", { param: "cutoff", min: 40, max: 8000 });
    expect(s.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.data.connectionExtras).toBeUndefined();
    s = apply(s, setTargetCommand(s, "bass", "m1", 0, { mode: "set", depth: 0.4, invert: true, curve: "exponential" })!).song;
    const node = s.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!;
    expect(node.state.data.connectionExtras).toEqual({ "m1/cutoff": { mode: "set", depth: 0.4, invert: true } });
    expect(macrosOf(s, "bass")[0]!.targets[0]).toMatchObject({ mode: "set", depth: 0.4, invert: true, curve: "exponential" });
    // Back to the defaults: the extras disappear again.
    s = apply(s, setTargetCommand(s, "bass", "m1", 0, { mode: "add", depth: 1, invert: false })!).song;
    expect(s.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.data.connectionExtras).toBeUndefined();
    expect(Song.parse(s).channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.data.pads).toBeUndefined();
  });
  it("the same command carries the macros and the extras, so one undo takes both back", () => {
    const s = add(t, "m1", { param: "cutoff", min: 40, max: 8000, mode: "set", depth: 0.5 });
    const r = apply(s, setTargetCommand(s, "bass", "m1", 0, { invert: true })!);
    expect(r.changes).toHaveLength(1);
    const back = apply(r.song, ...r.inverse).song;
    expect(macrosOf(back, "bass")[0]!.targets[0]!.invert).toBe(false);
  });
});

describe("a macro moves the parameter around the knob (add) or replaces it (set)", () => {
  it("add: at 0 the knob's own value, at 1 the knob plus the reach in unit space, along the log track; the stored value is untouched", () => {
    let s = add(t, "m1", { param: "cutoff", min: 40, max: 8000 });
    expect(paramValue(s, cutoff)).toBe(300);
    s = value(s, "m1", 1);
    expect(paramValue(s, cutoff)).toBe(8000);
    s = value(s, "m1", 0.5);
    expect(toUnit(cutoffSpec, paramValue(s, cutoff)!)).toBeCloseTo(toUnit(cutoffSpec, 300) + 0.5, 2);
    expect(s.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params.cutoff).toBe(300);
    expect(connectedValue(s, "bass", "inst", "reso", 0.35)).toBe(0.35); // a parameter with no connection is its base
  });
  it("set: the macro replaces the knob, from min to max along the track", () => {
    let s = add(t, "m1", { param: "cutoff", min: 200, max: 3200, mode: "set" });
    expect(paramValue(s, cutoff)).toBe(200);
    s = value(s, "m1", 0.5);
    expect(paramValue(s, cutoff)).toBeCloseTo(800, 0);
    s = value(s, "m1", 1);
    expect(paramValue(s, cutoff)).toBe(3200);
  });
  it("undo and redo re-derive it, because it is read from the macro's value every time", () => {
    const s = add(t, "m1", { param: "cutoff", min: 200, max: 3200, mode: "set" });
    const r = apply(s, macroValueCommand(s, "bass", "m1", 1)!);
    expect(paramValue(r.song, cutoff)).toBe(3200);
    expect(paramValue(apply(r.song, ...r.inverse).song, cutoff)).toBe(200);
  });
  it("two macros on one parameter sum in unit space, clamped", () => {
    let s = add(t, "m1", { param: "reso", min: 0, max: 0.95, depth: 0.5 });
    s = add(s, "m2", { param: "reso", min: 0, max: 0.95, depth: 0.5 });
    s = value(value(s, "m1", 1), "m2", 1);
    // knob 0.35 + 0.5 + 0.5 of the range is over the top.
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "reso" })).toBe(0.95);
    expect(macroTargetList(s)).toEqual([{ channel: "bass", node: "inst", param: "reso" }]);
  });
  it("a switch target turns on above half of the macro", () => {
    let s = add(t, "m1", { param: "sub", min: 0, max: 1, mode: "set" }); // sub is a 0..1 slider, not a switch: straight
    s = value(s, "m1", 0.25);
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "sub" })).toBeCloseTo(0.25, 2);
    s = add(s, "m2", { param: "sync", min: 0, max: 1, mode: "set" });
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "sync" })).toBe(0);
    expect(paramValue(value(s, "m2", 0.6), { kind: "instrument", channel: "bass", param: "sync" })).toBe(1);
  });
  it("live values for a drag come from the same maths, one per parameter", () => {
    let s = add(t, "m1", { param: "cutoff", min: 200, max: 3200, mode: "set" });
    s = add(s, "m1", { param: "reso", min: 0.2, max: 0.8, mode: "set" });
    const live = liveValues(s, "bass", "m1", 0.5);
    expect(live.map((l) => l.param).sort()).toEqual(["cutoff", "reso"]);
    expect(live.find((l) => l.param === "cutoff")!.value).toBeCloseTo(800, 0);
    expect(live.find((l) => l.param === "reso")!.value).toBeCloseTo(0.5, 6);
  });
  it("tells the ring where a parameter's connections reach", () => {
    const s = add(t, "m1", { param: "cutoff", min: 200, max: 3200, mode: "set" });
    const on = connectionsOn(s, "bass", "inst", "cutoff");
    expect(on).toHaveLength(1);
    expect(on[0]!.macro.id).toBe("m1");
    expect(on[0]!.reach).toEqual([200, 3200]);
    expect(connectionsOn(s, "bass", "inst", "reso")).toEqual([]);
  });
});

describe("macros driving macros", () => {
  const chained = () => {
    let s = add(t, "m1", { node: MACRO_NODE, param: "m2", min: 0, max: 1, mode: "set" });
    s = add(s, "m2", { param: "reso", min: 0, max: 0.9, mode: "set" });
    return s;
  };
  it("a macro that drives another sets its effective value, and that drives the parameter", () => {
    let s = chained();
    s = value(s, "m1", 0.5);
    expect(evaluateChannel(s, "bass").macros.get("m2")).toBeCloseTo(0.5, 9);
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "reso" })).toBeCloseTo(0.45, 6);
    expect(macroTargetList(s)).toEqual([{ channel: "bass", node: "inst", param: "reso" }]);
  });
  it("a cycle is refused with a plain sentence, and is ignored if one gets in some other way", () => {
    const s = chained();
    const why = addTargetProblem(s, "bass", "m2", { node: MACRO_NODE, param: "m1" });
    expect(why).toContain("would end up driving itself through");
    expect(why).toContain("cannot go round in a circle");
    expect(addTargetCommand(s, "bass", "m2", { node: MACRO_NODE, param: "m1", min: 0, max: 1 })).toBeUndefined();
    expect(addTargetProblem(s, "bass", "m1", { node: MACRO_NODE, param: "m1" })).toBeDefined();
    expect(addTargetProblem(s, "bass", "m1", { node: MACRO_NODE, param: "m2" })).toBe("Macro 1 already drives that.");
    expect(addTargetProblem(s, "bass", "m3", { node: MACRO_NODE, param: "m1" })).toBeUndefined();
  });
});

describe("commands", () => {
  it("renaming, changing, moving and removing a connection are one command each, with inverses", () => {
    let s = add(t, "m2", { param: "cutoff", min: 200, max: 3200 });
    const renamed = apply(s, renameMacroCommand(s, "bass", "m2", "  Wobble ")!);
    expect(macrosOf(renamed.song, "bass")[1]!.name).toBe("Wobble");
    expect(macrosOf(apply(renamed.song, ...renamed.inverse).song, "bass")[1]!.name).toBe("Macro 2");
    expect(macrosOf(apply(s, renameMacroCommand(s, "bass", "m2", "   ")!).song, "bass")[1]!.name).toBe("Macro 2");
    const edited = apply(s, setTargetCommand(s, "bass", "m2", 0, { min: 400, max: 1200, curve: "exponential", depth: 0.25 })!);
    expect(macrosOf(edited.song, "bass")[1]!.targets[0]).toMatchObject({ min: 400, max: 1200, curve: "exponential", depth: 0.25 });
    const moved = apply(s, setTargetCommand(s, "bass", "m2", 0, { param: "reso", min: 0, max: 0.95 })!).song;
    expect(macrosOf(moved, "bass")[1]!.targets[0]!.target).toEqual({ node: "inst", param: "reso" });
    const gone = apply(s, removeTargetCommand(s, "bass", "m2", 0)!);
    expect(macrosOf(gone.song, "bass")[1]!.targets).toEqual([]);
    expect(macrosOf(apply(gone.song, ...gone.inverse).song, "bass")[1]!.targets).toHaveLength(1);
    expect(addTargetCommand(t, "nope", "m1", { param: "x", min: 0, max: 1 })).toBeUndefined();
    s = value(s, "m2", 7);
    expect(macrosOf(s, "bass")[1]!.value).toBe(1);
    // The same parameter cannot be connected twice from one macro.
    expect(addTargetCommand(s, "bass", "m2", { param: "cutoff", min: 0, max: 1 })).toBeUndefined();
  });
  it("offers the panel's parameters once each, without switches", () => {
    const params = choices.map((c) => c.param);
    expect(new Set(params).size).toBe(params.length);
    for (const p of ["cutoff", "reso", "attack", "decay", "sync_decay", "sync_release", "env_amount", "level"]) expect(params).toContain(p);
    expect(params).not.toContain("sync");
    expect(params).not.toContain("env_link");
  });
});

describe("the macro row and the panel", () => {
  it("the row has four macros with default names on tape, knobs, and a Targets key each", () => {
    const m = html(<MacroRow channelId="bass" choices={choices} />);
    for (let n = 1; n <= 4; n++) {
      expect(tagOf(m, `macro.${n}.name`)).toContain(`Macro ${n}. Tap to rename.`);
      expect(tagOf(m, `macro.${n}.knob`)).toContain('role="slider"');
      expect(tagOf(m, `macro.${n}.connections`)).toContain("0 targets");
    }
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("says so when a macro is connected to nothing, and offers Add target", () => {
    const m = html(<ConnectionsContent channelId="bass" n={1} choices={choices} given={t} />);
    expect(m).toContain('data-ctl="conn.empty"');
    expect(tagOf(m, "conn.add")).not.toContain("disabled");
    expect(tagOf(m, "conn.knob")).toContain('role="slider"');
  });
  it("lists each connection with its target (other macros too), min and max in the target's units, mode, depth, invert and curve", () => {
    let s = add(t, "m1", { param: "cutoff", min: 200, max: 3200, depth: 0.5 });
    s = add(s, "m1", { param: "reso", min: 0, max: 0.95, mode: "set" });
    const m = html(<ConnectionsContent channelId="bass" n={1} choices={choices} given={s} />);
    expect(tagOf(m, "conn.target.1.param")).toContain("<select");
    expect(m).toContain('<option value="cutoff" selected="">Cutoff</option>');
    expect(m).toContain('<option value="macro:m2">Macro 2 (macro)</option>');
    expect(m).not.toContain('<option value="macro:m1">');
    expect(m).toMatch(/data-ctl="conn.target.1.min.value"[^>]*>200 Hz/);
    expect(m).toMatch(/data-ctl="conn.target.1.max.value"[^>]*>3.20 kHz/);
    expect(tagOf(m, "conn.target.1.mode.add")).toContain('aria-pressed="true"');
    expect(tagOf(m, "conn.target.2.mode.set")).toContain('aria-pressed="true"');
    expect(tagOf(m, "conn.target.1.depth")).toContain('aria-valuetext="50 %"');
    expect(m).not.toContain('data-ctl="conn.target.2.depth"'); // a set connection has no depth
    expect(tagOf(m, "conn.target.1.invert")).toContain('aria-pressed="false"');
    for (const c of ["linear", "exponential", "logarithmic"]) expect(m).toContain(`data-ctl="conn.target.1.curve.${c}"`);
    expect(tagOf(m, "conn.target.2.remove")).toContain('aria-label="Remove connection 2"');
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("a switch target shows 'on above 50 %' instead of a range; a macro target shows a percent range", () => {
    // `sync` is a switch but is not among the panel's offered choices; give it as a choice through the envelope model's own control.
    const sync = buildPanel(bass).plates.find((p) => p.id === "amp")!.envelope!.sync!.on;
    let s = add(t, "m1", { param: "sync", min: 0, max: 1, mode: "set" });
    s = add(s, "m1", { node: MACRO_NODE, param: "m2", min: 0, max: 1 });
    const m = html(<ConnectionsContent channelId="bass" n={1} choices={[...choices, sync]} given={s} />);
    expect(tagOf(m, "conn.target.1.threshold")).toBeDefined();
    expect(m).toContain("turns on above 50 % of the macro");
    expect(m).toMatch(/data-ctl="conn.target.2.max.value"[^>]*>100 %/);
  });
  it("shows the circle message when the macros drive each other", () => {
    let s = add(t, "m1", { node: MACRO_NODE, param: "m2", min: 0, max: 1 });
    // A cycle cannot be added through the commands; write one directly to see the panel cope with it.
    const inst = structuredClone(s.channels.find((c) => c.id === "bass")!.instrument!);
    inst.macros[1]!.targets.push({ target: { node: MACRO_NODE, param: "m1" }, min: 0, max: 1, curve: "linear", mode: "add", depth: 1, invert: false });
    s = apply(s, { op: "update", coll: "channels", id: "bass", patch: { instrument: inst } }).song;
    expect(evaluateChannel(s, "bass").cycle).toBeDefined();
    expect(html(<ConnectionsContent channelId="bass" n={1} choices={choices} given={s} />)).toContain("circle");
  });
});
