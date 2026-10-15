import workletUrl from "./voice-worklet.ts?worker&url";
import type { AudibleClock } from "./voice-take.ts";
import { voiceOriginBeat } from "./voice-take.ts";

export type VoicePCM = { pcm: Float32Array; sampleRate: number; originBeat: number };
export type VoiceCapture = { start(): void; stop(): Promise<VoicePCM>; cancel(): void };
type Block = { frame: number; pcm: Float32Array };
const loaded = new WeakMap<AudioContext, Promise<void>>();

/** Context and audible-clock access come from the existing performance controller's audio bridge. */
export async function openVoice(context: AudioContext, clock: () => AudibleClock, bpm: number, signal: AbortSignal, failed: (message: string) => void): Promise<VoiceCapture> {
  if (signal.aborted) throw new DOMException("Voice take cancelled", "AbortError");
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone capture is unavailable. Open the studio in Chrome on localhost.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
  const tracks = stream.getTracks();
  let released = false;
  const release = () => { if (!released) { released = true; for (const track of tracks) track.stop(); } };
  if (signal.aborted) { release(); throw new DOMException("Voice take cancelled", "AbortError"); }
  const settings = stream.getAudioTracks()[0]?.getSettings();
  // latency is supported by Chrome but not yet in every DOM type library.
  const latency = settings && "latency" in settings && typeof settings.latency === "number" && Number.isFinite(settings.latency) && settings.latency >= 0 ? settings.latency : 0.01;
  let source: MediaStreamAudioSourceNode | undefined, node: AudioWorkletNode | undefined;
  let closed = false, first: number | undefined, originBeat = 0, stopFrame = Infinity;
  const blocks: Block[] = [];
  let resolveStop: ((value: VoicePCM) => void) | undefined, rejectStop: ((reason: Error) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const dispose = () => {
    if (closed) return;
    closed = true; release(); source?.disconnect(); node?.disconnect(); node?.port.close();
    context.removeEventListener("statechange", stateChanged);
    signal.removeEventListener("abort", cancel);
    for (const track of tracks) track.removeEventListener("ended", ended);
    clearTimeout(timer);
  };
  const cancel = () => { dispose(); blocks.length = 0; rejectStop?.(new Error("Voice take cancelled.")); };
  const fault = (message: string) => { if (closed) return; dispose(); blocks.length = 0; rejectStop?.(new Error(message)); failed(message); };
  const stateChanged = () => { if (context.state !== "running") fault("Voice recording ended because the sound engine stopped."); };
  const ended = () => fault("Voice recording ended because the microphone disconnected.");
  signal.addEventListener("abort", cancel, { once: true });
  try {
    let module = loaded.get(context);
    if (!module) {
      module = context.audioWorklet.addModule(workletUrl);
      loaded.set(context, module);
      void module.catch(() => loaded.delete(context));
    }
    await module;
    if (closed || signal.aborted) throw new DOMException("Voice take cancelled", "AbortError");
    source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, "performance-voice", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    source.connect(node); node.connect(context.destination);
    node.onprocessorerror = () => fault("The microphone capture processor failed. Stop and try Record again.");
    node.port.onmessage = ({ data }: MessageEvent<{ type: "block"; frame: number; pcm: Float32Array } | { type: "stopped" }>) => {
      if (closed) return;
      if (data.type === "block") {
        if (first === undefined) { first = data.frame; originBeat = voiceOriginBeat(clock(), first, context.sampleRate, bpm, latency); }
        blocks.push(data);
      } else {
        const start = first ?? stopFrame;
        const end = Math.min(stopFrame, blocks.length ? blocks[blocks.length - 1]!.frame + blocks[blocks.length - 1]!.pcm.length : start);
        const pcm = new Float32Array(Math.max(0, end - start));
        for (const block of blocks) {
          const at = block.frame - start, length = Math.min(block.pcm.length, pcm.length - at);
          if (length > 0) pcm.set(block.pcm.subarray(0, length), at);
        }
        dispose(); blocks.length = 0;
        resolveStop?.({ pcm, sampleRate: context.sampleRate, originBeat });
      }
    };
    context.addEventListener("statechange", stateChanged);
    for (const track of tracks) track.addEventListener("ended", ended, { once: true });
  } catch (e) { dispose(); throw e; } // Setup cleanup; failures propagate to the recording notice.
  return {
    start() {
      if (closed) throw new Error("The microphone is no longer available.");
      node!.port.postMessage({ type: "start", frame: Math.ceil(context.currentTime * context.sampleRate) });
    },
    stop() {
      if (closed) return Promise.reject(new Error("The microphone is no longer available."));
      stopFrame = Math.ceil(context.currentTime * context.sampleRate);
      // Release the physical mic immediately; keep the silent worklet connected until its message fence.
      release();
      return new Promise<VoicePCM>((resolve, reject) => {
        resolveStop = resolve; rejectStop = reject;
        timer = setTimeout(() => fault("The microphone capture did not finish. No voice notes were written."), 2000);
        node!.port.postMessage({ type: "stop" });
      });
    },
    cancel,
  };
}
