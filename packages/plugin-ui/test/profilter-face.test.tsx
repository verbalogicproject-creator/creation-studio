// PF4: the Pro Filter face renders from the bridge alone, with no control the DSP lacks and no native select.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge } from "../src/index.ts";
import { ProFilterFace } from "../src/profilter/index.ts";

const spec = moduleSpec("profilter", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/profilter/descriptor.json"), "utf8")));

describe("the Pro Filter face", () => {
  it("draws the handle, the readout and every DSP parameter, and nothing the DSP lacks", () => {
    const html = renderToStaticMarkup(<ProFilterFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain("Cutoff 1 kHz");
    for (const p of ["cutoff", "reso", "drive", "spread", "mix", "level"]) expect(html).toContain(`data-param="${p}"`);
    for (const missing of ["Keep lows", "Morph"]) expect(html).not.toContain(missing);
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
  });
  it("offers the appended types, M/S and every formant control", () => {
    const m = mockBridge(spec);
    m.moveApplied("type", 6);
    void m.bridge.set("type", 6);
    const html = renderToStaticMarkup(<ProFilterFace bridge={m.bridge} />);
    for (const name of ["Comb", "Formant", "Phaser", "6 dB", "Mid", "Side", "Vowel A", "Vowel B", "Morph A to B"]) expect(html).toContain(name);
    for (const param of ["vowel", "vowel_a", "vowel_b", "morph", "stereo_mode"]) expect(html).toContain(`data-port="mock/profilter#${param}"`);
    expect(html).not.toContain("<select");
  });
  it("shows the set and the applied cutoff when a cable moves it", () => {
    const m = mockBridge(spec);
    m.moveApplied("cutoff", 2400);
    const html = renderToStaticMarkup(<ProFilterFace bridge={m.bridge} />);
    expect(html).toContain("Cutoff 2.4 kHz");
  });
});
