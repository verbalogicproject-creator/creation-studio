// The pure parts of the instrument panels: layout maps against the real descriptors, the "More"
// plate, envelope geometry, note names, preset A/B and the CPU budget.
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import kickRaw from "../../../public/wam/kick/descriptor.json?raw";
import { describe, expect, it } from "vitest";
import { Song } from "@creation-studio/synth";
import { copyAToB, currentParams, diffParams, initialAb, resolveActive, runSwitch, switchAb, useAb } from "./ab.ts";
import { budgetText, estimateBudget, peakVoices } from "./budget.ts";
import { formatParam, parseEntry, type ParamSpec } from "./controls/logic.ts";
import { nearestNote, noteText, parseNoteName } from "./controls/note.ts";
import { changedStages, clampValues, dragHandle, handlesOf, hitTest, layout, nudgeHandle, positionOf, valueAtPosition, type EnvRanges, type EnvValues, type Size } from "./envelope.ts";
import { KICK_LAYOUT, PSYBASS_LAYOUT, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { parseDescriptor, type ModuleFacts } from "./modules.ts";
import { createSynthStore } from "./store.ts";

const read = (id: string) => parseDescriptor(id, JSON.parse(id === "kick" ? kickRaw : bassRaw));
const kick = read("kick");
const bass = read("psybass");

/** A descriptor written for the test: arithmetic never depends on a measurement in a committed file. */
const fixture = (id: string, voices: number, cpu: number | undefined) =>
  parseDescriptor(id, { name: id, faustMeta: { voices }, cpu: cpu === undefined ? {} : { per: "voice", percentOfCore: cpu }, parameters: [{ address: `/${id}/level`, name: "level", type: "hslider", min: -40, max: 6, default: -3, step: 0.1, unit: "dB", curve: "lin" }, { address: `/${id}/gate`, name: "gate", type: "button", min: 0, max: 1, default: 0 }, { address: "/x", type: "hslider", min: 0 }] });
const kickFx = fixture("kick", 2, 1);
const bassFx = fixture("psybass", 16, 2);

describe("descriptors", () => {
  it("are read into facts: voices, cost per voice, parameters (bad entries skipped)", () => {
    expect(kickFx.voices).toBe(2);
    expect(kickFx.cpuPerVoice).toBe(1);
    expect(kickFx.parameters.map((p) => p.name)).toEqual(["level", "gate"]);
    expect(kickFx.parameters[0]!.address).toBe("/kick/level");
    expect(fixture("z", 1, undefined).cpuPerVoice).toBeUndefined();
    expect(parseDescriptor("x", {}).parameters).toEqual([]);
  });
  it("the real descriptors carry a cost per voice and a voice count (any value)", () => {
    for (const f of [kick, bass]) {
      expect(typeof f.cpuPerVoice).toBe("number");
      expect(typeof f.voices).toBe("number");
    }
  });
});

describe("layout maps", () => {
  it("place every visible parameter of Kick and Psy Bass, so More is empty", () => {
    for (const [facts, layout] of [[kick, KICK_LAYOUT], [bass, PSYBASS_LAYOUT]] as const) {
      const panel = buildPanel(facts, layout);
      expect(panel.hasMore).toBe(false);
      expect(panelParams(panel).sort()).toEqual(visibleParams(facts).map((p) => p.name).sort());
      // Note-driven parameters get no control.
      for (const hidden of ["gate", "gain", "freq"]) expect(panelParams(panel)).not.toContain(hidden);
    }
  });

  it("has the plates the brief names, in order", () => {
    expect(buildPanel(kick).plates.map((p) => p.title)).toEqual(["Pitch", "Body", "Click", "Drive", "Output"]);
    expect(buildPanel(bass).plates.map((p) => p.title)).toEqual(["Osc", "Filter", "Filter envelope", "Amp envelope", "Drive", "Output"]);
  });

  it("puts a parameter the map does not know on a last plate called More, with a generic knob", () => {
    const grown: ModuleFacts = { ...bass, parameters: [...bass.parameters, { name: "sub_level", address: "/PsyBass/sub_level", type: "slider", min: 0, max: 1, default: 0.5, step: 0.01, unit: undefined, curve: "lin" }] };
    const panel = buildPanel(grown);
    const last = panel.plates.at(-1)!;
    expect(panel.hasMore).toBe(true);
    expect(last.title).toBe("More");
    expect(last.controls.map((c) => c.param)).toEqual(["sub_level"]);
    expect(last.controls[0]!.label).toBe("Sub level");
    expect(last.controls[0]!.control).toBe("knob");
  });

  it("gives a module without a map one More plate; the hold point exists only when the module has a hold", () => {
    const none = buildPanel({ ...bass, id: "unknown" });
    expect(none.plates.map((p) => p.title)).toEqual(["More"]);
    const noHold: ModuleFacts = { ...bass, parameters: bass.parameters.filter((p) => p.name !== "hold") };
    expect(buildPanel(bass).plates.find((p) => p.id === "amp")!.envelope!.params.hold).toBeDefined();
    const without = buildPanel(noHold);
    expect(without.plates.find((p) => p.id === "amp")!.envelope!.params.hold).toBeUndefined();
    expect(without.hasMore).toBe(false);
  });

  it("skips map items the module lacks, and gives times and frequencies a log taper", () => {
    const panel = buildPanel({ ...kick, parameters: kick.parameters.filter((p) => p.name !== "click" && p.name !== "click_tone") });
    expect(panel.plates.map((p) => p.id)).not.toContain("click");
    const controls = buildPanel(kick).plates.flatMap((p) => p.controls);
    expect(controls.find((c) => c.param === "tune")!.taper).toBe("log");
    expect(controls.find((c) => c.param === "decay")!.taper).toBe("log");
    expect(controls.find((c) => c.param === "pitch_amount")!.taper).toBe("lin");
    const click = controls.find((c) => c.param === "click")!;
    expect(click.spec).toMatchObject({ min: 0, max: 100, default: 35, unit: "%" });
  });
});

describe("note names", () => {
  it("names the nearest note and the cents", () => {
    expect(nearestNote(440)).toMatchObject({ name: "A4", cents: 0 });
    expect(noteText(48)).toBe("G1 −36c");
    expect(noteText(55)).toBe("A1");
    expect(noteText(55)).toBe("A1");
    expect(noteText(0)).toBeUndefined();
  });
  it("parses note names to Hz", () => {
    expect(parseNoteName("A4")).toBeCloseTo(440, 5);
    expect(parseNoteName("f1")).toBeCloseTo(43.654, 2);
    expect(parseNoteName("f#1")).toBeCloseTo(46.249, 2);
    expect(parseNoteName("Bb1")).toBeCloseTo(58.27, 2);
    expect(parseNoteName("1200")).toBeUndefined();
    expect(parseNoteName("h2")).toBeUndefined();
  });
  const TUNE: ParamSpec = { min: 30, max: 90, unit: "Hz", default: 48, decimals: 1, note: "show" };
  const CUT: ParamSpec = { min: 40, max: 8000, unit: "Hz", default: 300, decimals: 0, note: "accept" };
  it("shows note beside Hz for a pitch, only Hz for a cutoff", () => {
    expect(formatParam(48, TUNE)).toBe("48.0 Hz · G1 −36c");
    expect(formatParam(300, CUT)).toBe("300 Hz");
  });
  it("accepts a note name in number entry, clamped to the range", () => {
    const r = parseEntry("F1", TUNE);
    expect(r.ok && r.value).toBeCloseTo(43.65, 1);
    const c = parseEntry("f#2", CUT);
    expect(c.ok && c.value).toBeCloseTo(92.5, 0);
    expect(parseEntry("F1", { ...TUNE, note: undefined }).ok).toBe(false);
    const low = parseEntry("C0", TUNE);
    expect(low.ok && low.clamped).toBe(true);
  });
});

describe("envelope geometry", () => {
  const size: Size = { width: 360, height: 128, pad: 16 };
  const ranges: EnvRanges = { attack: { min: 0.0005, max: 0.5 }, decay: { min: 0.005, max: 2 }, release: { min: 0.002, max: 2 } };
  const values: EnvValues = { attack: 0.001, decay: 0.12, sustain: 0.2, release: 0.03 };
  const withHold: EnvRanges = { ...ranges, hold: { min: 0, max: 0.2 } };

  it("draws the points in order, inside the canvas, with the sustain height from the level", () => {
    const p = layout(values, ranges, size);
    expect(p.hold).toBeUndefined();
    expect(handlesOf(p)).toEqual(["attack", "decay", "release"]);
    expect(p.start.x).toBe(16);
    expect(p.attack.x).toBeGreaterThan(p.start.x);
    expect(p.decay.x).toBeGreaterThan(p.attack.x);
    expect(p.release.x).toBeGreaterThan(p.plateauEnd.x);
    expect(p.release.x).toBeLessThanOrEqual(size.width - 16 + 1e-6);
    expect(p.attack.y).toBe(16);
    expect(p.release.y).toBe(112);
    expect(p.decay.y).toBeCloseTo(16 + 0.8 * 96, 6);
    const h = layout({ ...values, hold: 0.05 }, withHold, size);
    expect(handlesOf(h)).toEqual(["attack", "hold", "decay", "release"]);
    expect(h.hold!.y).toBe(16);
  });

  it("times sit on a log track and positionOf inverts valueAtPosition", () => {
    expect(valueAtPosition(0, ranges.attack)).toBeCloseTo(0.0005);
    expect(valueAtPosition(1, ranges.attack)).toBeCloseTo(0.5);
    expect(positionOf(0.0005 * Math.sqrt(1000), ranges.attack)).toBeCloseTo(0.5, 5);
    expect(positionOf(valueAtPosition(0.3, ranges.decay), ranges.decay)).toBeCloseTo(0.3, 9);
    // A range that starts at zero is straight.
    expect(valueAtPosition(0.5, withHold.hold!)).toBeCloseTo(0.1);
  });

  it("dragging a handle to where it already is changes nothing, and dragging changes only its stage", () => {
    const v: EnvValues = { ...values, hold: 0.05 };
    const p = layout(v, withHold, size);
    for (const h of ["attack", "hold", "decay", "release"] as const) {
      const same = dragHandle(h, p[h]!.x, p[h]!.y, v, withHold, size);
      expect(same.sustain).toBeCloseTo(v.sustain, 9);
      expect(same.attack).toBeCloseTo(v.attack, 9);
      expect(same.decay).toBeCloseTo(v.decay, 9);
      expect(same.release).toBeCloseTo(v.release, 9);
      expect(same.hold!).toBeCloseTo(v.hold!, 9);
    }
    const moved = dragHandle("release", layout(v, withHold, size).plateauEnd.x + 60, 112, v, withHold, size);
    expect(moved.release).toBeGreaterThan(v.release);
    expect(changedStages(v, moved)).toEqual(["release"]);
  });

  it("the decay handle sets decay and the sustain level together, clamped", () => {
    const p = layout(values, ranges, size);
    const moved = dragHandle("decay", p.decay.x + 40, 16, values, ranges, size);
    expect(moved.sustain).toBe(1);
    expect(moved.decay).toBeGreaterThan(values.decay);
    const low = dragHandle("decay", -500, 999, values, ranges, size);
    expect(low.sustain).toBe(0);
    expect(low.decay).toBeCloseTo(ranges.decay.min, 9);
    const far = dragHandle("attack", 9999, 0, values, ranges, size);
    expect(far.attack).toBeCloseTo(ranges.attack.max, 9);
  });

  it("hit tests within 22 units and picks the nearest handle", () => {
    const p = layout(values, ranges, size);
    expect(hitTest(p, p.decay.x + 10, p.decay.y - 10)).toBe("decay");
    expect(hitTest(p, p.decay.x, p.decay.y + 40)).toBeUndefined();
    // Attack and decay may be close together; the nearer one wins.
    const q = layout({ ...values, attack: 0.0005, decay: 0.005 }, ranges, size);
    const near = hitTest(q, q.attack.x, q.attack.y);
    expect(near).toBe("attack");
  });

  it("clamps values into their ranges and moves with keys", () => {
    expect(clampValues({ attack: 9, decay: 0, sustain: 3, release: -1 }, ranges)).toEqual({ attack: 0.5, decay: 0.005, sustain: 1, release: 0.002 });
    const right = nudgeHandle("attack", "ArrowRight", false, values, ranges);
    expect(right.attack).toBeGreaterThan(values.attack);
    expect(nudgeHandle("decay", "ArrowUp", false, values, ranges).sustain).toBeCloseTo(0.22);
    expect(nudgeHandle("attack", "ArrowUp", false, values, ranges)).toBe(values);
    const fine = nudgeHandle("release", "ArrowLeft", true, values, ranges);
    expect(fine.release).toBeLessThan(values.release);
  });
});

/** A song with a kick and a bass, three simultaneous bass notes and one kick note. */
function song() {
  const stamp = "2026-01-01T00:00:00.000Z";
  const inst = (id: string, params: Record<string, number> = {}) => ({ nodes: [{ id: "inst", module: { id, version: "0.1.0" }, state: { params, data: {} } }] });
  const n = (id: string, start: number, duration: number) => ({ id, pitch: 36, start, duration });
  return Song.parse({
    schemaVersion: 1, id: "t", title: "T", created: stamp, updated: stamp,
    tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass", { cutoff: 300 }) },
    ],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { kick: [n("k1", 0, 1)], bass: [n("a", 0, 2), n("b", 1, 2), n("c", 1.5, 1), n("d", 2, 1)] } }],
    lanes: [{ id: "L", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 }] }],
  });
}

