import type { LayoutMap } from "./types.ts";

/** STUB from the FX-wave foundation commit (2026-10-12): the lane that owns this module replaces it with the full layout. */
export const DELAY3D_LAYOUT: LayoutMap = {
  module: "delay3d",
  quick: [{ param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }] },
  ],
};
