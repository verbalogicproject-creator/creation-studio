import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  keys: { channels: { bass: { instrument: "bass/inst", strip: "bass/strip" } }, buses: {}, master: "master/strip" },
  bind: vi.fn(() => 1), setParam: vi.fn(), setControl: vi.fn(), setMacro: vi.fn(), setSong: vi.fn(), setMaster: vi.fn(), setMono: vi.fn(),
  stop: vi.fn(), play: vi.fn(), seek: vi.fn(), panic: vi.fn(), destroy: vi.fn(), arm: vi.fn(), noteOn: vi.fn(() => true), noteOff: vi.fn(),
  armed: null as string | null,
  live: { armed: null as string | null, mode: "light" as "light" | "shared", workletArmed: false, monitoring: false, quanta: 0, overruns: 0, disarms: 0 },
  stats: vi.fn(), songPosition: () => 0,
  node: { context: undefined as unknown, connect: vi.fn(), disconnect: vi.fn() },
  output: { context: undefined as unknown, connect: vi.fn(), disconnect: vi.fn() },
}));
vi.mock("@creation-studio/synth/browser", () => ({ createTransport: vi.fn(async () => fake) }));
vi.mock("./support.ts", () => ({ checkSupport: () => [], explainAudioError: (e: unknown) => ({ title: String(e), fix: "" }) }));
import { disposeAudio, pressNote, startAudio, syncArm, useLive, play, stop } from "./audio.ts";
import { synthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { studioEngine } from "./pluginbridge.ts";
import { director, journeyText, useDirector } from "../../debug/director.ts";
const of = (kind: string) => useDirector.getState().journeys.filter((j) => j.kind === kind).at(-1)!;
beforeEach(async () => {
  vi.useFakeTimers(); vi.clearAllMocks(); director.clear();
  fake.armed = null; Object.assign(fake.live, { armed: null, mode: "light", workletArmed: false, monitoring: false, quanta: 0 });
  fake.stats.mockImplementation(() => ({ live: { ...fake.live }, underruns: 0, errors: [], state: "idle" }));
  fake.arm.mockImplementation(async (channel: string | null, mode: "light" | "shared") => { fake.armed = channel; Object.assign(fake.live, { armed: channel, mode, monitoring: mode === "shared" }); return true; });
  vi.stubGlobal("window", { setTimeout, clearTimeout, setInterval, clearInterval });
  vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("navigator", {}); vi.stubGlobal("location", { href: "http://127.0.0.1:5174" });
  vi.stubGlobal("AudioContext", class {
    state = "running"; sampleRate = 48000; baseLatency = 0.01;
    constructor() { fake.node.context = this; fake.output.context = this; }
    resume = async () => undefined; close = async () => undefined;
    createChannelSplitter = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    createAnalyser = () => ({ fftSize: 2048, disconnect: vi.fn(), getFloatTimeDomainData: (data: Float32Array) => data.fill(0) });
  });
  synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }); useLive.setState({ armed: null, wanted: null });
  expect(await startAudio()).toBe(true); director.clear();
});
afterEach(() => { disposeAudio(); director.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("audio journey integration", () => {
  it("attaches the director tap to the final output limiter", () => {
    expect(fake.output.connect).toHaveBeenCalledOnce();
    expect(fake.node.connect).not.toHaveBeenCalled();
    expect(fake.setMono).toHaveBeenCalledWith(false);
  });
  it("reports a silent worklet, not just an accepted noteOn", async () => {
    useLive.setState({ wanted: "bass" }); await syncArm();
    expect(await pressNote("bass", 60)).toBe(true);
    await vi.advanceTimersByTimeAsync(150);
    expect(of("note").stages.map((s) => s.name)).toEqual(["input", "router", "track", "engine", "transport", "worklet", "output"]);
    expect(of("note").broken).toBe("worklet"); expect(journeyText(of("note"))).toMatch(/✗ worklet.*not armed, 0 quanta/);
    expect(of("arm").stages.map((s) => s.name)).toEqual(["wanted", "arm", "worklet"]);
    expect(of("arm").broken).toBe("worklet");
  });
  it("reports an unknown armed track before reaching noteOn", async () => {
    useLive.setState({ armed: "missing", wanted: "missing" });
    expect(await pressNote("missing", 60)).toBe(false);
    expect(of("note").broken).toBe("track"); expect(of("note").done).toBe(true);
    expect(of("note").stages.map((s) => s.name)).toEqual(["input", "router", "track"]); expect(fake.noteOn).not.toHaveBeenCalled();
  });
  it("waits for a slow auto-arm before sending the first note", async () => {
    let finishArm!: () => void;
    fake.arm.mockImplementation(async (channel: string | null, mode: "light" | "shared") => {
      await new Promise<void>((resolve) => { finishArm = resolve; });
      fake.armed = channel; Object.assign(fake.live, { armed: channel, mode, monitoring: mode === "shared" });
      return true;
    });
    useLive.setState({ wanted: "bass" });
    const arming = syncArm();
    const note = pressNote("bass", 60);
    expect(fake.noteOn).not.toHaveBeenCalled();
    expect(fake.arm).toHaveBeenCalledTimes(1);
    finishArm();
    await arming;
    expect(await note).toBe(true);
    expect(fake.noteOn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(150);
    expect(of("note").broken).toBe("worklet");
    expect(of("note").stages[5]?.detail).toContain("not armed");
  });
  it("checks shared monitoring and emits single-stage play and stop events", async () => {
    useLive.setState({ wanted: "bass" }); play(); await Promise.resolve();
    expect(await pressNote("bass", 60)).toBe(true); await vi.advanceTimersByTimeAsync(150);
    expect(of("note").broken).toBeUndefined(); expect(of("note").stages[5]!.detail).toBe("shared monitoring on");
    stop();
    for (const j of useDirector.getState().journeys.filter((j) => j.kind === "engine")) { expect(j.stages).toHaveLength(1); expect(j.done).toBe(true); }
    expect(of("engine").title).toBe("Stop");
  });
  it("a face key strip note reports the same journey as the controller, and breaks at a silent worklet", async () => {
    useLive.setState({ wanted: "bass" }); await syncArm();
    fake.live.workletArmed = true;
    fake.stats.mockImplementation(() => ({ live: { ...fake.live, quanta: fake.live.quanta + 40 }, underruns: 0, errors: [], state: "idle" }));
    fake.noteOn.mockImplementation(() => { fake.live.quanta += 40; return true; });
    studioEngine.noteOn!("bass", 60, 100, false);
    await vi.advanceTimersByTimeAsync(200);
    expect(of("note").stages.map((s) => s.name)).toEqual(["input", "router", "track", "engine", "transport", "worklet", "output"]);
    expect(of("note").stages[0]!.detail).toBe("face key strip: note 60, velocity 100");
    expect(of("note").broken).toBeUndefined(); expect(of("note").done).toBe(true);
    director.clear(); fake.live.workletArmed = false; fake.stats.mockImplementation(() => ({ live: { ...fake.live }, underruns: 0, errors: [], state: "idle" }));
    studioEngine.noteOn!("bass", 62, 100, false);
    await vi.advanceTimersByTimeAsync(200);
    expect(of("note").broken).toBe("worklet");
  });
});
