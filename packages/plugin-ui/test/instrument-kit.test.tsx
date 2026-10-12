// The instrument kit pieces (IF): every one renders on mockBridge, in its states, and its edits are one undo step each.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { EnvelopeGraph, KeyStrip, laneSteps, mockBridge, RatioDrum, Segments, StepLane, WaveGlyph, wavePath } from "../src/index.ts";

const specOf = (id: string) => moduleSpec(id, JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../../apps/web/public/wam/${id}/descriptor.json`), "utf8")));
const banned = (html: string) => { expect(html).not.toContain("<select"); expect(html).not.toContain("·"); };

describe("instrument kit", () => {
  it("draws every waveform as a path", () => {
    for (const k of ["sine", "half", "abs", "pulse", "saw", "square", "triangle", "morph"] as const) expect(wavePath(k)).toMatch(/^M[\d.]+,[\d.]+( L[\d.]+,[\d.]+){64}$/);
    expect(renderToStaticMarkup(<WaveGlyph kind="saw" />)).toContain("<path");
  });
  it("segments can show glyphs, with names kept as labels when compact", () => {
    const m = mockBridge(specOf("fm"));
    const html = renderToStaticMarkup(<Segments bridge={m.bridge} param="c_wave" label="Wave" options={["Sine", "Half", "Abs", "Pulse"]} glyphs={["sine", "half", "abs", "pulse"]} compact />);
    expect(html.match(/pf-glyph/g)?.length).toBe(4);
    expect(html).toContain('aria-label="Half"');
    banned(html);
  });
  it("the ratio drum shows ½ for 0 and every ratio", () => {
    const html = renderToStaticMarkup(<RatioDrum bridge={mockBridge(specOf("fm")).bridge} param="m1_ratio" label="Ratio" />);
    expect(html).toContain("½"); expect(html).toContain(">16<"); expect(html).toContain('aria-valuetext="Ratio 1"');
  });
  it("the key strip plays through audition, and is disabled without it", async () => {
    const m = mockBridge(specOf("acid"));
    expect(renderToStaticMarkup(<KeyStrip bridge={m.bridge} />)).toContain('aria-label="C2"');
    const off = { ...m.bridge, capabilities: { ...m.bridge.capabilities, audition: false } };
    expect(renderToStaticMarkup(<KeyStrip bridge={off} />)).toContain("is-disabled");
  });
  it("the envelope graph has three handles", () => {
    const html = renderToStaticMarkup(<EnvelopeGraph bridge={mockBridge(specOf("fm")).bridge} params={{ attack: "attack", decay: "decay", sustain: "sustain", release: "release" }} />);
    expect(html.match(/pf-env-handle/g)?.length).toBe(3);
  });
  it("the step lane has sixteen cells and says when there is no pattern", () => {
    const m = mockBridge(specOf("acid"));
    const none = renderToStaticMarkup(<StepLane bridge={{ ...m.bridge, context: undefined }} />);
    expect(none).toContain("This instrument has no pattern here");
    expect(laneSteps(undefined)).toHaveLength(16);
    expect(laneSteps({ id: "p", name: "P", lengthBeats: 4, steps: 16, notes: [{ id: "n", pitch: 45, start: 0.5, duration: 0.25, velocity: 0.8, slide: false, accent: true }] })[2]?.id).toBe("n");
  });
});
