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

/** The reverbs a return can hold. Room is the default (our own, with no licensing strings); Zita and Space stay for songs that have them. */
export const REVERB_MODULES = ["room", "zita", "space"] as const;
export type ReverbModule = (typeof REVERB_MODULES)[number];
export const REVERB_NAMES: Record<ReverbModule, string> = { room: "Room", zita: "Zita", space: "Space" };
export const isReverbModule = (id: string): id is ReverbModule => (REVERB_MODULES as readonly string[]).includes(id);

/** The decay parameter of each reverb (Zita's mid decay is the one the others call decay), with its range. */
export const REVERB_DECAY: Record<ReverbModule, { param: string; min: number; max: number }> = {
  room: { param: "decay", min: 0.2, max: 30 },
  zita: { param: "rt60_mid", min: 0.5, max: 15 },
  space: { param: "decay", min: 0.2, max: 30 },
};

/** The parameters each reverb has, so a swap knows which stored values and cables still have somewhere to go (a test compares this with the descriptors). */
export const REVERB_PARAMS: Record<ReverbModule, readonly string[]> = {
  room: ["damping", "decay", "level", "low_cut", "predelay", "size", "wet"],
  zita: ["crossover", "hf_damping", "level", "low_cut", "predelay", "rt60_low", "rt60_mid", "wet"],
  space: ["damping", "decay", "diffusion", "hf_decay", "level", "low_cut", "mod_depth", "predelay", "size", "wet"],
};

const ROOM_ITEMS: Item[] = [
  { param: "decay", label: "Decay" },
  { param: "size", label: "Size" },
  { param: "damping", label: "Damping" },
  { param: "predelay", label: "Pre-delay" },
  { param: "low_cut", label: "Low cut" },
  { param: "level", label: "Level" },
];

/** The knobs a return's reverb shows, by module: the main row and the "More" row. `wet` is never offered (1 on a return). */
export const REVERB_LAYOUTS: Record<ReverbModule, { main: Item[]; more: Item[] }> = {
  room: { main: ROOM_ITEMS, more: [] },
  zita: { main: REVERB_ITEMS, more: REVERB_MORE_ITEMS },
  space: { main: ROOM_ITEMS, more: [{ param: "diffusion", label: "Diffusion" }, { param: "hf_decay", label: "High decay" }, { param: "mod_depth", label: "Modulation" }] },
};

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
