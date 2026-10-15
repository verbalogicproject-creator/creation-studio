import { afterEach, expect, it, vi } from "vitest";
import { openVoice } from "./voice.ts";

afterEach(() => vi.unstubAllGlobals());
function microphone(latency?: number) {
  const track = Object.assign(new EventTarget(), { stop: vi.fn(), getSettings: () => latency === undefined ? {} : { latency } });
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = vi.fn(async () => stream as unknown as MediaStream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: request } });
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const context = Object.assign(new EventTarget(), { state: "running", currentTime: 10, sampleRate: 48000, destination: {}, audioWorklet: { addModule: vi.fn(async () => {}) }, createMediaStreamSource: vi.fn(() => source) });
  class CaptureNode {
    port = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: vi.fn(), close: vi.fn() };
    onprocessorerror?: () => void;
    connect = vi.fn(); disconnect = vi.fn();
    constructor() { nodes.push(this); }
    emit(data: unknown) { this.port.onmessage?.({ data }); }
  }
  const nodes: CaptureNode[] = [];
  vi.stubGlobal("AudioWorkletNode", CaptureNode);
  return { track, request, context, source, nodes, engineContext: context as unknown as AudioContext };
}

it("uses the injected engine context, disables mic processing and aligns stamps despite delayed block delivery", async () => {
  const mic = microphone(0.02), failed = vi.fn();
  const capture = await openVoice(mic.engineContext, () => ({ beat: 20.2, time: 10.1 }), 120, new AbortController().signal, failed);
  expect(mic.request).toHaveBeenCalledWith({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
  expect(mic.context.createMediaStreamSource).toHaveBeenCalled(); expect(mic.nodes).toHaveLength(1);
  capture.start(); expect(mic.nodes[0]!.port.postMessage).toHaveBeenCalledWith({ type: "start", frame: 480000 });
  mic.nodes[0]!.emit({ type: "block", frame: 480000, pcm: Float32Array.of(1, 2, 3) });
  mic.context.currentTime += 5 / 48000;
  const result = capture.stop(); expect(mic.track.stop).toHaveBeenCalledOnce();
  // Already posted PCM is drained before the stopped fence, without losing or compressing time.
  mic.nodes[0]!.emit({ type: "block", frame: 480003, pcm: Float32Array.of(4, 5, 6) });
  mic.nodes[0]!.emit({ type: "stopped" });
  const pcm = await result;
  expect([...pcm.pcm]).toEqual([1, 2, 3, 4, 5]); expect(pcm.originBeat).toBeCloseTo(19.96); expect(pcm.sampleRate).toBe(48000);
  expect(mic.source.disconnect).toHaveBeenCalledOnce(); expect(mic.nodes[0]!.port.close).toHaveBeenCalledOnce(); expect(failed).not.toHaveBeenCalled();
  expect(mic.track.stop).toHaveBeenCalledOnce();
});

it("releases the mic if permission resolves after cancellation", async () => {
  const mic = microphone(), abort = new AbortController();
  let grant!: (stream: MediaStream) => void;
  mic.request.mockImplementation(() => new Promise((resolve) => { grant = resolve; }));
  const pending = openVoice(mic.engineContext, () => ({ beat: 0, time: 0 }), 120, abort.signal, vi.fn());
  abort.abort(); grant({ getTracks: () => [mic.track], getAudioTracks: () => [mic.track] } as unknown as MediaStream);
  await expect(pending).rejects.toMatchObject({ name: "AbortError" }); expect(mic.track.stop).toHaveBeenCalledOnce(); expect(mic.nodes).toEqual([]);
});

it("releases capture on abort, context teardown and mic disconnection", async () => {
  for (const event of ["abort", "context", "track"] as const) {
    const mic = microphone(), abort = new AbortController(), failed = vi.fn();
    await openVoice(mic.engineContext, () => ({ beat: 0, time: 0 }), 120, abort.signal, failed);
    if (event === "abort") abort.abort();
    if (event === "context") { mic.context.state = "closed"; mic.context.dispatchEvent(new Event("statechange")); }
    if (event === "track") mic.track.dispatchEvent(new Event("ended"));
    expect(mic.track.stop).toHaveBeenCalledOnce(); expect(mic.source.disconnect).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledTimes(event === "abort" ? 0 : 1);
  }
});
