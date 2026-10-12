import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, platesFor, platesItems } from "../src/index.ts";
import { bandSpans, fmtGr, grFill, GR_ZERO, hzOfX, meterReductionDb, ProMbFace, xOfHz, xoverAt } from "../src/promb/index.ts";

const root = path.resolve(import.meta.dirname, "../../../apps/web/public/wam/promb");
const spec = moduleSpec("promb", JSON.parse(fs.readFileSync(path.join(root, "descriptor.json"), "utf8")), (() => { const m = JSON.parse(fs.readFileSync(path.join(root, "dsp-meta.json"), "utf8")); return { inputs: m.inputs, outputs: m.outputs }; })());

describe("the Pro Multiband face", () => {
  it("places every writable parameter with its port and SAG id, and draws the glass, three strips and the meters", () => {
    const html = renderToStaticMarkup(<ProMbFace bridge={mockBridge(spec).bridge} />);
    const placed = new Set(platesFor("promb").flatMap(platesItems).map((p) => p.param));
    for (const p of spec.params.filter((p) => p.caps.editable)) {
      expect(placed.has(p.name), `${p.name} in the layout`).toBe(true);
      expect(html, p.name).toContain(`data-sag-id="p:mock/promb#${p.name}"`);
      expect(html, p.name).toContain(`data-port="mock/promb#${p.name}"`);
    }
    expect(html).toContain("Pro Multiband bands and spectrum");
    for (const band of ["Low", "Mid", "High"]) expect(html).toContain(`aria-label="${band} band"`);
    expect(html.match(/aria-label="[A-Za-z]+ band gain change"/g)).toHaveLength(3);
    expect(html.match(/data-xover=/g)).toHaveLength(2);
    expect(html).not.toContain("<select");
    for (const p of spec.params.filter((p) => p.caps.readOnly || p.caps.hostOwned)) expect(html).not.toContain(`data-port="mock/promb#${p.name}"`);
  });

  it("draws only real controls: no linear phase, oversampling or sidechain listen", () => {
    const html = renderToStaticMarkup(<ProMbFace bridge={mockBridge(spec).bridge} />);
    expect(html).not.toMatch(/linear|oversampl|sidechain|listen/i);
  });

  it("switches the view with mode: the macros are live in OTT and the band timing is dimmed, and the reverse in Pro", () => {
    const pro = renderToStaticMarkup(<ProMbFace bridge={mockBridge(spec).bridge} />);
    expect(pro).toContain('data-view="pro"');
    const m = mockBridge(spec);
    void m.bridge.set("mode", 1);
    const ott = renderToStaticMarkup(<ProMbFace bridge={m.bridge} />);
    expect(ott).toContain('data-view="ott"');
    const disabled = (html: string) => (html.match(/pf-knob is-S is-disabled/g) ?? []).length;
    // Pro dims the five macros; OTT dims the six timing and threshold knobs of each band and the mids and highs drive knobs.
    expect(disabled(pro)).toBe(5);
    expect(disabled(ott)).toBe(20);
  });

  it("shows the live gain columns and the most reduced band from the meters", () => {
    const m = mockBridge(spec);
    for (const [p, v] of Object.entries({ gr_low: 6, gr_mid: -3, gr_high: 0, reduction: 0.5, input_level: 0.5, output_level: 0.25 })) m.moveApplied(p, v);
    const html = renderToStaticMarkup(<ProMbFace bridge={m.bridge} />);
    expect(html).toContain("-6.0 dB");
    expect(html).toContain("+3.0 dB");
    expect(html).toContain("6.0 dB");
    expect(html).toContain("most reduced band");
  });

  it("maps frequency to the glass and back, keeps the crossover handles in their ranges, and fills the gain column", () => {
    expect(xOfHz(20)).toBe(0);
    expect(xOfHz(20000)).toBe(1);
    expect(hzOfX(xOfHz(1000))).toBeCloseTo(1000, 6);
    expect(xoverAt("xover1", 0)).toBe(40);
    expect(xoverAt("xover1", 1)).toBe(1000);
    expect(xoverAt("xover2", 0)).toBe(1000);
    expect(xoverAt("xover2", 1)).toBe(12000);
    const [low, mid, high] = bandSpans(120, 2500);
    expect(low![1]).toBe(mid![0]);
    expect(mid![1]).toBe(high![0]);
    const cut = grFill(12), boost = grFill(-9), flat = grFill(0);
    expect(flat.height).toBe(0);
    expect(cut.top).toBeCloseTo(GR_ZERO, 9);
    expect(cut.top + cut.height).toBeGreaterThan(GR_ZERO);
    expect(boost.top + boost.height).toBeCloseTo(GR_ZERO, 9);
    expect(boost.top).toBeLessThan(GR_ZERO);
    expect(fmtGr(6)).toBe("-6.0 dB");
    expect(fmtGr(-6)).toBe("+6.0 dB");
    expect(meterReductionDb(0.5)).toBeCloseTo(6.02, 1);
  });
});
