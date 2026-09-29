import { describe, expect, it } from "vitest";
import {
  DRAG_TRAVEL,
  clampValue,
  dbTaper,
  dragEnd,
  dragMove,
  dragPosition,
  dragStart,
  dragValue,
  entryText,
  formatDb,
  formatParam,
  holdPeak,
  isClipLevel,
  isDoubleTap,
  isTap,
  keyToNudge,
  linearTaper,
  meterFraction,
  nudge,
  parseEntry,
  positionOf,
  smoothFill,
  snapValue,
  valueAt,
  type ParamSpec,
  type Tap,
} from "./logic.ts";

const CUTOFF: ParamSpec = { min: 40, max: 8000, unit: "Hz", default: 300 };
const RESO: ParamSpec = { min: 0, max: 1, default: 0.35 };
const DB: ParamSpec = { min: -96, max: 6, unit: "dB", default: 0, step: 0.5, fineStep: 0.1, pageStep: 3 };
const VOICES: ParamSpec = { min: 1, max: 16, integer: true, default: 8 };
const WAVES: ParamSpec = { min: 0, max: 3, choices: [0, 1, 2, 3], default: 0 };
const PERCENT: ParamSpec = { min: 0, max: 100, unit: "%", default: 35 };
const MS: ParamSpec = { min: 1, max: 500, unit: "ms", default: 120 };

const tap = (t: number, x = 10, y = 10): Tap => ({ t, x, y });

describe("value to position and back", () => {
  it("linear: the ends and the middle", () => {
    expect(positionOf(0, RESO)).toBe(0);
    expect(positionOf(1, RESO)).toBe(1);
    expect(positionOf(0.5, RESO)).toBeCloseTo(0.5, 10);
    expect(valueAt(0.25, RESO)).toBe(0.25);
  });

  it("logarithmic: a frequency knob puts the geometric middle at half travel", () => {
    expect(positionOf(40, CUTOFF)).toBe(0);
    expect(positionOf(8000, CUTOFF)).toBe(1);
    const mid = Math.sqrt(40 * 8000);
    expect(positionOf(mid, CUTOFF)).toBeCloseTo(0.5, 10);
    expect(valueAt(0.5, CUTOFF)).toBeCloseTo(Number(mid.toFixed(1)), 1);
  });

  it("round-trips within the parameter's decimals", () => {
    for (const v of [40, 55.5, 300, 1234.5, 8000]) {
      const back = valueAt(positionOf(v, CUTOFF), CUTOFF);
      expect(Math.abs(back - v)).toBeLessThan(0.11);
    }
  });

  it("clamps positions outside 0..1 and values outside the range", () => {
    expect(positionOf(-5, RESO)).toBe(0);
    expect(positionOf(9, RESO)).toBe(1);
    expect(valueAt(2, CUTOFF)).toBe(8000);
    expect(valueAt(-1, CUTOFF)).toBe(40);
    expect(clampValue(99999, CUTOFF)).toBe(8000);
    expect(clampValue(1, CUTOFF)).toBe(40);
  });

  it("the fader taper is piecewise: 0 is minus infinity, 0.8 is unity, 1 is +6", () => {
    const t = dbTaper();
    expect(t.toPos(-96)).toBe(0);
    expect(t.toPos(-24)).toBeCloseTo(0.2, 10);
    expect(t.toPos(-12)).toBeCloseTo(0.4, 10);
    expect(t.toPos(-6)).toBeCloseTo(0.6, 10);
    expect(t.toPos(0)).toBeCloseTo(0.8, 10);
    expect(t.toPos(6)).toBe(1);
    expect(t.toPos(-3)).toBeCloseTo(0.7, 10);
    expect(t.fromPos(0.8)).toBeCloseTo(0, 10);
    expect(t.fromPos(0.7)).toBeCloseTo(-3, 10);
    expect(t.fromPos(1)).toBe(6);
    expect(t.fromPos(0)).toBe(-96);
    expect(t.toPos(-200)).toBe(0);
    expect(t.toPos(30)).toBe(1);
    for (const db of [-60, -18, -9, -1.5, 2.5]) expect(t.fromPos(t.toPos(db))).toBeCloseTo(db, 8);
  });
});

