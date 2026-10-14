// Moved from apps/web in DK1e (see types.ts). Pure data.
import type { Item } from "./types.ts";
import { DELAY_SYNC_NAMES } from "./effects.ts";

export type ModKind = "lfo" | "envfollow" | "random";

export const LFO_SHAPE_NAMES = ["Sine", "Triangle", "Saw up", "Saw down", "Square", "Sample and hold"];
/** The note values of `sync` (0 is free, in Hz): the delay's table, with Hz for free. */
export const MOD_SYNC_NAMES: readonly string[] = ["Free (Hz)", ...DELAY_SYNC_NAMES.slice(1)];

/** The LFO's `sync` names: the ten note values, then the bar divisions appended (values 11..14; saved songs keep their numbers). */
export const LFO_SYNC_NAMES: readonly string[] = [...MOD_SYNC_NAMES, "1 bar", "2 bars", "4 bars", "8 bars"];

/** The panel of each kind: the parameters in order, as the descriptor tags them. `choices` makes a stepped parameter keys or a stepper. */
export const MOD_ITEMS: Record<ModKind, Item[]> = {
  lfo: [
    { param: "shape", label: "Shape", control: "steps", choices: LFO_SHAPE_NAMES },
    { param: "sync", label: "Sync", control: "stepper", choices: [...LFO_SYNC_NAMES] },
    { param: "rate_hz", label: "Rate" },
    { param: "phase", label: "Phase", percent: true },
    { param: "retrig", label: "Retrigger", control: "switch" },
    { param: "smooth_ms", label: "Smooth" },
    { param: "anchor", label: "Bar anchor", control: "switch" },
  ],
  envfollow: [
    { param: "attack_ms", label: "Attack", taper: "log" },
    { param: "release_ms", label: "Release", taper: "log" },
    { param: "floor_db", label: "Floor" },
  ],
  random: [
    { param: "sync", label: "Sync", control: "stepper", choices: [...MOD_SYNC_NAMES] },
    { param: "rate_hz", label: "Rate" },
    { param: "retrig", label: "Retrigger", control: "switch" },
    { param: "smooth_ms", label: "Glide" },
  ],
};
