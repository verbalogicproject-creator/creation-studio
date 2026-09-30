// The connection converter, per kind of unit: Hz on a log track, dB straight, time on a log track, percent,
// a switch (threshold), a stepped parameter (snaps), pan (centre-based). Then modes, depth, invert, summing,
// reach, chaining and cycles, and the tempo presets.
import { describe, expect, it } from "vitest";
import { ALL_CURVES, CURVES, STRIP_SPECS, DEFAULT_CONNECTION, MACRO_SPEC, cycleMessage, fromUnit, reach, resolve, shapeCurve, sortConnections, specOf, tempoPresets, toUnit, wouldCycle, type Converter } from "../src/engine/convert.ts";

const conn = (over: Partial<Converter> = {}): Converter => ({ min: 0, max: 1, curve: "linear", ...DEFAULT_CONNECTION, ...over });
const HZ = specOf({ min: 40, max: 8000, unit: "Hz", curve: "log", step: 1 });
const DB = specOf({ min: -40, max: 6, unit: "dB", step: 0.1 });
const SECONDS = specOf({ min: 0.005, max: 2, unit: "s", step: 0.001 });
const PERCENT = specOf({ min: 0, max: 1, step: 0.01 });
const SWITCH = specOf({ min: 0, max: 1, step: 1 });
const STEPPED = specOf({ min: 0, max: 10, step: 1 });
const PAN = specOf({ min: -1, max: 1, step: 0.01 });

describe("specs from a descriptor", () => {
  it("reads the track, the step and the kind", () => {
    expect(HZ.track.toPos(40)).toBeCloseTo(0, 9);
    expect(HZ.track.toPos(8000)).toBeCloseTo(1, 9);
    expect(HZ.track.fromPos(0.5)).toBeCloseTo(Math.sqrt(40 * 8000), 6); // the geometric middle
    expect(SECONDS.track.fromPos(0.5)).toBeCloseTo(Math.sqrt(0.005 * 2), 9);
    expect(DB.track.fromPos(0.5)).toBeCloseTo(-17, 9); // straight
    expect(SWITCH.kind).toBe("switch");
    expect(STEPPED.kind).toBe("continuous");
    expect(STEPPED.step).toBe(1);
    expect(PAN.bipolar).toBe(true);
    expect(PERCENT.bipolar).toBeUndefined();
    expect(specOf({ min: 0, max: 8000, unit: "Hz", step: 1 }).track.fromPos(0.5)).toBe(4000); // a zero minimum cannot be log
  });
  it("unit space is the track: to and from are inverses and clamp to the range", () => {
    for (const spec of [HZ, DB, SECONDS, PERCENT]) for (const u of [0, 0.25, 0.5, 1]) expect(toUnit(spec, spec.track.fromPos(u))).toBeCloseTo(u, 9);
    expect(toUnit(HZ, 10)).toBe(0);
    expect(toUnit(HZ, 99999)).toBe(1);
    expect(fromUnit(HZ, 2)).toBe(8000);
    expect(fromUnit(HZ, -1)).toBe(40);
  });
});