describe("drag", () => {
  it("full range takes 200 px, up is more", () => {
    expect(DRAG_TRAVEL).toBe(200);
    expect(dragPosition(0, 200)).toBe(1);
    expect(dragPosition(0.5, 100)).toBe(1);
    expect(dragPosition(0.5, -100)).toBe(0);
    expect(dragPosition(0.5, 50)).toBeCloseTo(0.75, 10);
    expect(dragValue(0, 100, RESO)).toBe(0.5);
  });

  it("fine mode is one tenth of the speed", () => {
    expect(dragPosition(0.5, 100, { fine: true })).toBeCloseTo(0.55, 10);
    expect(dragPosition(0.5, 100, { fine: false })).toBe(1);
    expect(dragValue(0.5, 100, RESO, { fine: true })).toBeCloseTo(0.55, 3);
  });

  it("a shorter track (a fader) needs less pixel travel", () => {
    expect(dragPosition(0, 97, { travel: 194 })).toBeCloseTo(0.5, 10);
  });

  it("never leaves 0..1", () => {
    expect(dragPosition(0.9, 500)).toBe(1);
    expect(dragPosition(0.1, -500)).toBe(0);
  });

  it("integers and choices snap on the way", () => {
    expect(dragValue(8, 40, VOICES)).toBe(Math.round(1 + (positionOf(8, VOICES) + 0.2) * 15));
    expect(Number.isInteger(dragValue(3, 13, VOICES))).toBe(true);
    for (const amount of [-90, -30, 0, 17, 60, 140]) expect(WAVES.choices).toContain(dragValue(1, amount, WAVES));
  });

  it("a gesture: many moves, one commit at the end, fine mode can switch on mid-drag", () => {
    const taper = linearTaper(RESO);
    let d = dragStart(0, RESO, taper, tap(0, 50, 300));
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      d = dragMove(d, 2, RESO, taper); // 2 px up, 40 times
      seen.push(d.value);
    }
    expect(seen.length).toBe(40);
    expect(seen.at(-1)).toBeGreaterThan(0.3);
    // the first 4 px are the tap slop: no value change
    expect(seen[0]).toBe(0);
    expect(seen[1]).toBe(0);
    const before = d.value;
    for (let i = 0; i < 20; i++) d = dragMove(d, 2, RESO, taper, { fine: true });
    expect(d.value - before).toBeLessThan(0.05);
    expect(d.value).toBeGreaterThan(before);
    const end = dragEnd(d, tap(900, 50, 200), undefined, RESO);
    expect(end).toEqual({ kind: "commit", value: d.value });
  });

  it("dragging back to where it started commits nothing (the 4 px slop is not counted, on the way out or back)", () => {
    const taper = linearTaper(RESO);
    let d = dragStart(0.5, RESO, taper, tap(0));
    d = dragMove(d, 40, RESO, taper);
    d = dragMove(d, -36, RESO, taper);
    expect(dragEnd(d, tap(500), undefined, RESO).kind).toBe("none");
  });

  it("a wobble inside the slop is a tap and doesn't change the value", () => {
    const taper = linearTaper(CUTOFF);
    let d = dragStart(300, CUTOFF, taper, tap(0));
    d = dragMove(d, 1, CUTOFF, taper);
    d = dragMove(d, -2, CUTOFF, taper);
    expect(d.value).toBe(300);
    expect(dragEnd(d, tap(120, 11, 11), undefined, CUTOFF)).toEqual({ kind: "tap", tap: tap(120, 11, 11) });
  });

  it("two taps in a row reset to the default", () => {
    const taper = linearTaper(CUTOFF);
    const first = dragEnd(dragStart(1200, CUTOFF, taper, tap(0)), tap(80), undefined, CUTOFF);
    expect(first.kind).toBe("tap");
    const second = dragEnd(dragStart(1200, CUTOFF, taper, tap(200)), tap(260), first.kind === "tap" ? first.tap : undefined, CUTOFF);
    expect(second).toEqual({ kind: "reset", value: 300 });
  });

  it("a long press without moving does nothing", () => {
    const taper = linearTaper(RESO);
    expect(dragEnd(dragStart(0.5, RESO, taper, tap(0)), tap(900), undefined, RESO).kind).toBe("none");
  });
});

