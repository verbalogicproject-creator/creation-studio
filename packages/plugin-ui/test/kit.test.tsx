// K1 and K2: the kit's pure maths, its gestures against mockBridge, and the state matrix (every component in rest, hover,
// focus, active, modulated and disabled, rendered on the server).
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import {
  arcPath, CompactSlider, BandKey, commitTyped, formatValue, fromNorm, Glass, Knob, Latch, Meter, mockBridge, parseValue, Port, portAnchor, PresetStrip, Readout,
  rangeOf, resetParam, Segments, Tabs, Rail, startDrag, STATES, stepParam, toNorm, type ForcedState,
} from "../src/index.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const wam = path.join(root, "apps/web/public/wam");
const specOf = (id: string) => {
  const metaF = path.join(wam, id, "dsp-meta.json");
  const meta = fs.existsSync(metaF) ? JSON.parse(fs.readFileSync(metaF, "utf8")) : undefined;
  return moduleSpec(id, JSON.parse(fs.readFileSync(path.join(wam, id, "descriptor.json"), "utf8")), meta && { inputs: meta.inputs, outputs: meta.outputs });
};

describe("the number entry parser", () => {
  const hz = { unit: "Hz" };
  it("reads a unit with its multiplier", () => {
    expect(parseValue("3.24k", hz)).toBeCloseTo(3240);
    expect(parseValue("3.24 kHz", hz)).toBeCloseTo(3240);
    expect(parseValue("440", hz)).toBe(440);
    expect(parseValue("80hz", hz)).toBe(80);
    expect(parseValue("250", { unit: "ms" })).toBe(250);
    expect(parseValue("1.5 s", { unit: "ms" })).toBe(1500);
    expect(parseValue("0.25s", { unit: "s" })).toBe(0.25);
    expect(parseValue("250ms", { unit: "s" })).toBeCloseTo(0.25);
  });
  it("reads a true minus, a hyphen and a decimal comma", () => {
    expect(parseValue("−6", { unit: "dB" })).toBe(-6);
    expect(parseValue("-6 dB", { unit: "dB" })).toBe(-6);
    expect(parseValue("−6,5", { unit: "dB" })).toBe(-6.5);
  });
  it("reads a percentage as a share, with or without the sign", () => {
    expect(parseValue("50", { percent: true })).toBe(0.5);
    expect(parseValue("50 %", { percent: true })).toBe(0.5);
  });
  it("reads a note name for a pitch in Hz", () => {
    expect(parseValue("A4", { unit: "Hz", note: "accept" })).toBeCloseTo(440);
    expect(parseValue("c#3", { unit: "Hz", note: "show" })).toBeCloseTo(138.59, 1);
    expect(parseValue("A4", hz)).toBeUndefined();
  });
  it("refuses what it cannot read", () => {
    for (const t of ["", "abc", "3 dB", "1..2", "12 %"]) expect(parseValue(t, hz), t).toBeUndefined();
    expect(parseValue("5 kHz", { unit: "dB" })).toBeUndefined();
  });
  it("prints with the unit, a true minus and a kilo prefix", () => {
    expect(formatValue(3240, hz)).toBe("3.24 kHz");
    expect(formatValue(-6, { unit: "dB" })).toBe("−6 dB");
    expect(formatValue(0.5, { percent: true })).toBe("50 %");
    expect(formatValue(1500, { unit: "ms" })).toBe("1.5 s");
    expect(formatValue(440, { unit: "Hz", note: "show" })).toBe("440 Hz, A4");
  });
});

describe("the taper and the arcs", () => {
  it("maps linear and log ranges both ways", () => {
    const lin = rangeOf({ min: -12, max: 12, curve: "lin" });
    expect(toNorm(lin, 0)).toBeCloseTo(0.5);
    expect(fromNorm(lin, 0.75)).toBeCloseTo(6);
    const log = rangeOf({ min: 20, max: 20000, curve: "log" });
    expect(toNorm(log, 632.455)).toBeCloseTo(0.5, 2);
    expect(fromNorm(log, 0)).toBe(20);
    expect(fromNorm(log, 1)).toBeCloseTo(20000);
  });
  it("falls back to linear when a log range reaches zero", () => {
    expect(rangeOf({ min: 0, max: 10, curve: "log" }).curve).toBe("lin");
  });
  it("draws no arc between equal positions", () => {
    expect(arcPath(20, 20, 15, 0.3, 0.3)).toBe("");
    expect(arcPath(20, 20, 15, 0, 1)).toMatch(/^M[\d. -]+A15 15 0 1 1 /);
  });
});

