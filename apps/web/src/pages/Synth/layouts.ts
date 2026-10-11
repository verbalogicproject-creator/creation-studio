// The instrument panels are built from the module's parameter list (its descriptor.json), not by
// hand. A layout map says, per module, which parameter goes on which plate, in which order, under
// which label, as which control and on which taper. buildPanel() joins the map to the parameter
// list and adds a last plate, "More", with a generic knob for every parameter the map does not
// place. So a parameter the DSP gains shows up at once, and giving it a proper place later is one
// line in the map below.
//
// HOW TO PLACE A PARAMETER: add `{ param: "<short name>", label: "…" }` to the `items` of the plate
// it belongs on (short name = the descriptor's `name`, the address without the module prefix).
// Optional fields: `control` (knob | fader | switch | entry), `taper` (lin | log), `percent`
// (a 0..1 value shown as 0..100 %), `unit` (a display unit for a bare number), `note` (a pitch in Hz).
//
// No DOM and no React here, so vitest checks the maps against the real descriptors.
import { clamp01, logTaper, type ParamSpec, type Taper } from "./controls/logic.ts";
import type { ModuleFacts, ModuleParam } from "./modules.ts";

/** `steps`: a stepped parameter shown as segmented keys, one per value from the minimum up, with the words in `choices`. `stepper`: the same for many values (a note value): a minus key, the name, a plus key. */
export type ControlKind = "knob" | "fader" | "switch" | "entry" | "steps" | "stepper";
export type TaperKind = "lin" | "log";

export type Item = {
  /** The parameter's short name: "cutoff". */
  param: string;
  label: string;
  control?: ControlKind;
  /** Frequencies and times are log; everything else is linear. Leave it out to follow that rule. */
  taper?: TaperKind;
  /** A 0..1 value shown and typed as 0..100 %. */
  percent?: boolean;
  /** A display unit for a unitless value ("×" for a gain factor). */
  unit?: string;
  /** A pitch in Hz: "show" prints the nearest note and cents beside the value (and accepts a note name); "accept" only accepts the name. */
  note?: "show" | "accept";
  /** For `steps`: the words of each value, from the parameter's minimum up ("Saw", "Pulse", ...). */
  choices?: string[];
};

/** The parameter names of the amp envelope. `hold` is optional: when the module has none, the hold point is absent. */
export type EnvelopeStages = {
  attack: string;
  hold?: string;
  decay: string;
  sustain: string;
  release: string;
  /** Tempo sync (psybass 0.3.0): the `sync` switch, and decay and release as shares of the step (`sync_decay`, `sync_release`). All three or none. */
  sync?: string;
  syncDecay?: string;
  syncRelease?: string;
};

/** A plate that collapses when a switch is on: the `hides` parameters are left out and `text` says why. */
export type PlateLink = { param: string; hides: string[]; text: string };

export type PlateDef = {
  id: string;
  title: string;
  /** One quiet line beside the title ("saw to square"). */
  hint?: string;
  items?: Item[];
  /** This plate is the envelope editor instead of a row of controls. */
  envelope?: EnvelopeStages;
  /** This plate is ONE envelope editor with a tab key per envelope (the FM synth's amp, M1 and M2 depth): only the chosen one is drawn. */
  tabs?: { label: string; envelope: EnvelopeStages }[];
  /** The plate collapses to one line while the switch `link.param` is on. */
  link?: PlateLink;
  /** This plate is drawn as a diagram of its controls instead of a row (`fm`: the operator flow of the FM synth, parts/FmFlow.tsx). */
  diagram?: "fm";
};

/**
 * `quick` is the Quick plate: the few knobs that matter most, shown at the top of the panel. A Quick knob is the same
 * target as its home knob on the full plates (both are live), so this list only says which parameters, under which
 * label. A later module needs only its list.
 */
export type LayoutMap = { module: string; plates: PlateDef[]; quick?: Item[] };

/** Parameters the notes drive (pitch, velocity, gate): not something to turn, so they get no control at all. */
export const NOTE_DRIVEN: readonly string[] = ["gate", "gain", "freq"];
/** Parameters the host writes (`bpm` from the tempo, `retrig` on a slide): not knobs and not "More". The descriptor has no hidden flag, so they are skipped by name. */
export const HOST_WRITTEN: readonly string[] = ["bpm", "retrig", "song_time"];