describe("double tap", () => {
  it("needs two taps close in time and place", () => {
    expect(isDoubleTap(undefined, tap(100))).toBe(false);
    expect(isDoubleTap(tap(0), tap(200))).toBe(true);
    expect(isDoubleTap(tap(0), tap(350))).toBe(true);
    expect(isDoubleTap(tap(0), tap(351))).toBe(false);
    expect(isDoubleTap(tap(0, 10, 10), tap(200, 10 + 24, 10))).toBe(true);
    expect(isDoubleTap(tap(0, 10, 10), tap(200, 10 + 25, 10))).toBe(false);
    expect(isDoubleTap(tap(500), tap(100))).toBe(false); // time went backwards
    expect(isDoubleTap(tap(0), tap(500), { ms: 600 })).toBe(true);
  });

  it("a press is a tap when short and still", () => {
    expect(isTap(tap(0, 5, 5), tap(120, 7, 6))).toBe(true);
    expect(isTap(tap(0), tap(400))).toBe(false);
    expect(isTap(tap(0, 0, 0), tap(100, 0, 30))).toBe(false);
  });
});

describe("keyboard", () => {
  it("maps keys to nudges", () => {
    expect(keyToNudge("ArrowUp")).toBe("up");
    expect(keyToNudge("ArrowRight")).toBe("up");
    expect(keyToNudge("ArrowDown")).toBe("down");
    expect(keyToNudge("ArrowLeft")).toBe("down");
    expect(keyToNudge("PageUp")).toBe("pageUp");
    expect(keyToNudge("PageDown")).toBe("pageDown");
    expect(keyToNudge("Home")).toBe("home");
    expect(keyToNudge("End")).toBe("end");
    expect(keyToNudge("a")).toBeUndefined();
  });

  it("a knob step is a hundredth of the travel; page keys are ten of them", () => {
    expect(nudge(0.5, "up", RESO)).toBeCloseTo(0.51, 10);
    expect(nudge(0.5, "down", RESO)).toBeCloseTo(0.49, 10);
    expect(nudge(0.5, "pageUp", RESO)).toBeCloseTo(0.6, 10);
    expect(nudge(0.5, "pageDown", RESO)).toBeCloseTo(0.4, 10);
    const up = nudge(300, "up", CUTOFF);
    expect(up).toBeGreaterThan(300);
    expect(positionOf(up, CUTOFF) - positionOf(300, CUTOFF)).toBeCloseTo(0.01, 3);
    expect(positionOf(nudge(300, "pageUp", CUTOFF), CUTOFF) - positionOf(300, CUTOFF)).toBeCloseTo(0.1, 2);
  });

  it("shift makes a step ten times smaller (and keeps one more decimal)", () => {
    expect(nudge(0.5, "up", RESO, { fine: true })).toBeCloseTo(0.501, 10);
    expect(nudge(0.5, "down", RESO, { fine: true })).toBeCloseTo(0.499, 10);
  });

  it("Home and End go to the ends", () => {
    expect(nudge(300, "home", CUTOFF)).toBe(40);
    expect(nudge(300, "end", CUTOFF)).toBe(8000);
    expect(nudge(-3, "home", DB)).toBe(-96);
    expect(nudge(-3, "end", DB)).toBe(6);
  });

  it("stops at the ends", () => {
    expect(nudge(1, "up", RESO)).toBe(1);
    expect(nudge(0, "down", RESO)).toBe(0);
    expect(nudge(8000, "pageUp", CUTOFF)).toBe(8000);
  });

  it("a fader moves 0.5 dB, shift 0.1 dB, page 3 dB", () => {
    expect(nudge(-3, "up", DB)).toBe(-2.5);
    expect(nudge(-3, "down", DB)).toBe(-3.5);
    expect(nudge(-3, "up", DB, { fine: true })).toBe(-2.9);
    expect(nudge(-0.3, "down", DB, { fine: true })).toBe(-0.4);
    expect(nudge(0, "pageUp", DB)).toBe(3);
    expect(nudge(0, "pageDown", DB)).toBe(-3);
    expect(nudge(5.9, "up", DB)).toBe(6);
  });

  it("whole numbers step by one, page by ten", () => {
    expect(nudge(8, "up", VOICES)).toBe(9);
    expect(nudge(8, "down", VOICES)).toBe(7);
    expect(nudge(2, "pageUp", VOICES)).toBe(12);
    expect(nudge(12, "pageUp", VOICES)).toBe(16);
    expect(nudge(1, "down", VOICES)).toBe(1);
  });

  it("choices move to the next choice", () => {
    expect(nudge(0, "up", WAVES)).toBe(1);
    expect(nudge(3, "up", WAVES)).toBe(3);
    expect(nudge(2, "down", WAVES)).toBe(1);
    expect(nudge(1.4, "up", WAVES)).toBe(2);
    expect(nudge(1, "pageUp", WAVES)).toBe(3);
  });
});

