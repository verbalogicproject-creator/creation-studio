import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, platesFor, platesItems } from "../src/index.ts";
import { ProCompFace, fromParams, gainReduction, outputDb, historyPath } from "../src/procomp/index.ts";

const spec = moduleSpec("procomp", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/procomp/descriptor.json"), "utf8")));
describe("the Pro Compressor face", () => {
  it("places every writable parameter and draws both displays and three read-only meters", () => {
    const html = renderToStaticMarkup(<ProCompFace bridge={mockBridge(spec).bridge} />);
    const placed = new Set(platesFor("procomp").flatMap(platesItems).map((p) => p.param));
    for (const p of spec.params.filter((p) => p.caps.editable)) {
      expect(placed.has(p.name), p.name).toBe(true);
      expect(html).toContain(`data-sag-id="p:mock/procomp#${p.name}"`);
      expect(html).toContain(`data-port="mock/procomp#${p.name}"`);
    }
    expect(html).toContain("Input against output transfer curve");
    expect(html).toContain("Scrolling gain reduction history");
    expect(html.match(/role="meter"/g)).toHaveLength(3);
    expect(html).not.toContain("<select");
    for (const p of spec.params.filter((p) => p.caps.readOnly || p.caps.hostOwned)) expect(html).not.toContain(`data-port="mock/procomp#${p.name}"`);
  });
  it("shows applied threshold, live input/output, reduction and key status from bridge reads", () => {
    const m = mockBridge(spec);
    for (const [p, v] of Object.entries({ threshold: -24, input_level: 0.5, output_level: 0.25, reduction: 0.5, key_on: 1 })) m.moveApplied(p, v);
    const html = renderToStaticMarkup(<ProCompFace bridge={m.bridge} />);
    expect(html).toContain("Set Threshold -18.0 dB");
    expect(html).toContain("applied -24.0 dB");
    expect(html).toContain("6.0 dB reduction");
    expect(html).toContain('data-live-point="true"');
    expect(html).toContain("External key");
  });
  it("models the hard knee, quadratic knee and parallel dry endpoints", () => {
    const hard = fromParams({ threshold: -18, ratio: 4, knee: 0 });
    expect(gainReduction(-30, hard)).toBe(0);
    expect(gainReduction(-6, hard)).toBe(9);
    expect(gainReduction(-18, { ...hard, knee: 6 })).toBe(0.5625);
    expect(gainReduction(-6, { ...hard, limit: 1 })).toBe(12);
    expect(outputDb(-6, { ...hard, mix: 0, makeup: 24, auto_gain: 1 })).toBe(-6);
    expect(outputDb(-6, hard)).toBe(-15);
    expect(historyPath([0, 18, 36], 100, 100, 3)).toBe("M0.00,0.00 L50.00,50.00 L100.00,100.00");
    expect(historyPath([0, 18], 100, 100, 3)).toBe("M50.00,0.00 L100.00,50.00");
  });
});
