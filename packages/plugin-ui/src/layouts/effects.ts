// Moved from apps/web in DK1e (see types.ts). Pure data.
import type { Item, LayoutMap } from "./types.ts";

/** The delay's `sync` choices (0 = free time in ms). */
export const DELAY_SYNC_NAMES = ["Free (ms)", "1/4", "1/4 dotted", "1/8", "1/8 dotted", "1/16", "1/16 dotted", "1/8 triplet", "1/4 triplet", "1/2", "1/16 triplet"] as const;
export const delaySyncName = (n: number) => DELAY_SYNC_NAMES[Math.round(n)] ?? "—";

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
export const REVERB_MODULES = ["room", "zita", "space", "space3d"] as const;
export type ReverbModule = (typeof REVERB_MODULES)[number];
export const REVERB_NAMES: Record<ReverbModule, string> = { room: "Room", zita: "Zita", space: "Space", space3d: "Space 3D" };
export const isReverbModule = (id: string): id is ReverbModule => (REVERB_MODULES as readonly string[]).includes(id);

/** The decay parameter of each reverb (Zita's mid decay is the one the others call decay), with its range. */
export const REVERB_DECAY: Record<ReverbModule, { param: string; min: number; max: number }> = {
  room: { param: "decay", min: 0.2, max: 30 },
  zita: { param: "rt60_mid", min: 0.5, max: 15 },
  space: { param: "decay", min: 0.2, max: 30 },
  space3d: { param: "decay", min: 0.2, max: 30 },
};

/** The parameters each reverb has, so a swap knows which stored values and cables still have somewhere to go (a test compares this with the descriptors). */
export const REVERB_PARAMS: Record<ReverbModule, readonly string[]> = {
  room: ["damping", "decay", "level", "low_cut", "predelay", "size", "wet"],
  zita: ["crossover", "hf_damping", "level", "low_cut", "predelay", "rt60_low", "rt60_mid", "wet"],
  space: ["damping", "decay", "diffusion", "hf_decay", "level", "low_cut", "mod_depth", "predelay", "size", "wet"],
  space3d: ["bpm", "predelay", "predelay_sync", "decay", "size", "low_mult", "high_mult", "crossover", "diffusion", "mod_depth", "mod_rate", "width", "mono_low", "low_cut", "high_cut", "freeze", "duck", "duck_release", "wet", "level"],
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
  space3d: {
    main: [{ param: "decay", label: "Decay" }, { param: "size", label: "Size" }, { param: "predelay", label: "Pre-delay" }, { param: "width", label: "Width", percent: true }, { param: "duck", label: "Duck", percent: true }, { param: "level", label: "Level" }],
    more: [
      { param: "predelay_sync", label: "Tempo sync", control: "stepper", choices: DELAY_SYNC_NAMES.slice() },
      { param: "low_mult", label: "Low decay", unit: "×" }, { param: "high_mult", label: "High decay", unit: "×" }, { param: "crossover", label: "Crossover" },
      { param: "diffusion", label: "Diffusion", percent: true }, { param: "mod_depth", label: "Modulation", percent: true }, { param: "mod_rate", label: "Rate" },
      { param: "mono_low", label: "Mono below" }, { param: "low_cut", label: "Low cut" }, { param: "high_cut", label: "High cut" },
      { param: "freeze", label: "Freeze", control: "switch" }, { param: "duck_release", label: "Duck release" },
    ],
  },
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
  // 0.2.0: input drive into the limiter (the master loudness target; `studio song loudness` sets it from a measured render).
  { param: "gain", label: "Drive" },
  { param: "release", label: "Release", taper: "log" },
];

const MOD_SYNC_ITEMS = DELAY_SYNC_NAMES.slice();
const MOD_LFO_SHAPES = ["Sine", "Triangle", "Saw", "Square"];

export const DRIVE_LAYOUT: LayoutMap = {
  module: "drive",
  quick: [{ param: "drive", label: "Drive" }, { param: "tone", label: "Tilt" }, { param: "mix", label: "Mix", percent: true }, { param: "output", label: "Output" }],
  plates: [
    { id: "character", title: "Character", items: [{ param: "mode", label: "Mode", control: "steps", choices: ["Soft", "Tube", "Tape", "Hard", "Fold", "Bit"] }, { param: "drive", label: "Drive" }, { param: "bias", label: "Bias" }] },
    { id: "tone", title: "Tone", items: [{ param: "tone", label: "Tilt" }] },
    { id: "band", title: "Drive band", items: [{ param: "low_cut", label: "Low cut", taper: "log" }, { param: "high_cut", label: "High cut", taper: "log" }] },
    { id: "bit", title: "Bit", hint: "Aliasing is intentional in Bit mode", items: [{ param: "bits", label: "Bit depth", control: "stepper" }, { param: "rate", label: "Sample rate", taper: "log" }] },
    { id: "output", title: "Output", hint: "HQ oversamples 4x (clean, about three times the CPU); Eco runs at 1x", items: [{ param: "quality", label: "Quality", control: "steps", choices: ["Eco", "HQ"] }, { param: "auto", label: "Auto gain", control: "switch" }, { param: "mix", label: "Mix", percent: true }, { param: "output", label: "Output" }] },
  ],
};

