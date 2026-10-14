import type { LayoutMap, PlateDef } from "./types.ts";
const band = (n: number, title: string): PlateDef => ({ id: `band${n}`, title, items: [
  { param: `b${n}_thr`, label: "Threshold" }, { param: `b${n}_ratio`, label: "Ratio" },
  { param: `b${n}_up_ratio`, label: "Up ratio" }, { param: `b${n}_attack`, label: "Attack" },
  { param: `b${n}_release`, label: "Release" }, { param: `b${n}_gain`, label: "Makeup" },
  { param: `b${n}_drive`, label: "Drive" }, { param: `b${n}_drive_type`, label: "Drive type", control: "steps", choices: ["Character", "Soft", "Tube", "Tape", "Hard"] },
] });
/** Temporary complete AutoFace; the Polish face lane owns its replacement. */
export const POLISH_LAYOUT: LayoutMap = {
  module: "polish",
  quick: [{ param: "amount", label: "Amount", percent: true }, { param: "character", label: "Character", control: "steps", choices: ["Tight", "Warm", "Dense", "Clean"] }, { param: "auto_gain", label: "Auto gain", control: "switch" }],
  plates: [
    { id: "main", title: "Polish", items: [{ param: "amount", label: "Amount", percent: true }, { param: "character", label: "Character", control: "steps", choices: ["Tight", "Warm", "Dense", "Clean"] }, { param: "auto_gain", label: "Auto gain", control: "switch" }, { param: "in_gain", label: "Input" }, { param: "low_cut", label: "20 Hz cut", control: "switch" }] },
    { id: "bands", title: "Crossovers", items: [{ param: "xover1", label: "Low split" }, { param: "xover2", label: "High split" }] },
    band(1, "Low"), band(2, "Mid"), band(3, "High"),
    { id: "stereo", title: "Stereo", items: [{ param: "low_mono_hz", label: "Mono below" }, { param: "mid_width", label: "Mid width" }] },
    { id: "master", title: "Master", items: [{ param: "glue_ratio", label: "Glue ratio" }, { param: "ceiling", label: "Ceiling" }, { param: "oversample", label: "Quality", control: "steps", choices: ["Eco 1×", "HQ 2×"] }] },
  ],
};