export const KICK_LAYOUT: LayoutMap = {
  module: "kick",
  quick: [{ param: "tune", label: "Tune", note: "show" }, { param: "decay", label: "Decay" }, { param: "click", label: "Click", percent: true }, { param: "drive", label: "Drive", unit: "×" }],
  plates: [
    {
      id: "pitch",
      title: "Pitch",
      items: [
        { param: "tune", label: "Tune", note: "show" },
        { param: "pitch_amount", label: "Sweep" },
        { param: "pitch_decay", label: "Sweep time", taper: "log" },
      ],
    },
    {
      id: "body",
      title: "Body",
      items: [
        { param: "decay", label: "Decay" },
        { param: "hold", label: "Hold" },
      ],
    },
    {
      id: "click",
      title: "Click",
      items: [
        { param: "click", label: "Click", percent: true },
        { param: "click_tone", label: "Click tone" },
      ],
    },
    {
      id: "drive",
      title: "Drive",
      items: [
        { param: "drive", label: "Drive", unit: "×" },
        { param: "clip", label: "Clip", percent: true },
      ],
    },
    { id: "output", title: "Output", items: [{ param: "level", label: "Level" }, { param: "accent_gain", label: "Accent" }] },
  ],
};

export const PSYBASS_LAYOUT: LayoutMap = {
  module: "psybass",
  quick: [
    { param: "cutoff", label: "Cutoff", note: "accept" },
    { param: "reso", label: "Resonance", percent: true },
    { param: "drive", label: "Drive", percent: true },
    { param: "hold", label: "Hold" },
    { param: "sync_decay", label: "Slope", percent: true },
    { param: "sub", label: "Sub", percent: true },
  ],
  plates: [
    {
      id: "osc",
      title: "Osc",
      items: [
        { param: "wave", label: "Saw/Pulse", percent: true },
        { param: "pulse_width", label: "Pulse width", percent: true },
        { param: "sub", label: "Sub", percent: true },
        { param: "slide_time", label: "Slide", taper: "log" },
      ],
    },
    {
      id: "filter",
      title: "Filter",
      items: [
        { param: "cutoff", label: "Cutoff", note: "accept" },
        { param: "reso", label: "Resonance", percent: true },
      ],
    },
    {
      id: "filter-env",
      title: "Filter envelope",
      link: { param: "env_link", hides: ["fenv_attack", "fenv_hold", "filter_decay"], text: "follows the amp envelope" },
      items: [
        { param: "env_amount", label: "Amount" },
        { param: "env_link", label: "Envelope → cutoff", control: "switch" },
        { param: "fenv_attack", label: "Attack", taper: "log" },
        { param: "fenv_hold", label: "Hold" },
        { param: "filter_decay", label: "Decay", taper: "log" },
      ],
    },
    { id: "amp", title: "Amp envelope", envelope: { attack: "attack", hold: "hold", decay: "decay", sustain: "sustain", release: "release", sync: "sync", syncDecay: "sync_decay", syncRelease: "sync_release" } },
    { id: "drive", title: "Drive", items: [{ param: "drive", label: "Drive", percent: true }] },
    { id: "output", title: "Output", items: [{ param: "level", label: "Level" }] },
  ],
};

/** The Acid's two waves: the descriptor's `wave` is a 0 or 1 step (the square is shaped from the saw). */
export const ACID_WAVES = ["Saw", "Square"];

/** The Acid's distortion types (`dist_type`, stepped 0 to 3). */
export const ACID_DIST_TYPES = ["Off", "Overdrive", "Distortion", "Fuzz"];

/**
 * Acid 0.2.0, an acid line synth for melodies and patterns (the user's TD-3), never a bass: a saw or square, the 303's resonant filter (cutoff, resonance, env mod),
 * a filter envelope with attack, decay, sustain and release (0 for attack, sustain and release is the classic 303 behaviour), an amp envelope with the same three,
 * the accent circuit, slide, and a distortion with three types. Accent and slide are PER NOTE (the flags on a note in the Roll, which the engine hands to the
 * module), so the only knobs on the Accent plate are how hard an accent hits and the slide time; the hint says where slide is.
 * The filter envelope is drawn as the envelope editor (its four stages are four parameters: fenv_attack, decay, fenv_sustain, fenv_release); the amp envelope has no
 * decay (the amp is the 303's long exponential that the gate cuts), so it is three knobs. Labels are ours: the descriptor puts all envelope parameters on one plate.
 */
