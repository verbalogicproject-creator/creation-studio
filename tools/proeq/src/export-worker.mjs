import { WasmEQ } from "./wasm.mjs";
import { encodeWav } from "./analysis.mjs";
self.onmessage = ({ data }) => {
  try {
    const { module, meta, params, left, right, sr, skip = 0 } = data;
    const eq = new WasmEQ(module, meta, sr, 1024); eq.set(params);
    const l = new Float32Array(left.length - skip), r = new Float32Array(l.length);
    for (let at = 0; at < left.length; at += 1024) {
      const n = Math.min(1024, left.length - at);
      const out = eq.compute(left.subarray(at, at + n), right.subarray(at, at + n), n);
      const from = Math.max(0, skip - at), target = Math.max(0, at - skip);
      if (from < n) { l.set(out[0].subarray(from, n), target); r.set(out[1].subarray(from, n), target); }
    }
    const wav = encodeWav(l, r, sr); self.postMessage({ wav }, [wav]);
  } catch (error) { self.postMessage({ error: error.message }); }
};
