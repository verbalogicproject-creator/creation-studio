import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge } from "../src/bridge.ts";
import { LiteSynthFace } from "../src/instruments/litesynth/index.ts";
import { envelopeCutoff, filterCurvePath, filterX } from "../src/instruments/litesynth/filter-curve.ts";

const spec = moduleSpec("litesynth", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/litesynth/descriptor.json"), "utf8")));
const ports = (html: string) => [...html.matchAll(/data-port="[^"]+#([^"]+)"/g)].map((match) => match[1]!);

describe("the Lite Synth instrument face", () => {
  it("renders two oscillator waves, the filter curve, and both envelopes", () => {
    const html = renderToStaticMarkup(<LiteSynthFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain('data-face="litesynth"');
    expect(html).toContain('data-waves="2"');
    expect(html.match(/pf-lite-wave-card/g)?.length).toBe(2);
    expect(html).toContain("Filter curve with envelope");
    expect(html.match(/pf-env-handle/g)?.length).toBe(8);
  });

  it("only names real parameters as ports and keeps the family text rules", () => {
    const html = renderToStaticMarkup(<LiteSynthFace bridge={mockBridge(spec).bridge} />);
    const known = new Set(spec.params.map((param) => param.name));
    expect(ports(html)).not.toHaveLength(0);
    expect(ports(html).every((param) => known.has(param))).toBe(true);
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
    expect(html).not.toContain(">FILTER<");
  });
});

describe("Lite Synth filter-curve maths", () => {
  it("uses a bounded logarithmic curve and envelope lift", () => {
    expect(filterX(40, 400)).toBe(0);
    expect(filterX(18000, 400)).toBeCloseTo(400);
    expect(envelopeCutoff(2500, 2000, .3)).toBe(3100);
    expect(envelopeCutoff(17000, 8000, 1)).toBe(18000);
    const closed = filterCurvePath({ cutoff: 500, resonance: .2, envAmount: 0, envelope: 0 });
    const opened = filterCurvePath({ cutoff: 500, resonance: .8, envAmount: 8000, envelope: 1 });
    expect(closed).toMatch(/^M/);
    expect(opened).toMatch(/^M/);
    expect(opened).not.toBe(closed);
  });
});
