// Layout maps (moved from apps/web/src/pages/Synth/layouts.ts in DK1e, so the plugin faces can read them without the
// web app): per module, which parameter goes on which plate, in which order, under which label, as which control and on
// which taper. Pure data; the web app's panel builder (buildPanel) and the faces' AutoFace both join them to the module's
// descriptor. A parameter the map does not place lands on "More" in the panel; the face manifest (manifest.ts) lists it.
import { WT_MOD_SOURCES, WT_MOD_TARGETS } from "@creation-studio/synth";
import type { LayoutMap, PlateDef } from "./types.ts";
import { PROCOMP_LAYOUT } from "./procomp.ts";
import { DELAY3D_LAYOUT } from "./delay3d.ts";
import { PROGATE_LAYOUT } from "./progate.ts";
import { PROMB_LAYOUT } from "./promb.ts";
import { AUTOPAN_LAYOUT } from "./autopan.ts";
import { CHORUS_LAYOUT, DRIVE_LAYOUT, FLANGER_LAYOUT, PHASER_LAYOUT, SHIFTER_LAYOUT, SPACE3D_LAYOUT } from "./effects.ts";


export const PERC_LAYOUT: LayoutMap = {
  module: "perc",
  quick: [{ param: "model", label: "Model", control: "steps", choices: ["Hat", "Noise hat", "Shaker", "Ride", "Bell", "Clap", "Snare", "Tom"] }, { param: "decay", label: "Decay" }, { param: "tone", label: "Tone" }],
  plates: [
    { id: "model", title: "Model", items: [{ param: "model", label: "Model", control: "steps", choices: ["Hat", "Noise hat", "Shaker", "Ride", "Bell", "Clap", "Snare", "Tom"] }] },
    { id: "body", title: "Body", items: [{ param: "tune", label: "Tune" }, { param: "decay", label: "Decay" }, { param: "tone", label: "Tone" }] },
    { id: "texture", title: "Texture", items: [{ param: "metal", label: "Metal", percent: true }, { param: "snap", label: "Snap", percent: true }, { param: "noise_mix", label: "Noise", percent: true }] },
    { id: "timing", title: "Timing", items: [{ param: "sync", label: "1⁄16", control: "switch" }, { param: "sync_decay", label: "Step share", percent: true }, { param: "choke_group", label: "Choke group", taper: "lin" }] },
    { id: "output", title: "Output", items: [{ param: "pan_spread", label: "Pan spread", percent: true }, { param: "level", label: "Level" }] },
  ],
};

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

/** The second voice's waves (`v2_wave`, stepped 0 to 2). */
export const PSYBASS_V2_WAVES = ["Saw", "Square", "Super"];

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
        { param: "supersaw", label: "Super-saw", percent: true },
        { param: "super_detune", label: "Detune" },
        { param: "super_voices", label: "Voices" },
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
      id: "voice2",
      title: "Voice 2",
      items: [
        { param: "v2_on", label: "On", control: "switch" },
        { param: "v2_semi", label: "Semitones" },
        { param: "v2_fine", label: "Fine" },
        { param: "v2_wave", label: "Wave", control: "steps", choices: PSYBASS_V2_WAVES },
        { param: "v2_level", label: "Level" },
        { param: "v2_cutoff", label: "Cutoff", note: "accept" },
        { param: "v2_reso", label: "Resonance", percent: true },
        { param: "v2_env_amount", label: "Env amount" },
        { param: "v2_drive", label: "Drive", percent: true },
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
    { id: "output", title: "Output", items: [{ param: "output", label: "Trim" }, { param: "bypass", label: "Bypass", control: "switch" }, { param: "listen", label: "Listen", control: "stepper", choices: ["Off", "Band 1", "Band 2", "Band 3", "Band 4", "Band 5", "Band 6", "Band 7", "Band 8"] }] },
  ],
};

