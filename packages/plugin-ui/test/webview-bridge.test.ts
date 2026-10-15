// The ParamBridge over a plugin webview (docs/design/plugin-webview-protocol.md v1): calls out, pushes in, by parameter name.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { createWebviewBridge, type WebviewReady } from "../src/vst/webview.ts";

const spec = moduleSpec("psybass", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/psybass/descriptor.json"), "utf8")));
const ready = (): WebviewReady => ({
  protocol: 1, params: [{ name: "cutoff", id: 1, min: 40, max: 8000, default: 300 }, { name: "bpm", id: 99, min: 20, max: 400, default: 145, hidden: true }],
  values: { cutoff: 500, sync: 1 }, sounds: [{ index: 0, name: "Rolling" }, { index: 1, name: "Acid" }], sound: 0, bpm: 138,
});
const make = () => {
  const calls: unknown[][] = [];
  const { bridge, receive } = createWebviewBridge(spec, { call: (fn, ...args) => { calls.push([fn, ...args]); return undefined; } }, ready());
  return { bridge, receive, calls };
};

describe("the webview bridge", () => {
  it("starts from the plugin's values and its tempo", () => {
    const { bridge } = make();
    expect(bridge.get("cutoff").base).toBe(500);
    expect(bridge.get("sync").base).toBe(1);
    expect(bridge.get("bpm").base).toBe(138);
    expect(bridge.capabilities).toEqual({ audition: true, media: false, analysis: false, presets: true });
  });
  it("a gesture is begin, live sets (clamped), end; the base changes on commit", () => {
    const { bridge, calls } = make();
    const g = bridge.begin(["cutoff"]);
    g.set("cutoff", 900); g.set("cutoff", 99999);
    expect(bridge.get("cutoff")).toMatchObject({ base: 500, gesture: 8000 });
    expect(g.commit()).toBe(true);
    expect(calls).toEqual([["pb_begin", "cutoff"], ["pb_set", "cutoff", 900], ["pb_set", "cutoff", 8000], ["pb_end", "cutoff"]]);
    expect(bridge.get("cutoff")).toEqual({ base: 8000, available: true, voicePolicy: "unit" });
  });
  it("cancel sets the start value back, then ends", () => {
    const { bridge, calls } = make();
    const g = bridge.begin(["cutoff"]);
    g.set("cutoff", 1200); g.cancel();
    expect(calls.slice(-2)).toEqual([["pb_set", "cutoff", 500], ["pb_end", "cutoff"]]);
    expect(bridge.get("cutoff").base).toBe(500);
  });
  it("never sends a hidden parameter the host writes (bpm)", () => {
    const { bridge, calls } = make();
    bridge.set("bpm", 170);
    expect(calls).toEqual([]);
  });
  it("pushes update values and the tempo; the plugin's echo of a value being dragged is ignored", () => {
    const { bridge, receive } = make();
    const heard: string[] = [];
    bridge.subscribe((c) => heard.push(...c));
    receive.values({ cutoff: 2000, reso: 0.5, nonsense: 1 });
    expect(bridge.get("cutoff").base).toBe(2000);
    expect(heard).toEqual(["cutoff", "reso"]);
    const g = bridge.begin(["cutoff"]); g.set("cutoff", 700);
    receive.values({ cutoff: 650 });
    expect(bridge.get("cutoff").gesture).toBe(700);
    g.commit();
    receive.transport({ bpm: 150 });
    expect(bridge.get("bpm").base).toBe(150);
  });
  it("factory Sounds are the presets; audition plays notes through the plugin", () => {
    const { bridge, calls } = make();
    expect(bridge.presets.list().map((p) => p.name)).toEqual(["Rolling", "Acid"]);
    expect(bridge.presets.apply("sound:1")).toBe(true);
    expect(bridge.presets.apply("sound:9")).toBe(false);
    bridge.audition!.noteOn(36, 100, true); bridge.audition!.noteOff(36);
    expect(calls).toEqual([["pb_sound", 1], ["pb_note", 36, 127, true], ["pb_note", 36, 0, false]]);
  });
});