describe("preset A/B", () => {
  const a = { cutoff: 300, reso: 0.35 };
  it("switching keeps the current sound in its slot and loads the other; only changed parameters are set", () => {
    const state = initialAb(a);
    const edited = { cutoff: 900, reso: 0.35 };
    const step = switchAb(state, edited);
    expect(step.state.active).toBe("b");
    expect(step.state.a).toEqual(edited);
    expect(step.set).toEqual({ cutoff: 300 });
    // Back to A returns the edit.
    const back = switchAb(step.state, { cutoff: 300, reso: 0.35 });
    expect(back.state.active).toBe("a");
    expect(back.set).toEqual({ cutoff: 900 });
  });
  it("knows which slot an undo landed on, and when the sound was edited", () => {
    const state = { a: { x: 1 }, b: { x: 2 }, active: "b" as const };
    expect(resolveActive(state, { x: 2 })).toEqual({ active: "b", edited: false });
    expect(resolveActive(state, { x: 1 })).toEqual({ active: "a", edited: false });
    expect(resolveActive(state, { x: 3 })).toEqual({ active: "b", edited: true });
  });
  it("copy A to B makes B equal A; from B it also loads A", () => {
    const fromA = copyAToB({ a: { x: 1 }, b: { x: 2 }, active: "a" }, { x: 5 });
    expect(fromA.state).toEqual({ a: { x: 5 }, b: { x: 5 }, active: "a" });
    expect(fromA.set).toEqual({});
    const fromB = copyAToB({ a: { x: 1 }, b: { x: 2 }, active: "b" }, { x: 2 });
    expect(fromB.state.b).toEqual({ x: 1 });
    expect(fromB.set).toEqual({ x: 1 });
    expect(diffParams({ x: 1, y: 2 }, { x: 1, y: 3 })).toEqual({ y: 3 });
  });
  it("one switch is ONE command envelope on the song, and its undo is the exact inverse", () => {
    const store = createSynthStore(song());
    const before = structuredClone(store.getState().song.channels[1]!.instrument);
    useAb.setState({ slots: {} });
    // Slots made when the panel opened: both are the opening sound.
    useAb.setState({ slots: { bass: initialAb(currentParams(store.getState().song, "bass", bass)) } });
    store.getState().setInstrumentParams("bass", { cutoff: 900, reso: 0.6 }, "edit");
    expect(store.getState().log).toHaveLength(1);
    expect(runSwitch("bass", bass, store)).toBe(true);
    const s = store.getState();
    expect(s.log).toHaveLength(2);
    expect(s.log[1]!.changes).toBe(1);
    expect(s.undoStack).toHaveLength(2);
    expect(s.song.channels[1]!.instrument!.nodes[0]!.state.params.cutoff).toBe(300);
    expect(s.song.channels[1]!.instrument!.nodes[0]!.state.params.reso).toBe(0.35);
    expect(useAb.getState().slots.bass!.active).toBe("b");
    s.undo();
    const p = store.getState().song.channels[1]!.instrument!.nodes[0]!.state.params;
    expect(p.cutoff).toBe(900);
    expect(p.reso).toBe(0.6);
    store.getState().undo();
    expect(store.getState().song.channels[1]!.instrument).toEqual(before);
  });
});

