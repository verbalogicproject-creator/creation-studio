import { afterEach, expect, it, vi } from "vitest";
import { director } from "../../debug/director.ts";
import { identifyEars, startEars, stopEars } from "./controller.ts";
import { bindLiveFingerprint } from "../../../../../packages/analysis/src/live/identify.ts";
import { useEars } from "./state.ts";

const tap = vi.hoisted(() => ({ source: null as unknown, context: null as unknown }));
vi.mock("../../pages/Synth/audio.ts", () => ({ masterAnalysisSource: () => tap }));
afterEach(() => { stopEars(); vi.unstubAllGlobals(); });
it("releases a late mocked permission result after stop without creating a worklet", async () => {
  let allow!: (value: unknown) => void;
  const getUserMedia = vi.fn(() => new Promise((resolve) => { allow = resolve; }));
  const close = vi.fn(async () => {}), stop = vi.fn(), Worklet = vi.fn();
  vi.stubGlobal("AudioContext", class { resume = async () => {}; close = close; createGain = () => ({ disconnect: vi.fn() }); });
  vi.stubGlobal("AudioWorkletNode", Worklet);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const opening = startEars("microphone", true);
  expect(useEars.getState().status).toBe("permission");
  stopEars(); allow({ getTracks: () => [{ stop }] }); await opening;
  expect(stop).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalled(); expect(Worklet).not.toHaveBeenCalled();
  expect(useEars.getState()).toMatchObject({ status: "off", readings: null, message: "Listening stopped" });
  expect(director.getState().journeys.at(-1)).toMatchObject({ kind: "system", done: true });
});
it("detaches only its engine branch and never closes the engine AudioContext", async () => {
  const close = vi.fn(), disconnect = vi.fn(), connect = vi.fn(), workletDisconnect = vi.fn(), portClose = vi.fn();
  const context = { audioWorklet: { addModule: vi.fn(async () => {}) }, destination: {}, close };
  const source = { connect, disconnect };
  tap.source = source; tap.context = context;
  let created: unknown;
  vi.stubGlobal("AudioWorkletNode", class {
    port = { onmessage: undefined as unknown as (event: unknown) => void, postMessage: vi.fn(), close: portClose };
    onprocessorerror = null;
    constructor() { created = this; }
    connect() { queueMicrotask(() => this.port.onmessage({ data: { type: "ready" } })); }
    disconnect = workletDisconnect;
  });
  await startEars("engine");
  expect(useEars.getState().status).toBe("running");
  stopEars();
  expect(disconnect).toHaveBeenCalledExactlyOnceWith(created); expect(workletDisconnect).toHaveBeenCalledOnce();
  expect(portClose).toHaveBeenCalledOnce(); expect(close).not.toHaveBeenCalled();
  const j = director.getState().journeys.at(-1)!;
  expect(j.kind).toBe("system"); expect(j.stages.map((s) => s.name)).toEqual(["permission", "stream", "worklet", "result"]);
});
it("uses an injected AL2 adapter and sends only landmarks locally, showing the take offset or no match", async () => {
  const fingerprint = vi.fn(() => [{ hash: 123, timeSeconds: 0.5 }]);
  bindLiveFingerprint(fingerprint);
  const fetchLocal = vi.fn(async () => new Response(JSON.stringify({ matches: [{ takeId: "X", offsetSeconds: 83, confidence: 0.95 }] })));
  vi.stubGlobal("fetch", fetchLocal);
  tap.context = { audioWorklet: { addModule: async () => {} }, destination: {} };
  tap.source = { connect: vi.fn(), disconnect: vi.fn() };
  vi.stubGlobal("AudioWorkletNode", class {
    port = {
      onmessage: undefined as unknown as (event: unknown) => void,
      close: vi.fn(),
      postMessage: (request: { type: string; id: number }) => {
        if (request.type === "excerpt") this.port.onmessage({ data: { type: "excerpt", id: request.id, sampleRate: 48000, pcm: new Float32Array(48000) } });
      },
    };
    connect() { queueMicrotask(() => this.port.onmessage({ data: { type: "ready" } })); }
    disconnect = vi.fn();
  });
  await startEars("engine"); await identifyEars();
  expect(fingerprint).toHaveBeenCalledWith(expect.any(Float32Array), 48000);
  expect(fetchLocal).toHaveBeenCalledWith("/api/ears/identify", expect.objectContaining({ method: "POST", body: JSON.stringify({ landmarks: [{ hash: 123, timeSeconds: 0.5 }] }) }));
  expect(useEars.getState().match).toBe("This is take X at 1:23");
  const j = director.getState().journeys.at(-1)!;
  expect(j).toMatchObject({ kind: "system", done: true }); expect(j.stages.map((s) => s.name)).toEqual(["permission", "stream", "worklet", "result"]);
  fetchLocal.mockImplementation(async () => new Response(JSON.stringify({ matches: [] })));
  await identifyEars(); expect(useEars.getState().match).toBe("No match");
});
