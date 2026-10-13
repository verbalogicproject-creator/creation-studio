import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge, faceFor, platesFor, platesItems } from "../src/index.ts";
import { Delay3dFace, polar, position, tapBeats } from "../src/delay3d/index.ts";
import { DELAY3D_SIZE } from "../src/delay3d/Delay3dFace.tsx";
import { LISTENER } from "../src/delay3d/model.ts";
import { TIME_SYNC_CHOICES, TimeSync } from "../src/delay3d/TimeSync.tsx";
import { commitChoice } from "../src/kit/controls.ts";
import { DELAY3D_CSS } from "../src/delay3d/styles.ts";
const spec = moduleSpec("delay3d", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/delay3d/descriptor.json"), "utf8")));
afterEach(() => vi.unstubAllGlobals());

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
    expect(polar(LISTENER.x, LISTENER.y).dist).toBe(0); expect(polar(LISTENER.x, -999).dist).toBe(1);
    expect(tapBeats({ sync: 4, tap2_mult: 2 }, 2)).toBe(1.5);
    expect(tapBeats({ sync: 0, time_ms: 1000, bpm: 120, tap1_mult: 1 }, 1)).toBe(2);
  });
  it("groups the angle/distance gesture into one undo step and cancels cleanly", async () => {
    const m = mockBridge(spec);
    const g = m.bridge.begin(["tap1_az", "tap1_dist"]);
    for (const [az, dist] of [[45, 0.3], [120, 0.8]]) { const point = position(az!, dist!), p = polar(point.x, point.y); g.set("tap1_az", p.az); g.set("tap1_dist", p.dist); }
    expect(m.undoSteps()).toBe(0); await g.commit(); expect(m.undoSteps()).toBe(1);
    const before = m.bridge.get("tap1_az").base;
    const c = m.bridge.begin(["tap1_az", "tap1_dist"]); c.set("tap1_az", -90); c.cancel();
    expect(m.bridge.get("tap1_az").base).toBe(before); expect(m.undoSteps()).toBe(1);
  });
  it("puts each control in its owning tab, keeps hidden ports mounted, and marks cabled tabs", () => {
    const m = mockBridge(spec);
    m.moveModulation("duck", { cables: 1 });
    const plates = platesFor("delay3d");
    for (const chosen of plates) {
      vi.stubGlobal("localStorage", { getItem: () => chosen.id });
      const html = renderToStaticMarkup(<Delay3dFace bridge={m.bridge} />);
      expect(html.match(/role="tab"/g)).toHaveLength(4);
      expect(html.match(/<div role="tabpanel"/g)).toHaveLength(4);
      expect(html.match(/hidden=""/g)).toHaveLength(3);
      expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
      expect(html.match(/pf-tab-live"/g)).toHaveLength(1);
      for (const plate of plates) {
        const panel = html.match(new RegExp(`<div role="tabpanel"[^>]*data-panel="${plate.id}"[^>]*>(.*?)</section></div>`, "s"))!;
        expect(panel, plate.id).toBeTruthy();
        expect(panel[0].slice(0, panel[0].indexOf(">"))).toContain(plate.id === chosen.id ? 'tabindex="0"' : 'hidden=""');
        for (const item of platesItems(plate)) expect(panel[1], item.param).toContain(`data-port="mock/delay3d#${item.param}"`);
      }
    }
  });
  it("keeps a fixed compact size across tabs, with four editing rows and an uncrowded listener", () => {
    const html = renderToStaticMarkup(<Delay3dFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain(`width:${DELAY3D_SIZE.width}px;height:${DELAY3D_SIZE.height}px`);
    expect(DELAY3D_SIZE.width).toBeLessThanOrEqual(960);
    expect(DELAY3D_SIZE.height).toBeLessThanOrEqual(600);
    expect(html.match(new RegExp(`height:${DELAY3D_SIZE.panel}px`, "g"))).toHaveLength(5);
    expect(html.match(/class="pf-d3-row"/g)).toHaveLength(4);
    expect(html).toContain(`viewBox="0 0 ${LISTENER.width} ${LISTENER.height}"`);
    // The square listener uses the full glass height; handle bounds reserve the kit's 4 px focus outline.
    expect(LISTENER.width).toBe(LISTENER.height);
    expect(LISTENER.far * 2).toBeGreaterThanOrEqual(LISTENER.height * 0.8);
    expect((LISTENER.far + LISTENER.handle) * 2).toBeGreaterThanOrEqual(LISTENER.height * 0.95);
    // Even zero-distance handles on neighbouring compass points have a gap rather than touching.
    const front = position(0, 0), right = position(90, 0);
    expect(Math.hypot(front.x - right.x, front.y - right.y)).toBeGreaterThan(2 * LISTENER.handle + 20);
    // Entire draggable targets stay inside the small SVG at every quadrant and distance.
    for (let az = -180; az <= 180; az += 5) for (const dist of [0, 1]) {
      const p = position(az, dist);
      expect(p.x - LISTENER.handle).toBeGreaterThanOrEqual(4);
      expect(p.x + LISTENER.handle).toBeLessThanOrEqual(LISTENER.width - 4);
      expect(p.y - LISTENER.handle).toBeGreaterThanOrEqual(4);
      expect(p.y + LISTENER.handle).toBeLessThanOrEqual(LISTENER.height - 4);
    }
  });
  it("keeps saved position rings separate from applied values and uses DSP orbit in the listener", async () => {
    const m = mockBridge(spec);
    await m.bridge.set("tap1_az", -90); await m.bridge.set("tap1_dist", 0);
    m.moveApplied("tap1_az", 45); m.moveApplied("tap1_dist", 1); m.moveApplied("orbit_az1", 90);
    const html = renderToStaticMarkup(<Delay3dFace bridge={m.bridge} />);
    const set = position(-90, 0), applied = position(90, 1);
    expect(html).toContain(`cx="${set.x}" cy="${set.y}" r="${LISTENER.handle}"`);
    expect(html).toContain('angle -90 degrees, distance 0 percent');
    expect(html).toContain(`cx="${applied.x}" cy="${applied.y}" r="3" class="pf-d3-live" data-orbit="1"`);
    expect(m.bridge.get("tap1_az").base).toBe(-90);
    expect(m.bridge.get("tap1_dist").base).toBe(0);
  });
  it("has one editable tap strip with shared headings, numbered rows, and full accessible names/ports", () => {
    const html = renderToStaticMarkup(<Delay3dFace bridge={mockBridge(spec).bridge} />);
    expect(html).not.toContain("<table");
    expect(html).not.toContain("pf-d3-summary");
    const headers = html.match(/<div class="pf-d3-columns">(.*?)<\/div>/s)![1];
    for (const label of ["Time x", "Level", "Azimuth", "Distance"]) expect(headers).toContain(`<span>${label}</span>`);
    for (let n = 1; n <= 4; n++) {
      expect(html).toMatch(new RegExp(`class="pf-d3-row-title[^\"]*">${n}</span>`));
      for (const label of ["time ×", "level", "azimuth", "distance"]) expect(html).toContain(`aria-label="Tap ${n} ${label}"`);
      for (const suffix of ["mult", "level", "az", "dist"]) expect(html).toContain(`data-port="mock/delay3d#tap${n}_${suffix}"`);
    }
    expect(DELAY3D_CSS).toMatch(/\.pf-d3-row \.pf-legend \{[^}]*font-size: 0/);
    expect(DELAY3D_CSS).not.toMatch(/\.pf-d3-row \.pf-legend \{[^}]*display: none/);
    expect(html.indexOf('class="pf-d3-ruler"')).toBeGreaterThan(html.indexOf('class="pf-d3-listener"'));
  });
  it("shows one compact sync dropdown with all permanent values and one undo step per choice", async () => {
    const m = mockBridge(spec);
    expect(TIME_SYNC_CHOICES).toHaveLength(11);
    for (let value = 0; value <= 10; value++) {
      const before = m.undoSteps(), old = m.bridge.get("sync").base;
      await commitChoice(m.bridge, "sync", value);
      expect(m.bridge.get("sync").base).toBe(value);
      expect(m.undoSteps()).toBe(before + (old === value ? 0 : 1));
      const html = renderToStaticMarkup(<TimeSync bridge={m.bridge} />);
      expect(html).toContain(`aria-label="Time sync: ${TIME_SYNC_CHOICES[value]}"`);
      expect(html).toContain('<details class="pf-d3-time-choice">');
      expect(html).toContain('data-sag-id="p:mock/delay3d#sync"');
      expect(html).toContain('data-port="mock/delay3d#sync"');
      for (const label of TIME_SYNC_CHOICES) expect(html).toContain(`>${label}</button>`);
      const face = renderToStaticMarkup(<Delay3dFace bridge={m.bridge} />);
      const ms = face.match(/<div class="pf-knob[^>]*data-param="time_ms"[^>]*>(.*?)<\/span><\/div>/s)![1];
      expect(ms.includes('aria-disabled="true"')).toBe(value !== 0);
    }
  });
  it("uses side space only for effective tap times and keeps the small hint outside the listener", async () => {
    const m = mockBridge(spec);
    await m.bridge.set("sync", 0); await m.bridge.set("time_ms", 500); await m.bridge.set("tap1_mult", 1);
    m.moveApplied("bpm", 120); m.moveApplied("time_ms", 1000); m.moveApplied("tap1_mult", 2);
    m.moveApplied("orbit_az1", 90);
    const html = renderToStaticMarkup(<Delay3dFace bridge={m.bridge} />);
    const listener = html.match(/<svg[^>]*class="pf-d3-listener".*?<\/svg>/s)![0];
    const side = html.match(/<div class="pf-d3-time-display">(.*?)<\/p><\/div>/s)![1];
    expect(listener).not.toContain("pf-d3-orbit-note");
    expect(side).toContain("Beat-grid tap time ruler");
    expect(side).toContain("pf-d3-orbit-note");
    expect(side).toContain("Filled dots show the DSP orbit");
    expect(side).toContain("Tap 1: 4.00 beats");
    expect(side.match(/data-tap-time="/g)).toHaveLength(4);
    expect(side).not.toMatch(/<button|<input|data-sag-id|data-port/);
    expect(m.bridge.get("time_ms").base).toBe(500);
    expect(m.bridge.get("tap1_mult").base).toBe(1);
    expect(DELAY3D_CSS).toContain(`height: ${LISTENER.height}px`);
    expect(DELAY3D_CSS).toMatch(/\.pf-d3-orbit-note \{[^}]*font-size: 10px/);
  });
});
