import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moduleSpec, type VoiceState } from "@creation-studio/synth";
import { mockBridge } from "../src/bridge.ts";
import { WavetableFace } from "../src/instruments/wavetable/WavetableFace.tsx";
import { PsyFxFace } from "../src/instruments/psyfx/PsyFxFace.tsx";
import { trace } from "../src/instruments/wavetable/model.ts";

const readback = vi.hoisted(() => ({ state: undefined as VoiceState | undefined }));
// Exercise the faces' rendering from the subscription boundary without a browser.
vi.mock("../src/kit/voice.ts", () => ({ useVoiceFeed: () => readback.state }));
const spec = (id: string) => moduleSpec(id, JSON.parse(readFileSync(new URL(`../../../apps/web/public/wam/${id}/descriptor.json`, import.meta.url), "utf8")));
afterEach(() => { readback.state = undefined; vi.unstubAllGlobals(); });

describe("engine-fed faces", () => {
  it("draws the received FM cycle and keeps the dashed raw reference, returning to it at silence", () => {
    const bridge = mockBridge(spec("wavetable")).bridge;
    bridge.set("osc1_warp", 5);
    const cycle = Float32Array.from({ length: 256 }, (_, i) => Math.sin(i / 256 * Math.PI * 2 + 0.8 * Math.sin(i / 256 * Math.PI * 4)));
    readback.state = { kind: "wavetable", active: true, songFrame: 1600, note: 69,
      oscillators: [{ position: 0.7, cycle }, { position: 0, cycle: undefined }] };
    const html = renderToStaticMarkup(<WavetableFace bridge={bridge} />);
    expect(html).toContain(`class="pf-wt-wave" d="${trace(cycle, 14, 150, 272, 78)}"`);
    expect(html).toContain('class="pf-wt-raw"'); expect(html).toContain("Played note 69: after warp and FM");
    readback.state = { ...readback.state, active: false, note: undefined };
    const silent = renderToStaticMarkup(<WavetableFace bridge={bridge} />);
    expect(silent).toContain('class="pf-wt-raw"'); expect(silent).not.toContain('class="pf-wt-wave"');
    expect(silent).not.toContain("Played note");
  });
  it("marks the engine's sequencer step even without a held face key, and clears when unavailable or off", () => {
    vi.stubGlobal("localStorage", { getItem: () => "seq", setItem() {} });
    const bridge = mockBridge(spec("psyfx")).bridge;
    readback.state = { kind: "psyfx", active: true, songFrame: 48000, note: 60, enabled: true, step: 2,
      lanes: { pitch: 2, filter: 0.3, fx: 0.7, gate: 1, prob: 1 }, passed: true };
    const render = () => renderToStaticMarkup(<PsyFxFace bridge={bridge} />);
    const html = render(); expect(html.match(/is-playing/g)).toHaveLength(1);
    expect(html).toMatch(/pf-fx-cell is-rest is-playing[^>]*role="slider"[^>]*aria-label="Pitch step 3"/);
    readback.state = { ...readback.state, enabled: false }; expect(render()).not.toContain("is-playing");
    readback.state = undefined; expect(render()).not.toContain("is-playing");
  });
});