export const ACID_LAYOUT: LayoutMap = {
  module: "acid",
  quick: [
    { param: "cutoff", label: "Cutoff", note: "accept" },
    { param: "reso", label: "Resonance", percent: true },
    { param: "env_mod", label: "Env mod", percent: true },
    { param: "decay", label: "Decay", taper: "log" },
    { param: "fenv_attack", label: "Filter attack" },
    { param: "fenv_sustain", label: "Filter sustain", percent: true },
    { param: "fenv_release", label: "Filter release" },
    { param: "drive", label: "Drive", percent: true },
  ],
  plates: [
    {
      id: "osc",
      title: "Osc",
      hint: "saw to square",
      items: [{ param: "wave", label: "Saw Square", control: "steps", choices: ACID_WAVES }, { param: "tune", label: "Tune" }],
    },
    { id: "filter", title: "Filter", items: [{ param: "cutoff", label: "Cutoff", note: "accept" }, { param: "reso", label: "Resonance", percent: true }, { param: "env_mod", label: "Env mod", percent: true }] },
    { id: "fenv", title: "Filter envelope", hint: "0 attack, sustain and release is the classic 303", envelope: { attack: "fenv_attack", decay: "decay", sustain: "fenv_sustain", release: "fenv_release" } },
    { id: "fsync", title: "Decay sync", hint: "0 is free: the Decay knob rules. 1 to 16 lock the decay to that many sixteenths", items: [{ param: "decay_sync", label: "Sixteenths" }] },
    { id: "amp", title: "Amp envelope", hint: "0 is the classic: the gate cuts the note", items: [{ param: "amp_attack", label: "Attack" }, { param: "amp_sustain", label: "Sustain", percent: true }, { param: "amp_release", label: "Release" }] },
    { id: "accent", title: "Accent and Slide", hint: "slide is a flag on the note, set in the Roll", items: [{ param: "accent", label: "Accent", percent: true }, { param: "slide_time", label: "Slide time" }] },
    {
      id: "dist",
      title: "Distortion",
      items: [{ param: "dist_type", label: "Type", control: "steps", choices: ACID_DIST_TYPES }, { param: "drive", label: "Drive", percent: true }, { param: "dist_tone", label: "Tone", percent: true }],
    },
    { id: "output", title: "Output", items: [{ param: "level", label: "Level" }] },
  ],
};

/**
 * The Sample Synth: one sample played across the keyboard from its root note. The sample's name and root note (with "Detect root") sit above the
 * plates (parts/SampleBlock.tsx); the plates are the playback (start, end, reverse, tune), the amp envelope (with the tempo-locked mode), the
 * filter and the output. `bpm` is written by the host and is not shown.
 */
export const SAMPLESYNTH_LAYOUT: LayoutMap = {
  module: "samplesynth",
  quick: [
    { param: "level", label: "Level" },
    { param: "tune", label: "Tune" },
    { param: "cutoff", label: "Cutoff", note: "accept" },
    { param: "attack", label: "Attack", taper: "log" },
    { param: "release", label: "Release", taper: "log" },
    { param: "sync", label: "Tempo-locked", control: "switch" },
  ],
  plates: [
    {
      id: "sample",
      title: "Sample",
      items: [
        { param: "start", label: "Start", percent: true },
        { param: "end", label: "End", percent: true },
        { param: "reverse", label: "Reverse", control: "switch" },
        { param: "tune", label: "Tune" },
      ],
    },
    { id: "amp", title: "Amp envelope", envelope: { attack: "attack", hold: "hold", decay: "decay", sustain: "sustain", release: "release", sync: "sync", syncDecay: "sync_decay", syncRelease: "sync_release" } },
    {
      id: "filter",
      title: "Filter",
      items: [
        { param: "cutoff", label: "Cutoff", note: "accept" },
        { param: "reso", label: "Resonance", percent: true },
        { param: "env_amount", label: "Env amount" },
        { param: "env_link", label: "Envelope → cutoff", control: "switch" },
        { param: "filter_decay", label: "Filter decay", taper: "log" },
      ],
    },
    {
      id: "output",
      title: "Output",
      items: [
        { param: "level", label: "Level" },
        { param: "velocity", label: "Velocity", percent: true },
        { param: "glide", label: "Glide", taper: "log" },
      ],
    },
  ],
};

/** The Lite Synth's stepped parameters, in words (the descriptor carries no choice text, the DSP source documents the values). */
export const LITE_WAVES = ["Saw", "Pulse", "Triangle", "Sine"];
export const LITE_FILTERS = ["Low", "High", "Band"];
export const LITE_LFO_SHAPES = ["Sine", "Triangle", "Saw", "Square", "S&H"];
export const LITE_LFO_TARGETS = ["Cutoff", "Pitch", "Volume"];
export const LITE_LFO_SYNC = ["Free", "1/4", "1/4 dotted", "1/8", "1/8 dotted", "1/16", "1/16 dotted", "1/8 triplet", "1/4 triplet", "1/2", "1/16 triplet"];
export const LITE_OCTAVES = ["-2", "-1", "0", "+1", "+2"];

