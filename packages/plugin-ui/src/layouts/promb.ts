import type { Item, LayoutMap, PlateDef } from "./types.ts";

export const DRIVE_TYPES = ["Soft", "Tube", "Tape", "Hard", "Fold"];

/** One band's plate (b1 low, b2 mid, b3 high; a fourth band would be b4_*). */
const band = (n: 1 | 2 | 3, title: string): PlateDef => ({
  id: `band${n}`,
  title,
  items: [
    { param: `b${n}_thr`, label: "Threshold" }, { param: `b${n}_ratio`, label: "Ratio", unit: ":1" },
    { param: `b${n}_up_thr`, label: "Up threshold" }, { param: `b${n}_up_ratio`, label: "Up ratio", unit: ":1" },
    { param: `b${n}_attack`, label: "Attack", taper: "log" }, { param: `b${n}_release`, label: "Release", taper: "log" },
    { param: `b${n}_gain`, label: "Gain" },
    { param: `b${n}_drive`, label: "Drive" },
    { param: `b${n}_drive_type`, label: "Drive type", control: "steps", choices: DRIVE_TYPES },
    { param: `b${n}_drive_mix`, label: "Drive mix", percent: true },
    { param: `b${n}_solo`, label: "Solo", control: "switch" }, { param: `b${n}_bypass`, label: "Bypass", control: "switch" },
  ],
});

const macros: Item[] = [
  { param: "depth", label: "Depth", percent: true }, { param: "time", label: "Time", unit: "×" },
  { param: "upward", label: "Upward", unit: "×" }, { param: "downward", label: "Downward", unit: "×" },
  { param: "drive_mids", label: "Drive mids", percent: true },
];

/** Pro Multiband: the Pro view has the band plates, the OTT view the macros (both are always reachable in the panel). */
export const PROMB_LAYOUT: LayoutMap = {
  module: "promb",
  quick: [
    { param: "depth", label: "Depth", percent: true }, { param: "upward", label: "Upward", unit: "×" },
    { param: "downward", label: "Downward", unit: "×" }, { param: "mix", label: "Mix", percent: true },
  ],
  plates: [
    { id: "mode", title: "Mode", hint: "Pro or OTT", items: [{ param: "mode", label: "View", control: "steps", choices: ["Pro", "OTT"] }] },
    { id: "bands", title: "Bands", items: [{ param: "xover1", label: "Low split" }, { param: "xover2", label: "High split" }] },
    { id: "macros", title: "OTT macros", hint: "drive the bands in OTT", items: macros },
    band(1, "Low"),
    band(2, "Mid"),
    band(3, "High"),
    { id: "dynamics", title: "Shared", items: [{ param: "knee", label: "Knee" }, { param: "link", label: "Stereo link", percent: true }] },
    { id: "output", title: "Output", items: [{ param: "in_gain", label: "Input" }, { param: "out_gain", label: "Output" }, { param: "mix", label: "Mix", percent: true }] },
  ],
};