describe("the CPU budget", () => {
  const facts = { kick: kickFx, psybass: bassFx };
  it("counts the most notes sounding together, capped at the module's voices", () => {
    expect(peakVoices(song(), "bass")).toBe(3);
    expect(peakVoices(song(), "kick")).toBe(1);
    expect(peakVoices(song(), "nobody")).toBe(0);
  });
  it("sums voices in use times the measured cost per voice", () => {
    const b = estimateBudget(song(), facts);
    expect(b.voices).toBe(4);
    expect(b.total).toBeCloseTo(1 * 1 + 2 * 3, 9);
    expect(b.channels.map((c) => c.voices)).toEqual([1, 3]);
    expect(budgetText(b)).toBe("7.0 % of one core · 4 voices in use");
    const capped = estimateBudget(song(), { kick: { ...kickFx, voices: 1 }, psybass: { ...bassFx, voices: 2 } });
    expect(capped.voices).toBe(3);
  });
  it("shows an em dash when a number is missing, and never invents one", () => {
    const b = estimateBudget(song(), { kick: kickFx, psybass: undefined });
    expect(b.total).toBeUndefined();
    expect(b.missing).toEqual(["Bass"]);
    expect(budgetText(b)).toContain("— · ");
    expect(budgetText(b)).toContain("cost not measured for Bass");
    const noCost = estimateBudget(song(), { kick: kickFx, psybass: { ...bassFx, cpuPerVoice: undefined } });
    expect(noCost.total).toBeUndefined();
  });
});
