// The audio-thread player (bundled to public/wam/_runtime/transport-player.js): copies from the
// ring, nothing else, so the 2.7 ms deadline is never at risk from DSP.
import { LivePlayer } from "../live.ts";
import { playerQuantum, type PlayerState } from "../player.ts";
import { views, type Shared, type Views } from "../ring.ts";
import { OutputLimiter } from "../../engine/output.ts";
import type { ModuleCode } from "../../engine/core.ts";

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

// All audible sources (ring, light monitoring, auditions, metronome) enter before this guard.
class StudioOutputLimiter extends AudioWorkletProcessor {
  private limiter: OutputLimiter;
  private frames = 0;
  private reduction = 0;
  private guardActive = false;
  constructor(options: { processorOptions: { code: ModuleCode } }) {
    super();
    this.limiter = new OutputLimiter(options.processorOptions.code, sampleRate);
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const out = outputs[0]!;
    const n = out[0]!.length;
    this.limiter.process(inputs[0] ?? [], out, n);
    this.reduction = Math.max(this.reduction, this.limiter.reduction);
    this.frames += n;
    if (this.frames >= Math.max(1, Math.round(sampleRate / 30))) {
      // This worklet is after render-ahead and all monitoring sources: the state belongs to the
      // audible clock, not the ahead clock. The UI needs an on/off lamp, so do not wake it for an
      // unchanged meter value every 33 ms.
      const active = this.reduction > 0.00001;
      if (active !== this.guardActive) {
        this.guardActive = active;
        this.port.postMessage({ type: "guard", active });
      }
      this.frames = 0;
      this.reduction = 0;
    }
    return true;
  }
}
registerProcessor("studio-output-limiter", StudioOutputLimiter);
