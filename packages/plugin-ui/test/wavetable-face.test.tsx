import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bendPhase, moduleSpec, WT_MOD_TARGETS } from "@creation-studio/synth";
import { mockBridge } from "../src/bridge.ts";
import { WavetableFace, beginStackDrag, pickTable, frameAt, warpedFrame, readFrame, routesOn } from "../src/instruments/wavetable/index.ts";
import { WAVETABLE_LAYOUT } from "../src/layouts/instruments.ts";
import { STATES } from "../src/kit/state.ts";

const spec = moduleSpec("wavetable", JSON.parse(readFileSync(new URL("../../../apps/web/public/wam/wavetable/descriptor.json", import.meta.url), "utf8")));
const tabs = ["osc", "tone", "env", "lfo", "routes", "voice"];
afterEach(() => vi.unstubAllGlobals());
const render = (bridge = mockBridge(spec, { address: "a" }).bridge) => renderToStaticMarkup(<WavetableFace bridge={bridge} />);

describe("the Wavetable face", () => {
  for (const id of tabs) it(`renders with ${id} selected and every descriptor port reachable without inventing a control`, () => {
    vi.stubGlobal("localStorage", { getItem: () => id, setItem() {} });
    const html = render();
    expect(html).toContain('data-face="wavetable"');
    expect(html).toMatch(new RegExp(`role="tabpanel"[^>]*data-panel="${id}" tabindex="0"`));
    const ports = [...html.matchAll(/data-port="a#([^"]+)"/g)].map((m) => m[1]!);
    const placed = spec.params.filter((p) => p.caps.editable && !p.caps.noteDriven && !p.caps.hostOwned && !p.caps.readOnly).map((p) => p.name);
    expect([...new Set(ports)].sort()).toEqual(placed.sort());
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
    expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\b[A-Z]{4,}\b/);
    expect(html).toContain('aria-label="Audition keys"');
    expect(html).toContain("What you hear: the frame, after the warp");
    expect(html).toContain('aria-label="Macros and output"');
  });
  it("keeps the inactive oscillator mounted but hidden, and uses the layout as its only control inventory", () => {
    const html = render();
    expect(html).toMatch(/data-plate="oscillator-1"><div/);
    expect(html).toMatch(/data-plate="oscillator-2" hidden=""/);
    const ports = [...html.matchAll(/data-port="a#([^"]+)"/g)].map((m) => m[1]!);
    const layout = WAVETABLE_LAYOUT.plates.flatMap((p) => p.items?.map((i) => i.param) ?? []);
    expect([...new Set(ports)].sort()).toEqual([...new Set(layout)].sort());
    expect(html).not.toContain('a#bpm');
  });
  it("draws actual frames, raw/warped traces, a patina route range, and applied beside set", async () => {
    const m = mockBridge(spec, { address: "a" });
    await m.bridge.set("osc1_pos", 0.3);
    await m.bridge.set("mod1_source", 2);
    await m.bridge.set("mod1_target", WT_MOD_TARGETS.indexOf("osc1_pos"));
    await m.bridge.set("mod1_depth", 0.2);
    m.moveApplied("osc1_pos", 0.4);
    const html = render(m.bridge);
    expect(html.match(/class="pf-wt-frame/g)).toHaveLength(16);
    expect(html).toContain('class="pf-wt-current"');
    expect(html).toContain('class="pf-wt-live"');
    expect(html).toContain('class="pf-wt-raw"');
    expect(html).toContain('class="pf-wt-wave"');
    expect(html).toContain('class="pf-wt-frame is-mod"');
    expect(html).toContain("Set 30 %");
    expect(html).toContain(", applied 40 %");
    expect(html).toContain("Range 10 to 50 %");
    expect(html).toContain('aria-label="1 on"');
    expect(html).toContain('class="pf-tab-live"');
  });
  it("keeps the face usable without table/media support, and offers no tool seam when the host omits it", () => {
    const b = mockBridge(spec).bridge; delete b.table;
    const html = render(b);
    expect(html).toContain("Table unavailable");
    expect(html).toContain("Frames unavailable");
    expect(html).toMatch(/pf-wt-table[^>]*disabled/);
    expect(html).not.toContain("Edit tables");
  });
  it("does not invent a post-FM waveform from a static frame", async () => {
    const m = mockBridge(spec); await m.bridge.set("osc1_warp", 5);
    const html = render(m.bridge);
    expect(html).not.toContain('class="pf-wt-wave"');
    expect(html).toContain("Modulated waveform needs the other oscillator and a played note");
  });
  for (const state of STATES) it(`passes the face state matrix in ${state}`, () => {
    const html = renderToStaticMarkup(<WavetableFace bridge={mockBridge(spec).bridge} state={state} />);
    expect(html).toContain(`data-state="${state}"`);
    expect(html).toContain(`is-${state}`);
    expect(html).toContain("Wavetable");
    if (state === "disabled") expect(html).toContain('aria-disabled="true"');
  });
});

describe("the glass edits use the bridge", () => {
  it("makes one undo step for a multi-move stack drag, no step for a click or cancellation, and binds the selected oscillator", async () => {
    const m = mockBridge(spec);
    const drag = beginStackDrag(m.bridge, 2); drag.move(20); drag.move(30); drag.move(10);
    expect(m.bridge.get("osc2_pos").gesture).toBeCloseTo(0.3);
    expect(m.bridge.get("osc1_pos").gesture).toBeUndefined();
    expect(m.undoSteps()).toBe(0); expect(await drag.end()).toBe(true); expect(m.undoSteps()).toBe(1);
    const cancel = beginStackDrag(m.bridge, 2); cancel.move(30); cancel.cancel();
    expect(m.bridge.get("osc2_pos").base).toBeCloseTo(0.3); expect(m.undoSteps()).toBe(1);
    expect(await beginStackDrag(m.bridge, 2).end()).toBe(false); expect(m.undoSteps()).toBe(1);
  });
  it("picks a table with precisely one data action and one undo, changes only the chosen oscillator, and notifies subscribers", async () => {
    const m = mockBridge(spec), fn = vi.fn(); const off = m.bridge.table!.subscribe(fn);
    expect(await pickTable(m.bridge, 2, "factory:sine")).toBe(true);
    expect(m.tableActions).toEqual([{ name: "table", payload: { osc: 2, ref: "factory:sine" } }]);
    expect(m.undoSteps()).toBe(1); expect(fn).toHaveBeenCalledTimes(1);
    expect(m.bridge.table!.frames(2)).toHaveLength(1); expect(m.bridge.table!.frames(1)).toHaveLength(32);
    expect(m.bridge.table!.name(2)).toBe("Sine"); off();
    expect(await pickTable(m.bridge, 1, "factory:missing")).toBe(false); expect(m.undoSteps()).toBe(1);
  });
  it("updates port modulation and marks when a route is edited or removed, including negative/bipolar ranges", async () => {
    const m = mockBridge(spec), fn = vi.fn(); m.bridge.subscribe(fn);
    await m.bridge.set("osc1_pos", 0.5);
    await m.bridge.set("mod1_source", 2); await m.bridge.set("mod1_target", WT_MOD_TARGETS.indexOf("osc1_pos"));
    await m.bridge.set("mod1_depth", -0.2);
    expect(m.bridge.get("osc1_pos").modulation).toEqual({ cables: 1, range: [0.3, 0.7] });
    expect(fn.mock.calls.at(-1)![0]).toContain("osc1_pos");
    expect(routesOn(m.bridge)).toBe(1);
    await m.bridge.set("mod1_source", 0); expect(m.bridge.get("osc1_pos").modulation).toBeUndefined(); expect(routesOn(m.bridge)).toBe(0);
  });
});

describe("table drawing follows oscillator contracts", () => {
  const a = Float32Array.from({ length: 128 }, (_, i) => Math.sin(i * Math.PI * 2 / 128));
  const b = Float32Array.from(a, (v) => -v);
  it("interpolates endpoints, wraps phase within a frame and blends adjacent frames", () => {
    expect(readFrame(a, 0.25)).toBeCloseTo(1); expect(readFrame(a, 1.25)).toBeCloseTo(1);
    expect(frameAt([a, b], 0)[64]).toBeCloseTo(1); expect(frameAt([a, b], 1)[64]).toBeCloseTo(-1);
    expect(Math.max(...frameAt([a, b], 0.5).map(Math.abs))).toBeLessThan(1e-7);
  });
  it("uses engine bend/PWM/sync/mirror phase rules, and quantises position rather than amplitude", () => {
    expect(warpedFrame([a], 0, 1, 0.5)[64]).toBeCloseTo(readFrame(a, bendPhase(0.25, 0.5)), 4);
    expect(warpedFrame([a], 0, 2, 0.2)[32]).toBeCloseTo(readFrame(a, 0.125 * 4), 4);
    expect(warpedFrame([a], 0, 3, 1)[64]).toBeCloseTo(readFrame(a, 0.25 * 0.5 / 0.95), 4);
    expect(warpedFrame([a], 0, 4, 1)[64]).toBeCloseTo(readFrame(a, 0.5), 4);
    expect(warpedFrame([a, b], 0.4, 6, 1)[64]).toBeCloseTo(1);
    expect(warpedFrame([a, b], 0.4, 6, 0)[64]).toBeCloseTo(0.2);
  });
});

it("the band sums native matrix reach with the external cable range before clipping", async () => {
  const m = mockBridge(spec);
  await m.bridge.set("osc1_pos", 0.5);
  await m.bridge.set("mod1_source", 2); await m.bridge.set("mod1_target", WT_MOD_TARGETS.indexOf("osc1_pos")); await m.bridge.set("mod1_depth", 0.2);
  m.moveModulation("osc1_pos", { cables: 1, range: [0.5, 0.7] });
  const mod = m.bridge.get("osc1_pos").modulation!;
  expect(mod.cables).toBe(2); expect(mod.range![0]).toBeCloseTo(0.3); expect(mod.range![1]).toBeCloseTo(0.9);
});

it("W4 exposes phase, random phase, bar divisions and anchors through real ports", async () => {
  const m = mockBridge(spec, { address: "a" });
  const html = render(m.bridge);
  for (const name of ["osc1_phase", "osc2_phase", "osc1_rand_phase", "osc2_rand_phase", ...[1, 2, 3, 4].flatMap((n) => [`lfo${n}_bars`, `lfo${n}_anchor`])]) expect(html).toContain(`a#${name}`);
  for (const warp of [10, 11]) {
    await m.bridge.set("osc1_warp", warp);
    const modulated = render(m.bridge);
    expect(modulated).toContain("Modulated waveform needs the other oscillator and a played note");
    expect(modulated).not.toContain('class="pf-wt-wave"');
  }
  const waves = [7, 8, 9, 12, 13, 14, 15, 16].map((warp) => warpedFrame([Float32Array.from({ length: 128 }, (_, i) => Math.sin(2 * Math.PI * i / 128))], 0, warp, .7));
  expect(waves.every((wave) => wave.every(Number.isFinite))).toBe(true);
});
