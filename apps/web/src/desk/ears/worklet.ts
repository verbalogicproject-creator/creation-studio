// SPDX-License-Identifier: Apache-2.0
import { LiveEars } from "@creation-studio/analysis/live";

// AudioWorklet globals are deliberately scoped here; they never enter the page or Node DSP.
declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class EarsProcessor extends AudioWorkletProcessor {
  private ears = new LiveEars(sampleRate);
  private stopped = false;
  private sinceReport = 0;
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data.type === "stop") this.stopped = true;
      if (data.type === "reset") this.ears.resetLoudness();
      if (data.type === "excerpt") {
        const pcm = this.ears.excerpt();
        this.port.postMessage({ type: "excerpt", id: data.id, sampleRate, pcm }, [pcm.buffer]);
      }
    };
    this.port.postMessage({ type: "ready" });
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    // A connected silent output keeps the graph pulled. No microphone monitoring/feedback.
    for (const channel of outputs[0] ?? []) channel.fill(0);
    if (this.stopped) return false;
    const left = inputs[0]?.[0];
    if (!left) return true;
    const readings = this.ears.push(left, inputs[0]?.[1]);
    this.sinceReport += left.length;
    if (this.sinceReport >= sampleRate / 20) { this.sinceReport = 0; this.port.postMessage({ type: "readings", readings }); }
    return true;
  }
}
registerProcessor("al3-ears", EarsProcessor);
