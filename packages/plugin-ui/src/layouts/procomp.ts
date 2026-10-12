import type { LayoutMap } from "./types.ts";

export const PROCOMP_LAYOUT: LayoutMap = {
  module: "procomp",
  quick: [{ param: "threshold", label: "Threshold" }, { param: "ratio", label: "Ratio" }, { param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "dynamics", title: "Dynamics", items: [
      { param: "threshold", label: "Threshold" }, { param: "ratio", label: "Ratio", unit: ":1" },
      { param: "knee", label: "Knee" }, { param: "limit", label: "Limit", control: "switch" },
    ] },
    { id: "timing", title: "Timing", items: [
      { param: "attack", label: "Attack", taper: "log" }, { param: "release", label: "Release", taper: "log" },
      { param: "auto_release", label: "Auto release", control: "switch" },
    ] },
    { id: "detector", title: "Detector", items: [
      { param: "detector", label: "Peak to RMS", percent: true }, { param: "lookahead", label: "Lookahead", taper: "lin" },
      { param: "sc_hp", label: "Key high-pass", taper: "lin" }, { param: "stereo_link", label: "Stereo link", percent: true },
      { param: "listen", label: "Key listen", control: "switch" },
    ] },
    { id: "output", title: "Output", items: [
      { param: "makeup", label: "Makeup" }, { param: "auto_gain", label: "Auto gain", control: "switch" },
      { param: "mix", label: "Mix", percent: true },
    ] },
  ],
};
