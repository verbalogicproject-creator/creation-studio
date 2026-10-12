// PF4: the Pro EQ face renders from the bridge alone: an empty EQ says how to start, used bands get handles and keys,
// the band strip always has eight keys, and the face has no native select or banned text.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { faceFor, mockBridge, registerFace } from "../src/index.ts";
import { ProEqFace, createListen, removeBand, fromParams } from "../src/proeq/index.ts";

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
  describe("listen", () => {
    const heard = (m: ReturnType<typeof mockBridge>) => { const v = m.bridge.get("listen"); return v.gesture ?? v.base; };
    it("a hold sets listen while held and restores 0 on release, with no undo step and no saved value", () => {
      const m = mockBridge(spec), listen = createListen(m.bridge);
      listen.hold(3);
      expect(heard(m)).toBe(3);
      expect(m.bridge.get("listen").base).toBe(0);
      listen.hold(5);
      expect(heard(m)).toBe(5);
      listen.release();
      expect(heard(m)).toBe(0);
      expect(m.bridge.get("listen")).toMatchObject({ base: 0 });
      expect(m.bridge.get("listen").gesture).toBeUndefined();
      expect(m.undoSteps()).toBe(0);
    });
    it("a latch listens until toggled off; a hold takes over and gives it back; disposing never leaves it on", () => {
      const m = mockBridge(spec), listen = createListen(m.bridge);
      listen.toggleLatch(2);
      expect(heard(m)).toBe(2);
      listen.hold(6);
      expect(heard(m)).toBe(6);
      listen.release();
      expect(heard(m)).toBe(2);
      listen.toggleLatch(2);
      expect(heard(m)).toBe(0);
      listen.toggleLatch(4);
      listen.dispose();
      expect(heard(m)).toBe(0);
      expect(m.bridge.get("listen").gesture).toBeUndefined();
      expect(m.undoSteps()).toBe(0);
    });
    it("is inert on a module without a listen parameter", () => {
      const old = { ...spec, params: spec.params.filter((p) => p.name !== "listen") };
      const m = mockBridge(spec), listen = createListen({ ...m.bridge, spec: old });
      listen.hold(3); listen.toggleLatch(1);
      expect(listen.band).toBe(0);
      expect(heard(m)).toBe(0);
    });
    it("the face names the band being heard, marks its handle, and offers the Listen key in the deck", async () => {
      const m = mockBridge(spec);
      await m.bridge.set("b2_on", 1);
      expect(renderToStaticMarkup(<ProEqFace bridge={m.bridge} />)).not.toContain("Listening to band");
      const listen = createListen(m.bridge);
      listen.hold(2);
      const html = renderToStaticMarkup(<ProEqFace bridge={m.bridge} />);
      expect(html).toContain("Listening to band 2");
      expect(html).toMatch(/pf-eq-handle[^"]*is-listening/);
      expect(html).toContain('aria-label="Listen"');
      listen.dispose();
    });
  });
});