describe("clamping and snapping", () => {
  it("snaps to choices, whole numbers and decimals", () => {
    expect(snapValue(1.6, WAVES)).toBe(2);
    expect(snapValue(-4, WAVES)).toBe(0);
    expect(snapValue(7.6, VOICES)).toBe(8);
    expect(snapValue(123.456, CUTOFF)).toBe(123.5);
    expect(snapValue(-0.30000000000000004, DB)).toBe(-0.3);
    expect(snapValue(0.123456, RESO)).toBe(0.12);
    expect(snapValue(0.123456, RESO, 1)).toBe(0.123);
    expect(snapValue(Number.NaN, RESO)).toBe(0.35);
  });

  it("clamps then snaps", () => {
    expect(clampValue(17, VOICES)).toBe(16);
    expect(clampValue(0, VOICES)).toBe(1);
    expect(clampValue(5, WAVES)).toBe(3);
    expect(clampValue(-200, DB)).toBe(-96);
    expect(clampValue(40, DB)).toBe(6);
  });
});

describe("number entry", () => {
  const ok = (text: string, spec: ParamSpec) => {
    const r = parseEntry(text, spec);
    if (!r.ok) throw new Error(`"${text}" was rejected: ${r.reason}`);
    return r;
  };

  it("frequencies: 1200, 1.2k, 1.2 kHz, 1200 hz, 1,2k", () => {
    expect(ok("1200", CUTOFF).value).toBe(1200);
    expect(ok("1.2k", CUTOFF).value).toBe(1200);
    expect(ok("1.2 kHz", CUTOFF).value).toBe(1200);
    expect(ok("1.2 khz", CUTOFF).value).toBe(1200);
    expect(ok(" 1200 Hz ", CUTOFF).value).toBe(1200);
    expect(ok("1,2k", CUTOFF).value).toBe(1200);
    expect(ok("300", CUTOFF).clamped).toBe(false);
  });

  it("decibels: -3 dB, −3 (a typographic minus), +3, -inf", () => {
    expect(ok("-3 dB", DB).value).toBe(-3);
    expect(ok("-3db", DB).value).toBe(-3);
    expect(ok("−3", DB).value).toBe(-3);
    expect(ok("+3", DB).value).toBe(3);
    expect(ok("-1.25", DB).value).toBe(-1.25);
    expect(ok("-inf", DB).value).toBe(-96);
    expect(ok("−∞", DB).value).toBe(-96);
    expect(ok("-inf dB", DB).value).toBe(-96);
  });

  it("percent: 35% is a value for a percent parameter, and a share of the travel for any other", () => {
    expect(ok("35%", PERCENT).value).toBe(35);
    expect(ok("35 %", PERCENT).value).toBe(35);
    expect(ok("35", PERCENT).value).toBe(35);
    expect(ok("50%", RESO).value).toBe(0.5);
    expect(ok("50%", CUTOFF).value).toBeCloseTo(Number(Math.sqrt(40 * 8000).toFixed(1)), 1);
    const r = parseEntry("35%", DB, dbTaper());
    expect(r.ok && r.value).toBeCloseTo(dbTaper().fromPos(0.35), 1);
  });

  it("time: ms and s", () => {
    expect(ok("120", MS).value).toBe(120);
    expect(ok("120 ms", MS).value).toBe(120);
    expect(ok("0.12 s", MS).value).toBe(120);
  });

  it("out-of-range numbers are clamped and flagged, not rejected", () => {
    const high = ok("20000", CUTOFF);
    expect(high.value).toBe(8000);
    expect(high.clamped).toBe(true);
    const low = ok("-300", DB);
    expect(low.value).toBe(-96);
    expect(low.clamped).toBe(true);
    expect(ok("150%", RESO).clamped).toBe(true);
    expect(ok("150%", RESO).value).toBe(1);
  });

  it("whole-number and choice parameters snap what was typed", () => {
    expect(ok("7.6", VOICES).value).toBe(8);
    expect(ok("2.2", WAVES).value).toBe(2);
  });

  it("rejects empty text, words, the wrong unit and stray suffixes, with a reason", () => {
    for (const bad of ["", "   ", "abc", "1.2.3", "--3", "12 volts", "3 dB", "1.2k dB"]) {
      const r = parseEntry(bad, CUTOFF);
      expect(r.ok, `"${bad}" should be rejected for Hz`).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(3);
    }
    expect(parseEntry("1.2k", DB).ok).toBe(false);
    expect(parseEntry("3 Hz", DB).ok).toBe(false);
    expect(parseEntry("-inf", CUTOFF).ok).toBe(false);
    expect(parseEntry("inf", DB).ok).toBe(false);
    expect(parseEntry("k", CUTOFF).ok).toBe(false);
  });

  it("the entry field shows the number without its unit", () => {
    expect(entryText(1200, CUTOFF)).toBe("1200");
    expect(entryText(-3, DB)).toBe("-3");
    expect(entryText(-96, DB)).toBe("−∞");
    expect(entryText(0.35, RESO)).toBe("0.35");
    expect(parseEntry(entryText(-96, DB), DB)).toMatchObject({ ok: true, value: -96 });
  });
});

