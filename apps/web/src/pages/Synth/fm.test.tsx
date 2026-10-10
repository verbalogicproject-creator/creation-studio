// The FM synth's panel: the layout held to the REAL descriptor (every visible parameter placed, nothing on More), the Flow plate drawn from its
// controls (three operator cards in signal order, a depth knob on each arrow, the map's line widths), and the add-track entry.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import fmRaw from "../../../public/wam/fm/descriptor.json?raw";
import { TRACK_MODULES, addTrackCommands } from "./addtrack.ts";
import { FM_LAYOUT, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { parseDescriptor } from "./modules.ts";
import { FmFlow, lineWidth } from "./parts/FmFlow.tsx";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const facts = parseDescriptor("fm", JSON.parse(fmRaw));
const panel = buildPanel(facts);
const html = (e: React.ReactElement) => renderToStaticMarkup(e);

describe("the FM layout, held to its descriptor", () => {
  it("is the layout buildPanel picks, places every visible parameter, and leaves More empty", () => {
    expect(buildPanel(facts, FM_LAYOUT)).toEqual(panel);
    expect(panel.hasMore).toBe(false);
    expect(panelParams(panel).sort()).toEqual(visibleParams(facts).map((p) => p.name).sort());
  });
  it("has the plates: Flow (the diagram), one tabbed Envelopes plate, Pitch, Voice, LFO, Output", () => {
    expect(panel.plates.map((p) => p.id)).toEqual(["flow", "env", "pitch", "voice", "lfo", "output"]);
    expect(panel.plates[0]!.diagram).toBe("fm");
    const tabs = panel.plates.find((p) => p.id === "env")!.tabs!;
    expect(tabs.map((t) => t.label)).toEqual(["Amp", "M1", "M2"]);
    expect(tabs.map((t) => t.envelope.params.attack.param)).toEqual(["attack", "m1_a", "m2_a"]);
    for (const t of tabs) expect(Object.keys(t.envelope.params).sort()).toEqual(["attack", "decay", "release", "sustain"]);
  });
  it("has the Quick knobs the user chose: M1 index, M2 into M1 and feedback, pitch envelope, tone, LFO amount, level", () => {
    expect(panel.quick.map((c) => c.param)).toEqual(["m1_index", "m2_to_m1", "feedback", "p_amount", "tone", "lfo_amount", "level"]);
  });
});

describe("the Flow plate", () => {
  const flow = panel.plates[0]!;
  const out = html(<FmFlow channelId="fm1" controls={flow.controls} cap="red" />);
  it("carries the nine operator controls and the four depth knobs", () => expect(flow.controls.map((c) => c.param).sort()).toEqual(["c_fine", "c_ratio", "c_wave", "feedback", "m1_fine", "m1_index", "m1_ratio", "m1_wave", "m2_fine", "m2_ratio", "m2_to_c", "m2_to_m1", "m2_wave"]));
  it("draws the three operators in signal order, M2 then M1 then C", () => {
    const at = (op: string) => out.indexOf(`panel.fm1.fm.op.${op}`);
    expect(at("m2")).toBeGreaterThan(0);
    expect(at("m2")).toBeLessThan(at("m1"));
    expect(at("m1")).toBeLessThan(at("c"));
  });
  it("puts each depth knob on its arrow, and every control is a port (a knob with its own ctl)", () => {
    for (const p of ["m2_to_m1", "m2_to_c", "feedback", "m1_index", "c_ratio", "m1_wave", "m2_fine"]) expect(out).toContain(`panel.fm1.${p}`);
    expect(out.indexOf("panel.fm1.m2_to_m1")).toBeLessThan(out.indexOf("panel.fm1.fm.op.m1"));
    expect(out.indexOf("panel.fm1.m1_index")).toBeGreaterThan(out.indexOf("panel.fm1.fm.op.m1"));
    expect(out.indexOf("panel.fm1.m1_index")).toBeLessThan(out.indexOf("panel.fm1.fm.op.c"));
  });
  it("draws the map with four lines, off (grey) while their depth is zero", () => {
    expect(out).toContain("panel.fm1.fm.map");
    for (const l of ["m2_to_m1", "m2_to_c", "feedback", "m1_to_c"]) expect(out).toContain(`panel.fm1.fm.line.${l}`);
    expect(out).toContain("cs-fm__off");
  });
  it("line width grows from 1.2 px at nothing to 6 px at full and is clamped", () => {
    expect(lineWidth(0, 10)).toBeCloseTo(1.2);
    expect(lineWidth(10, 10)).toBeCloseTo(6);
    expect(lineWidth(50, 10)).toBeCloseTo(6);
    expect(lineWidth(5, 10)).toBeGreaterThan(lineWidth(2, 10));
  });
});

describe("Add track", () => {
  it("offers the FM Synth, and adds a track with a one-bar line and the module's own defaults, in one undoable envelope", () => {
    expect(TRACK_MODULES.some((m) => m.id === "fm")).toBe(true);
    const s = createSynthStore(psyTemplate());
    const before = s.getState().song;
    expect(s.getState().edit("Add FM track", addTrackCommands(before, "fm")!)).toBe(true);
    const ch = s.getState().song.channels.find((c) => c.id === "fm1")!;
    expect(ch.instrument!.nodes[0]!.module.id).toBe("fm");
    expect(s.getState().song.patterns.some((p) => p.id === "fm1")).toBe(true);
    s.getState().undo();
    expect(s.getState().song.channels.some((c) => c.id === "fm1")).toBe(false);
  });
});
