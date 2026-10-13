import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec, WT_MOD_TARGETS } from "@creation-studio/synth";
import { mockBridge } from "../../bridge.ts";
import { ModChip, ModulationContext, Knob, startDrag, rangeOf } from "../../kit/index.ts";
import { activeRoute, matrixModulation, matrixSlots, MOD_SOURCES, routesFor, writeRoute, reorderRoutes } from "./matrix-model.ts";
import { MatrixCurve } from "./MatrixCurve.tsx";
const spec = moduleSpec("wavetable", JSON.parse(fs.readFileSync(new URL("../../../../../apps/web/public/wam/wavetable/descriptor.json", import.meta.url), "utf8")));

describe("source-to-knob route gestures", () => {
  it("makes exactly one undo step for all route members, chooses the next free slot, and clears stale slot state", async () => {
    const m = mockBridge(spec), model = matrixModulation(m.bridge, () => {});
    await m.bridge.set("mod1_curve", -.7); await m.bridge.set("mod1_aux_source", 4); const before = m.undoSteps();
    expect(await model.add(2, "filter_cutoff")).toBe(true);
    expect(m.undoSteps()).toBe(before + 1);
    expect(m.bridge.get("mod1_depth").base).toBe(.5); expect(m.bridge.get("mod1_bipolar").base).toBe(1);
    expect(m.bridge.get("mod1_curve").base).toBe(0); expect(m.bridge.get("mod1_aux_source").base).toBe(0);
    expect(await model.add(1, "filter_cutoff")).toBe(true); expect(m.bridge.get("mod2_bipolar").base).toBe(0);
    expect(routesFor(m.bridge, "filter_cutoff").map((r) => r.source.id)).toEqual([2, 1]);
    expect(m.bridge.get("filter_cutoff").modulation?.cables).toBe(2);
  });
  it("fills 16 slots, refuses a full matrix or illegal source/target without an undo step, removes and reuses one", async () => {
    const m = mockBridge(spec), model = matrixModulation(m.bridge, () => {});
    for (let i = 0; i < 16; i++) expect(await model.add(7, "osc1_pos")).toBe(true);
    expect(matrixSlots(m.bridge)).toHaveLength(16); expect(activeRoute(m.bridge, 16)).toBe(true);
    expect(await model.add(7, "osc1_pos")).toBe(false); expect(await model.add(99, "osc1_pos")).toBe(false); expect(await model.add(7, "bpm")).toBe(false); expect(m.undoSteps()).toBe(16);
    await routesFor(m.bridge, "osc1_pos")[8]!.remove(); expect(m.undoSteps()).toBe(17);
    expect(await model.add(4, "osc1_pos")).toBe(true); expect(m.bridge.get("mod9_source").base).toBe(4);
  });
  it("newest-route depth drags cancel or commit once and leave the knob's saved value alone", async () => {
    const m = mockBridge(spec), model = matrixModulation(m.bridge, () => {});
    await model.add(2, "osc1_pos"); await model.add(4, "osc1_pos");
    const route = routesFor(m.bridge, "osc1_pos").at(-1)!, range = rangeOf(spec.params.find((p) => p.name === route.depthParam)!);
    const d = startDrag(m.bridge, route.depthParam, range); d.move(-20); d.move(-20); await d.end();
    expect(m.undoSteps()).toBe(3); expect(m.bridge.get(route.depthParam).base).toBeCloseTo(.1); expect(m.bridge.get("osc1_pos").base).toBe(0);
    const cancel = startDrag(m.bridge, route.depthParam, range); cancel.move(30); cancel.cancel(); expect(m.undoSteps()).toBe(3); expect(m.bridge.get(route.depthParam).gesture).toBeUndefined();
    expect(await writeRoute(m.bridge, 17, { source: 2 })).toBe(false);
  });
  it("renders one ring per source, uses applied source read-back, and exposes curve keyboard controls", async () => {
    const m = mockBridge(spec), model = matrixModulation(m.bridge, () => {});
    await m.bridge.set("osc1_pos", .5); await model.add(2, "osc1_pos"); await model.add(2, "osc1_pos"); await model.add(4, "osc1_pos");
    m.moveApplied("mod_value_lfo1", -.32);
    const html = renderToStaticMarkup(<ModulationContext.Provider value={model}><ModChip bridge={m.bridge} source={MOD_SOURCES[1]!} /><Knob bridge={m.bridge} param="osc1_pos" /><MatrixCurve bridge={m.bridge} slot={1} /></ModulationContext.Provider>);
    expect(html.match(/class="pf-source-ring"/g)).toHaveLength(2); expect(html).toContain("-0.32"); expect(html).toContain('draggable="true"'); expect(html).toContain('aria-label="Route 1 curve"');
    expect(html).toContain('data-mod-route-count="3"');
    expect(WT_MOD_TARGETS).toContain("env3_curve_a"); expect(WT_MOD_TARGETS).toContain("mod16_depth");
  });
  it("keeps reused slots newest and reorders the table without changing route IDs or undo history", async () => {
    const m = mockBridge(spec), model = matrixModulation(m.bridge, () => {});
    await model.add(2, "osc1_pos"); await model.add(4, "osc1_pos"); await routesFor(m.bridge, "osc1_pos")[0]!.remove(); await model.add(7, "osc1_pos");
    expect(routesFor(m.bridge, "osc1_pos").at(-1)!.slot).toBe(1);
    expect(reorderRoutes([1, 2, 3], 3, 1)).toEqual([3, 1, 2]); expect(reorderRoutes([1, 2, 3], 1, 3)).toEqual([2, 3, 1]);
    expect(reorderRoutes([1, 2, 3], 7, 1)).toEqual([1, 2, 3]); expect(m.undoSteps()).toBe(4);
  });
  it("aux-aware range and bypass read-back update also for slots 9–16", async () => {
    const m = mockBridge(spec); await m.bridge.set("osc1_pos", .5);
    await writeRoute(m.bridge, 16, { source: 4, target: WT_MOD_TARGETS.indexOf("osc1_pos"), depth: .4, aux_source: 7, aux_depth: -.5 });
    expect(m.bridge.get("osc1_pos").modulation).toEqual({ cables: 1, range: [.3, .5] });
    await m.bridge.set("mod16_bypass", 1); expect(m.bridge.get("osc1_pos").modulation).toBeUndefined();
  });
});