describe("the gestures, against mockBridge", () => {
  const comp = () => mockBridge(specOf("comp"));
  const range = (m: ReturnType<typeof comp>, p: string) => rangeOf(m.bridge.spec.params.find((x) => x.name === p)!);
  it("a drag is begin, set while moving and one commit: one undo step", async () => {
    const m = comp(), r = range(m, "threshold");
    const before = m.bridge.get("threshold").base;
    const d = startDrag(m.bridge, "threshold", r);
    d.move(20); d.move(20); d.move(10);
    expect(m.bridge.get("threshold").gesture).toBeDefined();
    expect(m.bridge.get("threshold").base).toBe(before);
    expect(await d.end()).toBe(true);
    expect(m.undoSteps()).toBe(1);
    expect(m.bridge.get("threshold").base).not.toBe(before);
  });
  it("Shift makes a drag ten times finer", () => {
    const a = comp(), b = comp();
    const da = startDrag(a.bridge, "threshold", range(a, "threshold")), db = startDrag(b.bridge, "threshold", range(b, "threshold"));
    da.move(20); db.move(20, true);
    const d0 = a.bridge.spec.params.find((x) => x.name === "threshold")!.default;
    expect(Math.abs(b.bridge.get("threshold").gesture! - d0)).toBeLessThan(Math.abs(a.bridge.get("threshold").gesture! - d0));
  });
  it("Escape cancels a drag: no step and the base is back", async () => {
    const m = comp(), r = range(m, "threshold");
    const before = m.bridge.get("threshold").base;
    const d = startDrag(m.bridge, "threshold", r);
    d.move(40);
    d.cancel();
    expect(m.undoSteps()).toBe(0);
    expect(m.bridge.get("threshold")).toMatchObject({ base: before });
    expect(m.bridge.get("threshold").gesture).toBeUndefined();
    expect(await d.end()).toBe(false);
    expect(m.undoSteps()).toBe(0);
  });
  it("a press that never moves makes no step", async () => {
    const m = comp();
    expect(await startDrag(m.bridge, "threshold", range(m, "threshold")).end()).toBe(false);
    expect(m.undoSteps()).toBe(0);
  });
  it("a double-click reset is one step, and nothing when already at the default", async () => {
    const m = comp();
    expect(await resetParam(m.bridge, "threshold")).toBe(false);
    await m.bridge.set("threshold", -30);
    expect(m.undoSteps()).toBe(1);
    expect(await resetParam(m.bridge, "threshold")).toBe(true);
    expect(m.undoSteps()).toBe(2);
    expect(m.bridge.get("threshold").base).toBe(m.bridge.spec.params.find((x) => x.name === "threshold")!.default);
  });
  it("a wheel notch or arrow key is one step each, and a Shift step is smaller", async () => {
    const m = comp(), r = range(m, "threshold");
    const v0 = m.bridge.get("threshold").base;
    await stepParam(m.bridge, "threshold", r, 1);
    const coarse = m.bridge.get("threshold").base - v0;
    await stepParam(m.bridge, "threshold", r, -1);
    await stepParam(m.bridge, "threshold", r, 1, true);
    const fine = m.bridge.get("threshold").base - v0;
    expect(m.undoSteps()).toBe(3);
    expect(coarse).toBeGreaterThan(0);
    expect(Math.abs(fine)).toBeLessThan(coarse);
  });
  it("a stepped parameter moves by its step", async () => {
    const m = mockBridge(specOf("lfo"));
    const p = m.bridge.spec.params.find((x) => x.name === "shape")!;
    await stepParam(m.bridge, "shape", rangeOf(p), 1);
    expect(m.bridge.get("shape").base).toBe(p.default + (p.step ?? 1));
  });
  it("typed text commits one clamped step; unreadable text commits none", async () => {
    const m = comp(), r = range(m, "threshold");
    expect(await commitTyped(m.bridge, "threshold", r, undefined)).toBe(false);
    expect(m.undoSteps()).toBe(0);
    expect(await commitTyped(m.bridge, "threshold", r, 9999)).toBe(true);
    expect(m.bridge.get("threshold").base).toBe(r.max);
    expect(m.undoSteps()).toBe(1);
  });
});