describe("the converter, per unit", () => {
  it("Hz: a macro sweeps along the log taper, so an even sweep is even by ear", () => {
    const c = conn({ min: 200, max: 3200, mode: "set" });
    expect(resolve(HZ, 300, [{ c, source: 0 }])).toBe(200);
    expect(resolve(HZ, 300, [{ c, source: 0.5 }])).toBe(800); // the geometric middle of 200 and 3200
    expect(resolve(HZ, 300, [{ c, source: 1 }])).toBe(3200);
  });
  it("Hz, add: the macro adds in unit space to the knob, not in Hz", () => {
    const c = conn({ min: 40, max: 8000 }); // the whole track
    const at = (s: number) => resolve(HZ, 300, [{ c, source: s }]);
    expect(at(0)).toBe(300);
    expect(at(1)).toBe(8000);
    expect(toUnit(HZ, at(0.5))).toBeCloseTo(toUnit(HZ, 300) + 0.5, 2);
  });
  it("dB: straight in dB", () => {
    const c = conn({ min: -20, max: 0, mode: "set" });
    expect(resolve(DB, -6, [{ c, source: 0.5 }])).toBe(-10);
    expect(resolve(DB, -6, [{ c, source: 0 }])).toBe(-20);
    expect(resolve(DB, -6, [{ c: conn({ min: -40, max: 6 }), source: 1 }])).toBe(6);
  });
  it("time: log, in seconds, snapped to its step", () => {
    const c = conn({ min: 0.01, max: 1, mode: "set" });
    expect(resolve(SECONDS, 0.12, [{ c, source: 0.5 }])).toBeCloseTo(0.1, 3);
    expect(resolve(SECONDS, 0.12, [{ c, source: 0.3 }])).toBeCloseTo(0.0398, 3);
  });
  it("percent: straight", () => {
    expect(resolve(PERCENT, 0.2, [{ c: conn({ min: 0, max: 1 }), source: 0.5 }])).toBeCloseTo(0.7, 9);
    expect(resolve(PERCENT, 0.9, [{ c: conn({ min: 0, max: 1 }), source: 1 }])).toBe(1); // clamped
  });
  it("a switch is a threshold at 0.5 of unit space: off below, on above", () => {
    const c = conn({ min: 0, max: 1, mode: "set" });
    expect(resolve(SWITCH, 0, [{ c, source: 0.49 }])).toBe(0);
    expect(resolve(SWITCH, 0, [{ c, source: 0.5 }])).toBe(1);
    expect(resolve(SWITCH, 1, [{ c, source: 0.1 }])).toBe(0);
    // In add mode the knob's own state counts: an "on" knob stays on until the sum drops it below the threshold.
    expect(resolve(SWITCH, 1, [{ c: conn({ min: 0, max: 1, invert: true }), source: 0 }])).toBe(1);
  });
  it("a stepped parameter snaps to its step", () => {
    const c = conn({ min: 0, max: 10, mode: "set" });
    expect(resolve(STEPPED, 0, [{ c, source: 0.34 }])).toBe(3);
    expect(resolve(STEPPED, 0, [{ c, source: 0.36 }])).toBe(4);
    expect(resolve(specOf({ min: 0, max: 1, step: 0.25 }), 0, [{ c: conn({ mode: "set" }), source: 0.4 }])).toBe(0.5);
    expect(resolve(DB, 0, [{ c: conn({ min: -40, max: 6, mode: "set" }), source: 0.123456 }])).toBe(-34.3); // a 0.1 dB grid, no float dust
  });
  it("pan is centre-based: add swings both ways around the knob, and the middle of the macro leaves it alone", () => {
    const c = conn({ min: -1, max: 1, depth: 0.5 });
    expect(resolve(PAN, 0, [{ c, source: 0.5 }])).toBe(0);
    expect(resolve(PAN, 0, [{ c, source: 1 }])).toBe(0.5);
    expect(resolve(PAN, 0, [{ c, source: 0 }])).toBe(-0.5);
    expect(resolve(PAN, 0.6, [{ c: conn({ min: -1, max: 1 }), source: 1 }])).toBe(1); // clamped at the edge
    expect(resolve(PAN, 0.6, [{ c: conn({ min: -1, max: 1, mode: "set" }), source: 0 }])).toBe(-1);
  });
});

