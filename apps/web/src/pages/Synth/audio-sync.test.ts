import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Song } from "@creation-studio/synth";

const fake = vi.hoisted(() => ({
  keys: { channels: { bass: { instrument: "bass/inst", strip: "bass/strip" } }, buses: {}, master: "master/strip" },
  bind: vi.fn(() => 1), setParam: vi.fn(), setControl: vi.fn(), setMacro: vi.fn(),
  holdControl: vi.fn(), holdMacro: vi.fn(), setSong: vi.fn(), setMaster: vi.fn(),
  touch: vi.fn(), stop: vi.fn(), destroy: vi.fn(), armed: null, setMono: vi.fn(), output: {},
}));
vi.mock("@creation-studio/synth/browser", () => ({ createTransport: vi.fn(async () => fake) }));
vi.mock("./support.ts", () => ({ checkSupport: () => [], explainAudioError: (e: unknown) => ({ title: String(e), fix: "" }) }));
import { disposeAudio, liveParam, sendNode, startAudio } from "./audio.ts";
import { synthStore } from "./store.ts";
import { setModuleFacts, parseDescriptor } from "./modules.ts";
import bass from "../../../public/wam/psybass/descriptor.json?raw";

const fixture = () => Song.parse({
  schemaVersion: 1, id: "audio-sync", title: "Audio sync", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
  channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.3.0" }, state: { params: { cutoff: 400 } } }], macros: [{ id: "m1", name: "Macro", value: .2, targets: [] }] } }],
  surface: { controls: [{ id: "s", type: "slider", x: 0, y: 0, value: .2 }] },
  connections: [{ id: "cutoff", source: { kind: "control", ref: "s" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 100, max: 5000, mode: "add", smoothMs: 0 }],
});

describe("page to engine synchronization", () => {
  beforeEach(async () => {
    vi.stubGlobal("window", { setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => undefined });
    vi.stubGlobal("document", { addEventListener: () => undefined, removeEventListener: () => undefined });
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("location", { href: "http://127.0.0.1:5174" });
    vi.stubGlobal("AudioContext", class {
      sampleRate = 48000;
      resume = async () => undefined;
      close = async () => undefined;
    });
    vi.clearAllMocks();
    setModuleFacts(parseDescriptor("psybass", JSON.parse(bass)));
    synthStore.getState().loadSong(fixture(), { sync: "memory" });
    expect(await startAudio()).toBe(true);
    vi.clearAllMocks();
  });
  afterEach(() => { disposeAudio(); vi.unstubAllGlobals(); });

  it("sends one control move and preserves it across an unrelated song edit", () => {
    sendNode({ kind: "control", ref: "s" }, .8);
    synthStore.getState().setInstrumentParam("bass", "cutoff", 500);
    expect(fake.setControl.mock.calls).toEqual([["s", "x", .8]]);
    expect(fake.setParam.mock.calls).toEqual([[1, 500]]);
  });

  it("sends a base knob value under a cable and undo restores that base", () => {
    liveParam({ kind: "instrument", channel: "bass", param: "cutoff" }, 600);
    synthStore.getState().setInstrumentParam("bass", "cutoff", 600);
    expect(fake.setParam.mock.calls).toEqual([[1, 600]]);
    synthStore.getState().undo();
    expect(fake.setParam.mock.calls).toEqual([[1, 600], [1, 400]]);
  });

  it("commits and undoes a moved control without writing its cabled result through parameter slots", () => {
    sendNode({ kind: "control", ref: "s" }, .8);
    synthStore.getState().edit("Slider", [{ op: "update", coll: "surface/controls", id: "s", patch: { value: .8 } }]);
    synthStore.getState().undo();
    expect(fake.setControl.mock.calls).toEqual([["s", "x", .8], ["s", "x", .2]]);
    expect(fake.setParam).not.toHaveBeenCalled();
  });
});
