// The four macros as a source on the table: what the patch keeps (name and value), the commands, the row under the Quick plate, and the
// cable editor as markup (rows from the table, units of the target, mode, depth, invert, curve, scope chips, warnings, the picker).
import { applyEnvelope, type Command, type Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import eqRaw from "../../../public/wam/eq3/descriptor.json?raw";
import limiterRaw from "../../../public/wam/limiter/descriptor.json?raw";
import { addCable, STRIP_FACTS } from "./bay.ts";
import { MACRO_COUNT, ensureMacrosCommand, hasAllMacros, macroSource, macrosOf, macroValueCommand, renameMacroCommand } from "./macros.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { CableContent } from "./parts/CableSheet.tsx";
import { MacroRow } from "./parts/MacroRow.tsx";
import { psyTemplate } from "./template.ts";

for (const [id, raw] of [["psybass", bassRaw], ["eq3", eqRaw], ["limiter", limiterRaw]] as const) setModuleFacts(parseDescriptor(id, JSON.parse(raw)));
const bass = parseDescriptor("psybass", JSON.parse(bassRaw));
let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `macro-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const html = (e: React.ReactElement) => renderToStaticMarkup(e);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const uniqueIds = (m: string) => {
  const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
  expect(new Set(ids).size).toBe(ids.length);
};
const t = psyTemplate();
const param = (name: string) => bass.parameters.find((p) => p.name === name)!;
const cable = (s: Song, source: Parameters<typeof addCable>[1], target: Parameters<typeof addCable>[2], draft: Parameters<typeof addCable>[3] = {}) => apply(s, ...addCable(s, source, target, draft).commands!).song;
const m1 = macroSource("bass", "m1");

describe("four macros per channel", () => {
  it("are made up when the song has none: Macro 1 to 4, value 0", () => {
    const m = macrosOf(t, "bass");
    expect(MACRO_COUNT).toBe(4);
    expect(m.map((x) => x.name)).toEqual(["Macro 1", "Macro 2", "Macro 3", "Macro 4"]);
    expect(m.every((x) => x.value === 0)).toBe(true);
    expect(macrosOf(t, "nope")).toHaveLength(4);
    expect(hasAllMacros(t, "bass")).toBe(false);
  });
  it("a value or a name is ONE command that stores all four with their names and values and no targets; undo restores the patch", () => {
    const r = apply(t, macroValueCommand(t, "bass", "m2", 0.4)!);
    expect(r.changes).toHaveLength(1);
    const inst = r.song.channels.find((c) => c.id === "bass")!.instrument!;
    expect(inst.macros.map((m) => [m.id, m.value, m.targets])).toEqual([["m1", 0, []], ["m2", 0.4, []], ["m3", 0, []], ["m4", 0, []]]);
    expect(apply(r.song, ...r.inverse).song.channels.find((c) => c.id === "bass")!.instrument!.macros).toEqual([]);
    expect(macrosOf(apply(t, renameMacroCommand(t, "bass", "m2", "  Wobble ")!).song, "bass")[1]!.name).toBe("Wobble");
    expect(macrosOf(apply(t, renameMacroCommand(t, "bass", "m2", "   ")!).song, "bass")[1]!.name).toBe("Macro 2");
    expect(macrosOf(apply(t, macroValueCommand(t, "bass", "m2", 7)!).song, "bass")[1]!.value).toBe(1);
    expect(macroValueCommand(t, "nope", "m1", 1)).toBeUndefined();
  });
  it("ensureMacros writes them once and is nothing after", () => {
    expect(ensureMacrosCommand(t, "bass")).toBeDefined();
    const s = apply(t, ensureMacrosCommand(t, "bass")!).song;
    expect(hasAllMacros(s, "bass")).toBe(true);
    expect(ensureMacrosCommand(s, "bass")).toBeUndefined();
  });
});

describe("the macro row", () => {
  it("has four macros with default names on tape, knobs, and a Cables key with the count each", () => {
    const m = html(<MacroRow channelId="bass" />);
    for (let k = 1; k <= 4; k++) {
      expect(tagOf(m, `macro.${k}.name`)).toContain(`Macro ${k}. Tap to rename.`);
      expect(tagOf(m, `macro.${k}.knob`)).toContain('role="slider"');
      expect(tagOf(m, `macro.${k}.connections`)).toContain("0 cables");
    }
    uniqueIds(m);
  });
});

describe("the cable editor as markup", () => {
  it("says so when a macro has no cable, and offers Add cable and its own knob", () => {
    const m = html(<CableContent sources={[m1]} home="bass" given={t} />);
    expect(m).toContain('data-ctl="cable.empty"');
    expect(tagOf(m, "cable.add")).not.toContain("disabled");
    expect(tagOf(m, "cable.preview")).toContain('role="slider"');
  });
  it("lists each cable with its target grouped by scope, min and max in the target's units, mode, depth, invert, curve, On and a scope chip", () => {
    let s = cable(t, m1, { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: param("cutoff") }, { min: 200, max: 3200, depth: 0.5 });
    s = cable(s, m1, { target: { kind: "instrument", channel: "bass", param: "reso" }, param: param("reso") }, { mode: "set", min: 0, max: 0.95 });
    const m = html(<CableContent sources={[m1]} home="bass" given={s} />);
    expect(tagOf(m, "cable.row.1.param")).toContain("<select");
    expect(m).toContain("<optgroup");
    expect(m).toContain('label="Suggested"');
    expect(m).toContain('label="This track"');
    expect(m).toMatch(/<option value="instrument:bass\/cutoff" selected="">Bass · Cutoff<\/option>/);
    expect(m).toMatch(/data-ctl="cable.row.1.min.value"[^>]*>200 Hz/);
    expect(m).toMatch(/data-ctl="cable.row.1.max.value"[^>]*>3.20 kHz/);
    expect(tagOf(m, "cable.row.1.mode.add")).toContain('aria-pressed="true"');
    expect(tagOf(m, "cable.row.2.mode.set")).toContain('aria-pressed="true"');
    expect(tagOf(m, "cable.row.1.depth")).toContain('aria-valuetext="50 %"');
    expect(m).not.toContain('data-ctl="cable.row.2.depth"');
    expect(tagOf(m, "cable.row.1.invert")).toContain('aria-pressed="false"');
    expect(tagOf(m, "cable.row.1.on")).toContain('aria-pressed="true"');
    for (const c of ["linear", "exponential", "logarithmic"]) expect(m).toContain(`data-ctl="cable.row.1.curve.${c}"`);
    expect(tagOf(m, "cable.row.2.remove")).toContain('aria-label="Remove cable 2"');
    expect(m).toMatch(/data-ctl="cable.row.1.scope"[^>]*>This track/);
    expect(m).not.toContain("cable.row.1.smooth.value"); // smoothing is for a pad or a meter
    uniqueIds(m);
  });
  it("a slider source shows Smoothing only when it is a pad; a meter source always does", () => {
    let s = apply(t, { op: "add", coll: "surface/controls", item: { id: "p1", type: "pad", name: "", x: 0, y: 0, w: 1, h: 1, value: 0, latch: false } }).song;
    s = cable(s, { kind: "control", ref: "p1" }, { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: param("cutoff") });
    expect(html(<CableContent sources={[{ kind: "control", ref: "p1" }]} given={s} />)).toContain('data-ctl="cable.row.1.smooth.value"');
    s = apply(s, { op: "add", coll: "connections", item: { id: "mt", source: { kind: "meter", channel: "kick", ref: "level" }, target: { kind: "instrument", channel: "bass", param: "reso" }, min: 0, max: 1, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 20, on: true } }).song;
    const meter = html(<CableContent sources={[{ kind: "meter", channel: "kick", ref: "level" }]} given={s} />);
    expect(meter).toContain('data-ctl="cable.row.1.smooth.value"');
    expect(meter).toMatch(/data-ctl="cable.row.1.smooth.value"[^>]*>20/);
  });
  it("a switch target shows 'on above 50 %' instead of a range", () => {
    const sync = bass.parameters.find((p) => p.min === 0 && p.max === 1 && p.step === 1)!;
    const s = cable(t, m1, { target: { kind: "instrument", channel: "bass", param: sync.name }, param: sync });
    const m = html(<CableContent sources={[m1]} home="bass" given={s} />);
    expect(m).toContain('data-ctl="cable.row.1.threshold"');
    expect(m).toContain("turns on above 50 % of the source");
  });
  it("a cable on the master or a return shows a warning chip that says it is capped", () => {
    const s = cable(t, m1, { target: { kind: "strip", owner: "master", param: "volDb" }, param: STRIP_FACTS.volDb });
    const m = html(<CableContent sources={[m1]} home="bass" given={s} />);
    expect(m).toMatch(/data-ctl="cable.row.1.warn"[^>]*role="note"[^>]*>Warning: master is capped to 6 dB/);
    expect(m).toMatch(/data-ctl="cable.row.1.scope"[^>]*>Master/);
  });
  it("the picker opens on Suggested with the recipe and the scope chips", () => {
    const m = html(<CableContent sources={[m1]} home="bass" given={t} startPicking />);
    expect(m).toContain('data-ctl="cable.pick"');
    expect(m).toContain('data-ctl="cable.pick.crossfade"');
    expect(tagOf(m, "cable.pick.scope.suggested")).toContain('aria-pressed="true"');
    for (const s of ["this", "tracks", "returns", "master", "controls"]) expect(m).toContain(`data-ctl="cable.pick.scope.${s}"`);
    expect(m).toContain("Cutoff");
    uniqueIds(m);
  });
  it("an XY pad shows an axis switch and its own cables per axis", () => {
    let s = apply(t, { op: "add", coll: "surface/controls", item: { id: "xy", type: "xy", name: "", x: 0, y: 0, w: 2, h: 2, value: 0, latch: false } }).song;
    s = cable(s, { kind: "control", ref: "xy", axis: "y" }, { target: { kind: "instrument", channel: "bass", param: "reso" }, param: param("reso") });
    const both = [{ kind: "control", ref: "xy" } as const, { kind: "control", ref: "xy", axis: "y" } as const];
    const x = html(<CableContent sources={both} given={s} />);
    expect(x).toContain('data-ctl="cable.axis.x"');
    expect(x).toContain('data-ctl="cable.axis.y"');
    expect(x).toContain('data-ctl="cable.empty"');
  });
});
