import type { ParamBridge } from "@creation-studio/plugin-ui";

/** The same begin/set/commit path as a face: one envelope, including cancellation on a refusal. */
export async function setParameter(bridge: ParamBridge, param: string, value: number): Promise<number> {
  const spec = bridge.spec.params.find((p) => p.name === param);
  if (!spec?.caps.editable || !Number.isFinite(value) || value < spec.min || value > spec.max) throw new Error("Value is outside the editable parameter's range.");
  if (bridge.get(param).gesture !== undefined) throw new Error("This parameter already has a gesture in progress.");
  const g = bridge.begin([param]);
  try {
    g.set(param, value);
    if (!await g.commit()) throw new Error("The gesture was refused.");
    return bridge.get(param).base;
  } catch (e) { g.cancel(); throw e; }
}
