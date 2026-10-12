import type { LayoutMap } from "./types.ts";

export const PROGATE_LAYOUT: LayoutMap = {
  module: "progate",
  quick: [{ param: "threshold", label: "Threshold" }, { param: "range", label: "Range" }, { param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "gate", title: "Gate", items: [
      { param: "threshold", label: "Threshold" }, { param: "hysteresis", label: "Hysteresis" },
      { param: "range", label: "Range" }, { param: "ratio", label: "Ratio", unit: ":1" }, { param: "knee", label: "Knee" },
    ] },
    { id: "timing", title: "Timing", items: [
      { param: "attack", label: "Attack", taper: "log" }, { param: "hold", label: "Hold" },
      { param: "release", label: "Release", taper: "log" }, { param: "lookahead", label: "Lookahead" },
    ] },
    { id: "key", title: "Key", items: [
      { param: "detector", label: "Peak to RMS", percent: true }, { param: "sc_hp", label: "High-pass" },
      { param: "sc_lp", label: "Low-pass", taper: "log" }, { param: "stereo_link", label: "Stereo link", percent: true },
      { param: "listen", label: "Listen", control: "switch" },
    ] },
    { id: "output", title: "Output", items: [
      { param: "makeup", label: "Makeup" }, { param: "mix", label: "Mix", percent: true },
    ] },
  ],
};