/** The Pro Filter: Filter (character, type, slope, cutoff, reso), Tone (drive, spread), Output. Every port is placed. */
export const PROFILTER_TYPES = ["Low-pass", "High-pass", "Band-pass", "Notch", "Peak", "Comb", "Formant", "Phaser"];
export const PROFILTER_LAYOUT: LayoutMap = {
  module: "profilter",
  plates: [
    { id: "filter", title: "Filter", items: [
      { param: "character", label: "Character", control: "steps", choices: ["Clean", "Ladder"] },
      { param: "type", label: "Type", control: "stepper", choices: PROFILTER_TYPES },
      { param: "slope", label: "Slope", control: "steps", choices: ["12 dB", "24 dB", "6 dB"] },
      { param: "cutoff", label: "Cutoff", taper: "log" },
      { param: "reso", label: "Resonance", percent: true },
    ] },
    { id: "tone", title: "Tone", items: [{ param: "drive", label: "Drive" }, { param: "spread", label: "Spread" }, { param: "stereo_mode", label: "Stereo mode", control: "steps", choices: ["Stereo", "Mid", "Side"] }, { param: "comb_polarity", label: "Comb feedback", control: "steps", choices: ["Positive", "Negative"] }] },
    { id: "formant", title: "Formant", items: [{ param: "vowel", label: "Vowel", control: "steps", choices: ["A", "E", "I", "O", "U"] }, { param: "vowel_a", label: "Vowel A", control: "stepper", choices: ["A", "E", "I", "O", "U", "Selected"] }, { param: "vowel_b", label: "Vowel B", control: "steps", choices: ["A", "E", "I", "O", "U"] }, { param: "morph", label: "Morph", percent: true }] },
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

// ---------- the utility modules (DK2 C): the small parts of a routing graph ----------

/** Blend: the dry/wet point of a parallel branch (A is `in`, B is `b`). */
export const BLEND_LAYOUT: LayoutMap = {
  module: "blend",
  quick: [{ param: "mix", label: "A to B", percent: true }],
  plates: [{ id: "blend", title: "Blend", hint: "A is the first input, B the second", items: [{ param: "mix", label: "A to B", percent: true }, { param: "law", label: "Equal power", control: "switch" }] }],
};

/** Chain Canvas (2026-10-13): the container's own knobs; lane CC-F's canvas face draws the inner graph. */
export const CHAINCANVAS_LAYOUT: LayoutMap = {
  module: "chaincanvas",
  quick: [{ param: "mix", label: "Mix", percent: true }, { param: "out_gain", label: "Output" }],
  plates: [
    { id: "canvas", title: "Canvas", items: [{ param: "mix", label: "Mix", percent: true }, { param: "out_gain", label: "Output" }] },
    { id: "macros", title: "Macros", items: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ param: `macro${n}`, label: `Macro ${n}`, percent: true })) },
  ],
};

/** Utility: gain, balance, width and phase. */
export const UTILITY_LAYOUT: LayoutMap = {
  module: "utility",
  quick: [{ param: "gain", label: "Gain" }, { param: "width", label: "Width", percent: true }],
  plates: [
    { id: "level", title: "Level", items: [{ param: "gain", label: "Gain" }, { param: "pan", label: "Balance" }] },
    { id: "stereo", title: "Stereo", items: [{ param: "width", label: "Width", percent: true }, { param: "invert_l", label: "Invert left", control: "switch" }, { param: "invert_r", label: "Invert right", control: "switch" }] },
  ],
};

/** Crossover: three bands out of one input (low on the main output, mid on `out2`, high on `out3`). */
export const CROSSOVER_LAYOUT: LayoutMap = {
  module: "crossover",
  quick: [{ param: "low_freq", label: "Low split", taper: "log" }, { param: "high_freq", label: "High split", taper: "log" }],
  plates: [{ id: "splits", title: "Splits", hint: "low, mid and high leave on three outputs", items: [{ param: "low_freq", label: "Low split", taper: "log" }, { param: "high_freq", label: "High split", taper: "log" }] }],
};

/** Mix: four inputs, each with its level. */
export const MIX_LAYOUT: LayoutMap = {
  module: "mix",
  plates: [{ id: "levels", title: "Levels", items: [1, 2, 3, 4].map((i) => ({ param: `level${i}`, label: `Input ${i}` })) }],
};


