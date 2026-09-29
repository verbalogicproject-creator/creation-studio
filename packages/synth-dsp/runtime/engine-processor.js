// Live engine: the EngineCore on the audio thread (lowest latency, for played notes).
import { EngineCore } from "./engine-core.js";

class StudioEngine extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.core = new EngineCore({ ...options.processorOptions, sampleRate });
    this.errors = 0;
    this.lastError = "";
    this.port.onmessage = ({ data: msg }) => {
      if (msg.type === "events") this.core.push(msg.events);
      else if (msg.type === "ping") this.port.postMessage({ id: msg.id, frame: currentFrame });
      else if (msg.type === "stats") this.port.postMessage({ id: msg.id, ...this.core.stats, errors: this.errors, lastError: this.lastError });
    };
  }

  process(_inputs, outputs) {
    try {
      this.core.render(currentFrame, outputs[0][0].length, outputs[0]);
    } catch (e) {
      this.errors++;
      this.lastError = String(e?.message ?? e);
    }
    return true;
  }
}

registerProcessor("studio-engine", StudioEngine);
