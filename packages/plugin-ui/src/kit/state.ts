// Shared parts of the kit's components. `ForcedState` is for tests and the mockups only: it pins the look of a state
// (the CSS draws `:hover`, `:focus-visible` and `:active` the same way as `.is-hover`, `.is-focus` and `.is-active`).
import { useEffect, useState } from "react";
import type { ParamBridge, ParamValue } from "../bridge.ts";

export const STATES = ["rest", "hover", "focus", "active", "modulated", "disabled"] as const;
export type ForcedState = (typeof STATES)[number];

/** The attributes every kit control carries for its state. */
export function stateProps(base: string, state: ForcedState | undefined, disabled: boolean, modulated: boolean) {
  const s: ForcedState = disabled ? "disabled" : state ?? (modulated ? "modulated" : "rest");
  return {
    className: `${base} is-${s}${modulated && s !== "modulated" ? " is-modulated" : ""}`,
    "data-state": s,
    ...(s === "disabled" ? { "aria-disabled": true as const } : {}),
  };
}

/** A parameter's value, live: it re-reads whenever the bridge says that parameter changed. */
export function useParam(bridge: ParamBridge, param: string): ParamValue {
  const [v, setV] = useState<ParamValue>(() => bridge.get(param));
  useEffect(() => {
    setV(bridge.get(param));
    return bridge.subscribe((changed) => { if (changed.includes(param)) setV(bridge.get(param)); });
  }, [bridge, param]);
  return v;
}

/** The parameter's spec; a face never asks for one the module does not have. */
export function specOfParam(bridge: ParamBridge, param: string) {
  const p = bridge.spec.params.find((x) => x.name === param);
  if (!p) throw new Error(`${bridge.spec.id} has no parameter ${param}.`);
  return p;
}

export const isModulated = (v: ParamValue) => v.applied !== undefined || (v.modulation?.cables ?? 0) > 0;