/**
 * The Lite Synth: two oscillators with a sub, a filter with its own envelope (or following the amp envelope: the Link key), the tempo-locked AHDSR,
 * one LFO and the output. The plates and labels are the descriptor's own tags (`plate`, `label`); a test holds the layout to them. `bpm`, `retrig`
 * and `song_time` are written by the host and skipped by name. Every stepped parameter is a row of segmented keys.
 */
export const LITESYNTH_LAYOUT: LayoutMap = {
  module: "litesynth",
  quick: [
    { param: "cutoff", label: "Cutoff", note: "accept" },
    { param: "reso", label: "Resonance", percent: true },
    { param: "env_amount", label: "Env amount" },
    { param: "osc_mix", label: "Osc mix", percent: true },
    { param: "lfo_amount", label: "LFO amount", percent: true },
    { param: "level", label: "Level" },
  ],
  plates: [
    {
      id: "osc",
      title: "Osc",
      items: [
        { param: "osc1_wave", label: "Osc 1 wave", control: "steps", choices: LITE_WAVES },
        { param: "osc2_wave", label: "Osc 2 wave", control: "steps", choices: LITE_WAVES },
        { param: "osc2_octave", label: "Osc 2 octave", control: "steps", choices: LITE_OCTAVES },
        { param: "osc_mix", label: "Osc mix", percent: true },
        { param: "osc2_detune", label: "Osc 2 detune" },
        { param: "pulse_width", label: "Pulse width", percent: true },
        { param: "sub", label: "Sub", percent: true },
      ],
    },
    {
      id: "filter",
      title: "Filter",
      link: { param: "env_link", hides: ["fenv_attack", "fenv_decay", "fenv_sustain", "fenv_release"], text: "follows the amp envelope" },
      items: [
        { param: "filter_type", label: "Type", control: "steps", choices: LITE_FILTERS },
        { param: "cutoff", label: "Cutoff", note: "accept" },
        { param: "reso", label: "Resonance", percent: true },
        { param: "key_track", label: "Key track", percent: true },
        { param: "env_amount", label: "Env amount" },
        { param: "env_link", label: "Env link", control: "switch" },
        { param: "fenv_attack", label: "Filter attack", taper: "log" },
        { param: "fenv_decay", label: "Filter decay", taper: "log" },
        { param: "fenv_sustain", label: "Filter sustain", percent: true },
        { param: "fenv_release", label: "Filter release", taper: "log" },
      ],
    },
    { id: "env", title: "Envelope", envelope: { attack: "attack", hold: "hold", decay: "decay", sustain: "sustain", release: "release", sync: "sync", syncDecay: "sync_decay", syncRelease: "sync_release" } },
    {
      id: "lfo",
      title: "LFO",
      items: [
        { param: "lfo_shape", label: "Shape", control: "steps", choices: LITE_LFO_SHAPES },
        { param: "lfo_target", label: "Target", control: "steps", choices: LITE_LFO_TARGETS },
        { param: "lfo_sync", label: "Sync", control: "stepper", choices: LITE_LFO_SYNC },
        { param: "lfo_rate", label: "Rate" },
        { param: "lfo_amount", label: "Amount", percent: true },
        { param: "lfo_retrig", label: "Retrigger", control: "switch" },
      ],
    },
    {
      id: "output",
      title: "Output",
      items: [
        { param: "level", label: "Level" },
        { param: "velocity", label: "Velocity", percent: true },
        { param: "glide", label: "Glide", taper: "log" },
        { param: "pan_spread", label: "Pan spread", percent: true },
      ],
    },
  ],
};

/** The Drum Kit's layout for ONE pad: the map is made from the pad number, because the module's parameters are
 * `pad1/tune` ... `pad8/choke`. Use it with `padFacts(facts, pad)`, which keeps only that pad's parameters, so a
 * parameter of the pad that the map does not place still lands on "More".
 */
