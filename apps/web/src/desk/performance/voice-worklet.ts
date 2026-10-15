// SPDX-License-Identifier: Apache-2.0
// Capture only: no pitch math, no monitoring, no second AudioContext.
declare const currentFrame: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class VoiceCaptureProcessor extends AudioWorkletProcessor {
  private start = Infinity;
  private stopped = false;
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data.type === "start") this.start = data.frame;
      if (data.type === "stop") {
        this.stopped = true;
        // MessagePort ordering makes this a fence after every posted PCM block.
        this.port.postMessage({ type: "stopped" });
      }
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    for (const channel of outputs[0] ?? []) channel.fill(0);
    if (this.stopped) return false;
    const channels = inputs[0];
    const length = outputs[0]?.[0]?.length ?? 128;
    const from = Math.max(0, this.start - currentFrame);
    if (from >= length) return true;
    const pcm = new Float32Array(length - from);
    for (const channel of channels ?? []) for (let i = from; i < length; i++) pcm[i - from] += channel[i]! / channels.length;
    this.port.postMessage({ type: "block", frame: currentFrame + from, pcm }, [pcm.buffer]);
    return true;
  }
}
registerProcessor("performance-voice", VoiceCaptureProcessor);
export {};
