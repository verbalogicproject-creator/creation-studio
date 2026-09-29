// The audio-thread player (bundled to public/wam/_runtime/transport-player.js): copies from the
// ring, nothing else, so the 2.7 ms deadline is never at risk from DSP.
import { playerQuantum, type PlayerState } from "../player.ts";
import { views, type Shared, type Views } from "../ring.ts";

declare const AudioWorkletProcessor: { new (): { port: MessagePort } };
declare function registerProcessor(name: string, ctor: unknown): void;

class StudioPlayer extends AudioWorkletProcessor {
  private v: Views;
  private st: PlayerState = { fade: 0, lastPanic: 0 };
  constructor(options: { processorOptions: { shared: Shared } }) {
    super();
    this.v = views(options.processorOptions.shared);
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const out = outputs[0]!;
    playerQuantum(this.v, out, out[0]!.length, this.st);
    return true;
  }
}

registerProcessor("studio-player", StudioPlayer);
