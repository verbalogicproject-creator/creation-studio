import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { readFileSync } from "node:fs";
import { mockBridge } from "../src/bridge.ts";
import { panelCabled, rememberedTab, rememberTab, tabForKey, Tabs } from "../src/kit/Tabs.tsx";

const spec = moduleSpec("wavetable", JSON.parse(readFileSync(new URL("../../../apps/web/public/wam/wavetable/descriptor.json", import.meta.url), "utf8")));
const ids = ["osc", "env", "routes"];
afterEach(() => vi.unstubAllGlobals());
describe("deck tabs", () => {
  it("automatically activates arrows with wrapping, Home and End; leaves vertical arrows and Tab alone", () => {
    expect(tabForKey(ids, "osc", "ArrowLeft")).toBe("routes");
    expect(tabForKey(ids, "routes", "ArrowRight")).toBe("osc");
    expect(tabForKey(ids, "osc", "ArrowRight")).toBe("env");
    expect(tabForKey(ids, "env", "Home")).toBe("osc");
    expect(tabForKey(ids, "osc", "End")).toBe("routes");
    for (const k of ["Tab", "ArrowUp", "ArrowDown"]) expect(tabForKey(ids, "osc", k)).toBeUndefined();
  });
  it("remembers per face, rejects stale choices, and tolerates blocked storage", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v) });
    rememberTab("wavetable", "routes");
    expect(rememberedTab("wavetable", ids)).toBe("routes");
    expect(rememberedTab("psyfx", ids)).toBe("osc");
    expect(rememberedTab("wavetable", ["osc", "env"])).toBe("osc");
    vi.stubGlobal("localStorage", { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } });
    expect(rememberedTab("wavetable", ids)).toBe("osc");
    expect(() => rememberTab("wavetable", "env")).not.toThrow();
  });
  it("links each tab/panel, has one selected tab stop and one visible panel at the same fixed height", () => {
    const m = mockBridge(spec);
    const html = renderToStaticMarkup(<Tabs bridge={m.bridge} face="wavetable" value="env" panels={ids.map((id) => ({ id, label: id, params: [], content: <p>{id}</p> }))} />);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html.match(/role="tab"[^>]*tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/role="tabpanel"/g)).toHaveLength(3);
    expect(html.match(/hidden=""/g)).toHaveLength(2);
    expect(html.match(/height:236px/g)).toHaveLength(4);
    expect(html).toContain('aria-controls=');
    expect(html).toContain('aria-labelledby=');
  });
  it("reads cable marks from modulation even when the hidden panel has no DOM port, and shows optional positive counts", () => {
    const m = mockBridge(spec);
    m.moveApplied("osc1_pos", 0.6);
    expect(panelCabled(m.bridge, ["osc1_pos"])).toBe(false);
    m.moveModulation("osc1_pos", { cables: 1 });
    const panels = [{ id: "osc", label: "Oscillator", params: ["osc1_pos"], content: null }, { id: "routes", label: "Routes", params: [], count: 3, content: null }];
    const html = renderToStaticMarkup(<Tabs bridge={m.bridge} face="wavetable" value="routes" panels={panels} />);
    expect(html.match(/pf-tab-live/g)).toHaveLength(1);
    expect(html).toContain('aria-label="3 on"');
    m.moveModulation("osc1_pos", undefined);
    expect(panelCabled(m.bridge, ["osc1_pos"])).toBe(false);
    expect(renderToStaticMarkup(<Tabs bridge={m.bridge} face="wavetable" panels={panels.map((p) => ({ ...p, count: 0 }))} />)).not.toContain("pf-tab-count");
  });
});
