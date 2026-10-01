/// <reference types="node" />
// The small ones of B10: the duck's depth reading, effect knob names that wrap at 360 px, and one command per finished edit of a shape's number field.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import delayRaw from "../../../public/wam/delay/descriptor.json?raw";
import { COMMIT_DELAY_MS, createCommitDelay, type CommitTimers } from "./commitdelay.ts";
import { formatParam, type ParamSpec } from "./controls/logic.ts";
import { DELAY_ITEMS } from "./fxlayouts.ts";
import { controlsFor } from "./fxlayouts.ts";
import { parseDescriptor } from "./modules.ts";

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "synth.css"), "utf8");
const flat = css.replace(/\/\*[^]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;,])\s*/g, "$1");

describe("the duck's amount reads as a depth", () => {
  const duck: ParamSpec = { min: 0, max: 24, unit: "dB", default: 3, depth: true };
  it("says '3.0 dB down', never '+3.0 dB'; zero is off; a level in dB still reads with its sign", () => {
    expect(formatParam(3, duck)).toBe("3.0 dB down");
    expect(formatParam(12.5, duck)).toBe("12.5 dB down");
    expect(formatParam(3, duck, { fine: true })).toBe("3.00 dB down");
    expect(formatParam(0, duck)).toBe("off");
    expect(formatParam(3, { min: -96, max: 6, unit: "dB", default: 0 })).toBe("+3.0 dB");
    expect(formatParam(-3, { min: -96, max: 6, unit: "dB", default: 0 })).toBe("−3.0 dB");
  });
  it("is what the duck knob in the Track FX sheet uses", () => {
    const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "parts/TrackFxSheet.tsx"), "utf8");
    expect(src).toMatch(/const DUCK_SPEC: ParamSpec = \{[^}]*depth: true/);
  });
});

describe("effect knob names at 360 px", () => {
  it("the delay's two feedback-filter labels wrap inside their knob (no running under the next one): the rule is there, and the longest word fits the knob's minimum width", () => {
    expect(flat).toMatch(/\.cs-fx__row \.cs-knob__name\{[^}]*white-space:normal/);
    expect(flat).toMatch(/\.cs-fx__row \.cs-knob\{[^}]*min-width:72px/);
    const delay = parseDescriptor("delay", JSON.parse(delayRaw));
    const labels = controlsFor(delay, DELAY_ITEMS).map((c) => c.label);
    expect(labels).toEqual(expect.arrayContaining(["Feedback low-pass", "Feedback high-pass"]));
    // 11 px uppercase condensed type is about 6.2 px a letter: the longest WORD must fit 72 px with room to spare.
    for (const label of labels) for (const word of label.split(/\s+/)) expect(word.length * 6.2, `${label}: ${word}`).toBeLessThan(72);
  });
});

describe("one command per finished edit", () => {
  const fakeTimers = () => {
    let now = 0, next = 1;
    const pending = new Map<number, { at: number; fn: () => void }>();
    const timers: CommitTimers = { set: (fn, ms) => (pending.set(next, { at: now + ms, fn }), next++), clear: (h) => void pending.delete(h as number) };
    return {
      timers,
      advance(ms: number) {
        now += ms;
        for (const [id, t] of [...pending]) if (t.at <= now) (pending.delete(id), t.fn());
      },
      get waiting() {
        return pending.size;
      },
    };
  };
  it("typing 0.75 digit by digit commits once, with the last value, after a moment of quiet", () => {
    const f = fakeTimers();
    const got: number[] = [];
    const d = createCommitDelay<number>((v) => got.push(v), COMMIT_DELAY_MS, f.timers);
    for (const v of [0, 0.7, 0.75]) {
      d.push(v);
      f.advance(200);
    }
    expect(got).toEqual([]);
    expect(d.waiting).toBe(true);
    f.advance(COMMIT_DELAY_MS);
    expect(got).toEqual([0.75]);
    expect(d.waiting).toBe(false);
    f.advance(5000);
    expect(got).toEqual([0.75]);
  });
  it("Enter or leaving the field commits at once, only once, and nothing is left to fire later", () => {
    const f = fakeTimers();
    const got: number[] = [];
    const d = createCommitDelay<number>((v) => got.push(v), COMMIT_DELAY_MS, f.timers);
    d.push(3);
    d.push(4);
    d.flush();
    expect(got).toEqual([4]);
    expect(f.waiting).toBe(0);
    f.advance(5000);
    expect(got).toEqual([4]);
    d.flush();
    expect(got).toEqual([4]); // nothing pending: nothing written
  });
  it("cancel throws the pending value away", () => {
    const f = fakeTimers();
    const got: number[] = [];
    const d = createCommitDelay<number>((v) => got.push(v), COMMIT_DELAY_MS, f.timers);
    d.push(9);
    d.cancel();
    f.advance(5000);
    d.flush();
    expect(got).toEqual([]);
  });
  it("the shape editor's number fields (a point's beat, value and bend, the length, the start beat) all use it", () => {
    const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "parts/ShapeEditor.tsx"), "utf8");
    for (const ctl of ["shape.point.beat", "shape.point.value", "shape.point.tension", "shape.length.input", "shape.clock.start"]) expect(src, ctl).toMatch(new RegExp(`<CommitField ctl="${ctl.replace(/\./g, "\\.")}"`));
    expect(src).not.toMatch(/data-ctl="shape\.point\.beat"[^>]*onChange/);
  });
});
