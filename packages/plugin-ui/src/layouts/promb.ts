import type { LayoutMap } from "./types.ts";

/** STUB from the FX-wave foundation commit (2026-10-12): the lane that owns this module replaces it with the full layout. */
export const PROMB_LAYOUT: LayoutMap = {
  module: "promb",
  quick: [{ param: "xover1", label: "Low split" }],
  plates: [
    { id: "bands", title: "Bands", items: [{ param: "xover1", label: "Low split" }, { param: "xover2", label: "High split" }] },
  ],
};
