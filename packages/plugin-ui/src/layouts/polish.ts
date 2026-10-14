import type { Item, LayoutMap, PlateDef } from "./types.ts";

// Polish (2026-10-13): the "make the mix pop" master module. The parameter names below are the face lane's assumptions
// from `docs/workers/briefs/polish-dsp.md`; the DSP lane's descriptor decides, and the coordinator reconciles on merge
// (docs/workers/reports/polish-face.md lists every assumed name).

export const POLISH_CHARACTERS = ["Tight", "Warm", "Dense", "Clean"];
/** 0 follows the character (its own shaper per band); 1..4 pick one (polish.dsp `pg_band`: soft, tube, soft plus a 9 kHz low-pass, hard). */
export const POLISH_DRIVE_TYPES = ["Character", "Soft", "Tube", "Tape", "Hard"];

const band = (n: 1 | 2 | 3, title: string): PlateDef => ({
  id: `band${n}`,
  title,
  items: [
    { param: `b${n}_thr`, label: "Threshold" }, { param: `b${n}_ratio`, label: "Ratio", unit: ":1" },
    { param: `b${n}_up_ratio`, label: "Up ratio", unit: ":1" },
    { param: `b${n}_attack`, label: "Attack", taper: "log" }, { param: `b${n}_release`, label: "Release", taper: "log" },
    { param: `b${n}_gain`, label: "Gain", unit: "dB" },
    { param: `b${n}_drive`, label: "Drive" },
    { param: `b${n}_drive_type`, label: "Drive type", control: "steps", choices: POLISH_DRIVE_TYPES },
  ],
});

export const POLISH_MAIN: Item[] = [
  { param: "amount", label: "Amount", percent: true },
  { param: "character", label: "Character", control: "steps", choices: POLISH_CHARACTERS },
];
export const POLISH_OUTPUT: Item[] = [
  { param: "auto_gain", label: "Auto gain", control: "switch" },
  { param: "ceiling", label: "Ceiling" },
];

/** Polish: Amount and the four characters up front; everything else is on the Advanced tab. */
export const POLISH_LAYOUT: LayoutMap = {
  module: "polish",
  quick: [{ param: "amount", label: "Amount", percent: true }, { param: "character", label: "Character", control: "steps", choices: POLISH_CHARACTERS }],
  plates: [
    { id: "main", title: "Main", items: POLISH_MAIN },
    { id: "output", title: "Output", items: POLISH_OUTPUT },
    { id: "input", title: "Input", items: [{ param: "in_gain", label: "Input" }, { param: "low_cut", label: "Low cut", control: "switch" }] },
    { id: "bands", title: "Bands", items: [{ param: "xover1", label: "Low split" }, { param: "xover2", label: "High split" }] },
    band(1, "Low"),
    band(2, "Mid"),
    band(3, "High"),
    { id: "stereo", title: "Stereo", items: [{ param: "low_mono_hz", label: "Mono below" }, { param: "mid_width", label: "Mid width" }] },
    { id: "glue", title: "Glue", items: [{ param: "glue_ratio", label: "Glue ratio", unit: ":1" }] },
    { id: "quality", title: "Quality", hint: "HQ oversamples; Eco runs at 1x", items: [{ param: "oversample", label: "Quality", control: "steps", choices: ["Eco", "HQ"] }] },
  ],
};
