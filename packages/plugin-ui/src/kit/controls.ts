// Small bridge actions behind the toggles and the segments: one set each, so one undo step each.
import type { ParamBridge } from "../bridge.ts";

export async function commitToggle(bridge: ParamBridge, param: string, wasOn: boolean): Promise<boolean> {
  const p = bridge.spec.params.find((x) => x.name === param);
  if (!p || !p.caps.editable) return false;
  return (await bridge.set(param, wasOn ? p.min : p.max)) === true;
}

/** Choose segment `index` of a stepped parameter (values run from the minimum up by the step, one per choice). */
export async function commitChoice(bridge: ParamBridge, param: string, index: number): Promise<boolean> {
  const p = bridge.spec.params.find((x) => x.name === param);
  if (!p || !p.caps.editable) return false;
  const value = p.min + index * (p.step ?? 1);
  if (bridge.get(param).base === value) return false;
  return (await bridge.set(param, value)) === true;
}

export const choiceIndex = (min: number, step: number | undefined, value: number) => Math.round((value - min) / (step ?? 1));
