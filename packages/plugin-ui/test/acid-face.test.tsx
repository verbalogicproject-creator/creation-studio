// The Acid face (IF): it renders on mockBridge with and without a pattern, every control is a real parameter, the glass
// shows the sixteen steps and the ride, the lane's edits are note actions, and "Play the line" follows the plan.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, type PatternNote, type PatternView } from "../src/index.ts";
import { AcidFace } from "../src/instruments/acid/index.ts";
import { decayTau, hasNotes, lineOf, restarts, rideAt, ridePeak, rideNorm, sixteenth, tickPlan, type LineStep } from "../src/instruments/acid/model.ts";

const spec = moduleSpec("acid", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/acid/descriptor.json"), "utf8")));
const note = (i: number, pitch: number, o: Partial<PatternNote> = {}): PatternNote => ({ id: `n${i}`, pitch, start: i * 0.25, duration: 0.25, velocity: 0.8, slide: false, accent: false, ...o });
const view = (notes: PatternNote[]): PatternView => ({ id: "p", name: "Squelch", lengthBeats: 4, steps: 16, notes });
const withPattern = (v: PatternView | undefined) => {
  const m = mockBridge(spec, { address: "a" });
  const actions: { name: string; payload: unknown }[] = [];
  const bridge = { ...m.bridge, action: (name: string, payload: unknown) => { actions.push({ name, payload }); return true; }, context: { pattern: () => v, subscribe: () => () => {} } };
  return { ...m, bridge, actions };
};
const ride = { cutoff: 640, envMod: 0.55, accent: 0.6, decay: 0.45, decaySync: 0 };
const A: NonNullable<LineStep> = { pitch: 45, accent: false, slide: false };
const bar = (f: (i: number) => LineStep): LineStep[] => Array.from({ length: 16 }, (_, i) => f(i));

describe("the Acid face", () => {
  it("renders with no select, no middle dot and no all-caps legends", () => {
    const html = renderToStaticMarkup(<AcidFace bridge={withPattern(view([note(0, 45), note(2, 57, { accent: true })])).bridge} />);
    expect(html).toContain('data-face="acid"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
    expect(html.match(/>([A-Z][A-Z ]{2,})</g) ?? []).toEqual([]);
    for (const w of ["Play the line", "Filter ride, one bar", "Envelope shapes", "Decay sync", "Env mod", "Overdrive", "Accent: dot, slide: tie", "Pattern &quot;Squelch&quot;"]) expect(html).toContain(w);
  });
  it("puts every control on a real parameter, and none on the host's or the note's", () => {
    const html = renderToStaticMarkup(<AcidFace bridge={withPattern(view([note(0, 45)])).bridge} />);
    const ports = [...html.matchAll(/data-port="a#([^"]+)"/g)].map((m) => m[1]!);
    const names = new Set(spec.params.map((p) => p.name));
    for (const p of ports) expect(names.has(p)).toBe(true);
    for (const want of ["cutoff", "reso", "env_mod", "decay", "decay_sync", "accent", "slide_time", "wave", "tune", "dist_type", "drive", "dist_tone", "level", "amp_attack", "amp_sustain", "amp_release", "fenv_attack", "fenv_sustain", "fenv_release"]) expect(ports).toContain(want);
    for (const hidden of ["bpm", "retrig", "gate", "gain", "freq"]) expect(ports).not.toContain(hidden);
  });
  it("shows sixteen steps, with the note names, a rest, an accent and a slide tie", () => {
    const html = renderToStaticMarkup(<AcidFace bridge={withPattern(view([note(0, 45), note(1, 57, { accent: true, slide: true })])).bridge} />);
    expect(html.match(/class="pf-step[ "]/g)?.length).toBe(16);
    expect(html).toContain("A2");
    expect(html).toContain("A3");
    expect(html).toContain(">Rest<");
    expect(html).toContain("has-slide");
    expect(html).toContain("pf-step-acc is-on");
    expect(html.match(/pf-ride-peak/g)?.length).toBe(1);
  });
  it("says so when there is no pattern, and disables Play the line", () => {
    const html = renderToStaticMarkup(<AcidFace bridge={withPattern(undefined).bridge} />);
    expect(html).toContain("Add a pattern for this instrument");
    expect(html).toMatch(/pf-play[^>]*disabled/);
  });
  it("reads the ride's end points as the readout, with applied beside set when a cable moves the cutoff", async () => {
    const m = withPattern(view([note(0, 45)]));
    await m.bridge.set("cutoff", 640);
    expect(renderToStaticMarkup(<AcidFace bridge={m.bridge} />)).toContain("640 Hz to 2.56 kHz");
    m.moveApplied("cutoff", 900);
    const html = renderToStaticMarkup(<AcidFace bridge={m.bridge} />);
    expect(html).toContain("pf-applied");
    expect(html).toContain("900 Hz to");
  });
  it("dims Decay and says Free or the sixteenths", async () => {
    const m = withPattern(view([note(0, 45)]));
    expect(renderToStaticMarkup(<AcidFace bridge={m.bridge} />)).toContain(">Free<");
    await m.bridge.set("decay_sync", 4);
    const html = renderToStaticMarkup(<AcidFace bridge={m.bridge} />);
    expect(html).toContain("4 sixteenths");
    expect(html.match(/pf-knob is-L is-disabled/g)?.length).toBe(1);
  });
});

describe("the ride's maths", () => {
  it("peaks at cutoff × (1 + 6 × env mod), at most 12 kHz", () => {
    expect(ridePeak({ cutoff: 640, envMod: 0.5 })).toBe(2560);
    expect(ridePeak({ cutoff: 2400, envMod: 1 })).toBe(12000);
  });
  it("puts the cutoff on a log axis between 200 Hz and 12 kHz", () => {
    expect(rideNorm(200)).toBe(0);
    expect(rideNorm(12000)).toBe(1);
  });
  it("a note that is slid into does not restart the envelope", () => {
    const steps = bar((i) => (i === 0 || i === 1 ? { ...A, slide: i === 0 } : undefined));
    expect(restarts(steps, 0)).toBe(true);
    expect(restarts(steps, 1)).toBe(false);
    expect(restarts(steps, 5)).toBe(false);
  });
  it("lifts higher on an accent, and marks it", () => {
    const plain = rideAt(bar((i) => (i % 4 === 0 ? A : undefined)), ride, 0.1);
    const accented = rideAt(bar((i) => (i % 4 === 0 ? { ...A, accent: true } : undefined)), ride, 0.1);
    expect(plain.points).toHaveLength(16 * 12);
    expect(plain.marks).toEqual([]);
    expect(accented.marks).toEqual([0, 4, 8, 12]);
    expect(Math.max(...accented.points.map((p) => p[1]))).toBeGreaterThan(Math.max(...plain.points.map((p) => p[1])));
  });
  it("lets Decay sync rule the decay", () => {
    expect(decayTau({ decay: 0.45, decaySync: 0 }, 0.1)).toBeCloseTo(0.09, 6);
    expect(decayTau({ decay: 0.45, decaySync: 3 }, 0.1)).toBeCloseTo(0.1, 6);
  });
  it("reads a pattern into the line", () => {
    const line = lineOf([undefined, { id: "n", pitch: 40, start: 0.25, duration: 0.25, velocity: 1, slide: true, accent: false }] as never);
    expect(line[0]).toBeUndefined();
    expect(line[1]).toEqual({ pitch: 40, accent: false, slide: true });
    expect(hasNotes(line)).toBe(true);
    expect(hasNotes([undefined])).toBe(false);
  });
  it("is one sixteenth at 145 BPM, 103 ms", () => expect(Math.round(sixteenth(145) * 1000)).toBe(103));
});

describe("playing the line", () => {
  it("starts a note and gates it when it does not slide", () => {
    const steps = bar((i) => (i === 0 ? { ...A, accent: true } : undefined));
    expect(tickPlan(steps, 0, undefined)).toEqual({ on: { pitch: 45, accent: true }, held: 45, gated: true });
  });
  it("is legato into a slid note: the new one starts, then the old one stops", () => {
    const steps = bar((i) => (i === 0 ? { ...A, slide: true } : i === 1 ? { ...A, pitch: 57 } : undefined));
    const t0 = tickPlan(steps, 0, undefined);
    expect(t0.gated).toBe(false);
    expect(tickPlan(steps, 1, t0.held)).toEqual({ on: { pitch: 57, accent: false }, offAfter: 45, held: 57, gated: true });
  });
  it("stops the same pitch before it starts again, and a rest stops what is held", () => {
    const steps = bar((i) => (i < 2 ? { ...A, slide: i === 0 } : undefined));
    expect(tickPlan(steps, 1, 45).offFirst).toBe(45);
    expect(tickPlan(steps, 2, 45)).toEqual({ offAfter: 45, held: undefined, gated: false });
  });
});

describe("the lane's edits", () => {
  it("are note actions on the bridge, one undo each, with no parameter written", async () => {
    const m = withPattern(view([note(0, 45)]));
    await m.bridge.action("note-toggle", { step: 3, pitch: 45 });
    await m.bridge.action("note-accent", { id: "n0", on: true });
    await m.bridge.action("note-slide", { id: "n0", on: true });
    await m.bridge.action("note-pitch", { id: "n0", pitch: 46 });
    expect(m.actions.map((a) => a.name)).toEqual(["note-toggle", "note-accent", "note-slide", "note-pitch"]);
    expect(m.undoSteps()).toBe(0);
  });
  it("a knob drag is one undo step", async () => {
    const m = withPattern(view([note(0, 45)]));
    const g = m.bridge.begin(["cutoff"]);
    for (const v of [700, 800, 900]) g.set("cutoff", v);
    await g.commit();
    expect(m.undoSteps()).toBe(1);
  });
});