export function padLayout(pad: number): LayoutMap {
  const p = (name: string) => `pad${pad}/${name}`;
  return {
    module: "drumkit",
    quick: [{ param: p("level"), label: "Level" }, { param: p("tune"), label: "Tune" }, { param: p("decay"), label: "Decay" }, { param: p("cutoff"), label: "Filter" }],
    plates: [
      { id: "sound", title: "Sound", items: [{ param: p("tune"), label: "Tune" }, { param: p("decay"), label: "Decay" }, { param: p("cutoff"), label: "Filter" }, { param: p("level"), label: "Level" }, { param: p("pan"), label: "Pan", percent: true }] },
      { id: "region", title: "Region", items: [{ param: p("start"), label: "Start", percent: true }, { param: p("end"), label: "End", percent: true }] },
      { id: "play", title: "Play", items: [{ param: p("reverse"), label: "Reverse", control: "switch" }, { param: p("choke"), label: "Choke group" }] },
    ],
  };
}

/** The module's facts reduced to one pad's parameters. */
/** The pad's own parameters for the knobs and plates. `mute` is not among them: the panel has its own Mute key for it. */
export const padFacts = (facts: ModuleFacts, pad: number): ModuleFacts => ({ ...facts, parameters: facts.parameters.filter((p) => p.name.startsWith(`pad${pad}/`) && p.name !== `pad${pad}/mute`) });

/**
 * The Vowel effect (an insert, task B15). f1 and f2 are what the syllable's shape cables move (the knobs show the cable's ring); Mouth size scales both
 * formants by one ratio; Bite is the resonance. Quick: Mouth size, Bite, Mix.
 */
