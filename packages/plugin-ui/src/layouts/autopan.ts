import type { LayoutMap } from "./types.ts";

export const AUTOPAN_SHAPES = ["Sine", "Triangle", "Saw up", "Saw down", "Square", "Random S&H"];
export const AUTOPAN_MODES = ["Balance", "Constant power", "Stereo rotate", "M/S width"];
// Indices 0–10 are the shared FX0 contract. Values after them were appended
// for Auto-Pan; do not reorder either group because hosts automate this ID.
export const AUTOPAN_SYNC = ["Free", "1/4", "1/4 dot", "1/8", "1/8 dot", "1/16", "1/16 dot", "1/8T", "1/4T", "1/2", "1/16T", "1/32", "1/1", "2 bars", "4 bars"];

export const AUTOPAN_LAYOUT: LayoutMap = {
  module: "autopan",
  quick: [
    { param: "depth", label: "Depth", percent: true }, { param: "sync", label: "Sync", control: "stepper", choices: AUTOPAN_SYNC },
    { param: "shape", label: "Shape", control: "steps", choices: AUTOPAN_SHAPES }, { param: "mix", label: "Mix", percent: true },
  ],
  plates: [
    { id: "motion", title: "Motion", items: [
      { param: "rate", label: "Rate", taper: "log" }, { param: "sync", label: "Sync", control: "stepper", choices: AUTOPAN_SYNC },
      { param: "shape", label: "Shape", control: "steps", choices: AUTOPAN_SHAPES }, { param: "depth", label: "Depth", percent: true },
      { param: "width", label: "Width", percent: true }, { param: "phase", label: "Phase", percent: true },
      { param: "smooth", label: "Smooth", percent: true },
    ] },
    { id: "mode", title: "Pan law", items: [{ param: "mode", label: "Mode", control: "steps", choices: AUTOPAN_MODES }] },
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};
