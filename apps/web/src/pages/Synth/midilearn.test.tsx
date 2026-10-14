import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moduleSpec, type NodeAddress } from "@creation-studio/synth";
import { ParamMenu } from "../../../../../packages/plugin-ui/src/kit/ParamMenu.tsx";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { studioBridge } from "./pluginbridge.ts";
import { acceptLearn, forgetMidi, learnMidi, readMappings, RestGesture, useMidiLearn } from "./midilearn.ts";
const address: NodeAddress = { owner: { kind: "channel", id: "bass" }, patch: "instrument", node: "v1" };
afterEach(() => { useMidiLearn.setState({ mappings: [], previews: {}, learning: undefined }); vi.unstubAllGlobals(); });
function rig() {
  const store = createSynthStore(psyTemplate()), ch = store.getState().song.channels.find((c) => c.id === "bass")!;
  const spec = moduleSpec("psybass", JSON.parse(readFileSync(new URL("../../../public/wam/psybass/descriptor.json", import.meta.url), "utf8")));
  const a: NodeAddress = { ...address, node: ch.instrument!.nodes[0]!.id };
  const live = vi.fn(), touch = vi.fn();
  const adapter = studioBridge(a, spec, { store, engine: { live, touch, applied: async () => undefined, ready: () => false } });
  return { store, a, live, touch, ...adapter };
}
describe("viewer MIDI learn and gesture rest", () => {
  it("guards unavailable, corrupt and invalid storage", () => {
    expect(readMappings()).toEqual([]); expect(readMappings({ getItem: () => { throw new Error("private"); }, setItem() {} })).toEqual([]);
    expect(readMappings({ getItem: () => "broken", setItem() {} })).toEqual([]);
    expect(readMappings({ getItem: () => JSON.stringify([{ address, param: "cutoff", channel: 0, controller: 12 }, { address, param: "cutoff", channel: 17, controller: 200 }]), setItem() {} })).toHaveLength(1);
  });
  it("learns the next CC, replaces mappings, persists and forgets without song edits", async () => {
    const storage = { getItem: () => null, setItem: vi.fn() }; vi.stubGlobal("localStorage", storage);
    const r = rig(); expect(r.bridge.menu!.items("cutoff").some((i) => i.label === "Link to controller…")).toBe(true);
    expect(await r.bridge.menu!.run("cutoff", "midi:learn")).toBe(true);
    expect(acceptLearn(2, 74)).toBe(true); expect(acceptLearn(2, 75)).toBe(false);
    expect(useMidiLearn.getState().mappings).toEqual([{ address: r.a, param: "cutoff", channel: 2, controller: 74 }]);
    expect(storage.setItem).toHaveBeenCalled(); expect(r.store.getState().undoStack).toHaveLength(0);
    expect(r.bridge.get("cutoff").midiCC).toBe(74);
    expect(renderToStaticMarkup(<ParamMenu bridge={r.bridge} param="cutoff"><button>Cutoff</button></ParamMenu>)).toContain("CC 74");
    learnMidi(r.a, "cutoff"); acceptLearn(3, 71); expect(useMidiLearn.getState().mappings).toHaveLength(1);
    expect(await r.bridge.menu!.run("cutoff", "midi:forget")).toBe(true); expect(r.bridge.get("cutoff").midiCC).toBeUndefined();
    r.dispose();
  });
  it("moves live through the knob gesture, resets the rest deadline and commits one undo step at 400 ms", () => {
    const r = rig(), ride = new RestGesture(r.bridge, "cutoff");
    ride.move(500, 0); ride.move(700, 200); expect(r.live).toHaveBeenCalledTimes(2);
    expect(r.store.getState().undoStack).toHaveLength(0); expect(ride.flush(599)).toBe(false);
    expect(ride.flush(600)).toBe(true); expect(ride.flush(800)).toBe(false);
    expect(r.store.getState().undoStack).toHaveLength(1); expect(r.bridge.get("cutoff").base).toBe(700);
    r.store.getState().undo(); expect(r.bridge.get("cutoff").base).toBe(250);
    expect(r.touch.mock.calls).toEqual([[true], [false]]); r.dispose();
  });
  it("cancel restores the base without adding undo, and Forget clears a pending Learn", () => {
    const r = rig(), ride = new RestGesture(r.bridge, "cutoff"); ride.move(700, 0); ride.cancel();
    expect(r.store.getState().undoStack).toHaveLength(0); expect(ride.flush(500)).toBe(false);
    learnMidi(r.a, "cutoff"); forgetMidi(r.a, "cutoff"); expect(useMidiLearn.getState().learning).toBeUndefined(); r.dispose();
  });
});
