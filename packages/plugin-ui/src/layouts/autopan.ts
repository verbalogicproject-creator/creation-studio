import type { LayoutMap } from "./types.ts";

/** STUB from the FX-wave foundation commit (2026-10-12): the lane that owns this module replaces it with the full layout. */
export const AUTOPAN_LAYOUT: LayoutMap = {
  module: "autopan",
  quick: [{ param: "depth", label: "Depth", percent: true }],
  plates: [
    { id: "motion", title: "Motion", items: [{ param: "depth", label: "Depth", percent: true }] },
  ],
};
