// Macros: the derivation maths, where derived values apply (paramValue), the commands and their inverses,
// and the row and the connections panel as markup.
import { applyEnvelope, Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import { linearTaper, logTaper } from "./controls/logic.ts";
import { buildPanel } from "./layouts.ts";
import { MACRO_COUNT, addTargetCommand, deriveTarget, liveValues, macroTargetList, macroValueCommand, macroValueFor, macrosOf, nativeTaper, paramChoices, removeTargetCommand, renameMacroCommand, setTargetCommand, shape } from "./macros.ts";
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
const cutoff = bass.parameters.find((p) => p.name === "cutoff")!;
const choices = paramChoices(buildPanel(bass));

describe("the derivation", () => {
  it("shapes the knob: linear, exponential (slow start), logarithmic (fast start), hold (a step)", () => {
    expect(shape("linear", 0.25)).toBe(0.25);
    expect(shape("exponential", 0.5)).toBe(0.25);
    expect(shape("logarithmic", 0.25)).toBe(0.5);
    expect(shape("hold", 0.49)).toBe(0);
    expect(shape("hold", 0.5)).toBe(1);
    expect(shape("linear", 2)).toBe(1);
    expect(shape("linear", -1)).toBe(0);
  });
  it("goes from min to max along a straight range, and works backwards when min is above max", () => {
    const t = { min: 100, max: 300, curve: "linear" as const };
    expect(deriveTarget(0, t)).toBe(100);
    expect(deriveTarget(0.5, t)).toBe(200);
    expect(deriveTarget(1, t)).toBe(300);
    const inverted = { min: 300, max: 100, curve: "linear" as const };
    expect(deriveTarget(0.25, inverted)).toBe(250);
    expect(deriveTarget(1, inverted)).toBe(100);
    expect(deriveTarget(0.5, { ...t, curve: "exponential" })).toBe(150);
  });
  it("runs along the parameter's own track: a log cutoff sweeps by ratio, so the middle is the geometric mean", () => {
    const log = logTaper({ min: 40, max: 8000 });
    const t = { min: 200, max: 3200, curve: "linear" as const };
    expect(deriveTarget(0.5, t, log)).toBeCloseTo(800, 6);
    expect(deriveTarget(0.5, t)).toBe(1700);
    expect(deriveTarget(1, t, log)).toBeCloseTo(3200, 6);
    const straight = linearTaper({ min: 0, max: 1 });
    expect(deriveTarget(0.5, { min: 0, max: 1, curve: "linear" }, straight)).toBeCloseTo(0.5, 9);
    expect(nativeTaper(cutoff).toPos(40)).toBeCloseTo(0, 9);
    expect(nativeTaper(cutoff).toPos(8000)).toBeCloseTo(1, 9);
  });
  it("never leaves the parameter's range, and the value is clamped to 0..1 first", () => {
    expect(deriveTarget(2, { min: 0, max: 20000, curve: "linear" }, undefined, { min: 40, max: 8000 })).toBe(8000);
    expect(deriveTarget(0, { min: 0, max: 20000, curve: "linear" }, undefined, { min: 40, max: 8000 })).toBe(40);
    expect(deriveTarget(-3, { min: 10, max: 20, curve: "linear" })).toBe(10);
  });
});

describe("macros in the song", () => {
  const t = psyTemplate();
  const target = { kind: "instrument", channel: "bass", param: "cutoff" } as const;
  it("a channel has four macros, made up when the song has none: Macro 1 to 4, value 0, no targets", () => {
    const m = macrosOf(t, "bass");
    expect(MACRO_COUNT).toBe(4);
    expect(m.map((x) => x.name)).toEqual(["Macro 1", "Macro 2", "Macro 3", "Macro 4"]);
    expect(m.every((x) => x.value === 0 && x.targets.length === 0)).toBe(true);
    expect(macrosOf(t, "nope")).toHaveLength(4);
    expect(paramValue(t, target)).toBe(300);
  });
  it("adding a target is ONE command that stores all four macros; nothing else in the song changes; undo restores it", () => {
    const cmd = addTargetCommand(t, "bass", "m1", { param: "cutoff", min: 200, max: 3200 })!;
    const r = apply(t, cmd);
    expect(r.changes).toHaveLength(1);
    const saved = r.song.channels.find((c) => c.id === "bass")!.instrument!.macros;
    expect(saved.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4"]);
    expect(saved[0]!.targets).toEqual([{ target: { node: "inst", param: "cutoff" }, min: 200, max: 3200, curve: "linear" }]);
    expect(r.song.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params.cutoff).toBe(300); // the stored value is untouched
    const undone = apply(r.song, ...r.inverse).song;
    expect(undone.channels.find((c) => c.id === "bass")!.instrument!.macros).toEqual([]);
  });
  it("a macro beats the stored value for its targets: paramValue derives it, along the parameter's track", () => {
    let s = apply(t, addTargetCommand(t, "bass", "m1", { param: "cutoff", min: 200, max: 3200 })!).song;
    expect(paramValue(s, target)).toBe(200); // macro at 0
    s = apply(s, macroValueCommand(s, "bass", "m1", 0.5)!).song;
    expect(paramValue(s, target)).toBeCloseTo(800, 3); // log track: the geometric middle
    expect(macroValueFor(s, "bass", "inst", "cutoff")).toBeCloseTo(800, 3);
    expect(macroValueFor(s, "bass", "inst", "reso")).toBeUndefined();
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "reso" })).toBe(0.35); // not a target: as before
    // Undo and redo re-derive it, because the derived value is read from the macro's value every time.
    const r = apply(s, macroValueCommand(s, "bass", "m1", 1)!);
    expect(paramValue(r.song, target)).toBeCloseTo(3200, 3);
    expect(paramValue(apply(r.song, ...r.inverse).song, target)).toBeCloseTo(800, 3);
  });
  it("the last macro that targets a parameter wins; the targets list names each parameter once", () => {
    let s = apply(t, addTargetCommand(t, "bass", "m1", { param: "cutoff", min: 200, max: 3200 })!).song;
    s = apply(s, addTargetCommand(s, "bass", "m2", { param: "cutoff", min: 100, max: 400 })!).song;
    s = apply(s, macroValueCommand(s, "bass", "m2", 1)!).song;
    expect(paramValue(s, { kind: "instrument", channel: "bass", param: "cutoff" })).toBeCloseTo(400, 3);
    s = apply(s, addTargetCommand(s, "bass", "m3", { param: "reso", min: 0, max: 0.9 })!).song;
    expect(macroTargetList(s)).toEqual([{ channel: "bass", node: "inst", param: "cutoff" }, { channel: "bass", node: "inst", param: "reso" }]);
  });
  it("live values for a drag come from the same maths, one per target", () => {
    let s = apply(t, addTargetCommand(t, "bass", "m1", { param: "cutoff", min: 200, max: 3200 })!).song;
    s = apply(s, addTargetCommand(s, "bass", "m1", { param: "reso", min: 0.2, max: 0.8 })!).song;
    const live = liveValues(s, "bass", macrosOf(s, "bass")[0]!, 0.5);
    expect(live.map((l) => l.param)).toEqual(["cutoff", "reso"]);
    expect(live[0]!.value).toBeCloseTo(800, 3);
    expect(live[1]!.value).toBeCloseTo(0.5, 6);
  });
  it("renaming, changing a target and removing it are one command each, with inverses", () => {
    let s = apply(t, addTargetCommand(t, "bass", "m2", { param: "cutoff", min: 200, max: 3200 })!).song;
    const renamed = apply(s, renameMacroCommand(s, "bass", "m2", "  Wobble ")!);
    expect(macrosOf(renamed.song, "bass")[1]!.name).toBe("Wobble");
    expect(macrosOf(apply(renamed.song, ...renamed.inverse).song, "bass")[1]!.name).toBe("Macro 2");
    expect(macrosOf(apply(s, renameMacroCommand(s, "bass", "m2", "   ")!).song, "bass")[1]!.name).toBe("Macro 2");
    const edited = apply(s, setTargetCommand(s, "bass", "m2", 0, { min: 400, max: 1200, curve: "exponential" })!);
    expect(macrosOf(edited.song, "bass")[1]!.targets[0]).toMatchObject({ min: 400, max: 1200, curve: "exponential" });
    const moved = apply(s, setTargetCommand(s, "bass", "m2", 0, { param: "reso", min: 0, max: 0.95 })!).song;
    expect(macrosOf(moved, "bass")[1]!.targets[0]!.target).toEqual({ node: "inst", param: "reso" });
    const gone = apply(s, removeTargetCommand(s, "bass", "m2", 0)!);
    expect(macrosOf(gone.song, "bass")[1]!.targets).toEqual([]);
    expect(macrosOf(apply(gone.song, ...gone.inverse).song, "bass")[1]!.targets).toHaveLength(1);
    expect(addTargetCommand(t, "nope", "m1", { param: "x", min: 0, max: 1 })).toBeUndefined();
    s = apply(s, macroValueCommand(s, "bass", "m2", 7)!).song;
    expect(macrosOf(s, "bass")[1]!.value).toBe(1);
  });
  it("offers the panel's parameters once each, without switches", () => {
    const params = choices.map((c) => c.param);
    expect(new Set(params).size).toBe(params.length);
    for (const p of ["cutoff", "reso", "attack", "decay", "sync_decay", "sync_release", "env_amount", "level"]) expect(params).toContain(p);
    expect(params).not.toContain("sync");
    expect(params).not.toContain("env_link");
  });
});

