import { afterEach, expect, it, vi } from "vitest";
import { startEars, stopEars } from "./controller.ts";
import { useEars } from "./state.ts";

const audio = vi.hoisted(() => ({ master: null as unknown, track: vi.fn() }));
vi.mock("../../pages/Synth/audio.ts", () => ({ masterAnalysisSource: () => audio.master, trackAnalysisSource: audio.track }));

const context = () => ({ audioWorklet: { addModule: vi.fn(async () => {}) }, destination: {} });
const source = () => ({ connect: vi.fn(), disconnect: vi.fn() });
function installWorklets() {
  vi.stubGlobal("AudioWorkletNode", class {
    port = { onmessage: undefined as unknown as (event: { data: { type: string } }) => void, postMessage: vi.fn(), close: vi.fn() };
    constructor(_context: unknown, private name: string) {}
    connect = vi.fn(() => { if (this.name === "al3-ears") queueMicrotask(() => this.port.onmessage({ data: { type: "ready" } })); });
    disconnect = vi.fn();
  });
}
afterEach(() => { stopEars(); audio.track.mockReset(); audio.master = null; vi.unstubAllGlobals(); });

it("follows the selected track, re-leases without rebuilding worklets, and releases on close", async () => {
  const nodes: { name: string; port: { onmessage: (event: { data: { type: string } }) => void; postMessage: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> } }[] = [];
  vi.stubGlobal("AudioWorkletNode", class {
    port = { onmessage: undefined as unknown as (event: { data: { type: string } }) => void, postMessage: vi.fn(), close: vi.fn() };
    constructor(_context: unknown, readonly name: string) { nodes.push(this); }
    connect = vi.fn(() => { if (this.name === "al3-ears") queueMicrotask(() => this.port.onmessage({ data: { type: "ready" } })); });
    disconnect = vi.fn();
  });
  const ctx = context();
  let leases = 0, peakLeases = 0;
  const lease = () => {
    let active = false;
    return {
      shared: {}, ring: {}, heardFrames: 0,
      claim: () => { active = true; leases += 1; peakLeases = Math.max(peakLeases, leases); },
      stop: vi.fn(() => { if (active) { active = false; leases -= 1; } }),
    };
  };
  const first = lease(), second = lease();
  audio.track.mockImplementation((channel: string) => {
    if (channel === "bass") { first.claim(); return { context: ctx, tap: first }; }
    expect(leases).toBe(0);
    second.claim();
    return { context: ctx, tap: second };
  });
  await startEars("track", false, "bass");
  expect(audio.track).toHaveBeenLastCalledWith("bass"); expect(useEars.getState()).toMatchObject({ source: "track", status: "running" });
  await startEars("track", false, "lead");
  expect(first.stop).toHaveBeenCalledOnce(); expect(audio.track).toHaveBeenLastCalledWith("lead");
  expect(nodes.map((node) => node.name)).toEqual(["studio-ears-tap-player", "al3-ears"]);
  expect(nodes[0]!.port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "source", ring: second.ring }));
  expect(peakLeases).toBe(1);
  stopEars(); expect(second.stop).toHaveBeenCalledOnce();
});

it("restores the master source", async () => {
  installWorklets();
  const ctx = context(); audio.master = { context: ctx, source: source() };
  await startEars("master");
  expect(useEars.getState()).toMatchObject({ source: "master", status: "running", message: "Listening to the master output" });
});

it("names a full lease table and stays on the master", async () => {
  installWorklets();
  const ctx = context(); audio.master = { context: ctx, source: source() };
  audio.track.mockReturnValue({ error: "All 4 track-analysis tap leases are in use. Ears is staying on the master." });
  await startEars("track", false, "bass");
  expect(useEars.getState()).toMatchObject({ source: "master", status: "running" });
  expect(useEars.getState().message).toMatch(/All 4 track-analysis tap leases are in use.*master/);
});
