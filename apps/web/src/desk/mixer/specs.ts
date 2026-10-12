import { moduleSpec } from "@creation-studio/synth";
import { specOf } from "../catalog.ts";

// The desk catalog currently normalizes descriptors without DSP input/output counts. Comp's
// descriptor has no explicit ports, so its key exists only in the shipped dsp-meta.json.
// Feed both to the SAME normalizer here; the coordinator can fold this into catalog.ts later.
const descriptors = import.meta.glob("../../../public/wam/*/descriptor.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
// Named JSON imports let the build discard the Faust UI/source metadata; only port counts ship.
const inputs = import.meta.glob("../../../public/wam/*/dsp-meta.json", { import: "inputs", eager: true }) as Record<string, number>;
const outputs = import.meta.glob("../../../public/wam/*/dsp-meta.json", { import: "outputs", eager: true }) as Record<string, number>;
const specs = new Map(Object.entries(descriptors).map(([path, raw]) => {
  const id = path.split("/").at(-2)!;
  const meta = path.replace("descriptor.json", "dsp-meta.json");
  const dsp = inputs[meta] === undefined ? undefined : { inputs: inputs[meta], outputs: outputs[meta] };
  return [id, moduleSpec(id, JSON.parse(raw), dsp)] as const;
}));
export const mixerSpec = (id: string) => specs.get(id) ?? specOf(id);
