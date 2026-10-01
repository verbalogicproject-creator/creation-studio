// Rings and "What moves this?" on EVERY kind of target: an insert's parameter (EQ, comp, delay, reverb), a strip's volume, pan and send level, a bus and the master.
import { applyEnvelope, type Command, type ConnectionTarget, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import eqRaw from "../../../public/wam/eq3/descriptor.json?raw";
import { STRIP_FACTS, addCable } from "./bay.ts";
import { ringOf } from "./bayui.ts";
import { faderMenu, knobMenu } from "./contextmenus.ts";
import { controlFor } from "./layouts.ts";
import { macroSource } from "./macros.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const eq = parseDescriptor("eq3", JSON.parse(eqRaw));
setModuleFacts(eq);
const t = psyTemplate();
let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `ring-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const slider = { kind: "control", ref: "s1" } as const;
const withSlider = (): Song => apply(t, { op: "add", coll: "surface/controls", item: { id: "s1", type: "slider", name: "Sweep", x: 0, y: 0, w: 1, h: 2, value: 0, latch: false } }).song;
const cable = (s: Song, target: ConnectionTarget, param: Parameters<typeof addCable>[2]["param"], draft: Parameters<typeof addCable>[3] = {}, source: Parameters<typeof addCable>[1] = slider): Song => {
  const r = addCable(s, source, { target, param }, draft);
  if (r.commands === undefined) throw new Error(r.problem);
  return apply(s, ...r.commands).song;
};
const highGain = eq.parameters.find((p) => p.name === "high_gain")!;

describe("the ring of a target", () => {
  it("has none while nothing reaches the target, and none for an empty table", () => {
    expect(ringOf(t, { kind: "strip", owner: "bass", param: "volDb" }, 1, 0)).toBeUndefined();
    expect(ringOf(withSlider(), { kind: "strip", owner: "bass", param: "volDb" }, 1, 0)).toBeUndefined();
    expect(ringOf(t, undefined, 1, 0)).toBeUndefined();
  });
  it("reads an insert's parameter: the reach of the cable in the parameter's own units", () => {
    const target = { kind: "insert", owner: "bass", node: "eq", param: "high_gain" } as const;
    const s = cable(withSlider(), target, highGain, { min: -6, max: 6, mode: "set" });
    const ring = ringOf(s, target, 1, 0)!;
    expect(ring.min).toBeCloseTo(-6, 4);
    expect(ring.max).toBeCloseTo(6, 4);
    expect(ring.engine).toBe(false);
    expect(ringOf(s, { ...target, param: "low_gain" }, 1, 0)).toBeUndefined();
  });
  it("reads a strip's volume, its pan (scaled to percent) and a send's level", () => {
    let s = withSlider();
    const vol = { kind: "strip", owner: "bass", param: "volDb" } as const;
    const pan = { kind: "strip", owner: "bass", param: "pan" } as const;
    const send = { kind: "strip", owner: "bass", param: "sendLevel", bus: "verb" } as const;
    s = cable(s, vol, STRIP_FACTS.volDb, { min: -24, max: 0, mode: "set" });
    s = cable(s, pan, STRIP_FACTS.pan, { min: -1, max: 1, mode: "set" });
    s = cable(s, send, STRIP_FACTS.sendLevel, { min: -36, max: -6, mode: "set" });
    expect(ringOf(s, vol, 1, 0)).toMatchObject({ min: expect.closeTo(-24, 3), max: expect.closeTo(0, 3) });
    const p = ringOf(s, pan, 100, 0)!;
    expect(p.min).toBeCloseTo(-100, 3);
    expect(p.max).toBeCloseTo(100, 3);
    expect(ringOf(s, send, 1, -12)).toMatchObject({ min: expect.closeTo(-36, 3), max: expect.closeTo(-6, 3), live: -12 });
  });
  it("reads a bus's level and the master's, with the cap the cable has there", () => {
    let s = withSlider();
    const master = { kind: "strip", owner: "master", param: "volDb" } as const;
    s = cable(s, master, STRIP_FACTS.volDb);
    const ring = ringOf(s, master, 1, 0)!;
    expect(ring.max - ring.min).toBeLessThanOrEqual(6.001);
    const bus = { kind: "strip", owner: "verb", param: "volDb" } as const;
    s = cable(s, bus, STRIP_FACTS.volDb);
    expect(ringOf(s, bus, 1, 0)).toBeDefined();
  });
  it("a cable from a source the engine owns is in the ring, and the ring says every cable on it is the engine's", () => {
    const target = { kind: "strip", owner: "bass", param: "volDb" } as const;
    let s = apply(t, { op: "add", coll: "connections", item: { id: "m1", source: { kind: "meter", channel: "kick", ref: "level" }, target, min: -12, max: 0, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 0, on: true } }).song;
    expect(ringOf(s, target, 1, 0)!.engine).toBe(true);
    // With a cable of the page's own beside it, the ring is no longer all the engine's.
    s = apply(s, { op: "add", coll: "surface/controls", item: { id: "s1", type: "slider", name: "Sweep", x: 0, y: 0, w: 1, h: 2, value: 0, latch: false } }).song;
    s = cable(s, target, STRIP_FACTS.volDb, { min: -6, max: 0 });
    expect(ringOf(s, target, 1, 0)!.engine).toBe(false);
  });
});

describe("the menus of every kind of target", () => {
  it("a knob on an insert offers Connect from… (the controls and the track's macros) and, once cabled, What moves this? with the reach in its own units", () => {
    const target = { kind: "insert", owner: "bass", node: "eq", param: "high_gain" } as const;
    const model = controlFor(highGain, { param: "high_gain", label: "High" });
    let song = withSlider();
    const store = createSynthStore(song);
    const items = knobMenu({ target, home: "bass", model, shown: 0, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store });
    expect(items.map((i) => i.id)).toEqual(["reset", "fine", "type", "macro", "automation"]);
    const kids = items.find((i) => i.id === "macro")!.children!;
    expect(kids.map((c) => c.label)).toEqual(["Sweep", "Bass Macro 1", "Bass Macro 2", "Bass Macro 3", "Bass Macro 4"]);
    kids[0]!.onSelect!();
    song = store.getState().song;
    expect(song.connections).toMatchObject([{ source: { kind: "control", ref: "s1" }, target }]);
    expect(store.getState().undoStack).toHaveLength(1);
    const after = knobMenu({ target, home: "bass", model, shown: 0, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store });
    const moves = after.find((i) => i.id === "moves")!;
    expect(moves.hint).toBe("1 cable");
    expect(moves.children![0]!.label).toBe("Sweep");
    expect(moves.children![0]!.hint).toMatch(/^adds, depth 100 % · .*dB to .*dB$/);
    expect(after.find((i) => i.id === "macro")!.children![0]).toMatchObject({ disabled: true, reason: "Already driven by Sweep" });
  });
  it("a pan knob and a send knob get the same two items; a bus or the master (no track) offers the controls only", () => {
    const store = createSynthStore(withSlider());
    const pan = knobMenu({ target: { kind: "strip", owner: "bass", param: "pan" }, home: "bass", model: controlFor(STRIP_FACTS.pan, { param: "pan", label: "Pan", percent: true }), shown: 0, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store });
    expect(pan.find((i) => i.id === "macro")!.children!.map((c) => c.label)).toContain("Bass Macro 2");
    const bus = faderMenu({ spec: { default: 0 }, shown: 0, format: (v) => `${v} dB`, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, bay: { target: { kind: "strip", owner: "verb", param: "volDb" }, param: STRIP_FACTS.volDb, label: "Reverb level", store } });
    expect(bus.map((i) => i.id)).toEqual(["reset", "fine", "type", "macro", "automation"]);
    expect(bus.find((i) => i.id === "macro")!.children!.map((c) => c.label)).toEqual(["Sweep"]);
  });
  it("a fader gets Connect from… and What moves this? with the reach in dB; without a target it is the old menu", () => {
    const vol = { kind: "strip", owner: "bass", param: "volDb" } as const;
    const store = createSynthStore(cable(withSlider(), vol, STRIP_FACTS.volDb, { min: -24, max: 0, mode: "set" }));
    const items = faderMenu({ spec: { default: 0 }, shown: -3, format: (v) => `${v.toFixed(1)} dB`, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, bay: { target: vol, param: STRIP_FACTS.volDb, label: "Bass volume", home: "bass", store } });
    expect(items.map((i) => i.id)).toEqual(["reset", "fine", "type", "macro", "moves", "automation"]);
    expect(items.find((i) => i.id === "moves")!.children![0]!.hint).toContain("sets · -24.0 dB to 0.0 dB");
    expect(faderMenu({ spec: { default: 0 }, shown: -3, format: (v) => `${v} dB`, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined }).map((i) => i.id)).toEqual(["reset", "fine", "type", "automation"]);
  });
  it("a macro of the track can drive its own insert: Connect from a macro adds the cable with the macros written first, in one envelope", () => {
    const store = createSynthStore(t);
    const target = { kind: "insert", owner: "bass", node: "eq", param: "high_gain" } as const;
    const items = knobMenu({ target, home: "bass", model: controlFor(highGain, { param: "high_gain", label: "High" }), shown: 0, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store });
    items.find((i) => i.id === "macro")!.children![0]!.onSelect!();
    expect(store.getState().song.connections).toMatchObject([{ source: macroSource("bass", "m1"), target }]);
    expect(store.getState().undoStack).toHaveLength(1);
  });
});
