import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { moduleSpec } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { mockBridge } from "../src/bridge.ts";
import { PercFace, bankFrequencies, decaySeconds, envelopeAt, envelopePath, filterMagnitude, PERC_MODELS, spectrumPath, type PercShape } from "../src/instruments/perc/index.ts";
const spec = moduleSpec("perc", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/perc/descriptor.json"), "utf8")));
const shape: PercShape = { model: 0, decay: 0.08, tone: 8000, tune: 0, metal: 0.75, sync: 0, sync_decay: 0.75, bpm: 145 };
describe("Hats and Perc face", () => {
  it("puts glyph model keys, both previews, every musical port and the key strip on one face", () => {
    const html = renderToStaticMarkup(<PercFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain('data-face="perc"');
    expect(html.match(/data-curve=/g)).toHaveLength(2);
    expect(html.match(/role="radio"/g)).toHaveLength(8);
    for (const model of PERC_MODELS) expect(html).toContain(`aria-label="${model}"`);
    expect(html).toContain("Audition keys");
    expect(html).not.toContain("<select");
    const ports = new Set([...html.matchAll(/data-port="([^"]+)"/g)].map((m) => m[1]!.split("#")[1]!));
    expect(ports).toEqual(new Set(spec.params.filter((p) => p.caps.editable).map((p) => p.name)));
  });
  it("uses applied values for a second trace without changing the saved base", () => {
    const m = mockBridge(spec); m.moveApplied("tone", 3000);
    const html = renderToStaticMarkup(<PercFace bridge={m.bridge} />);
    expect(html.match(/data-applied=/g)).toHaveLength(2);
    expect(m.bridge.get("tone").base).toBe(8000); expect(m.undoSteps()).toBe(0);
  });
  it.each(PERC_MODELS.map((_, i) => i))("model %i has finite previews and the same finite duration rule as the DSP", (model) => {
    const s = { ...shape, model };
    expect(envelopePath(s)).not.toMatch(/NaN|Infinity/);
    expect(spectrumPath(s)).not.toMatch(/NaN|Infinity/);
    expect(envelopeAt(s, 4)).toBe(0);
    expect(bankFrequencies(s)).toHaveLength(6);
    const synced = { ...s, sync: 1, sync_decay: 1 };
    expect(decaySeconds(synced) + 0.001).toBeCloseTo(15 / s.bpm);
    for (const hz of [30, 200, 3000, 20000]) expect(filterMagnitude(s, hz)).toBeGreaterThan(0);
  });
});
