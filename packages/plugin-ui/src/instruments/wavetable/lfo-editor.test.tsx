import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge } from "../../bridge.ts";
import { LfoEditor } from "./LfoEditor.tsx";
import { lfoPreset, type LfoTableView } from "./lfo-model.ts";
const spec = moduleSpec("wavetable", JSON.parse(readFileSync(new URL("../../../../../apps/web/public/wam/wavetable/descriptor.json", import.meta.url), "utf8")));

describe("the saved-cycle LFO editor", () => {
  it("draws saved points for the chosen LFO with stable actions and keyboard instructions", () => {
    const bridge = mockBridge(spec, { address: "test/wt" }).bridge;
    (bridge.table as LfoTableView).lfoShape = (lfo) => lfo === 3 ? lfoPreset("Triangle") : undefined;
    bridge.set("lfo3_shape", 5);
    const html = renderToStaticMarkup(<LfoEditor bridge={bridge} lfo={3} />);
    expect(html).toContain('data-sag-id="c:face.lfo.draw:test/wt#3"');
    expect(html).toContain('aria-label="LFO 3 one-cycle shape"');
    expect(html).toContain('role="group" tabindex="0"');
    expect(html.match(/<circle /g)).toHaveLength(3);
    expect(html).toContain('cx="160" cy="0"');
    expect(html).toContain("Shift: steps"); expect(html).toContain("Delete, H.");
    expect(html).not.toContain('aria-disabled="true"');
    expect(html).not.toContain("playhead");
  });
  it("does not enable writes when the host cannot provide the current saved shape", () => {
    const bridge = mockBridge(spec).bridge;
    const html = renderToStaticMarkup(<LfoEditor bridge={bridge} lfo={1} />);
    expect(html).toContain("Shape editing unavailable in this host.");
    expect(html).toContain('aria-disabled="true"');
    expect(html).toMatch(/disabled="">Shapes/);
  });
});
