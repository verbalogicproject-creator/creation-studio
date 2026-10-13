import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, platesFor, platesItems } from "../src/index.ts";
import { amountText, characterNote, CHARACTERS, PolishFace, reductionLevel } from "../src/polish/index.ts";

// The fixture descriptor holds the face lane's ASSUMED parameter names (docs/workers/reports/polish-face.md); it does not
// depend on the DSP lane's build. The coordinator re-points this test at the shipped descriptor after the merge.
const descriptor = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/polish-descriptor.json"), "utf8"));
const spec = moduleSpec("polish", descriptor);
const without = (...drop: string[]) => moduleSpec("polish", { ...descriptor, parameters: descriptor.parameters.filter((p: { name: string }) => !drop.includes(p.name)) });

describe("the Polish face", () => {
  it("reaches every writable parameter with its port and SAG id, on the main tab or the Advanced tab", () => {
    const html = renderToStaticMarkup(<PolishFace bridge={mockBridge(spec).bridge} />);
    const placed = new Set(platesFor("polish").flatMap(platesItems).map((p) => p.param));
    for (const p of spec.params.filter((p) => p.caps.editable)) {
      expect(placed.has(p.name), `${p.name} in the layout`).toBe(true);
      expect(html, p.name).toContain(`data-sag-id="p:mock/polish#${p.name}"`);
      expect(html, p.name).toContain(`data-port="mock/polish#${p.name}"`);
    }
    for (const p of spec.params.filter((p) => p.caps.readOnly || p.caps.hostOwned)) expect(html).not.toContain(`data-port="mock/polish#${p.name}"`);
    expect(html).not.toContain("<select");
  });

  it("draws the hero Amount, the four character keys, the loudness-matched auto gain, the ceiling, the lamp and the meter", () => {
    const html = renderToStaticMarkup(<PolishFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain('data-plate="amount"');
    for (const c of CHARACTERS) expect(html).toContain(`>${c.name}<`);
    expect(html).toContain("Matches the loudness of the input");
    expect(html).toContain('data-tp-lamp="clear"');
    expect(html).toContain('data-plate="bandview"');
    expect(html.match(/aria-label="[A-Za-z]+ band gain change"/g)).toHaveLength(3);
    expect(html.match(/role="meter"/g)?.length).toBeGreaterThanOrEqual(4);
    expect(html).toContain("Advanced");
  });

  it("lights the lamp and fills the band columns and the reduction meter from the hidden meters", () => {
    const m = mockBridge(spec);
    for (const [p, v] of Object.entries({ gr_low: 6, gr_mid: -3, gr_high: 0, reduction: 0.5, tp_over: 1 })) m.moveApplied(p, v);
    const html = renderToStaticMarkup(<PolishFace bridge={m.bridge} />);
    expect(html).toContain('data-tp-lamp="over"');
    expect(html).toContain("-6.0 dB");
    expect(html).toContain("+3.0 dB");
    expect(html).toContain("6.0 dB reduction");
  });

  it("draws nothing for a feature the module does not have", () => {
    const html = renderToStaticMarkup(<PolishFace bridge={mockBridge(without("gr_low", "gr_mid", "gr_high", "tp_over", "reduction")).bridge} />);
    expect(html).not.toContain("bandview");
    expect(html).not.toContain("data-tp-lamp");
    expect(html).not.toContain("Reduction");
    expect(html).toContain('data-plate="amount"');
  });

  it("keeps a parameter the layout does not know yet reachable on the Advanced tab", () => {
    const extra = moduleSpec("polish", { ...descriptor, parameters: [...descriptor.parameters, { address: "/Polish/glue_thr", name: "glue_thr", type: "hslider", min: -30, max: 0, default: -12, step: 0, curve: "lin" }] });
    const html = renderToStaticMarkup(<PolishFace bridge={mockBridge(extra).bridge} />);
    expect(html).toContain('data-sag-id="p:mock/polish#glue_thr"');
    expect(html).toContain('data-plate="other"');
  });

  it("says a zero Amount is a clean bypass, and names each character", () => {
    const m = mockBridge(spec);
    void m.bridge.set("amount", 0);
    expect(renderToStaticMarkup(<PolishFace bridge={m.bridge} />)).toContain("a clean bypass");
    expect(amountText(0)).toBe("Off");
    expect(amountText(0.5)).toBe("50 %");
    expect(characterNote(0)).toBe(CHARACTERS[0].note);
    expect(characterNote(99)).toBe(CHARACTERS[3].note);
    expect(reductionLevel(9)).toBe(0.5);
  });

  it("draws only real controls: no free-text engineering claims the DSP lacks", () => {
    const html = renderToStaticMarkup(<PolishFace bridge={mockBridge(spec).bridge} />);
    expect(html).not.toMatch(/linear phase|sidechain|lookahead|look-ahead/i);
  });

  it("passes the state matrix the custom faces share (rest legends, no select, no middle dot, no all-caps)", () => {
    const html = renderToStaticMarkup(<PolishFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain("pf-presets");
    expect(html).not.toMatch(/<select/i);
    expect(html).not.toContain("\u00b7");
    expect(html).not.toContain("\u2192");
    expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\b[A-Z]{4,}\b/);
    for (const m of html.matchAll(/class="(pf-(?:knob|segments|latch) [^"]*)"/g)) expect(m[1]).toMatch(/is-(rest|modulated|disabled)/);
  });
});
