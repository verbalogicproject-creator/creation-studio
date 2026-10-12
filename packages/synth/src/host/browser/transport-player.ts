// The audio-thread player (bundled to public/wam/_runtime/transport-player.js): copies from the
// ring, nothing else, so the 2.7 ms deadline is never at risk from DSP.
import { LivePlayer } from "../live.ts";
import { playerQuantum, type PlayerState } from "../player.ts";
import { views, type Shared, type Views } from "../ring.ts";

declare const AudioWorkletProcessor: { new (): { port: MessagePort } };
declare const sampleRate: number;
declare const currentFrame: number;
declare function registerProcessor(name: string, ctor: unknown): void;

class StudioPlayer extends AudioWorkletProcessor {
  private v: Views;
  private st: PlayerState = { fade: 0, lastPanic: 0 };
  private live: LivePlayer;
  constructor(options: { processorOptions: { shared: Shared } }) {
    super();
    this.v = views(options.processorOptions.shared);
    // The live engine (the instrument being played) renders in this quantum, after the ring's copy. `performance` may be missing in a
    // worklet: then the guard sees only late quanta (gaps in currentFrame).
    const clock = typeof performance !== "undefined" && typeof performance.now === "function" ? () => performance.now() : undefined;
    this.live = new LivePlayer(this.v, sampleRate, { ...(clock ? { now: clock } : {}), onDisarm: (reason) => this.port.postMessage({ type: "disarmed", reason }) });
    // A message the worklet could not unpack must say so instead of vanishing.
    (this.port as MessagePort & { onmessageerror: ((e: MessageEvent) => void) | null }).onmessageerror = () => { this.port.postMessage({ type: "error", message: "live: a message to the player could not be unpacked" }); };
    this.port.onmessage = ({ data }: MessageEvent) => {
      try { this.live.handle(data); } catch (e) { this.port.postMessage({ type: "error", message: `live: ${String((e as Error)?.message ?? e)}` }); }
    };
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const out = outputs[0]!;
    const n = out[0]!.length;
    playerQuantum(this.v, out, n, this.st);
    this.live.process(out, n, this.v.master[0]!, currentFrame);
    return true;
  }
}

registerProcessor("studio-player", StudioPlayer);
