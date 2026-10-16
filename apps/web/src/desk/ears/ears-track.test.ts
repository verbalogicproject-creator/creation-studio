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

it("follows the selected track, re-leases when selection changes, and releases on close", async () => {
  installWorklets();
  const ctx = context(), first = { shared: {}, ring: {}, heardFrames: 0, stop: vi.fn() }, second = { shared: {}, ring: {}, heardFrames: 0, stop: vi.fn() };
  audio.track.mockImplementation((channel: string) => channel === "bass" ? { context: ctx, tap: first } : { context: ctx, tap: second });
  await startEars("track", false, "bass");
  expect(audio.track).toHaveBeenLastCalledWith("bass"); expect(useEars.getState()).toMatchObject({ source: "track", status: "running" });
  await startEars("track", false, "lead");
  expect(first.stop).toHaveBeenCalledOnce(); expect(audio.track).toHaveBeenLastCalledWith("lead");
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
