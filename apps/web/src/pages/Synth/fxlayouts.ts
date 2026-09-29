// Which parameters of each effect the Lite screens show, under which labels. Like layouts.ts, the
// list is joined to the module's descriptor (labels, ranges, tapers come from there). A meter
// (`reduction`, type hbargraph) is never a knob: it has its own readout place. `bpm` (delay) is
// written by the host and `wet` (reverb) is 1 on a return bus, so neither is offered.
import type { ControlModel, Item } from "./layouts.ts";
import { controlFor } from "./layouts.ts";
import type { ModuleFacts } from "./modules.ts";

export const EQ_GAIN_ITEMS: Item[] = [
  { param: "low_gain", label: "Low" },
  { param: "mid_gain", label: "Mid" },
  { param: "high_gain", label: "High" },
];
export const EQ_FREQ_ITEMS: Item[] = [
  { param: "low_freq", label: "Low freq" },
  { param: "mid_freq", label: "Mid freq" },
  { param: "high_freq", label: "High freq" },
];

export const COMP_MAIN_ITEMS: Item[] = [
  { param: "threshold", label: "Threshold" },
  { param: "ratio", label: "Ratio", unit: "×", taper: "log" },
  { param: "mix", label: "Mix", percent: true },
  { param: "makeup", label: "Make-up" },
];
export const COMP_MORE_ITEMS: Item[] = [
  { param: "attack", label: "Attack" },
  { param: "release", label: "Release" },
  { param: "knee", label: "Knee" },
];

export const REVERB_ITEMS: Item[] = [
  { param: "rt60_mid", label: "Decay" },
  { param: "hf_damping", label: "Damping" },
  { param: "predelay", label: "Pre-delay" },
  { param: "low_cut", label: "Low cut" },
  { param: "level", label: "Level" },
];
export const REVERB_MORE_ITEMS: Item[] = [
  { param: "rt60_low", label: "Low decay" },
  { param: "crossover", label: "Crossover" },
];

/** The delay's note value is a stepped selector (see DELAY_SYNC_NAMES); the rest are knobs. Time shows only in free mode. */
export const DELAY_ITEMS: Item[] = [
  { param: "feedback", label: "Feedback", percent: true },
  { param: "pingpong", label: "Ping-pong", control: "switch" },
  { param: "fb_lowpass", label: "Feedback low-pass" },
  { param: "fb_highpass", label: "Feedback high-pass" },
  { param: "level", label: "Level" },
];
export const DELAY_TIME_ITEM: Item = { param: "time_ms", label: "Time" };

export const LIMITER_ITEMS: Item[] = [
  { param: "ceiling", label: "Ceiling" },
  { param: "release", label: "Release", taper: "log" },
];

/** Controls for the items the module really has (a parameter the descriptor lacks is skipped, never made up). */
export function controlsFor(facts: ModuleFacts | undefined, items: Item[]): ControlModel[] {
  if (facts === undefined) return [];
  const out: ControlModel[] = [];
  for (const item of items) {
    const p = facts.parameters.find((x) => x.name === item.param && x.type === "slider");
    if (p !== undefined) out.push(controlFor(p, item));
  }
  return out;
}