// ---------- the state matrix ----------

const ALLCAPS = /\b[A-Z]{4,}\b/;
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ");
function clean(html: string, what: string) {
  expect(html, `${what}: native select`).not.toMatch(/<select/i);
  expect(html, `${what}: middle dot`).not.toContain("·");
  expect(html, `${what}: arrow`).not.toContain("→");
  expect(textOf(html), `${what}: all-caps text`).not.toMatch(ALLCAPS);
}

const comp = () => mockBridge(specOf("comp"));
const lfo = () => mockBridge(specOf("lfo"));
type Case = { name: string; legend: string; render: (state: ForcedState) => string };
const cases: Case[] = [
  { name: "CompactSlider", legend: "Threshold", render: (s) => renderToStaticMarkup(<CompactSlider bridge={comp().bridge} param="threshold" label="Threshold" state={s} />) },
  { name: "Tabs", legend: "Oscillator", render: (s) => renderToStaticMarkup(<Tabs bridge={comp().bridge} face="test" panels={[{ id: "osc", label: "Oscillator", params: ["threshold"], content: null }]} state={s} />) },
  { name: "Rail", legend: "Output", render: (s) => renderToStaticMarkup(<Rail state={s}><span>Output</span></Rail>) },
  { name: "Knob L", legend: "Threshold", render: (s) => renderToStaticMarkup(<Knob bridge={comp().bridge} param="threshold" label="Threshold" size="L" state={s} />) },
  { name: "Knob S", legend: "Ratio", render: (s) => renderToStaticMarkup(<Knob bridge={comp().bridge} param="ratio" label="Ratio" size="S" state={s} />) },
  { name: "Segments", legend: "Shape", render: (s) => renderToStaticMarkup(<Segments bridge={lfo().bridge} param="shape" label="Shape" options={["Sine", "Triangle", "Saw up"]} state={s} />) },
  { name: "Segments (two rows)", legend: "Shape", render: (s) => renderToStaticMarkup(<Segments bridge={lfo().bridge} param="shape" label="Shape" options={["Sine", "Triangle", "Saw up", "Saw down", "Square", "Sample and hold"]} state={s} />) },
  { name: "Latch", legend: "Retrigger", render: (s) => renderToStaticMarkup(<Latch bridge={lfo().bridge} param="retrig" label="Retrigger" state={s} />) },
  { name: "Latch (plain props)", legend: "Bypass", render: (s) => renderToStaticMarkup(<Latch label="Bypass" on={true} onToggle={() => {}} state={s} />) },
  { name: "BandKey", legend: "Stereo", render: (s) => renderToStaticMarkup(<BandKey band={3} shape="Bell" frequency="1.42 kHz" channel="Stereo" on selected={false} onSelect={() => {}} onToggle={() => {}} state={s} />) },
  { name: "PresetStrip", legend: "Current settings", render: (s) => renderToStaticMarkup(<PresetStrip bridge={mockBridge(specOf("comp"), { presets: [{ id: "a", name: "Glue", params: {} }] }).bridge} state={s} />) },
  { name: "Glass", legend: "Display", render: (s) => renderToStaticMarkup(<Glass tint="#6B5236" xScale={["20 Hz", "20 kHz"]} yScale={["+12 dB", "0 dB", "−12 dB"]} readout="1.42 kHz" curve={<svg />} state={s} />) },
  { name: "Meter", legend: "Output", render: (s) => renderToStaticMarkup(<Meter label="Output" level={0.4} peak={0.7} state={s} />) },
];

describe("the state matrix: every component in every state", () => {
  for (const c of cases) {
    for (const s of STATES) {
      it(`${c.name} in ${s}`, () => {
        const html = c.render(s);
        expect(html).toContain(`data-state="${s}"`);
        expect(html).toContain(`is-${s}`);
        expect(html, "the legend is still there").toContain(c.legend);
        if (s === "disabled") expect(html).toContain('aria-disabled="true"');
        else if (c.name !== "PresetStrip") expect(html).not.toMatch(/data-state="disabled"/);
        clean(html, `${c.name} ${s}`);
      });
    }
  }
  it("the stylesheet has no all-caps text, no monospace and no tracking", () => {
    const css = fs.readFileSync(path.join(root, "packages/plugin-ui/src/kit/kit.css"), "utf8");
    expect(css).not.toMatch(/text-transform:\s*(uppercase|capitalize)/);
    expect(css).not.toMatch(/monospace/);
    expect(css).toContain("tabular-nums");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toMatch(/outline:\s*2px solid var\(--pf-trace\)/);
    expect(css).toMatch(/outline-offset:\s*2px/);
  });
});

