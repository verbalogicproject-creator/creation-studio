import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { bridgeContract, mockBridge } from "../src/bridge.ts";
import { PresetStrip } from "../src/kit/PresetStrip.tsx";
import { filterPresets, PresetList, PresetSave } from "../src/kit/PresetList.tsx";
const spec = moduleSpec("comp", JSON.parse(readFileSync(new URL("../../../apps/web/public/wam/comp/descriptor.json", import.meta.url), "utf8")));

describe("user presets on the mock bridge", () => {
  it("passes the bridge contract including management", async () => {
    expect(await bridgeContract(() => mockBridge(spec))).toEqual([]);
  });
  it("saves a snapshot, applies it, renames and removes without changing factory presets", async () => {
    const { bridge } = mockBridge(spec, { presets: [{ id: "factory", name: "Glue", params: {} }] });
    bridge.set("threshold", -30);
    const saved = await bridge.presets.save!("My comp", ["warm"]);
    bridge.set("threshold", -10);
    expect(bridge.presets.apply(saved.id)).toBe(true);
    expect(bridge.get("threshold").base).toBe(-30);
    expect(bridge.presets.list()).toContainEqual(saved);
    expect(await bridge.presets.rename!(saved.id, "New name")).toBe(true);
    expect(bridge.presets.list()[1]?.name).toBe("New name");
    expect(await bridge.presets.remove!(saved.id)).toBe(true);
    expect(bridge.presets.apply(saved.id)).toBe(false);
    expect(await bridge.presets.rename!("factory", "Bad")).toBe(false);
    expect(await bridge.presets.remove!("factory")).toBe(false);
  });
});

describe("preset kit server rendering", () => {
  it("renders Save, a clickable name well, grouped library, current mark and user controls", () => {
    const { bridge } = mockBridge(spec, { presets: [{ id: "f", name: "Glue", params: {} }] });
    const saved = bridge.presets.save!("Mine", ["warm"]);
    const strip = renderToStaticMarkup(<PresetStrip bridge={bridge} />);
    expect(strip).toContain('aria-label="Save as preset…"');
    expect(strip).toContain('aria-haspopup="dialog"');
    const list = renderToStaticMarkup(<PresetList list={bridge.presets.list()} current={(saved as { id: string }).id} onApply={() => {}} onRename={() => {}} onRemove={() => {}} onClose={() => {}} />);
    expect(list.indexOf(">Yours<")).toBeLessThan(list.indexOf(">Factory<"));
    expect(list).toContain('aria-current="true"');
    expect(list).toContain('aria-label="Rename Mine"');
    expect(list).not.toContain('aria-label="Rename Glue"');
    const save = renderToStaticMarkup(<PresetSave busy={false} onSave={() => {}} onClose={() => {}} />);
    expect(save).toContain('maxLength="60"');
    expect(save).toContain("Cancel");
    for (const html of [strip, list, save]) { expect(html).not.toMatch(/<select/i); expect(html).not.toContain("·"); }
  });
  it("filters by name and all selected fixed tags", () => {
    const list = [{ id: "a", name: "Warm glue", tags: ["warm", "bus"], origin: "user" as const }, { id: "b", name: "Warm air", tags: ["warm"], origin: "factory" as const }];
    expect(filterPresets(list, " GLUE ", ["warm", "bus"])).toEqual([list[0]]);
    expect(filterPresets(list, "air", ["bus"])).toEqual([]);
  });
});
