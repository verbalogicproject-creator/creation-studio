import { defaults, parameters, validateState } from "./model.mjs";

/** Independent browser plugin factory. A future host owns routing and command commits. */
export async function createEQ(context, options = {}) {
  let state = validateState(options.state ?? defaults());
  const base = new URL("../proeq/", import.meta.url);
  const [module, meta] = await Promise.all([
    fetch(new URL("dsp-module-shared.wasm", base)).then(r => { if (!r.ok) throw new Error("EQ DSP is missing."); return r.arrayBuffer(); }).then(b => WebAssembly.compile(b)),
    fetch(new URL("dsp-meta.json", base)).then(r => { if (!r.ok) throw new Error("EQ metadata is missing."); return r.json(); }),
    context.audioWorklet.addModule(new URL("./worklet.mjs", import.meta.url)),
  ]);
  const audioNode = new AudioWorkletNode(context, "proeq", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2,
    channelCountMode: "explicit", processorOptions: { module, meta, params: parameters(state) } });
  audioNode.port.onmessage = ({ data }) => { if (data.meters) options.onMeters?.(data.meters); if (data.channels) options.onAnalysis?.(data); };
  audioNode.onprocessorerror = () => options.onError?.(new Error("EQ AudioWorklet stopped."));
  audioNode.port.postMessage({ config: true, visible: !!options.onAnalysis, resolution: 4096 });
  return {
    audioNode,
    getState: () => structuredClone(state),
    setState(next) { state = validateState(next); audioNode.port.postMessage({ params: parameters(state), cancelMatch: true }); },
    listen(band) {
      if (band && (!Number.isFinite(band.freq) || band.freq < 10 || band.freq > 22000 || !Number.isFinite(band.q) || band.q < .1 || band.q > 18 || ![0, 1, 2].includes(band.stereo))) throw new Error("Invalid listen band.");
      audioNode.port.postMessage({ listen: band });
    },
    configureAnalysis({ visible = true, resolution = 4096 }) {
      if (![4096, 8192].includes(resolution)) throw new Error("Unsupported spectrum resolution.");
      audioNode.port.postMessage({ config: true, visible, resolution });
    },
    destroy() { audioNode.port.postMessage({ destroy: true }); audioNode.port.onmessage = null; audioNode.disconnect(); audioNode.port.close(); },
  };
}