describe("text", () => {
  it("dB with a typographic minus, a plus for gain, minus infinity at the bottom", () => {
    expect(formatDb(-1.5)).toBe("−1.5 dB");
    expect(formatDb(0)).toBe("0.0 dB");
    expect(formatDb(1.2)).toBe("+1.2 dB");
    expect(formatDb(-96)).toBe("−∞ dB");
    expect(formatDb(-0.04)).toBe("0.0 dB");
    expect(formatDb(-3.25, 2)).toBe("−3.25 dB");
  });

  it("uses the synth package's text for frequencies, and adds a decimal in fine mode", () => {
    expect(formatParam(1200, CUTOFF)).toBe("1.20 kHz");
    expect(formatParam(300, CUTOFF)).toBe("300 Hz");
    expect(formatParam(1234.6, CUTOFF, { fine: true })).toBe("1.235 kHz");
    expect(formatParam(0.35, RESO)).toBe("0.35");
    expect(formatParam(0.355, RESO, { fine: true })).toBe("0.355");
    expect(formatParam(35, PERCENT)).toBe("35 %");
    expect(formatParam(undefined, CUTOFF)).toBe("—");
    expect(formatParam(8, VOICES, { fine: true })).toBe("8");
  });
});

describe("meters", () => {
  it("maps peak level to fill: -60 dBFS is empty, 0 dBFS is full", () => {
    expect(meterFraction(0)).toBe(0);
    expect(meterFraction(0.001)).toBe(0);
    expect(meterFraction(1)).toBe(1);
    expect(meterFraction(2)).toBe(1);
    expect(meterFraction(0.1)).toBeCloseTo(40 / 60, 6);
  });

  it("clip is at or above full scale", () => {
    expect(isClipLevel(0.999)).toBe(false);
    expect(isClipLevel(1)).toBe(true);
    expect(isClipLevel(1.3)).toBe(true);
  });

  it("peak hold stays two seconds, then falls", () => {
    let s = holdPeak(undefined, 0.8, 0);
    expect(s.peak).toBe(0.8);
    s = holdPeak(s, 0.3, 1000);
    expect(s.peak).toBe(0.8);
    s = holdPeak(s, 0.3, 2000);
    expect(s.peak).toBe(0.8);
    s = holdPeak(s, 0.3, 2500); // half a second past the hold, 0.6 per second
    expect(s.peak).toBeCloseTo(0.8 - 0.3, 6);
    s = holdPeak(s, 0.3, 5000);
    expect(s.peak).toBe(0.3);
    s = holdPeak(s, 0.9, 5100);
    expect(s.peak).toBe(0.9);
    expect(s.heldAt).toBe(5100);
  });

  it("the bar rises at once and falls slowly", () => {
    expect(smoothFill(0.2, 0.9)).toBe(0.9);
    expect(smoothFill(0.9, 0.1)).toBeCloseTo(0.9 * 0.85 + 0.1 * 0.15, 10);
  });
});