describe("modes, depth, invert, curves", () => {
  it("add keeps the knob at source 0 and moves up by depth times the reach; set replaces the knob", () => {
    const c = conn({ min: 0, max: 1, depth: 0.5 });
    expect(resolve(PERCENT, 0.2, [{ c, source: 0 }])).toBeCloseTo(0.2, 9);
    expect(resolve(PERCENT, 0.2, [{ c, source: 1 }])).toBeCloseTo(0.7, 9);
    expect(resolve(PERCENT, 0.2, [{ c: conn({ mode: "set", min: 0.4, max: 0.6 }), source: 0 }])).toBeCloseTo(0.4, 9);
  });
  it("invert runs the source backwards", () => {
    const c = conn({ mode: "set", invert: true });
    expect(resolve(PERCENT, 0, [{ c, source: 0 }])).toBe(1);
    expect(resolve(PERCENT, 0, [{ c, source: 1 }])).toBe(0);
    expect(resolve(PERCENT, 0, [{ c: conn({ mode: "set", invert: true, curve: "exponential" }), source: 0.5 }])).toBeCloseTo(0.25, 9); // the curve applies to the inverted source
  });
  it("shapes the source: linear, exponential (slow start), logarithmic (fast start)", () => {
    expect(CURVES).toEqual(["linear", "exponential", "logarithmic"]);
    expect(shapeCurve("linear", 0.25)).toBe(0.25);
    expect(shapeCurve("exponential", 0.5)).toBe(0.25);
    expect(shapeCurve("logarithmic", 0.25)).toBe(0.5);
    expect(shapeCurve("linear", 5)).toBe(1);
  });
  it("gain and equal-power curves (A8-gain): silence is reachable on a dB target", () => {
    expect(ALL_CURVES).toEqual(["linear", "exponential", "logarithmic", "gain", "equal-power"]);
    const vol = STRIP_SPECS.volDb, cab = (over: Partial<Converter>) => conn({ mode: "set", min: -96, max: 0, ...over });
    expect(resolve(vol, 0, [{ c: cab({ curve: "gain" }), source: 0 }])).toBe(-96); // the floor: true silence
    expect(resolve(vol, -20, [{ c: cab({ curve: "gain" }), source: 1 }])).toBeCloseTo(0, 6);
    expect(resolve(vol, 0, [{ c: cab({ curve: "gain" }), source: 0.5 }])).toBeCloseTo(-6.02, 2); // half the amplitude
    // a finite minimum: amplitude between the two gains
    expect(resolve(vol, 0, [{ c: conn({ mode: "set", min: -12, max: 0, curve: "gain" }), source: 0 }])).toBeCloseTo(-12, 6);
    // not in dB: gain is linear, equal-power is sin
    expect(resolve(PERCENT, 0, [{ c: conn({ mode: "set", curve: "gain" }), source: 0.3 }])).toBeCloseTo(0.3, 9);
    expect(shapeCurve("gain", 0.25)).toBe(0.25);
    expect(shapeCurve("equal-power", 0.5)).toBeCloseTo(Math.SQRT1_2, 9);
  });
  it("equal-power: two cables, one inverted, the powers sum to 1 (within 0.1 dB) at every point", () => {
    const vol = STRIP_SPECS.volDb, a = conn({ mode: "set", min: -96, max: 0, curve: "equal-power" }), b = { ...a, invert: true };
    for (let i = 0; i <= 100; i++) {
      const u = i / 100, da = resolve(vol, 0, [{ c: a, source: u }]), db = resolve(vol, 0, [{ c: b, source: u }]);
      const power = 10 ** (da / 10) + 10 ** (db / 10);
      expect(Math.abs(10 * Math.log10(power))).toBeLessThan(0.1);
    }
    expect(resolve(vol, 0, [{ c: a, source: 0 }])).toBe(-96);
    expect(resolve(vol, 0, [{ c: b, source: 1 }])).toBe(-96);
    expect(resolve(vol, 0, [{ c: a, source: 0.5 }])).toBeCloseTo(-3.01, 2);
  });
  it("no connections: the knob, untouched (even off its grid)", () => {
    expect(resolve(HZ, 301.7, [])).toBe(301.7);
  });
});