/** WT3 uses these plates for its six-tab deck and rail. Table selection is node data; the editor stays in the desk. */
export const WAVETABLE_TARGETS = [...WT_MOD_TARGETS];
export const WAVETABLE_SOURCES = [...WT_MOD_SOURCES];
export const WAVETABLE_LAYOUT: LayoutMap = {
  module: "wavetable",
  quick: [{ param: "osc1_pos", label: "Position" }, { param: "filter_cutoff", label: "Cutoff" }, { param: "macro1", label: "Macro 1" }, { param: "level", label: "Output" }],
  plates: [
    { id: "oscillator-1", title: "Oscillator 1", items: [
      {param: "osc1_pos", label: "Position", taper: "lin"},
      {param: "osc1_warp", label: "Warp", taper: "lin", control: "steps", choices: ["none", "bend", "sync", "pwm", "mirror", "fm", "quantise"]},
      {param: "osc1_warp_amt", label: "Warp amount", taper: "lin"},
      {param: "osc1_octave", label: "Octave", taper: "lin"},
      {param: "osc1_semi", label: "Semitone", taper: "lin"},
      {param: "osc1_fine", label: "Fine", taper: "lin"},
      {param: "osc1_level", label: "Level", taper: "lin"},
      {param: "osc1_pan", label: "Pan", taper: "lin"},
      {param: "osc1_unison", label: "Unison voices", taper: "lin", control: "steps", choices: ["1", "2", "3", "4", "5", "6", "7", "8"]},
      {param: "osc1_detune", label: "Detune", taper: "lin"},
      {param: "osc1_spread", label: "Spread", taper: "lin"},
      {param: "osc1_blend", label: "Unison blend", taper: "lin"},
    ] },
    { id: "oscillator-2", title: "Oscillator 2", items: [
      {param: "osc2_pos", label: "Position", taper: "lin"},
      {param: "osc2_warp", label: "Warp", taper: "lin", control: "steps", choices: ["none", "bend", "sync", "pwm", "mirror", "fm", "quantise"]},
      {param: "osc2_warp_amt", label: "Warp amount", taper: "lin"},
      {param: "osc2_octave", label: "Octave", taper: "lin"},
      {param: "osc2_semi", label: "Semitone", taper: "lin"},
      {param: "osc2_fine", label: "Fine", taper: "lin"},
      {param: "osc2_level", label: "Level", taper: "lin"},
      {param: "osc2_pan", label: "Pan", taper: "lin"},
      {param: "osc2_unison", label: "Unison voices", taper: "lin", control: "steps", choices: ["1", "2", "3", "4", "5", "6", "7", "8"]},
      {param: "osc2_detune", label: "Detune", taper: "lin"},
      {param: "osc2_spread", label: "Spread", taper: "lin"},
      {param: "osc2_blend", label: "Unison blend", taper: "lin"},
    ] },
    { id: "sub-noise", title: "Sub / Noise", items: [
      {param: "sub_shape", label: "Sub shape", taper: "lin", control: "steps", choices: ["Sine", "Square"]},
      {param: "sub_octave", label: "Sub octave", taper: "lin"},
      {param: "sub_level", label: "Sub level", taper: "lin"},
      {param: "noise_level", label: "Noise level", taper: "lin"},
      {param: "noise_colour", label: "Noise colour", taper: "lin"},
    ] },
    { id: "filter", title: "Filter", items: [
      {param: "filter_mode", label: "Filter", taper: "lin", control: "steps", choices: ["LP", "HP", "BP", "Notch", "Ladder 24"]},
      {param: "filter_cutoff", label: "Cutoff", taper: "log"},
      {param: "filter_resonance", label: "Resonance", taper: "lin"},
      {param: "filter_drive", label: "Drive", taper: "lin"},
      {param: "filter_keytrack", label: "Key tracking", taper: "lin"},
      {param: "filter_env_amt", label: "Mod envelope", taper: "lin"},
    ] },
    { id: "filter-2", title: "Filter 2", items: [
      {param: "filter2_mode", label: "Filter 2", taper: "lin", control: "steps", choices: ["Bypass", "LP", "HP", "BP", "Notch", "Ladder 24"]},
      {param: "filter2_cutoff", label: "Cutoff", taper: "log"}, {param: "filter2_resonance", label: "Resonance", taper: "lin"},
      {param: "filter2_drive", label: "Drive", taper: "lin"}, {param: "filter2_keytrack", label: "Key tracking", taper: "lin"},
    ] },
    { id: "filter-routing", title: "Filter routing", items: [
      {param: "filter_routing", label: "Route", taper: "lin", control: "steps", choices: ["Single", "Serial", "Parallel"]},
      {param: "osc1_filter", label: "Oscillator 1", taper: "lin", control: "steps", choices: ["Bypass", "Filters"]},
      {param: "osc2_filter", label: "Oscillator 2", taper: "lin", control: "steps", choices: ["Bypass", "Filters"]},
      {param: "sub_filter", label: "Sub", taper: "lin", control: "steps", choices: ["Bypass", "Filters"]},
      {param: "noise_filter", label: "Noise", taper: "lin", control: "steps", choices: ["Bypass", "Filters"]},
    ] },
    { id: "amp-envelope", title: "Amp envelope", items: [
      {param: "amp_attack", label: "Attack", taper: "log"},
      {param: "amp_decay", label: "Decay", taper: "log"},
      {param: "amp_sustain", label: "Sustain", taper: "lin"},
      {param: "amp_release", label: "Release", taper: "log"},
    ] },
    { id: "mod-envelope", title: "Mod envelope", items: [
      {param: "mod_attack", label: "Attack", taper: "log"},
      {param: "mod_decay", label: "Decay", taper: "log"},
      {param: "mod_sustain", label: "Sustain", taper: "lin"},
      {param: "mod_release", label: "Release", taper: "log"},
    ] },
    ...[3, 4].map((n): PlateDef => ({ id: `env${n}-envelope`, title: `Envelope ${n}`, items: [
      {param: `env${n}_attack`, label: "Attack", taper: "log"}, {param: `env${n}_hold`, label: "Hold", taper: "lin"}, {param: `env${n}_decay`, label: "Decay", taper: "log"},
      {param: `env${n}_sustain`, label: "Sustain", taper: "lin"}, {param: `env${n}_release`, label: "Release", taper: "log"},
      {param: `env${n}_curve_a`, label: "Attack curve", taper: "lin"}, {param: `env${n}_curve_d`, label: "Decay curve", taper: "lin"}, {param: `env${n}_curve_r`, label: "Release curve", taper: "lin"},
      {param: `env${n}_sync`, label: "Tempo sync", taper: "lin", control: "steps", choices: ["Seconds", "Beats"]},
    ] })),
    ...[1, 2, 3, 4].map((n): PlateDef => ({ id: `lfo-${n}`, title: `LFO ${n}`, items: [
      {param: `lfo${n}_shape`, label: "Shape", taper: "lin", control: "steps", choices: ["Sine", "Triangle", "Saw", "Square", "S&H", "Drawn"]},
      {param: `lfo${n}_rate`, label: "Rate", taper: "log"}, {param: `lfo${n}_sync`, label: "Sync", taper: "lin", control: "steps", choices: ["Hz", "Beats"]},
      {param: `lfo${n}_beats`, label: "Cycle length", taper: "log"}, {param: `lfo${n}_phase`, label: "Phase", taper: "lin"},
      {param: `lfo${n}_retrigger`, label: "Retrigger", taper: "lin", control: "steps", choices: ["Free", "Note"]},
      {param: `lfo${n}_mode`, label: "Mode", taper: "lin", control: "steps", choices: ["Free", "Trigger", "Envelope"]},
      {param: `lfo${n}_rise`, label: "Rise", taper: "log"}, {param: `lfo${n}_delay`, label: "Delay", taper: "log"}, {param: `lfo${n}_smooth`, label: "Smooth", taper: "log"},
      {param: `lfo${n}_loop`, label: "Loop", taper: "lin", control: "steps", choices: ["Once", "Loop"]},
    ] })),
    { id: "output", title: "Output", items: [
      {param: "mono", label: "Voice mode", taper: "lin", control: "steps", choices: ["Poly", "Mono"]},
      {param: "legato", label: "Legato", taper: "lin", control: "steps", choices: ["Retrigger", "Legato"]},
      {param: "voices", label: "Polyphony", taper: "lin", control: "steps", choices: ["1", "2", "3", "4", "5", "6", "7", "8"]},
      {param: "glide", label: "Glide", taper: "log"},
      {param: "level", label: "Output", taper: "lin"},
      {param: "velocity", label: "Velocity sensitivity", taper: "lin"},
    ] },
    { id: "macros", title: "Macros", items: [
      {param: "mod_wheel", label: "Mod wheel", taper: "lin"},
      {param: "macro1", label: "Macro 1", taper: "lin"},
      {param: "macro2", label: "Macro 2", taper: "lin"},
      {param: "macro3", label: "Macro 3", taper: "lin"},
      {param: "macro4", label: "Macro 4", taper: "lin"},
    ] },
    { id: "matrix-1", title: "Matrix 1", items: [
      {param: "mod1_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod1_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod1_depth", label: "Depth", taper: "lin"},
    ] },
    { id: "matrix-2", title: "Matrix 2", items: [
      {param: "mod2_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod2_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod2_depth", label: "Depth", taper: "lin"},
    ] },
    { id: "matrix-3", title: "Matrix 3", items: [
      {param: "mod3_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod3_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod3_depth", label: "Depth", taper: "lin"},
    ] },
    { id: "matrix-4", title: "Matrix 4", items: [
      {param: "mod4_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod4_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod4_depth", label: "Depth", taper: "lin"},
    ] },
    { id: "matrix-5", title: "Matrix 5", items: [
      {param: "mod5_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod5_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod5_depth", label: "Depth", taper: "lin"},
    ] },
    { id: "matrix-6", title: "Matrix 6", items: [
      {param: "mod6_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod6_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod6_depth", label: "Depth", taper: "lin"},
    ] },
    { id: "matrix-7", title: "Matrix 7", items: [
      {param: "mod7_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod7_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod7_depth", label: "Depth", taper: "lin"},
    ] },
    { id: "matrix-8", title: "Matrix 8", items: [
      {param: "mod8_source", label: "Source", taper: "lin", control: "stepper", choices: ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4"]},
      {param: "mod8_target", label: "Target", taper: "lin", control: "stepper", choices: WAVETABLE_TARGETS},
      {param: "mod8_depth", label: "Depth", taper: "lin"},
    ] },
  ],
};

/** FX1: every musical parameter is a patch-bay port; MIDI and host tempo stay hidden. */
export const PSYFX_LAYOUT: LayoutMap = {
  module: "psyfx",
  quick: [
    { param: "mode", label: "Mode", control: "steps", choices: ["Riser", "Downlifter", "Zap", "Impact", "Texture"] },
    { param: "length", label: "Bars", taper: "lin" },
    { param: "cutoff_end", label: "Cutoff end", note: "accept" },
    { param: "phaser", label: "Phaser", percent: true },
    { param: "level", label: "Level" },
  ],
  plates: [
    { id: "time", title: "Time", hint: "Texture loops one triangle per length. Riser and Downlifter reverse untouched default endpoints.", items: [
      { param: "mode", label: "Mode", control: "steps", choices: ["Riser", "Downlifter", "Zap", "Impact", "Texture"] },
      { param: "length", label: "Bars", taper: "lin" }, { param: "zap_ms", label: "Zap / impact time" }, { param: "release", label: "Release" },
    ] },
    { id: "seq", title: "Sequencer", hint: "Gate/probability silence rests. Route pitch, filter and FX lanes through the modulation slots.", items: [
      { param: "seq_on", label: "On", control: "switch" },
      { param: "seq_steps", label: "Steps", control: "stepper" },
      { param: "seq_rate", label: "Step length", control: "steps", choices: ["1/16", "1/8", "1/32", "1/8T", "1/16T"] },
      { param: "seq_swing", label: "Swing", percent: true },
    ] },
    { id: "sources", title: "Sources", items: [
      ...["white", "pink", "crackle", "tone", "ring", "sub"].map((param) => ({ param, label: param[0]!.toUpperCase() + param.slice(1), percent: true })),
      { param: "noise_density", label: "Crackle density" }, { param: "tone_shape", label: "Sine / triangle / saw", taper: "lin" },
      { param: "ring_mode", label: "Ring tuning", control: "steps", choices: ["Ratio", "Fixed Hz"] },
      { param: "ring_ratio", label: "Ring ratio", taper: "lin" }, { param: "ring_hz", label: "Ring frequency" },
      { param: "sub_drop", label: "Sub drop" }, { param: "sub_decay", label: "Sub decay" },
    ] },
    ...([ ["pitch", "Pitch"], ["cutoff", "Cutoff"], ["amp", "Level"], ["pan", "Pan"], ["fx_depth", "FX depth"] ] as const).map(([id, title]): PlateDef => ({
      id: `sweep-${id}`, title: `${title} sweep`, hint: "Bend: −1 exponential, 0 linear, +1 logarithmic",
      items: [{ param: `${id}_start`, label: "Start" }, { param: `${id}_end`, label: "End" }, { param: `${id}_bend`, label: "Bend", taper: "lin" }],
    })),
    { id: "filter", title: "Filter", items: [
      { param: "filter_mode", label: "Mode", control: "stepper", choices: ["Low-pass", "High-pass", "Band-pass", "Notch", "Peak", "Ladder", "Comb", "Vox", "Phaser"] },
      { param: "reso", label: "Resonance", percent: true }, { param: "drive", label: "Drive" }, { param: "keytrack", label: "Keytrack", control: "switch" },
    ] },
    { id: "fx", title: "FX chain", hint: "Phaser → flanger → chorus → shifter → comb / vox; scaled by the FX depth sweep",
      items: [
        ...["phaser", "flanger", "chorus", "shifter", "comb_vox"].map((param) => ({ param, label: param === "comb_vox" ? "Comb / vox" : param[0]!.toUpperCase() + param.slice(1), percent: true })),
        { param: "tail_mode", label: "Last stage", control: "steps", choices: ["Comb", "Vox"] },
        { param: "fx_rate", label: "Rate" }, { param: "fx_sync", label: "Sync", control: "stepper", choices: LITE_LFO_SYNC },
        { param: "feedback", label: "Feedback", taper: "lin" }, { param: "shift_hz", label: "Shift", taper: "lin" },
        { param: "comb_hz", label: "Comb frequency" }, { param: "vox_mouth", label: "Mouth", taper: "lin" }, { param: "vox_bite", label: "Bite", percent: true },
      ],
    },
    ...[1, 2].map((n): PlateDef => ({ id: `lfo${n}`, title: `LFO ${n}`, items: [
      { param: `lfo${n}_shape`, label: "Shape", control: "steps", choices: LITE_LFO_SHAPES },
      { param: `lfo${n}_rate`, label: "Rate" }, { param: `lfo${n}_sync`, label: "Sync", control: "stepper", choices: LITE_LFO_SYNC },
    ] })),
    ...[1, 2, 3, 4].map((n): PlateDef => ({ id: `mod${n}`, title: `Modulation ${n}`, items: [
      { param: `mod${n}_source`, label: "Source", control: "stepper", choices: ["LFO 1", "LFO 2", "Velocity", "Progress", "Random per note", "Step sequencer pitch", "Step sequencer filter", "Step sequencer FX depth"] },
      { param: `mod${n}_dest`, label: "Destination", control: "stepper", choices: ["Pitch", "Cutoff", "Resonance", "FX depth", "Pan", "Level", "Ring frequency", "Noise density"] },
      { param: `mod${n}_amount`, label: "Amount", taper: "lin" },
    ] })),
    { id: "output", title: "Output", items: [{ param: "width", label: "Width", taper: "lin" }, { param: "level", label: "Level" }] },
  ],
};

export const LAYOUTS: Record<string, LayoutMap> = {
  procomp: PROCOMP_LAYOUT,
  drive: DRIVE_LAYOUT,
  // The FX wave (2026-10-12): one line per lane, each owned by its lane.
  delay3d: DELAY3D_LAYOUT,
  progate: PROGATE_LAYOUT,
  promb: PROMB_LAYOUT,
  autopan: AUTOPAN_LAYOUT,
  blend: BLEND_LAYOUT,
  utility: UTILITY_LAYOUT,
  crossover: CROSSOVER_LAYOUT,
  mix: MIX_LAYOUT,
  chaincanvas: CHAINCANVAS_LAYOUT,
  proeq: PROEQ_LAYOUT,
  profilter: PROFILTER_LAYOUT,
  kick: KICK_LAYOUT,
  perc: PERC_LAYOUT,
  psybass: PSYBASS_LAYOUT,
  samplesynth: SAMPLESYNTH_LAYOUT,
  wavetable: WAVETABLE_LAYOUT,
  litesynth: LITESYNTH_LAYOUT,
  fm: FM_LAYOUT,
  psyfx: PSYFX_LAYOUT,
  acid: ACID_LAYOUT,
  vowel: VOWEL_LAYOUT,
  phaser: PHASER_LAYOUT,
  flanger: FLANGER_LAYOUT,
  chorus: CHORUS_LAYOUT,
  shifter: SHIFTER_LAYOUT,
  space3d: SPACE3D_LAYOUT,
};
