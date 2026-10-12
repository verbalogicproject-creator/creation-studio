import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { moduleSpec } from "@creation-studio/synth";
import { describe, expect, it, vi } from "vitest";
import { mockBridge } from "../src/bridge.ts";
import { DrumKitFace, auditionPad, choosePadSample, clearPad, copyPad, PAD_FIELDS, padNote, padParam, waveformPath, type DrumKitMedia } from "../src/instruments/drumkit/index.ts";
import { startDrag } from "../src/kit/gestures.ts";
import { rangeOf } from "../src/kit/values.ts";
import { createGestureScope } from "../src/instruments/kick/gesture-scope.ts";

const spec = moduleSpec("drumkit", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/drumkit/descriptor.json"), "utf8")));
const make = () => mockBridge(spec);
const media: DrumKitMedia = {
  pads: () => Array.from({ length: 8 }, (_, i) => ({ name: `Sound ${i + 1}`, waveform: new Float32Array([0, 0.25, -0.75, 1, -1, 0.1, 0]) })),
  subscribe: () => () => {},
};

describe("Drum Kit face", () => {
  it("puts eight sample waveforms on the glass and the selected pad's controls on the deck", () => {
    const html = renderToStaticMarkup(<DrumKitFace bridge={make().bridge} media={media} />);
    expect(html).toContain('data-face="drumkit"');
    expect(html).toContain('aria-label="Eight drum pads with sample waveforms"');
    expect(html.match(/data-pad=/g)).toHaveLength(8);
    expect(html.match(/class="pf-drumkit-wave-path"/g)).toHaveLength(8);
    expect(html).toContain('data-selected-pad="1"');
    expect(html).toContain('aria-label="Pad 1 sound"');
    expect(html).toContain("Audition keys");
    expect(html).not.toContain("<select"); expect(html).not.toContain("·");
    expect(html.replace(/<[^>]*>/g, " ").match(/\b[A-Z]{2,}\b/g) ?? []).toEqual([]);
  });
  it("exposes exactly the selected pad's real ports and the global accent", () => {
    const html = renderToStaticMarkup(<DrumKitFace bridge={make().bridge} />);
    const ports = [...html.matchAll(/data-port="([^"]+)"/g)].map((p) => p[1]!.split("#")[1]!);
    expect(new Set(ports)).toEqual(new Set([...PAD_FIELDS.map((f) => padParam(1, f)), "accent_gain"]));
    for (const port of ports) expect(spec.params.find((p) => p.name === port)?.caps.editable).toBe(true);
    for (let pad = 1; pad <= 8; pad++) for (const field of PAD_FIELDS) expect(spec.params.find((p) => p.name === padParam(pad, field))?.caps.editable).toBe(true);
  });
  it("shows unavailable media honestly and disables Sample without a picker", () => {
    const html = renderToStaticMarkup(<DrumKitFace bridge={make().bridge} />);
    expect(html.match(/waveform unavailable/g)).toHaveLength(8);
    expect(html.match(/Waveform unavailable/g)).toHaveLength(8);
    expect(html).not.toContain('class="pf-drumkit-wave-path"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Sample<\/button>/);
    for (const action of ["Copy", "Clear", "Play pad"]) expect(html).toContain(`>${action}</button>`);
  });
  it("shows set and applied region values without overwriting the saved region", () => {
    const m = make(); m.moveApplied("pad1/start", 0.25); m.moveApplied("pad1/end", 0.75);
    const html = renderToStaticMarkup(<DrumKitFace bridge={m.bridge} media={media} />);
    expect(html).toContain("Set 0 % to 100 %"); expect(html).toContain(", applied 25 % to 75 %");
    expect(html.match(/pf-drumkit-region is-applied/g)).toHaveLength(2);
    expect(m.bridge.get("pad1/start").base).toBe(0); expect(m.undoSteps()).toBe(0);
  });
});

describe("Drum Kit waveform maths", () => {
  it("does not fabricate a waveform for missing samples", () => {
    expect(waveformPath(undefined)).toBeUndefined(); expect(waveformPath([])).toBeUndefined();
  });
  it("preserves a short transient of either polarity when reducing samples to pixel buckets", () => {
    const samples = new Float32Array(4096); samples[3] = 1; samples[4] = -1;
    const trace = waveformPath(samples, 8, 54)!;
    expect(trace).toContain("M2.00,2.00 L2.00,52.00");
    expect(trace.match(/M/g)).toHaveLength(4);
    expect(trace).not.toMatch(/NaN|Infinity/);
  });
  it("clamps sample values and ignores non-finite inputs", () => {
    expect(waveformPath([Infinity, NaN, 8, -8], 8, 54)).not.toMatch(/NaN|Infinity/);
    expect(waveformPath([8, -8], 8, 54)).toContain("2.00");
    expect(waveformPath([0], 8, 54)).toBe("M2.00,27.00 L2.00,27.00");
  });
});

describe("Drum Kit gestures and actions", () => {
  it("abandons the old pad's knob drag when its deck is removed", async () => {
    const m = make(), scope = createGestureScope(m.bridge), param = padParam(1, "tune");
    const drag = startDrag(scope.bridge, param, rangeOf(spec.params.find((p) => p.name === param)!));
    drag.move(20); scope.cancel(); expect(await drag.end()).toBe(false);
    expect(m.bridge.get(param).gesture).toBeUndefined(); expect(m.bridge.get(param).base).toBe(0); expect(m.undoSteps()).toBe(0);
  });
  it.each(Array.from({ length: 8 }, (_, i) => i + 1))("edits pad %s's deck parameter in one undo and cancels without undo", async (pad) => {
    const m = make(), param = padParam(pad, "tune"), range = rangeOf(spec.params.find((p) => p.name === param)!);
    const drag = startDrag(m.bridge, param, range); drag.move(20); drag.move(20);
    expect(m.undoSteps()).toBe(0); expect(await drag.end()).toBe(true); expect(m.undoSteps()).toBe(1);
    const before = m.bridge.get(param).base, cancelled = startDrag(m.bridge, param, range); cancelled.move(50); cancelled.cancel();
    expect(m.bridge.get(param).base).toBe(before); expect(m.undoSteps()).toBe(1);
    for (let other = 1; other <= 8; other++) if (other !== pad) expect(m.bridge.get(padParam(other, "tune")).base).toBe(0);
  });
  it("makes each copy and clear exactly one action, using zero-based song slots", async () => {
    const m = make(), steps: unknown[] = [];
    m.bridge.action = vi.fn((name, payload) => { steps.push({ name, payload }); return true; });
    expect(await copyPad(m.bridge, 1, 8)).toBe(true); expect(steps).toHaveLength(1);
    expect(await clearPad(m.bridge, 8)).toBe(true); expect(steps).toHaveLength(2);
    expect(steps).toEqual([{ name: "pad-copy", payload: { from: 0, to: 7 } }, { name: "pad-clear", payload: { pad: 7 } }]);
    expect(copyPad(m.bridge, 1, 1)).toBe(false); expect(copyPad(m.bridge, 0, 8)).toBe(false); expect(clearPad(m.bridge, 9)).toBe(false);
    expect(steps).toHaveLength(2); expect(m.undoSteps()).toBe(0);
  });
  it("forwards a host sample payload once, while cancelled or unavailable pickers make no action", async () => {
    const m = make(), action = vi.fn(() => true); m.bridge.action = action;
    const payload = { pad: 3, asset: { id: "host-sample" } }, picker = vi.fn(async () => payload);
    expect(await choosePadSample(m.bridge, 4, { ...media, samplePayload: picker })).toBe(true);
    expect(picker).toHaveBeenCalledWith(3); expect(action).toHaveBeenCalledExactlyOnceWith("pad-sample", payload);
    expect(await choosePadSample(m.bridge, 4, media)).toBe(false);
    expect(await choosePadSample(m.bridge, 4, { ...media, samplePayload: async () => undefined })).toBeUndefined();
    expect(action).toHaveBeenCalledTimes(1);
  });
  it("propagates a refused action and releases audition without any undo", async () => {
    const m = make();
    expect(await clearPad(m.bridge, 1)).toBe(false);
    expect(await copyPad(m.bridge, 1, 2)).toBe(false);
    for (let pad = 1; pad <= 8; pad++) { const release = auditionPad(m.bridge, pad); release(); release(); expect(padNote(pad)).toBe(35 + pad); }
    expect(m.auditions).toHaveLength(16); expect(m.auditions[0]).toEqual({ kind: "on", note: 36, velocity: 100 }); expect(m.auditions[15]).toEqual({ kind: "off", note: 43 });
    expect(m.undoSteps()).toBe(0);
    m.bridge.capabilities.audition = false; auditionPad(m.bridge, 1)(); expect(m.auditions).toHaveLength(16);
  });
});