describe("several connections on one target", () => {
  it("add connections sum in unit space and the total is clamped to 0..1", () => {
    const a = conn({ depth: 0.3 }), b = conn({ depth: 0.4 });
    expect(resolve(PERCENT, 0.1, [{ c: a, source: 1 }, { c: b, source: 1 }])).toBeCloseTo(0.8, 9);
    expect(resolve(PERCENT, 0.5, [{ c: a, source: 1 }, { c: b, source: 1 }])).toBe(1);
    expect(resolve(PERCENT, 0.5, [{ c: conn({ invert: true, depth: 1 }), source: 1 }, { c: conn({ depth: 0.2 }), source: 1 }])).toBeCloseTo(0.7, 9);
  });
  it("a set replaces the base (the last set wins), then the adds are summed on top", () => {
    const set = conn({ mode: "set", min: 0.2, max: 0.2 });
    expect(resolve(PERCENT, 0.9, [{ c: set, source: 0 }, { c: conn({ depth: 0.25 }), source: 1 }])).toBeCloseTo(0.45, 9);
    expect(resolve(PERCENT, 0.9, [{ c: conn({ mode: "set", min: 0.1, max: 0.1 }), source: 0 }, { c: set, source: 0 }])).toBeCloseTo(0.2, 9);
  });
});

describe("the reach (for the ring on a knob)", () => {
  it("is where the value goes as the source runs from 0 to 1, in the target's units, low to high", () => {
    expect(reach(HZ, 300, conn({ min: 200, max: 3200, mode: "set" }))).toEqual([200, 3200]);
    expect(reach(PERCENT, 0.2, conn({ depth: 0.5 }))[0]).toBeCloseTo(0.2, 9);
    expect(reach(PERCENT, 0.2, conn({ depth: 0.5 }))[1]).toBeCloseTo(0.7, 9);
    const inverted = reach(PERCENT, 0.2, conn({ mode: "set", invert: true }));
    expect(inverted).toEqual([0, 1]);
    expect(reach(PAN, 0, conn({ min: -1, max: 1, depth: 0.5 }))).toEqual([-0.5, 0.5]);
  });
});

describe("chaining and cycles", () => {
  const ids = ["m1", "m2", "m3", "m4"];
  it("orders sources before what they drive, stable for unrelated macros", () => {
    expect(sortConnections(ids, [])).toEqual({ order: ids });
    const r = sortConnections(ids, [{ from: "m1", to: "m2" }, { from: "m2", to: "m3" }]);
    expect("order" in r && r.order.indexOf("m1") < r.order.indexOf("m2") && r.order.indexOf("m2") < r.order.indexOf("m3")).toBe(true);
    const back = sortConnections(ids, [{ from: "m4", to: "m1" }]);
    expect("order" in back && back.order.indexOf("m4") < back.order.indexOf("m1")).toBe(true);
  });
  it("refuses a cycle and names it", () => {
    const r = sortConnections(ids, [{ from: "m1", to: "m2" }, { from: "m2", to: "m1" }]);
    expect("cycle" in r && r.cycle).toBeTruthy();
    expect(wouldCycle(ids, [{ from: "m1", to: "m2" }], { from: "m2", to: "m1" })).toBeDefined();
    expect(wouldCycle(ids, [{ from: "m1", to: "m2" }], { from: "m2", to: "m3" })).toBeUndefined();
    expect(wouldCycle(ids, [], { from: "m1", to: "m1" })).toBeDefined();
    expect(cycleMessage(["Macro 1", "Macro 2", "Macro 1"])).toBe("Macro 1 would end up driving itself through Macro 2. Connections cannot go round in a circle.");
    expect(cycleMessage(["Macro 1", "Macro 1"])).toBe("Macro 1 cannot drive itself.");
  });
  it("a macro is a 0..1 target: add modulates it, chained values compose", () => {
    const modulate = conn({ depth: 0.5 });
    expect(resolve(MACRO_SPEC, 0.25, [{ c: modulate, source: 1 }])).toBeCloseTo(0.75, 9);
    expect(resolve(MACRO_SPEC, 0.25, [{ c: modulate, source: 0 }])).toBe(0.25);
  });
});

describe("sync to tempo", () => {
  it("gives note values as seconds at the tempo", () => {
    const p = tempoPresets(120);
    expect(p.find((x) => x.label === "1/16")!.seconds).toBe(0.125);
    expect(p.find((x) => x.label === "1/8 dotted")!.seconds).toBe(0.375);
    expect(p.find((x) => x.label === "1/4")!.seconds).toBe(0.5);
    expect(tempoPresets(145).find((x) => x.label === "1/16")!.seconds).toBeCloseTo(0.103448, 6);
  });
});
