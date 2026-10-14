import { create } from "zustand";
import type { MidiLink } from "@creation-studio/synth";

export type MidiTarget = MidiLink["target"];
/** Gesture-owned state, independent of rendered elements and the focused window. */
export const useLastTouched = create<{ target?: MidiTarget; name?: string }>(() => ({}));
export function touchTarget(target: MidiTarget, name?: string) {
  useLastTouched.setState({ target: structuredClone(target), name });
}
export function clearLastTouched() { useLastTouched.setState({ target: undefined, name: undefined }); }
export const targetKey = (target: MidiTarget) => target.kind === "param"
  ? JSON.stringify(["param", target.owner.kind, "id" in target.owner ? target.owner.id : null, target.patch, target.canvas ?? null, target.node, target.param])
  : target.kind === "strip" ? `strip:${target.owner}:${target.param}:${target.bus ?? ""}`
  : target.kind === "macro" ? `macro:${target.channel}/${target.ref}` : `control:${target.ref}`;
