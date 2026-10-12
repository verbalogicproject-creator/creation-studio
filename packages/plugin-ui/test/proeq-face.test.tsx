// PF4: the Pro EQ face renders from the bridge alone: an empty EQ says how to start, used bands get handles and keys,
// the band strip always has eight keys, and the face has no native select or banned text.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { faceFor, mockBridge, registerFace } from "../src/index.ts";
import { ProEqFace, removeBand, fromParams } from "../src/proeq/index.ts";

const wam = path.resolve(import.meta.dirname, "../../../apps/web/public/wam/proeq/descriptor.json");
const spec = moduleSpec("proeq", JSON.parse(fs.readFileSync(wam, "utf8")));

describe("the Pro EQ face", () => {
  it("says how to start when no band is in use, and keeps eight band keys", () => {
    const html = renderToStaticMarkup(<ProEqFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain("Double-click the curve to add a band");
    expect(html.match(/class="pf-bandkey[ "]/g)?.length).toBe(8);
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
  });
  it("draws a handle for each band in use, with its number, and a readout for the selected one", async () => {
    const m = mockBridge(spec);
    await m.bridge.set("b3_on", 1);
    await m.bridge.set("b3_freq", 250);
    const html = renderToStaticMarkup(<ProEqFace bridge={m.bridge} />);
    expect(html).toContain('data-band="3"');
    expect(html).not.toContain("Double-click the curve to add a band");
    expect(html).toContain("Band 3, Bell");
  });
  it("frees a removed band", async () => {
    const m = mockBridge(spec);
    await m.bridge.set("b2_on", 1);
    await m.bridge.set("b2_gain", 6);
    const g = m.bridge.begin(Object.keys(removeBand(2)));
    for (const [k, v] of Object.entries(removeBand(2))) g.set(k, v);
    await g.commit();
    const params = Object.fromEntries(spec.params.map((p) => [p.name, m.bridge.get(p.name).base]));
    expect(fromParams(params).bands[1]!.used).toBe(false);
    expect(m.undoSteps()).toBe(3);
  });
  it("is the registered face for proeq once registered", () => {
    const off = registerFace("proeq", ProEqFace);
    expect(faceFor(spec)).toBe(ProEqFace);
    off();
  });
});
