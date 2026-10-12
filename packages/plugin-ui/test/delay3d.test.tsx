import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, faceFor, platesFor, platesItems } from "../src/index.ts";
import { Delay3dFace, polar, position, tapBeats } from "../src/delay3d/index.ts";
const spec = moduleSpec("delay3d", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/delay3d/descriptor.json"), "utf8")));

describe("3D Delay face", () => {
  it("registers its custom face and exposes every writable parameter through the kit", () => {
    expect(faceFor(spec)).toBe(Delay3dFace);
    const html = renderToStaticMarkup(<Delay3dFace bridge={mockBridge(spec).bridge} />);
    const placed = new Set(platesFor("delay3d").flatMap(platesItems).map((i) => i.param));
    for (const p of spec.params.filter((p) => p.caps.editable)) {
      expect(placed.has(p.name), p.name).toBe(true);
      expect(html).toContain(`data-sag-id="p:mock/delay3d#${p.name}"`);
      expect(html).toContain(`data-port="mock/delay3d#${p.name}"`);
    }
    for (const p of spec.params.filter((p) => !p.caps.editable)) expect(html).not.toContain(`data-port="mock/delay3d#${p.name}"`);
    expect(html).toContain("Top-down listener"); expect(html).toContain("Beat-grid tap time ruler");
    expect(html).toContain("Headphones"); expect(html).toContain("Speakers"); expect(html).not.toContain("<select");
  });
  it("shows actual orbit readback and key/mode status without a UI clock", () => {
    const m = mockBridge(spec);
    m.moveApplied("orbit_az1", 90); m.moveApplied("key_on", 1); m.moveApplied("mode", 1);
    const html = renderToStaticMarkup(<Delay3dFace bridge={m.bridge} />);
    expect(html).toContain("Filled dots show the DSP orbit"); expect(html).toContain("zero interaural delay"); expect(html).toContain("Kick/key duck");
  });
  it("maps all quadrants and distances reversibly, clamps distance, and follows musical time", () => {
    for (const az of [-179, -90, -45, 0, 45, 90, 179]) for (const dist of [0, 0.3, 1]) {
      const p = position(az, dist), back = polar(p.x, p.y);
      expect(back.az).toBeCloseTo(az); expect(back.dist).toBeCloseTo(dist);
    }
    expect(polar(180, 150).dist).toBe(0); expect(polar(180, -999).dist).toBe(1);
    expect(tapBeats({ sync: 4, tap2_mult: 2 }, 2)).toBe(1.5);
    expect(tapBeats({ sync: 0, time_ms: 1000, bpm: 120, tap1_mult: 1 }, 1)).toBe(2);
  });
  it("groups the angle/distance gesture into one undo step and cancels cleanly", async () => {
    const m = mockBridge(spec);
    const g = m.bridge.begin(["tap1_az", "tap1_dist"]);
    for (const [x, y] of [[260, 110], [270, 180]]) { const p = polar(x!, y!); g.set("tap1_az", p.az); g.set("tap1_dist", p.dist); }
    expect(m.undoSteps()).toBe(0); await g.commit(); expect(m.undoSteps()).toBe(1);
    const before = m.bridge.get("tap1_az").base;
    const c = m.bridge.begin(["tap1_az", "tap1_dist"]); c.set("tap1_az", -90); c.cancel();
    expect(m.bridge.get("tap1_az").base).toBe(before); expect(m.undoSteps()).toBe(1);
  });
});