/** Space 3D MVP. Every musical control is a port; only host-written bpm is hidden. */
export const SPACE3D_LAYOUT: LayoutMap = {
  module: "space3d",
  quick: [{ param: "decay", label: "Decay", taper: "log" }, { param: "size", label: "Size" }, { param: "width", label: "Width", percent: true }, { param: "wet", label: "Mix", percent: true }],
  plates: [
    { id: "space", title: "Space", items: [{ param: "predelay", label: "Pre-delay" }, { param: "predelay_sync", label: "Tempo sync", control: "stepper", choices: MOD_SYNC_ITEMS }, { param: "size", label: "Size" }, { param: "diffusion", label: "Diffusion", percent: true }] },
    { id: "decay", title: "Decay", items: [{ param: "decay", label: "Decay", taper: "log" }, { param: "low_mult", label: "Low decay", unit: "×" }, { param: "high_mult", label: "High decay", unit: "×" }, { param: "crossover", label: "Crossover", taper: "log" }, { param: "freeze", label: "Freeze", control: "switch" }] },
    { id: "motion", title: "Motion", items: [{ param: "mod_depth", label: "Modulation", percent: true }, { param: "mod_rate", label: "Rate", taper: "log" }] },
    { id: "stereo", title: "Stereo", items: [{ param: "width", label: "Width", percent: true }, { param: "mono_low", label: "Mono below", taper: "log" }, { param: "low_cut", label: "Low cut", taper: "log" }, { param: "high_cut", label: "High cut", taper: "log" }] },
    { id: "duck", title: "Duck", items: [{ param: "duck", label: "Duck", percent: true }, { param: "duck_release", label: "Release", taper: "log" }] },
    { id: "output", title: "Output", items: [{ param: "wet", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};

/** FX0 insert layouts. `bpm` is hidden and written by the host, so it deliberately has no plate. */
export const PHASER_LAYOUT: LayoutMap = {
  module: "phaser",
  quick: [{ param: "center", label: "Center", taper: "log" }, { param: "range", label: "Range", taper: "log" }, { param: "feedback", label: "Feedback", percent: true }, { param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "phaser", title: "Phaser", items: [{ param: "stages", label: "Stages", control: "stepper" }, { param: "feedback", label: "Feedback" }, { param: "center", label: "Center", taper: "log" }, { param: "range", label: "Range", taper: "log" }] },
    { id: "lfo", title: "LFO", items: [{ param: "rate", label: "Rate", taper: "log" }, { param: "sync", label: "Tempo sync", control: "stepper", choices: MOD_SYNC_ITEMS }, { param: "shape", label: "Shape", control: "steps", choices: MOD_LFO_SHAPES }, { param: "stereo", label: "Stereo phase", percent: true }] },
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};

export const FLANGER_LAYOUT: LayoutMap = {
  module: "flanger",
  quick: [{ param: "depth_ms", label: "Depth" }, { param: "feedback", label: "Feedback", percent: true }, { param: "through_zero", label: "Through zero", control: "switch" }, { param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "flanger", title: "Flanger", items: [{ param: "delay_ms", label: "Delay", taper: "log" }, { param: "depth_ms", label: "Depth" }, { param: "feedback", label: "Feedback" }, { param: "through_zero", label: "Through zero", control: "switch" }] },
    { id: "lfo", title: "LFO", items: [{ param: "rate", label: "Rate", taper: "log" }, { param: "sync", label: "Tempo sync", control: "stepper", choices: MOD_SYNC_ITEMS }, { param: "shape", label: "Shape", control: "steps", choices: MOD_LFO_SHAPES }, { param: "stereo", label: "Stereo phase", percent: true }] },
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};

export const CHORUS_LAYOUT: LayoutMap = {
  module: "chorus",
  quick: [{ param: "voices", label: "Voices", control: "stepper" }, { param: "depth_ms", label: "Depth" }, { param: "dimension", label: "Dimension", control: "switch" }, { param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "chorus", title: "Chorus", items: [{ param: "voices", label: "Voices", control: "stepper" }, { param: "delay_ms", label: "Delay", taper: "log" }, { param: "depth_ms", label: "Depth" }, { param: "spread", label: "Voice spread", percent: true }, { param: "dimension", label: "Dimension", control: "switch" }] },
    { id: "lfo", title: "LFO", items: [{ param: "rate", label: "Rate", taper: "log" }, { param: "sync", label: "Tempo sync", control: "stepper", choices: MOD_SYNC_ITEMS }, { param: "stereo", label: "Stereo phase", percent: true }] },
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};

export const SHIFTER_LAYOUT: LayoutMap = {
  module: "shifter",
  quick: [{ param: "shift_hz", label: "Shift" }, { param: "sweep_hz", label: "Sweep" }, { param: "feedback", label: "Feedback", percent: true }, { param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "shifter", title: "Frequency shifter", items: [{ param: "shift_hz", label: "Shift" }, { param: "sweep_hz", label: "Sweep" }, { param: "feedback", label: "Feedback" }] },
    { id: "lfo", title: "LFO", items: [{ param: "rate", label: "Rate", taper: "log" }, { param: "sync", label: "Tempo sync", control: "stepper", choices: MOD_SYNC_ITEMS }, { param: "shape", label: "Shape", control: "steps", choices: MOD_LFO_SHAPES }, { param: "stereo", label: "Stereo phase", percent: true }] },
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};