describe("the macro row", () => {
  it("has four macros with default names on tape, knobs, and a Targets key each", () => {
    const m = html(<MacroRow channelId="bass" choices={choices} />);
    for (let n = 1; n <= 4; n++) {
      expect(tagOf(m, `macro.${n}.name`)).toContain(`Macro ${n}. Tap to rename.`);
      expect(tagOf(m, `macro.${n}.knob`)).toContain('role="slider"');
      expect(tagOf(m, `macro.${n}.knob`)).toContain('aria-valuetext="0 %"');
      expect(tagOf(m, `macro.${n}.connections`)).toContain("0 targets");
    }
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the connections panel", () => {
  const t = psyTemplate();
  it("says so when a macro drives nothing, and offers Add target", () => {
    const m = html(<ConnectionsContent channelId="bass" n={1} choices={choices} given={t} />);
    expect(m).toContain('data-ctl="conn.empty"');
    expect(tagOf(m, "conn.add")).not.toContain("disabled");
    expect(tagOf(m, "conn.knob")).toContain('role="slider"');
  });
  it("lists each target with its parameter, min, max, curve and a remove key", () => {
    let s = apply(t, addTargetCommand(t, "bass", "m1", { param: "cutoff", min: 200, max: 3200 })!).song;
    s = apply(s, addTargetCommand(s, "bass", "m1", { param: "reso", min: 0, max: 0.95 })!).song;
    const m = html(<ConnectionsContent channelId="bass" n={1} choices={choices} given={s} />);
    expect(tagOf(m, "conn.target.1.param")).toContain("<select");
    expect(m).toContain('<option value="cutoff" selected="">Cutoff</option>');
    expect(tagOf(m, "conn.target.1.curve.linear")).toContain('aria-pressed="true"');
    expect(tagOf(m, "conn.target.1.curve.exponential")).toContain('aria-pressed="false"');
    expect(tagOf(m, "conn.target.1.min.value")).toContain("Tap to type a value");
    expect(m).toMatch(/data-ctl="conn.target.1.min.value"[^>]*>200 Hz/);
    expect(m).toMatch(/data-ctl="conn.target.1.max.value"[^>]*>3.20 kHz/);
    expect(tagOf(m, "conn.target.2.remove")).toContain('aria-label="Remove target 2"');
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
