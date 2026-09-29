// SPDX-License-Identifier: LGPL-3.0-or-later
// Shared WAM2 wrapper for precompiled Faust modules. Adapted from faust2wam
// (https://github.com/webaudiomodules/faust2wam, LGPL-3.0, by Fr0stbyteR): the GUI and FFT
// paths are removed, and the runtime is shared, so each module folder ships only
// descriptor.json, dsp-meta.json, dsp-module.wasm (+ mixer-module.wasm for instruments)
// and a two-line index.js that calls makeFaustWam(import.meta.url).
import { WebAudioModule } from "./wam-sdk.js";
import { CompositeAudioNode, ParamMgrFactory } from "./wam-parammgr.js";
import { FaustMonoDspGenerator, FaustPolyDspGenerator } from "./faustwasm.js";

class FaustCompositeAudioNode extends CompositeAudioNode {
  setup(output, paramMgr) {
    if (output.numberOfInputs > 0) this.connect(output, 0, 0);
    output.setupWamEventHandler();
    this._wamNode = paramMgr;
    this._output = output;
  }
  destroy() {
    super.destroy();
    this._output?.destroy();
  }
  getParamValue(name) {
    return this._wamNode.getParamValue(name);
  }
  setParamValue(name, value) {
    return this._wamNode.setParamValue(name, value);
  }
  /** The Faust node itself, for direct sample-accurate calls (keyOn(…, time), setParamValue(…, time)). */
  get faustNode() {
    return this._output;
  }
}

// Compiled modules are cached per URL so several instances share one fetch + compile.
const cache = new Map();
const load = (base, file, kind) => {
  const key = `${base}/${file}`;
  if (!cache.has(key)) {
    const res = fetch(key);
    cache.set(key, kind === "json" ? res.then((r) => r.json()) : WebAssembly.compileStreaming(res));
  }
  return cache.get(key);
};

export function makeFaustWam(moduleUrl) {
  const base = new URL(".", moduleUrl).href.replace(/\/$/, "");
  return class FaustWam extends WebAudioModule {
    _descriptorUrl = `${base}/descriptor.json`;

    async initialize(state) {
      await this._loadDescriptor();
      return super.initialize(state);
    }

    async createAudioNode(initialState) {
      const { moduleId, instanceId, descriptor } = this;
      const dspMeta = await load(base, "dsp-meta.json", "json");
      const factory = { module: await load(base, "dsp-module.wasm", "wasm"), json: JSON.stringify(dspMeta), soundfiles: {} };
      const voices = descriptor.faustMeta?.voices ?? 0;
      const faustNode = voices
        ? await new FaustPolyDspGenerator().createNode(this.audioContext, voices, `${moduleId}Faust`, factory,
            await load(base, "mixer-module.wasm", "wasm"), undefined, false, undefined, undefined, { moduleId, instanceId })
        : await new FaustMonoDspGenerator().createNode(this.audioContext, `${moduleId}Faust`, factory,
            false, undefined, undefined, { moduleId, instanceId });
      const paramMgrNode = await ParamMgrFactory.create(this, { internalParamsConfig: Object.fromEntries(faustNode.parameters) });
      const node = new FaustCompositeAudioNode(this.audioContext);
      node.setup(faustNode, paramMgrNode);
      if (initialState) node.setState(initialState);
      return node;
    }
  };
}