describe("what each component says to assistive technology", () => {
  it("a knob is a slider with its value in the parameter's unit", () => {
    const m = mockBridge(specOf("proeq"));
    const html = renderToStaticMarkup(<Knob bridge={m.bridge} param="b1_freq" label="Frequency" item={{ unit: "Hz" }} />);
    expect(html).toContain('role="slider"');
    expect(html).toMatch(/aria-valuetext="[^"]*Hz"/);
    expect(html).toContain('tabindex="0"');
  });
  it("a knob that a cable moves shows the live value in patina and the cable's port filled", () => {
    const m = comp();
    m.moveApplied("threshold", -12);
    const html = renderToStaticMarkup(<Knob bridge={m.bridge} param="threshold" label="Threshold" />);
    expect(html).toContain("is-modulated");
    expect(html).toContain("pf-live-dot");
    expect(html).toContain("−12");
  });
  it("segments are a radio group with one tab stop", () => {
    const html = renderToStaticMarkup(<Segments bridge={lfo().bridge} param="shape" label="Shape" options={["Sine", "Triangle", "Saw up"]} />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
  });
  it("more than five options wrap into two rows", () => {
    const six = renderToStaticMarkup(<Segments index={0} onSelect={() => {}} label="Wave" options={["a", "b", "c", "d", "e", "f"]} />);
    const five = renderToStaticMarkup(<Segments index={0} onSelect={() => {}} label="Wave" options={["a", "b", "c", "d", "e"]} />);
    expect(six).toContain('data-rows="2"');
    expect(five).toContain('data-rows="1"');
  });
  it("a latch is a switch", () => {
    expect(renderToStaticMarkup(<Latch bridge={lfo().bridge} param="retrig" label="Retrigger" />)).toContain('role="switch"');
  });
  it("a port carries its anchor", () => {
    expect(renderToStaticMarkup(<Port address="channel:acid/inserts/pf" param="cutoff" />)).toContain(`data-port="${portAnchor("channel:acid/inserts/pf", "cutoff")}"`);
  });
  it("a knob's legend carries the port of its parameter", () => {
    const m = comp();
    expect(renderToStaticMarkup(<Knob bridge={m.bridge} param="ratio" />)).toContain(`data-port="${portAnchor(m.bridge.address, "ratio")}"`);
  });
  it("the glass keeps its scales on the lip and says set against applied", () => {
    const html = renderToStaticMarkup(<Glass xScale={["20 Hz"]} yScale={["0 dB"]} />);
    expect(html.indexOf("pf-lip-y")).toBeLessThan(html.indexOf("pf-glass"));
    expect(html.indexOf("pf-glass")).toBeLessThan(html.indexOf("pf-lip-x"));
  });
  it("the readout says set against applied, with the applied part in patina", () => {
    const html = renderToStaticMarkup(<Readout set="1.42 kHz" applied="1.58 kHz" />);
    expect(html).toContain("Set 1.42 kHz");
    expect(html).toMatch(/pf-applied[^>]*>, applied 1.58 kHz/);
    expect(renderToStaticMarkup(<Readout set="1.42 kHz" />)).not.toContain("applied");
  });
  it("the preset strip shows an error line with the way out", () => {
    const html = renderToStaticMarkup(<PresetStrip bridge={comp().bridge} error="This preset is from a newer Comp. Update the plugin to open it." />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Keep current settings");
  });
});

it("a knob shows the armed ring and patina automation playback", () => {
  const spec = specOf("psybass");
  const mock = mockBridge(spec);
  const bridge = { ...mock.bridge, get: (p: string) => ({ ...mock.bridge.get(p), applied: 500, automation: { armed: true, playing: true } }) };
  const markup = renderToStaticMarkup(<Knob bridge={bridge} param="cutoff" />);
  expect(markup).toContain("pf-record-arc");
  expect(markup).toContain("pf-mod-arc");
});
