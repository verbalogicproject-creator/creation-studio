import proeqRaw from "../../../public/wam/proeq/descriptor.json?raw";
import profilterRaw from "../../../public/wam/profilter/descriptor.json?raw";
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
import { dragAxis, dragBySync, effectiveDecayShare, layoutAxis, layoutSync, nudgeHandleSync, stepLabel, stepSeconds, changedStages, clampValues, displayPoint, dragBy, fitWindow, FINE_FACTOR, handlesOf, hitTest, HOLD_TAB, layout, MIN_STAGE, nudgeHandle, positionOf, valueAtPosition, type EnvRanges, type EnvValues, type Size } from "./envelope.ts";
import { KICK_LAYOUT, PSYBASS_LAYOUT, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { paramValue } from "./params.ts";
import { parseDescriptor, type ModuleFacts } from "./modules.ts";
import { createSynthStore } from "./store.ts";
import rollingRaw from "../../../public/sounds/psybass/bass-rolling-link.json?raw";
import { PSY_BASS_PARAMS, psyTemplate } from "./template.ts";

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
  it("places all 59 Pro EQ ports without a More plate", () => {
    const facts = parseDescriptor("proeq", JSON.parse(proeqRaw));
    const panel = buildPanel(facts);
    expect(panel.hasMore).toBe(false);
    expect(panelParams(panel).sort()).toEqual(visibleParams(facts).map(p => p.name).sort());
    expect(panelParams(panel)).toHaveLength(59);
  });
  it("places every Pro Filter port without a More plate", () => {
    const facts = parseDescriptor("profilter", JSON.parse(profilterRaw));
    const panel = buildPanel(facts);
    expect(panel.hasMore).toBe(false);
    expect(panelParams(panel).sort()).toEqual(visibleParams(facts).map(p => p.name).sort());
    expect(panelParams(panel)).toHaveLength(visibleParams(parseDescriptor("profilter", JSON.parse(profilterRaw))).length);
  });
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
    expect(buildPanel(bass).plates.map((p) => p.title)).toEqual(["Osc", "Filter", "Voice 2", "Filter envelope", "Amp envelope", "Drive", "Output"]);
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
  const size: Size = { width: 360, height: 136, pad: 20 };
  const ranges: EnvRanges = { attack: { min: 0.0005, max: 0.5 }, decay: { min: 0.005, max: 2 }, release: { min: 0.002, max: 2 } };
  const values: EnvValues = { attack: 0.001, decay: 0.12, sustain: 0.2, release: 0.03 };
  const withHold: EnvRanges = { ...ranges, hold: { min: 0, max: 0.2 } };
  const win = (v: EnvValues) => fitWindow(v);

  it("draws the points in order, inside the canvas, with the sustain height from the level", () => {
    const p = layout(values, ranges, size);
    expect(p.hold).toBeUndefined();
    expect(handlesOf(p)).toEqual(["attack", "decay", "release"]);
    expect(p.start.x).toBe(20);
    expect(p.attack.x).toBeGreaterThan(p.start.x);
    expect(p.decay.x).toBeGreaterThan(p.attack.x);
    expect(p.release.x).toBeGreaterThan(p.plateauEnd.x);
    expect(p.release.x).toBeLessThanOrEqual(size.width - 20 + 1e-6);
    expect(p.attack.y).toBe(20);
    expect(p.release.y).toBe(116);
    expect(p.decay.y).toBeCloseTo(20 + 0.8 * 96, 6);
    const h = layout({ ...values, hold: 0.05 }, withHold, size);
    expect(handlesOf(h)).toEqual(["attack", "hold", "decay", "release"]);
    expect(h.hold!.y).toBe(20);
  });

  it("the time axis is linear on a window that fits the envelope with headroom", () => {
    expect(win(values)).toBeCloseTo(2 * (0.001 + 0.12 + 0.03), 9);
    expect(fitWindow({ attack: 0.001, decay: 0.005, sustain: 0, release: 0.002 })).toBe(0.04);
    // Twice the decay is twice as wide (past the minimum stage width).
    const a = layout(values, ranges, size), b = layout({ ...values, decay: 0.24 }, ranges, size, win(values));
    expect((b.decay.x - b.attack.x) / (a.decay.x - a.attack.x)).toBeCloseTo(2, 6);
    // A 1 ms attack is still drawn as a stage you can grab.
    expect(a.attack.x - a.start.x).toBeGreaterThanOrEqual(MIN_STAGE);
    // The log positions are still there for the keys.
    expect(positionOf(0.0005 * Math.sqrt(1000), ranges.attack)).toBeCloseTo(0.5, 5);
    expect(valueAtPosition(1, ranges.attack)).toBeCloseTo(0.5);
    expect(valueAtPosition(0.5, withHold.hold!)).toBeCloseTo(0.1);
  });

  it("a 30-unit drag of the decay point moves a 120 ms decay by tens of ms, not a decade", () => {
    const moved = dragBy("decay", 30, 0, values, ranges, size, win(values));
    expect(moved.decay).toBeGreaterThan(0.12);
    expect(moved.decay).toBeLessThan(0.2);
    expect(moved.sustain).toBe(values.sustain);
    const back = dragBy("decay", -30, 0, values, ranges, size, win(values));
    expect(back.decay).toBeLessThan(0.12);
    expect(back.decay).toBeGreaterThan(0.06);
  });

  it("fine mode moves a tenth as far", () => {
    const coarse = dragBy("release", 40, 0, values, ranges, size, win(values));
    const fine = dragBy("release", 40, 0, values, ranges, size, win(values), true);
    expect((fine.release - values.release) / (coarse.release - values.release)).toBeCloseTo(FINE_FACTOR, 6);
  });

  it("dragging changes only its stage; the decay point also sets the sustain, clamped", () => {
    const v: EnvValues = { ...values, hold: 0.05 };
    const w = win(v);
    const r = dragBy("release", 25, 0, v, withHold, size, w);
    expect(changedStages(v, r)).toEqual(["release"]);
    const d = dragBy("decay", 10, -30, v, withHold, size, w);
    expect(changedStages(v, d)).toEqual(["decay", "sustain"]);
    expect(d.sustain).toBeGreaterThan(v.sustain);
    expect(dragBy("decay", 0, -999, v, withHold, size, w).sustain).toBe(1);
    expect(dragBy("decay", 0, 999, v, withHold, size, w).sustain).toBe(0);
    // A drag off the left edge stops at the range's minimum; one off the right at the room left on the canvas.
    expect(dragBy("attack", -999, 0, v, withHold, size, w).attack).toBeCloseTo(ranges.attack.min, 9);
    const far = dragBy("release", 9999, 0, v, withHold, size, w);
    const end = layout(far, withHold, size, w).release.x;
    expect(end).toBeLessThanOrEqual(size.width - 20 + 1e-6);
    // The hold handle does nothing on a module without a hold.
    expect(dragBy("hold", 50, 0, values, ranges, size, win(values))).toBe(values);
  });

  it("with hold at 0 the hold handle is a tab above the attack handle: separate hit areas, and no drawn point on another", () => {
    const v: EnvValues = { ...values, hold: 0 };
    const p = layout(v, withHold, size);
    // A zero hold is still drawn MIN_STAGE wide, and its handle is lifted HOLD_TAB above the curve.
    expect(p.hold!.x - p.attack.x).toBe(MIN_STAGE);
    const tab = displayPoint(p, "hold"), a = displayPoint(p, "attack");
    expect(a.y - tab.y).toBe(HOLD_TAB);
    expect(hitTest(p, tab.x, tab.y - 4)).toBe("hold");
    expect(hitTest(p, a.x, a.y + 6)).toBe("attack");
    expect(hitTest(p, a.x + 3, a.y)).toBe("attack");
    // Every drawn handle is at least 2 handle radii from another vertically or horizontally (no stacked letters).
    expect(Math.hypot(tab.x - a.x, tab.y - a.y)).toBeGreaterThanOrEqual(HOLD_TAB);
  });

  it("hit tests within 22 units and picks the nearest handle", () => {
    const p = layout(values, ranges, size);
    expect(hitTest(p, p.decay.x + 10, p.decay.y - 10)).toBe("decay");
    expect(hitTest(p, p.decay.x, p.decay.y + 40)).toBeUndefined();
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
  it("adds one instance for each effect in use, not for a bypassed one", () => {
    const fxFx = (id: string, cost: number | undefined) => parseDescriptor(id, { name: id, cpu: cost === undefined ? {} : { per: "instance", percentOfCore: cost }, parameters: [] });
    const facts2 = { ...facts, drumkit: parseDescriptor("drumkit", { name: "drumkit", faustMeta: { voices: 8 }, cpu: { per: "voice", percentOfCore: 0.25 }, parameters: [] }), eq3: fxFx("eq3", 0.5), comp: fxFx("comp", 1), limiter: fxFx("limiter", 0.25), room: fxFx("room", 2), delay: fxFx("delay", 0.25) };
    const s = psyTemplate();
    const b = estimateBudget(s, facts2);
    // Template: eq on kick, bass and drums, comp (bypassed, not counted), room and delay returns, limiter on the master.
    expect(b.inserts.map((i) => i.moduleId).sort()).toEqual(["delay", "eq3", "eq3", "eq3", "limiter", "room"]);
    expect(b.inserts.every((i) => i.moduleId !== "comp")).toBe(true);
    expect(b.total).toBeCloseTo(0.5 * 3 + 0.25 + 2 + 0.25 + (b.channels.reduce((sum, c) => sum + (c.percent ?? 0), 0)), 9);
    expect(budgetText(b)).toContain("6 effects");
    // A missing per-instance number makes the total an em dash and names the effect.
    const missing = estimateBudget(s, { ...facts2, limiter: fxFx("limiter", undefined) });
    expect(missing.total).toBeUndefined();
    expect(missing.missing).toContain("Master limiter");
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

describe("tempo sync: the graph is one step", () => {
  const size: Size = { width: 360, height: 136, pad: 20 };
  const ranges: EnvRanges = { attack: { min: 0.0005, max: 0.5 }, hold: { min: 0, max: 0.5 }, decay: { min: 0, max: 1 }, release: { min: 0, max: 1 } };
  const step = stepSeconds(145);
  // attack 1 ms, hold 25 ms, decay 50 % and release 20 % of what is left, sustain 20 %.
  const v: EnvValues = { attack: 0.001, hold: 0.025, decay: 0.5, sustain: 0.2, release: 0.2 };
  const w = 360 - 40;

  it("a step is 15000 / bpm ms and is labelled from the tempo", () => {
    expect(step).toBeCloseTo(0.1034483, 6);
    expect(stepLabel(145)).toBe("1/16 · 103 ms @ 145");
    expect(stepLabel(150)).toBe("1/16 · 100 ms @ 150");
    expect(stepLabel(145.5)).toBe("1/16 · 103 ms @ 145.5");
    expect(stepLabel(120)).toBe("1/16 · 125 ms @ 120");
    expect(stepSeconds(0)).toBe(15);
  });
  it("the canvas spans exactly one step: the release ramp ends at the right edge", () => {
    const p = layoutSync(v, ranges, size, step);
    expect(p.start.x).toBe(20);
    expect(p.release.x).toBe(340);
    expect(p.release.y).toBe(116);
    expect(p.attack.x).toBeCloseTo(20 + (0.001 / step) * w, 6);
    expect(p.hold!.x).toBeCloseTo(20 + (0.026 / step) * w, 6);
  });
  it("D and R are shares of the time left after attack and hold", () => {
    const p = layoutSync(v, ranges, size, step);
    const remW = w - (0.026 / step) * w;
    expect(p.decay.x - p.hold!.x).toBeCloseTo(0.5 * remW, 6);
    expect(p.release.x - p.plateauEnd.x).toBeCloseTo(0.2 * remW, 6);
    // The plateau is what is left between them (30 %), and the release handle sits at the start of the release ramp.
    expect(p.plateauEnd.x - p.decay.x).toBeCloseTo(0.3 * remW, 6);
    expect(displayPoint(p, "release")).toEqual(p.plateauEnd);
    expect(displayPoint(p, "decay")).toEqual(p.decay);
  });
  it("the release wins when the shares add up to more than 1: the decay is shortened", () => {
    expect(effectiveDecayShare(0.5, 0.2)).toBeCloseTo(0.5, 9);
    expect(effectiveDecayShare(0.7, 0.6)).toBeCloseTo(0.4, 9);
    const p = layoutSync({ ...v, decay: 0.7, release: 0.6 }, ranges, size, step);
    expect(p.plateauEnd.x).toBeCloseTo(p.decay.x, 6);
    // Dragging release to the left takes the room from the decay, which keeps its stored value.
    const more = dragBySync("release", -40, 0, { ...v, decay: 0.5, release: 0.5 }, ranges, size, step);
    expect(more.release).toBeGreaterThan(0.5);
    expect(more.decay).toBe(0.5);
    expect(layoutSync(more, ranges, size, step).decay.x).toBeLessThan(layoutSync({ ...v, release: 0.5 }, ranges, size, step).decay.x + 1e-9);
  });
  it("dragging a share moves it in proportion to the room left, and stays between 0 and 1", () => {
    const remW = w - (0.026 / step) * w;
    expect(dragBySync("decay", 30, 0, v, ranges, size, step).decay).toBeCloseTo(0.5 + 30 / remW, 6);
    expect(dragBySync("decay", 999, 0, v, ranges, size, step).decay).toBeCloseTo(0.8, 9); // up to where the release starts
    expect(dragBySync("decay", -999, 0, v, ranges, size, step).decay).toBe(0);
    expect(dragBySync("release", -30, 0, v, ranges, size, step).release).toBeCloseTo(0.2 + 30 / remW, 6);
    expect(dragBySync("release", 999, 0, v, ranges, size, step).release).toBe(0);
    expect(dragBySync("release", -999, 0, v, ranges, size, step).release).toBe(1);
    // The decay handle also sets the sustain level; fine mode moves a tenth as far.
    expect(dragBySync("decay", 0, -20, v, ranges, size, step).sustain).toBeGreaterThan(0.2);
    const fine = dragBySync("release", -30, 0, v, ranges, size, step, true);
    expect((fine.release - 0.2) / (dragBySync("release", -30, 0, v, ranges, size, step).release - 0.2)).toBeCloseTo(FINE_FACTOR, 6);
  });
  it("attack and hold are times in ms, clamped so that they fit the step", () => {
    const a = dragBySync("attack", 20, 0, v, ranges, size, step);
    expect(a.attack).toBeCloseTo(0.001 + (20 / w) * step, 9);
    expect(dragBySync("attack", 9999, 0, v, ranges, size, step).attack).toBeCloseTo(step - 0.025, 9);
    expect(dragBySync("hold", 9999, 0, v, ranges, size, step).hold).toBeCloseTo(step - 0.001, 9);
    expect(dragBySync("hold", -9999, 0, v, ranges, size, step).hold).toBe(0);
    expect(changedStages(v, a)).toEqual(["attack"]);
  });
  it("the axis facade picks the geometry, and keys move shares", () => {
    const free = layoutAxis(v, ranges, size, { mode: "free", window: 0.3 });
    const sync = layoutAxis(v, ranges, size, { mode: "sync", step });
    expect(free.release.x).not.toBe(340);
    expect(sync.release.x).toBe(340);
    expect(dragAxis("release", -30, 0, v, ranges, size, { mode: "sync", step }).release).toBeGreaterThan(0.2);
    expect(nudgeHandleSync("decay", "ArrowRight", false, v, ranges).decay).toBeCloseTo(0.52, 9);
    expect(nudgeHandleSync("release", "ArrowLeft", false, v, ranges).release).toBeCloseTo(0.22, 9);
    expect(nudgeHandleSync("decay", "ArrowUp", false, v, ranges).sustain).toBeCloseTo(0.22, 9);
    expect(nudgeHandleSync("attack", "ArrowRight", false, v, ranges).attack).toBeGreaterThan(v.attack);
  });
});

describe("the bass layout for tempo sync", () => {
  it("hides bpm and retrig by name, places sync, its shares and env_link, and leaves no More plate", () => {
    const panel = buildPanel(bass);
    expect(panel.hasMore).toBe(false);
    const all = panelParams(panel);
    for (const name of ["bpm", "retrig"]) {
      expect(bass.parameters.map((p) => p.name)).toContain(name);
      expect(all).not.toContain(name);
      expect(visibleParams(bass).map((p) => p.name)).not.toContain(name);
    }
    for (const name of ["sync", "sync_decay", "sync_release", "env_link"]) expect(all).toContain(name);
    const amp = panel.plates.find((p) => p.id === "amp")!.envelope!;
    expect(amp.sync!.on.param).toBe("sync");
    expect(amp.sync!.decay.spec).toMatchObject({ min: 0, max: 100, unit: "%" });
    expect(amp.params.decay.param).toBe("decay"); // the free-mode stage is still the seconds parameter
    const filter = panel.plates.find((p) => p.id === "filter-env")!;
    expect(filter.link).toEqual({ param: "env_link", hides: ["fenv_attack", "fenv_hold", "filter_decay"], text: "follows the amp envelope" });
    expect(filter.controls.map((c) => c.param)).toEqual(["env_amount", "env_link", "fenv_attack", "fenv_hold", "filter_decay"]);
    expect(filter.controls.find((c) => c.param === "env_link")).toMatchObject({ control: "switch", label: "Envelope → cutoff" });
  });
  it("without the sync parameters the envelope has no sync mode and they would land on More", () => {
    const old = { ...bass, parameters: bass.parameters.filter((p) => !["sync", "sync_decay", "sync_release"].includes(p.name)) };
    expect(buildPanel(old).plates.find((p) => p.id === "amp")!.envelope!.sync).toBeUndefined();
    const half = { ...bass, parameters: bass.parameters.filter((p) => p.name !== "sync_release") };
    const panel = buildPanel(half);
    expect(panel.plates.find((p) => p.id === "amp")!.envelope!.sync).toBeUndefined();
    expect(panel.plates.at(-1)!.controls.map((c) => c.param).sort()).toEqual(["sync", "sync_decay"]);
  });
  it("the template's bass is tempo-locked with the filter linked, and old songs are left alone", () => {
    // The template's bass and the factory Sound "Rolling (link)" are the same set (the Sound is a file, the template a constant).
    expect(PSY_BASS_PARAMS).toEqual((JSON.parse(rollingRaw) as { params: Record<string, number> }).params);
    expect(PSY_BASS_PARAMS).toMatchObject({ sync: 1, env_link: 1 });
    const t = psyTemplate();
    expect(t.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params).toEqual(PSY_BASS_PARAMS);
    expect(t.channels.find((c) => c.id === "kick")!.instrument!.nodes[0]!.state.params).toEqual({ decay: 0.12 });
    // A song whose bass has no sync value reads the module's default, which is off.
    const old = { ...t, channels: t.channels.map((c) => (c.id === "bass" ? { ...c, instrument: { nodes: [{ ...c.instrument!.nodes[0]!, state: { params: { cutoff: 300 }, data: {} } }] } } : c)) };
    expect(paramValue(old as never, { kind: "instrument", channel: "bass", param: "sync" }) ?? 0).toBe(0);
  });
});
