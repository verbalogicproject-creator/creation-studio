import type { LayoutMap } from "./types.ts";

/** STUB from the FX-wave foundation commit (2026-10-12): the lane that owns this module replaces it with the full layout. */
export const PROGATE_LAYOUT: LayoutMap = {
  module: "progate",
  quick: [{ param: "threshold", label: "Threshold" }],
  plates: [
    { id: "gate", title: "Gate", items: [{ param: "threshold", label: "Threshold" }, { param: "mix", label: "Mix", percent: true }] },
  ],
};
