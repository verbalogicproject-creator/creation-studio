import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, platesFor, platesItems } from "../src/index.ts";
import { AutoPanFace, shapePoints, shapeValue } from "../src/autopan/index.ts";

const descriptor = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/autopan/descriptor.json"), "utf8"));
const spec = moduleSpec("autopan", descriptor);

describe("the Auto-Pan face", () => {
  it("places every writable parameter and draws only its actual live meter and controls", () => {
    const bridge = mockBridge(spec).bridge;
    const html = renderToStaticMarkup(<AutoPanFace bridge={bridge} />);
    const placed = new Set(platesFor("autopan").flatMap(platesItems).map((p) => p.param));
    for (const p of spec.params.filter((p) => p.caps.editable)) {
      expect(placed.has(p.name), p.name).toBe(true);
      expect(html).toContain(`data-port="mock/autopan#${p.name}"`);
    }
    expect(html).toContain('data-live-pan="true"');
    expect(html).toContain("Constant power pans the mono component");
    expect(html).toContain("Random S&amp;H");
    expect(html).not.toContain('data-port="mock/autopan#beat"');
    expect(html).not.toContain('data-port="mock/autopan#pan_out"');
  });

  it("reads pan_out and mode from the bridge, while the graph uses DSP-equivalent anchors", () => {
    const m = mockBridge(spec);
    m.moveApplied("pan_out", -0.75);
    m.bridge.set("mode", 3);
    const html = renderToStaticMarkup(<AutoPanFace bridge={m.bridge} />);
    expect(html).toContain("M/S width moves only the side");
    expect(html).toContain('cx="135"');
    expect(shapeValue(0, 0)).toBe(1);
    expect(shapeValue(1, 0)).toBe(1);
    expect(shapePoints(4, 0, 0, 8).map((p) => p[1])).toContain(-1);
    expect(shapePoints(4, 0, 0, 8).map((p) => p[1])).toContain(1);
  });
});