export const VOWEL_LAYOUT: LayoutMap = {
  module: "vowel",
  quick: [{ param: "mouth", label: "Mouth size" }, { param: "bite", label: "Bite", percent: true }, { param: "mix", label: "Mix", percent: true }],
  plates: [
    { id: "formants", title: "Formants", hint: "a syllable moves these", items: [{ param: "f1", label: "Formant 1", taper: "log" }, { param: "f2", label: "Formant 2", taper: "log" }] },
    { id: "mouth", title: "Mouth", items: [{ param: "mouth", label: "Mouth size" }, { param: "bite", label: "Bite", percent: true }] },
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};

/** Layout maps by module id. A module without a map gets every parameter on the "More" plate (buildPanel). */
export const PROEQ_LAYOUT: LayoutMap = {
  module: "proeq",
  plates: [
    ...Array.from({ length: 8 }, (_, i): PlateDef => ({
      id: `band${i + 1}`, title: `Band ${i + 1}`,
      items: [
        { param: `b${i + 1}_on`, label: "On", control: "switch" },
        { param: `b${i + 1}_type`, label: "Type", control: "stepper", choices: ["Bell", "Low shelf", "High shelf", "Low-pass", "High-pass", "Notch"] },
        { param: `b${i + 1}_freq`, label: "Freq", taper: "log" },
        { param: `b${i + 1}_gain`, label: "Gain" },
        { param: `b${i + 1}_q`, label: "Q", taper: "log" },
        { param: `b${i + 1}_slope`, label: "Slope", control: "stepper", choices: i === 0 || i === 7 ? ["6", "12", "18", "24", "36", "48"] : ["6", "12"] },
        { param: `b${i + 1}_stereo`, label: "Domain", control: "steps", choices: ["Stereo", "Mid", "Side"] },
      ],
    })),
    { id: "output", title: "Output", items: [{ param: "output", label: "Trim" }, { param: "bypass", label: "Bypass", control: "switch" }] },
  ],
};

/** The Pro Filter: Filter (character, type, slope, cutoff, reso), Tone (drive, spread), Output. Every port is placed. */
export const PROFILTER_TYPES = ["Low-pass", "High-pass", "Band-pass", "Notch", "Peak"];
export const PROFILTER_LAYOUT: LayoutMap = {
  module: "profilter",
  plates: [
    { id: "filter", title: "Filter", items: [
      { param: "character", label: "Character", control: "steps", choices: ["Clean", "Ladder"] },
      { param: "type", label: "Type", control: "stepper", choices: PROFILTER_TYPES },
      { param: "slope", label: "Slope", control: "steps", choices: ["12 dB", "24 dB"] },
      { param: "cutoff", label: "Cutoff", taper: "log" },
      { param: "reso", label: "Resonance", percent: true },
    ] },
    { id: "tone", title: "Tone", items: [{ param: "drive", label: "Drive" }, { param: "spread", label: "Spread" }] },
    { id: "output", title: "Output", items: [{ param: "mix", label: "Mix", percent: true }, { param: "level", label: "Level" }] },
  ],
};

/** The FM synth's stepped parameters, in words (the DSP source documents the values). */
export const FM_WAVES = ["Sine", "Half", "Abs", "Pulse"];
export const FM_RATIOS = ["1/2", ...Array.from({ length: 16 }, (_, i) => String(i + 1))];
export const FM_LFO_SHAPES = ["Sine", "Triangle", "Saw", "Square"];
export const FM_LFO_TARGETS = ["Pitch", "M1 index", "Tone"];

/**
 * The FM synth: three operators (C, M1, M2), four routing depths (every one a port), an amp envelope and one for each modulator's depth, a pitch
 * envelope, voice extras (mono glide, unison, key scale), the output tone and one LFO. Quick holds the knobs that shape the sound most.
 */
export const FM_LAYOUT: LayoutMap = {
  module: "fm",
  quick: [
    { param: "m1_index", label: "M1 to C" },
    { param: "m2_to_m1", label: "M2 to M1" },
    { param: "feedback", label: "Feedback", percent: true },
    { param: "p_amount", label: "Pitch env" },
    { param: "tone", label: "Tone" },
    { param: "lfo_amount", label: "LFO amount", percent: true },
    { param: "level", label: "Level" },
  ],
  plates: [
    {
      id: "flow",
      title: "Flow",
      hint: "M2 into M1 into C",
      diagram: "fm",
      items: [
        { param: "c_ratio", label: "Ratio", control: "stepper", choices: FM_RATIOS },
        { param: "c_fine", label: "Fine" },
        { param: "c_wave", label: "Wave", control: "steps", choices: FM_WAVES },
        { param: "m1_ratio", label: "Ratio", control: "stepper", choices: FM_RATIOS },
        { param: "m1_fine", label: "Fine" },
        { param: "m1_wave", label: "Wave", control: "steps", choices: FM_WAVES },
        { param: "m2_ratio", label: "Ratio", control: "stepper", choices: FM_RATIOS },
        { param: "m2_fine", label: "Fine" },
        { param: "m2_wave", label: "Wave", control: "steps", choices: FM_WAVES },
        { param: "m1_index", label: "M1 to C" },
        { param: "m2_to_m1", label: "M2 to M1" },
        { param: "m2_to_c", label: "M2 to C" },
        { param: "feedback", label: "Feedback", percent: true },
      ],
    },
    {
      id: "env",
      title: "Envelopes",
      hint: "amp, then the depth of M1 and of M2",
      tabs: [
        { label: "Amp", envelope: { attack: "attack", decay: "decay", sustain: "sustain", release: "release" } },
        { label: "M1", envelope: { attack: "m1_a", decay: "m1_d", sustain: "m1_s", release: "m1_r" } },
        { label: "M2", envelope: { attack: "m2_a", decay: "m2_d", sustain: "m2_s", release: "m2_r" } },
      ],
    },
    {
      id: "pitch",
      title: "Pitch",
      items: [
        { param: "p_amount", label: "Pitch env" },
        { param: "p_decay", label: "Pitch decay", taper: "log" },
      ],
    },
    {
      id: "voice",
      title: "Voice",
      items: [
        { param: "mono", label: "Mono", control: "switch" },
        { param: "glide", label: "Glide", taper: "log" },
        { param: "unison", label: "Unison", control: "switch" },
        { param: "detune", label: "Detune" },
        { param: "width", label: "Width", percent: true },
        { param: "keyscale", label: "Key scale", percent: true },
        { param: "vel_index", label: "Velocity to index", percent: true },
      ],
    },
    {
      id: "lfo",
      title: "LFO",
      items: [
        { param: "lfo_shape", label: "Shape", control: "steps", choices: FM_LFO_SHAPES },
        { param: "lfo_target", label: "Target", control: "steps", choices: FM_LFO_TARGETS },
        { param: "lfo_rate", label: "Rate" },
        { param: "lfo_amount", label: "Amount", percent: true },
      ],
    },
    {
      id: "output",
      title: "Output",
      items: [
        { param: "tone", label: "Tone" },
        { param: "level", label: "Level" },
      ],
    },
  ],
};

export const LAYOUTS: Record<string, LayoutMap> = {
  proeq: PROEQ_LAYOUT,
  profilter: PROFILTER_LAYOUT,
  kick: KICK_LAYOUT,
  psybass: PSYBASS_LAYOUT,
  samplesynth: SAMPLESYNTH_LAYOUT,
  litesynth: LITESYNTH_LAYOUT,
  fm: FM_LAYOUT,
  acid: ACID_LAYOUT,
  vowel: VOWEL_LAYOUT,
};

// ---------- the panel model ----------

/** One control on a plate: everything a component needs, already joined to the descriptor. */
export type ControlModel = {
  param: string;
  label: string;
  control: ControlKind;
  /** The range, unit and decimals as the control shows them (a percent parameter is 0..100 here). */
  spec: ParamSpec;
  taper: TaperKind;
  /** Display value = song value × scale (100 for percent, else 1). */
  scale: number;
  /** The descriptor's own values, untouched, in the parameter's units. */
  native: ModuleParam;
  /** For `steps`: the words of each value, from the parameter's minimum up. */
  choices?: string[];
};

export type EnvelopeModel = {
  /** The five stages, by the parameter that drives each; `hold` only when the module has one. */
  params: { attack: ControlModel; hold?: ControlModel; decay: ControlModel; sustain: ControlModel; release: ControlModel };
  /** Tempo sync: the switch, and decay and release as shares of the step (shown as percent). Present when the module has all three. */
  sync?: { on: ControlModel; decay: ControlModel; release: ControlModel };
};

export type PlateModel = {
  id: string;
  title: string;
  hint?: string;
  controls: ControlModel[];
  envelope?: EnvelopeModel;
  tabs?: { label: string; envelope: EnvelopeModel }[];
  link?: PlateLink;
  diagram?: "fm";
};

export type PanelModel = { module: string; plates: PlateModel[]; /** True when the last plate is "More". */ hasMore: boolean; /** The Quick plate's controls (empty when the layout has none). */ quick: ControlModel[] };

/** "pulse_width" → "Pulse width". */
export function humanize(name: string): string {
  // A Drum Kit parameter is "pad3/tune": the pad number is not part of the label.
  const words = name.replace(/^pad\d+\//, "").replace(/[_-]+/g, " ").trim();
  return words === "" ? name : words.charAt(0).toUpperCase() + words.slice(1);
}

/** The decimals a Faust step implies: 0.001 → 3, 0.5 → 1, 1 → 0. Undefined when there is no step. */
export function decimalsOfStep(step: number | undefined): number | undefined {
  if (step === undefined || !(step > 0)) return undefined;
  for (let d = 0; d <= 5; d++) if (Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) < 1e-9) return d;
  return 5;
}

/** Frequencies and times run on a log track (when the range allows it: the minimum must be above zero); everything else is linear. */
export function defaultTaper(p: ModuleParam): TaperKind {
  if (p.min <= 0) return "lin";
  return p.curve === "log" || p.unit === "Hz" || p.unit === "s" ? "log" : "lin";
}

/** 0.35 × 100 is 35.00000000000001: keep six decimals so a default or a range end stays what the descriptor says. */
const tidy = (v: number) => Number(v.toFixed(6));

/** The control's spec for one parameter: display range, unit, decimals, note handling. */
export function controlFor(p: ModuleParam, item?: Item): ControlModel {
  const percent = item?.percent === true;
  const scale = percent ? 100 : 1;
  const unit = percent ? "%" : (item?.unit ?? p.unit);
  const decimals = percent ? 0 : decimalsOfStep(p.step);
  const spec: ParamSpec = {
    min: tidy(p.min * scale),
    max: tidy(p.max * scale),
    default: tidy(p.default * scale),
    ...(unit === undefined ? {} : { unit }),
    ...(decimals === undefined ? {} : { decimals }),
    ...(item?.note === undefined ? {} : { note: item.note }),
  };
  const control = item?.control ?? "knob";
  return { param: p.name, label: item?.label ?? humanize(p.name), control, spec, taper: item?.taper ?? defaultTaper(p), scale, native: p, ...(item?.choices === undefined ? {} : { choices: item.choices }) };
}

/** A plain linear track: unlike `linearTaper` (which is log for Hz), this is straight for any unit. */
export function straightTaper(spec: { min: number; max: number }): Taper {
  const span = spec.max - spec.min;
  return { toPos: (v) => (span === 0 ? 0 : clamp01((v - spec.min) / span)), fromPos: (p) => spec.min + clamp01(p) * span };
}

/** The Taper object a component gives to a Knob or Fader. */
export const taperOf = (c: Pick<ControlModel, "taper" | "spec">): Taper => (c.taper === "log" ? logTaper(c.spec) : straightTaper(c.spec));

/** The parameters the panel can offer at all: everything but the note-driven ones and buttons. */
export const visibleParams = (facts: ModuleFacts): ModuleParam[] => facts.parameters.filter((p) => p.type !== "button" && p.type !== "meter" && p.hidden !== true && !NOTE_DRIVEN.includes(p.name) && !HOST_WRITTEN.includes(p.name));

/** The envelope editor's model for one set of stage parameters, marking them placed; undefined when the module lacks an A, D, S or R (they then stay for "More"). */
function envelopeModelOf(s: EnvelopeStages, params: Map<string, ModuleParam>, placed: Set<string>): EnvelopeModel | undefined {
  const attack = params.get(s.attack), decay = params.get(s.decay), sustain = params.get(s.sustain), release = params.get(s.release);
  const hold = s.hold === undefined ? undefined : params.get(s.hold);
  if (attack === undefined || decay === undefined || sustain === undefined || release === undefined) return undefined;
  const model: EnvelopeModel = {
    params: {
      attack: controlFor(attack, { param: attack.name, label: "A" }),
      ...(hold === undefined ? {} : { hold: controlFor(hold, { param: hold.name, label: "H" }) }),
      decay: controlFor(decay, { param: decay.name, label: "D" }),
      sustain: controlFor(sustain, { param: sustain.name, label: "S", percent: true }),
      release: controlFor(release, { param: release.name, label: "R" }),
    },
  };
  for (const p of [attack, hold, decay, sustain, release]) if (p !== undefined) placed.add(p.name);
  const sync = s.sync === undefined ? undefined : params.get(s.sync), syncDecay = s.syncDecay === undefined ? undefined : params.get(s.syncDecay), syncRelease = s.syncRelease === undefined ? undefined : params.get(s.syncRelease);
  if (sync !== undefined && syncDecay !== undefined && syncRelease !== undefined) {
    model.sync = {
      on: controlFor(sync, { param: sync.name, label: "Sync", control: "switch" }),
      decay: controlFor(syncDecay, { param: syncDecay.name, label: "D", percent: true }),
      release: controlFor(syncRelease, { param: syncRelease.name, label: "R", percent: true }),
    };
    for (const p of [sync, syncDecay, syncRelease]) placed.add(p.name);
  }
  return model;
}

/**
 * Join a layout map to a module's parameter list. Items naming a parameter the module doesn't have are
 * skipped (the map may be ahead of the DSP); a parameter the map doesn't place goes on the last plate, "More".
 */
export function buildPanel(facts: ModuleFacts, layout: LayoutMap | undefined = LAYOUTS[facts.id]): PanelModel {
  const params = new Map(visibleParams(facts).map((p) => [p.name, p]));
  const placed = new Set<string>();
  const plates: PlateModel[] = [];

  for (const def of layout?.plates ?? []) {
    const plate: PlateModel = { id: def.id, title: def.title, ...(def.hint === undefined ? {} : { hint: def.hint }), ...(def.link === undefined ? {} : { link: def.link }), ...(def.diagram === undefined ? {} : { diagram: def.diagram }), controls: [] };
    if (def.envelope !== undefined) {
      const model = envelopeModelOf(def.envelope, params, placed);
      if (model !== undefined) {
        plate.envelope = model;
        plates.push(plate);
      }
      continue;
    }
    if (def.tabs !== undefined) {
      const tabs = def.tabs.flatMap((t) => { const envelope = envelopeModelOf(t.envelope, params, placed); return envelope === undefined ? [] : [{ label: t.label, envelope }]; });
      if (tabs.length > 0) {
        plate.tabs = tabs;
        plates.push(plate);
      }
      continue;
    }
    for (const item of def.items ?? []) {
      const p = params.get(item.param);
      if (p === undefined || placed.has(p.name)) continue;
      placed.add(p.name);
      plate.controls.push(controlFor(p, item));
    }
    if (plate.controls.length > 0) plates.push(plate);
  }

  const more = [...params.values()].filter((p) => !placed.has(p.name));
  if (more.length > 0) plates.push({ id: "more", title: "More", controls: more.map((p) => controlFor(p)) });
  const quick: ControlModel[] = [];
  for (const item of layout?.quick ?? []) {
    const p = params.get(item.param);
    if (p !== undefined) quick.push(controlFor(p, item));
  }
  return { module: facts.id, plates, hasMore: more.length > 0, quick };
}

/** Every parameter the panel shows, in plate order (for tests and the A/B snapshot). */
const envelopeParams = (e: EnvelopeModel): string[] => [...Object.values(e.params).map((c) => c.param), ...(e.sync === undefined ? [] : [e.sync.on.param, e.sync.decay.param, e.sync.release.param])];
export const panelParams = (panel: PanelModel): string[] =>
  panel.plates.flatMap((p) => [...(p.envelope === undefined ? [] : envelopeParams(p.envelope)), ...(p.tabs ?? []).flatMap((t) => envelopeParams(t.envelope)), ...p.controls.map((c) => c.param)]);
