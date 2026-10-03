import { create } from "zustand";
import type { Owner } from "./fx.ts";

export const HQ_FX_OPEN = "synth:open-hqfx";
export const useHqFx = create<{ owner: Owner | undefined; node: string | undefined }>()(() => ({ owner: undefined, node: undefined }));
export function openHqFx(owner: Owner, node?: string) {
  useHqFx.setState({ owner, node });
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(HQ_FX_OPEN));
}
