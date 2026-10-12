import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, platesFor, platesItems } from "../src/index.ts";
import { ProGateFace, fromParams, gainDb, outputDb, tracePath } from "../src/progate/index.ts";

const spec = moduleSpec("progate", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/progate/descriptor.json"), "utf8")));
describe("the Pro Gate face", () => {
  it("places every writable parameter and draws the time strip, transfer inset, lamp and meters", () => {
    const html = renderToStaticMarkup(<ProGateFace bridge={mockBridge(spec).bridge} />);
    const placed = new Set(platesFor("progate").flatMap(platesItems).map((p) => p.param));
    for (const p of spec.params.filter((p) => p.caps.editable)) {
      expect(placed.has(p.name), p.name).toBe(true);
      expect(html).toContain(`data-sag-id="p:mock/progate#${p.name}"`);
      expect(html).toContain(`data-port="mock/progate#${p.name}"`);
    }
    expect(html).toContain("Scrolling input, threshold and gain history");
    expect(html).toContain("Gate transfer curve");
    expect(html).toContain('data-gate-lamp="open"');
    expect(html.match(/role="meter"/g)).toHaveLength(3);
  });
  it("shows applied hysteresis/key state and mirrors the gate transfer", () => {
    const m = mockBridge(spec);
    for (const [p, v] of Object.entries({ threshold: -24, hysteresis: 6, input_level: 0.5, output_level: 0.25, reduction: 0.5, key_on: 1 })) m.moveApplied(p, v);
    const html = renderToStaticMarkup(<ProGateFace bridge={m.bridge} />);
    expect(html).toContain("External key");
    expect(html).toContain("Open -24.0 dB");
    expect(html).toContain("close -30.0 dB");
    const state = fromParams({ threshold: -24, hysteresis: 6, range: -48, ratio: 20, knee: 2, mix: 1 });
    expect(gainDb(-12, state)).toBe(0);
    expect(gainDb(-48, state)).toBe(-48);
    expect(outputDb(-48, state)).toBe(-96);
    expect(tracePath([-48, -24], 100, 100, -80, 6, 2)).toBe("M0.00,62.79 L100.00,34.88");
  });
});
