import { useContext } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useSongBeat } from "../pages/Synth/parts/ShapeEditor.tsx";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { moduleSpec, type NodeAddress } from "@creation-studio/synth";
import { checkAB } from "../../../../packages/plugin-ui/src/kit/PresetStrip.tsx";
import { frameAddress } from "./plugin/PluginFrame.tsx";
import { cableTargetAddress } from "./panels/model.ts";
import { toolChannels } from "./tools/model.ts";
import { headNode, instrumentLabel } from "../pages/Synth/params.ts";
import { createSynthStore } from "../pages/Synth/store.ts";
import { psyTemplate } from "../pages/Synth/template.ts";
import { engineTargetOf, studioBridge, type BridgeEngine } from "../pages/Synth/pluginbridge.ts";
import { watchPlayhead } from "../pages/Synth/parts/RollView.tsx";
import { PanelVisibility, panelPolling, useTrace } from "../pages/Synth/parts/ModulatorPanel.tsx";

const effects = vi.hoisted(() => [] as (() => void | (() => void))[]);
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useEffect: (effect: () => void | (() => void)) => { effects.push(effect); },
}));

const spec = (id: string) => moduleSpec(id, JSON.parse(readFileSync(new URL(`../../public/wam/${id}/descriptor.json`, import.meta.url), "utf8")));
const engine: BridgeEngine = { live() {}, touch() {}, applied: async () => undefined, ready: () => true };

it("DK4 #6: a recall after module removal returns refusal to the strip, including an unchanged slot", async () => {
  const store = createSynthStore(psyTemplate());
  const channel = store.getState().song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: headNode(channel)!.id };
  const bound = studioBridge(address, spec("psybass"), { store, engine });
  try {
    bound.bridge.presets.ab("store-a");
    expect(store.getState().edit("remove instrument", [{ op: "update", coll: "channels", id: channel.id, patch: { instrument: undefined } }])).toBe(true);
    const before = store.getState().undoStack.length;
    const result = bound.bridge.presets.ab("recall-a");
    expect(result).toBe(false);
    await expect(checkAB(result)).rejects.toThrow("This preset could not be opened.");
    expect(store.getState().undoStack).toHaveLength(before);
  } finally { bound.dispose(); }
});

it("DK4 #8: hiding an editor removes polling, and stopping transport changes the fast clock to slow seek updates", () => {
  vi.useFakeTimers();
  try {
    const read = vi.fn();
    let stop = watchPlayhead(read, true, true);
    expect(read).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(180);
    expect(read).toHaveBeenCalledTimes(3);
    stop?.();
    stop = watchPlayhead(read, false, true);
    vi.advanceTimersByTime(1000);
    expect(read).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
    stop = watchPlayhead(read, true, false);
    expect(read).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(399);
    expect(read).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(1);
    expect(read).toHaveBeenCalledTimes(5);
    stop?.();
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it("DK4 #9: minimising a panel prevents the real Shape RAF and modulator interval effects from starting", () => {
  const interval = vi.fn(() => 1), frame = vi.fn(() => 2);
  vi.stubGlobal("window", { setInterval: interval, clearInterval: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn() });
  vi.stubGlobal("requestAnimationFrame", frame);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  function Loops({ playing }: { playing: boolean }) {
    const active = panelPolling(useContext(PanelVisibility), playing);
    useTrace("channel", "lfo", active);
    useSongBeat(active);
    return null;
  }
  try {
    for (const [visible, playing] of [[false, true], [true, false], [true, true]]) {
      effects.length = 0; interval.mockClear(); frame.mockClear();
      renderToStaticMarkup(<PanelVisibility value={visible}><Loops playing={playing} /></PanelVisibility>);
      const cleanups = effects.map((effect) => effect());
      expect(interval).toHaveBeenCalledTimes(visible && playing ? 1 : 0);
      expect(frame).toHaveBeenCalledTimes(visible && playing ? 1 : 0);
      for (const cleanup of cleanups) cleanup?.();
    }
  } finally { effects.length = 0; vi.unstubAllGlobals(); }
});

it("DK4 #12: frame, engine, cable modulation and tool/rack checks resolve the root after preceding modulators", () => {
  const song = psyTemplate();
  const channel = song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  const root = headNode(channel)!;
  channel.instrument!.nodes.unshift({ id: "leading-lfo", module: { id: "lfo", version: "0.1.0" }, state: { params: {}, data: {} }, bypass: false });
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: root.id };
  const target = { kind: "instrument" as const, channel: channel.id, param: "cutoff" };
  song.connections.push({ id: "root-cable", source: { kind: "song", ref: "beat" }, target, min: 40, max: 8000, mode: "set", curve: "linear", on: true, depth: 1, invert: false, smoothMs: 0 });
  expect(frameAddress(song, { type: "instrument", ref: { kind: "channel", id: channel.id } })).toEqual(address);
  expect(cableTargetAddress(song, target)).toEqual(address);
  expect(engineTargetOf(song, address, "cutoff")?.key).toBe(`${channel.id}/${root.id}`);
  expect(engineTargetOf(song, { ...address, node: "leading-lfo" }, "rate_hz")?.key).toBe(`${channel.id}/leading-lfo`);
  expect(instrumentLabel(channel)).toBe("Psy Bass");
  const bound = studioBridge(address, spec("psybass"), { store: createSynthStore(song), engine });
  try { expect(bound.bridge.get("cutoff").modulation?.cables).toBe(1); }
  finally { bound.dispose(); }
  root.module.id = "drumkit";
  expect(toolChannels(song, true)).toContain(channel);
  expect(headNode(channel)).toBe(root);
  channel.instrument!.nodes.splice(1);
  expect(frameAddress(song, { type: "instrument", ref: { kind: "channel", id: channel.id } })).toBeUndefined();
});
