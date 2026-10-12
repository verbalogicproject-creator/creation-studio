// Writes the factory Sounds (apps/web/public/sounds/<module>/<id>.json) and their index (apps/web/public/sounds/index.json).
// Run: node apps/web/scripts/make-sounds.mjs. The files are committed; a test validates each against the Sound schema and checks the
// index against the files, so a hand edit that breaks either is caught.
//
// The bass values are the a4 audition's (packages/synth-dsp/auditions/a4/README.md): every tempo-locked bass has attack 1 ms, hold 25 ms, resonance 0.4.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/sounds");
const CREATED = "2026-09-30";
const LICENCE = "LicenseRef-Creation-Studio-Original";
const KIT = (file, name) => ({ id: `kit:psy-starter/${file}`, provider: "kit", licence: LICENCE });

const BASS = { id: "psybass", version: "0.3.0" };
const common = { sync: 1, attack: 0.001, hold: 0.025, reso: 0.4 };
const shapes = [
  { key: "punchy", name: "Punchy", sync_decay: 0.25, sync_release: 0.1, sustain: 0.1, cutoff: 200, env_amount: 3200, fenv_hold: 0.02, filter_decay: 0.04, text: "Short and tight: the note is gone before the next 1/16." },
  { key: "rolling", name: "Rolling", sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200, fenv_hold: 0.02, filter_decay: 0.09, text: "The rolling psy bass: fills the 1/16 and lets go before the next." },
  { key: "round", name: "Round", sync_decay: 0.7, sync_release: 0.3, sustain: 0.65, cutoff: 300, env_amount: 1300, fenv_hold: 0.02, filter_decay: 0.2, text: "Fuller and rounder: the note rings almost to the next step." },
];

const sounds = [];
for (const s of shapes) {
  const base = { ...common, sync_decay: s.sync_decay, sync_release: s.sync_release, sustain: s.sustain, cutoff: s.cutoff, env_amount: s.env_amount };
  sounds.push({ id: `bass-${s.key}-link`, name: `${s.name} (link)`, module: BASS, params: { ...base, env_link: 1 }, tags: ["psy", "bass", "tempo-locked", "link"], description: `${s.text} The filter follows the amp envelope.` });
  sounds.push({ id: `bass-${s.key}-filter`, name: `${s.name} (filter env)`, module: BASS, params: { ...base, env_link: 0, fenv_hold: s.fenv_hold, filter_decay: s.filter_decay }, tags: ["psy", "bass", "tempo-locked", "filter env"], description: `${s.text} The filter has its own short envelope.` });
}
sounds.push({ id: "bass-v2-free", name: "v2 free", module: BASS, params: { sync: 0 }, tags: ["psy", "bass", "free"], description: "The module's own defaults with the envelope in seconds, not locked to the tempo." });

// The 303 voice on the Psy Bass: a saw into a resonant low-pass whose own envelope (not linked to the amp) opens by `env_amount`, a little drive, slides of 60 ms.
// Four note cables make the ACCENT what it is on a TB-303: an accented note opens the filter further (env_amount up, its decay shorter), plays a little louder, and the
// build-up of consecutive accents (accent_build) lifts the cutoff. The cables read the notes played on the same track, so they travel with the Sound; the channel
// id in a cable is a placeholder that loading replaces with the track's own.
const acidCable = (id, ref, param, min, max) => ({ id, source: { kind: "note", channel: "bass", ref }, target: { kind: "instrument", channel: "bass", param }, min, max, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 0, on: true });
sounds.push({
  id: "bass-acid",
  name: "Accent bass",
  module: BASS,
  params: { wave: 0, pulse_width: 0.5, sub: 0, sync: 0, cutoff: 300, reso: 0.85, env_amount: 2000, filter_decay: 0.3, fenv_attack: 0.0005, env_link: 0, attack: 0.003, decay: 0.4, sustain: 0.85, release: 0.03, hold: 0, slide_time: 0.06, drive: 0.25, level: -6 },
  connections: [acidCable("acid1", "accent", "env_amount", 0, 3000), acidCable("acid2", "accent", "filter_decay", 0.3, 0.12), acidCable("acid3", "accent", "level", -6, -4), acidCable("acid4", "accent_build", "cutoff", 300, 1500)],
  tags: ["bass", "303", "slide", "accent"],
  description: "A resonant saw bass with its own filter envelope and 60 ms slides. Accented notes open the filter further, decay faster and play louder, and a run of accents lifts the cutoff, as on a TB-303.",
});

// Psy Bass 0.4.0 (task G): the super-saw and the optional second voice. All four sit on the Rolling (link) base (tempo-locked, the filter follows the amp), so they
// roll like it; `level` is matched by ear-free measurement to the Rolling bass on the same 1/16 line (packages/synth-dsp/scripts/audition-psybass-v2.ts --fit, LABS 107).
const BASS4 = { id: "psybass", version: "0.4.0" };
const rolling = { sync: 1, attack: 0.001, hold: 0.025, reso: 0.4, sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200, env_link: 1 };
const bass4Levels = { "bass-rolling-mid": -8.4, "bass-super-roll": -7.2, "bass-square-super-mids": -10.8, "bass-growl-layer": -8.9 }; // dB, from the --fit run (LUFS matched to Rolling (link) on the same line)
for (const b of [
  { id: "bass-rolling-mid", name: "Rolling + mid saw", tags: ["psy", "bass", "tempo-locked", "layered", "voice 2"], text: "The rolling bass with a second saw an octave up through its own squelchy filter: the sub stays clean while the mids move with the 1/16.",
    p: { v2_on: 1, v2_semi: 12, v2_wave: 0, v2_level: -9, v2_cutoff: 900, v2_reso: 0.55, v2_env_amount: 3200, v2_drive: 0.15 } },
  { id: "bass-super-roll", name: "Super roll", tags: ["psy", "bass", "tempo-locked", "super-saw"], text: "The rolling bass on a five-saw super-saw, a little sub underneath: wider and thicker than the single saw.",
    p: { supersaw: 1, super_voices: 5, super_detune: 14, sub: 0.45, cutoff: 300, reso: 0.35 } },
  { id: "bass-square-super-mids", name: "Square sub + super mids", tags: ["psy", "bass", "tempo-locked", "layered", "super-saw", "voice 2"], text: "A square low voice with a sub, and an octave-up super-saw second voice with its own filter for the mids.",
    p: { wave: 1, pulse_width: 0.5, sub: 0.5, v2_on: 1, v2_semi: 12, v2_wave: 2, v2_level: -8, v2_cutoff: 1400, v2_reso: 0.35, v2_env_amount: 2600 } },
  { id: "bass-growl-layer", name: "Growl layer", tags: ["psy", "bass", "tempo-locked", "layered", "growl", "voice 2"], text: "A driven square second voice, slightly out of tune, through a resonant filter that opens wide on every step: a growl over the rolling bass.",
    p: { drive: 0.2, v2_on: 1, v2_semi: 12, v2_fine: 8, v2_wave: 1, v2_level: -6, v2_cutoff: 700, v2_reso: 0.8, v2_env_amount: 4500, v2_drive: 0.6 } },
]) {
  sounds.push({ id: b.id, name: b.name, module: BASS4, params: { ...rolling, ...b.p, level: bass4Levels[b.id] }, tags: b.tags, description: b.text, created: "2026-10-12" });
}

// Acid 0.2.0 (the acid line synth for melodies and patterns: never a bass). The module takes accent and slide from the notes themselves (the engine hands it each
// note's accent flag and the slide), so these Sounds carry no cables. Built from the audition base (packages/synth-dsp/auditions/a14): saw, cutoff 800, reso 0.7,
// env_mod 0.5, decay 0.4, accent 0.7. `dist_type` and `level` are explicit in every Sound. NOT TUNED BY EAR YET.
const ACID = { id: "acid", version: "0.2.0" };
const acidBase = { wave: 0, cutoff: 800, reso: 0.7, env_mod: 0.5, decay: 0.4, accent: 0.7, dist_type: 0, drive: 0, dist_tone: 0.5, level: -12 };
const UNTUNED = " Not tuned by ear yet.";
for (const a of [
  { id: "acid-classic", name: "Classic", p: {}, tags: ["classic"], text: "The audition base: a saw, a resonant filter, a medium decay, no distortion." },
  { id: "acid-squelch", name: "Squelch", p: { cutoff: 600, reso: 0.9, env_mod: 0.8, decay: 0.25, accent: 0.8 }, tags: ["squelch", "high reso"], text: "A high resonance, a wide sweep and a short decay: the squelch." },
  { id: "acid-hollow", name: "Hollow", p: { wave: 1, cutoff: 700, reso: 0.55, env_mod: 0.45, decay: 0.5, accent: 0.6 }, tags: ["square", "hollow"], text: "The square wave through a gentler filter: hollow and woody." },
  { id: "acid-screamer", name: "Screamer", p: { cutoff: 700, reso: 0.9, env_mod: 0.7, decay: 0.3, accent: 0.9, dist_type: 2, drive: 0.7, dist_tone: 0.8 }, tags: ["screaming", "distortion"], text: "Distortion at 0.7 drive, a high resonance and a bright tone: it screams on the accents." },
  { id: "acid-fuzz", name: "Fuzz line", p: { reso: 0.6, dist_type: 3, drive: 0.6 }, tags: ["fuzz", "dirty"], text: "The fuzz type on the saw: thick and dirty." },
  { id: "acid-pluck", name: "Soft pluck", p: { cutoff: 900, reso: 0.25, env_mod: 0.35, decay: 0.25, accent: 0.4, fenv_sustain: 0, amp_release: 0.05 }, tags: ["soft", "pluck"], text: "Low resonance, no filter sustain, a short decay and a little amp release: a round pluck." },
  { id: "acid-slowopen", name: "Slow open", p: { cutoff: 500, reso: 0.6, env_mod: 0.6, decay: 0.8, fenv_attack: 0.06, fenv_sustain: 0.5 }, tags: ["slow", "attack"], text: "A 60 ms filter attack and a filter sustain of 0.5: each note opens slowly and stays open." },
  { id: "acid-tempo", name: "Tempo decay", p: { decay_sync: 3 }, tags: ["tempo-locked"], text: "The decay locked to three sixteenths of the song tempo." },
]) {
  sounds.push({ id: a.id, name: a.name, module: ACID, params: { ...acidBase, ...a.p }, tags: ["acid", "lead", "303", ...a.tags, "untuned"], description: `${a.text}${UNTUNED}` });
}

const KICK = { id: "kick", version: "0.2.0" };
sounds.push({ id: "kick-tight", name: "Tight", module: KICK, params: {}, tags: ["psy", "kick"], description: "The kick's own defaults." });
sounds.push({ id: "kick-long", name: "Long", module: KICK, params: { decay: 0.32, hold: 0.03 }, tags: ["psy", "kick", "long"], description: "A longer body for a slower pulse." });

const LITE = { id: "litesynth", version: "0.1.0" };
// osc waves: 0 saw, 1 pulse, 2 triangle, 3 sine; filter type: 0 low, 1 high, 2 band; lfo shape 0 sine; lfo target 0 cutoff, 1 pitch, 2 volume.
sounds.push({
  id: "lite-psy-stab",
  name: "Psy stab",
  module: LITE,
  params: { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 9, pulse_width: 0.35, sub: 0, filter_type: 2, cutoff: 1800, reso: 0.45, key_track: 0.5, env_amount: 3500, env_link: 1, sync: 1, attack: 0.001, hold: 0.02, sync_decay: 0.3, sync_release: 0.15, sustain: 0.05, lfo_amount: 0, level: -8 },
  tags: ["psy", "lead", "stab", "tempo-locked"],
  description: "A short saw and pulse stab through a band-pass, one 1/16 long: for chords and off-beat hits.",
});
sounds.push({
  id: "lite-soft-pad",
  name: "Soft pad",
  module: LITE,
  params: { osc1_wave: 2, osc2_wave: 3, osc_mix: 0.5, osc2_detune: 6, osc2_octave: 0, sub: 0.15, filter_type: 0, cutoff: 1400, reso: 0.15, key_track: 0.3, env_amount: 800, env_link: 0, fenv_attack: 0.6, fenv_decay: 1.2, fenv_sustain: 0.6, fenv_release: 1.2, sync: 0, attack: 0.6, decay: 1.2, sustain: 0.8, release: 1.4, lfo_shape: 0, lfo_target: 0, lfo_rate: 0.3, lfo_amount: 0.35, lfo_retrig: 0, pan_spread: 0.6, level: -10 },
  tags: ["pad", "soft", "ambient", "lfo"],
  description: "A triangle and sine pad with a slow envelope; a slow LFO breathes the cutoff.",
});

// The Lite Synth's melodic set: leads, plucks, pads, keys. Plain synth Sounds for lines and chords; level is tuned so one note peaks about -8 dBFS
// (apps/web/scripts/lite-level.ts). Plucks and the arp are tempo-locked (sync 1); the rest run in seconds.
const liteOut = { key_track: 0.4, pan_spread: 0.3 };
for (const l of [
  { id: "lite-bright-lead", name: "Bright lead", tags: ["lead", "saw", "glide"], text: "A bright saw lead through an open low-pass; glide carries slid notes.", p: { osc1_wave: 0, osc2_wave: 0, osc_mix: 0.5, osc2_detune: 7, filter_type: 0, cutoff: 3200, reso: 0.25, env_amount: 2500, env_link: 0, fenv_attack: 0.005, fenv_decay: 0.3, fenv_sustain: 0.4, fenv_release: 0.2, sync: 0, attack: 0.005, decay: 0.3, sustain: 0.8, release: 0.2, glide: 0.08, level: -6.7 } },
  { id: "lite-hollow-lead", name: "Hollow lead", tags: ["lead", "square", "hollow"], text: "A hollow square lead, two pulses a few cents apart over a little sine sub.", p: { osc1_wave: 1, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 4, pulse_width: 0.5, sub: 0.2, filter_type: 0, cutoff: 2200, reso: 0.2, env_amount: 800, env_link: 0, fenv_decay: 0.25, fenv_sustain: 0.5, sync: 0, attack: 0.008, decay: 0.2, sustain: 0.85, release: 0.15, level: -8.5 } },
  { id: "lite-super-lead", name: "Super lead", tags: ["lead", "saw", "wide", "detuned"], text: "Two saws detuned wide and spread across the stereo field: a big open lead.", p: { osc1_wave: 0, osc2_wave: 0, osc_mix: 0.5, osc2_detune: 22, filter_type: 0, cutoff: 6000, reso: 0.15, env_amount: 1500, env_link: 0, fenv_decay: 0.4, fenv_sustain: 0.5, sync: 0, attack: 0.01, decay: 0.3, sustain: 0.85, release: 0.25, pan_spread: 0.8, level: -6.6 } },
  { id: "lite-psy-pluck", name: "Psy pluck", tags: ["psy", "pluck", "tempo-locked"], text: "A short saw and pulse pluck that is gone inside one 1/16: for running 1/16 lines.", p: { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 6, pulse_width: 0.4, filter_type: 0, cutoff: 600, reso: 0.3, env_amount: 4000, env_link: 1, sync: 1, attack: 0.001, hold: 0, sync_decay: 0.25, sync_release: 0.1, sustain: 0, level: -4.7 } },
  { id: "lite-reso-pluck", name: "Resonant pluck", tags: ["pluck", "resonant", "tempo-locked"], text: "A saw pluck with a high resonance that sweeps down fast: a squelchy short note.", p: { osc1_wave: 0, osc2_wave: 0, osc_mix: 0.3, osc2_detune: 5, filter_type: 0, cutoff: 500, reso: 0.7, env_amount: 5000, env_link: 1, sync: 1, attack: 0.001, hold: 0, sync_decay: 0.35, sync_release: 0.15, sustain: 0, level: -3.6 } },
  { id: "lite-round-pluck", name: "Round pluck", tags: ["pluck", "soft", "tempo-locked"], text: "A soft round pluck from a triangle and a sine; a gentle blip with no edge.", p: { osc1_wave: 2, osc2_wave: 3, osc_mix: 0.5, osc2_detune: 3, sub: 0.1, filter_type: 0, cutoff: 1500, reso: 0.1, env_amount: 1500, env_link: 1, sync: 1, attack: 0.002, hold: 0, sync_decay: 0.4, sync_release: 0.2, sustain: 0, level: -3.2 } },
  { id: "lite-warm-pad", name: "Warm pad", tags: ["pad", "warm", "slow"], text: "A slow warm pad: two detuned saws through a low-pass, a long attack and release.", p: { osc1_wave: 0, osc2_wave: 0, osc_mix: 0.5, osc2_detune: 12, filter_type: 0, cutoff: 1200, reso: 0.1, env_amount: 600, env_link: 0, fenv_attack: 1, fenv_decay: 1.5, fenv_sustain: 0.6, fenv_release: 1.5, sync: 0, attack: 1.2, decay: 1.5, sustain: 0.8, release: 1.8, pan_spread: 0.7, level: -4.9 } },
  { id: "lite-dark-pad", name: "Dark pad", tags: ["pad", "dark", "filtered"], text: "A dark pad: a saw and a triangle an octave down behind a closed low-pass.", p: { osc1_wave: 0, osc2_wave: 2, osc_mix: 0.5, osc2_octave: -1, osc2_detune: 6, sub: 0.2, filter_type: 0, cutoff: 500, reso: 0.2, env_amount: 400, env_link: 0, fenv_attack: 1.5, fenv_decay: 2, fenv_sustain: 0.5, fenv_release: 2, sync: 0, attack: 1.5, decay: 2, sustain: 0.8, release: 2.2, pan_spread: 0.5, level: -1.8 } },
  { id: "lite-evolving-pad", name: "Evolving pad", tags: ["pad", "evolving", "lfo"], text: "A pad whose cutoff is swept by a slow LFO, so the colour keeps moving.", p: { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 9, pulse_width: 0.3, filter_type: 0, cutoff: 900, reso: 0.3, env_amount: 0, env_link: 0, sync: 0, attack: 1, decay: 1.5, sustain: 0.85, release: 1.6, lfo_shape: 0, lfo_target: 0, lfo_rate: 0.12, lfo_amount: 0.6, lfo_retrig: 0, pan_spread: 0.7, level: -5.2 } },
  { id: "lite-bell-key", name: "Bell key", tags: ["keys", "bell", "bright"], text: "A bell-ish key: two sines a double octave apart with a slight detune, ringing out.", p: { osc1_wave: 3, osc2_wave: 3, osc_mix: 0.35, osc2_octave: 2, osc2_detune: 14, filter_type: 0, cutoff: 8000, reso: 0.1, env_amount: 0, env_link: 0, sync: 0, attack: 0.002, decay: 1.4, sustain: 0, release: 0.9, level: -7.1 } },
  { id: "lite-organ-key", name: "Organ key", tags: ["keys", "organ", "sustained"], text: "An organ-ish key: sine, a triangle an octave up and a sub, held at full level.", p: { osc1_wave: 3, osc2_wave: 2, osc_mix: 0.4, osc2_octave: 1, osc2_detune: 0, sub: 0.4, filter_type: 0, cutoff: 6000, reso: 0.05, env_amount: 0, env_link: 0, sync: 0, attack: 0.006, decay: 0.1, sustain: 1, release: 0.08, level: -8.7 } },
  { id: "lite-tight-arp", name: "Tight arp", tags: ["psy", "arp", "tempo-locked"], text: "A tight arp note, shorter than a 1/16 at 145 BPM, with a quick filter snap.", p: { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 7, pulse_width: 0.35, filter_type: 0, cutoff: 1400, reso: 0.35, env_amount: 3000, env_link: 1, sync: 1, attack: 0.001, hold: 0, sync_decay: 0.15, sync_release: 0.08, sustain: 0, level: -5.4 } },
]) {
  sounds.push({ id: l.id, name: l.name, module: LITE, params: { ...liteOut, ...l.p }, tags: l.tags, description: l.text });
}

// The FM synth's Sounds (apps/web/scripts/lite-level.ts fm levels them to one note peaking about -8 dBFS). Ratios: 0 is 1/2, then whole numbers.
// waves: 0 sine, 1 half-sine, 2 abs-sine, 3 pulse-sine. lfo target: 0 pitch, 1 M1 index, 2 tone.
const FM = { id: "fm", version: "0.1.0" };
for (const f of [
  { id: "fm-glass-pluck", name: "Glass pluck", tags: ["pluck", "psy", "glass"], text: "A glassy pluck: M1 opens bright and closes inside a 1/16, for running 1/16 patterns.", p: { c_ratio: 1, m1_ratio: 4, m1_index: 3.5, m1_a: 0.001, m1_d: 0.12, m1_s: 0.05, m1_r: 0.1, attack: 0.001, decay: 0.22, sustain: 0, release: 0.1, keyscale: 0.3, tone: 14000, level: -8 } },
  { id: "fm-laser-blip", name: "Laser blip", tags: ["blip", "percussive", "pitch envelope"], text: "A percussive blip: the pitch falls two octaves in 60 ms from a bright start.", p: { c_ratio: 1, m1_ratio: 1, m1_index: 1.8, m1_a: 0.001, m1_d: 0.1, m1_s: 0, m1_r: 0.08, attack: 0.001, decay: 0.18, sustain: 0, release: 0.08, p_amount: 24, p_decay: 0.06, level: -7.9 } },
  { id: "fm-metal-lead", name: "Metal lead", tags: ["lead", "metallic", "stack", "feedback"], text: "A metallic lead: M2 into M1 into C, with M2 feedback and a little vibrato.", p: { c_ratio: 1, m1_ratio: 2, m2_ratio: 3, m1_index: 4, m2_to_m1: 3, feedback: 0.35, m1_a: 0.005, m1_d: 0.4, m1_s: 0.7, m2_a: 0.005, m2_d: 0.4, m2_s: 0.6, attack: 0.005, decay: 0.3, sustain: 0.8, release: 0.2, keyscale: 0.5, lfo_shape: 0, lfo_target: 0, lfo_rate: 5.5, lfo_amount: 0.12, level: -7.9 } },
  { id: "fm-wide-lead", name: "Wide lead", tags: ["lead", "wide", "mono", "glide", "unison"], text: "A wide mono lead: unison copies panned apart; slid notes glide.", p: { c_ratio: 1, m1_ratio: 1, m2_ratio: 2, m1_index: 2.2, m2_to_c: 0.5, feedback: 0.15, m1_a: 0.005, m1_d: 0.5, m1_s: 0.6, attack: 0.008, decay: 0.3, sustain: 0.85, release: 0.25, mono: 1, glide: 0.08, unison: 1, detune: 14, width: 0.8, level: -7.9 } },
  { id: "fm-bell", name: "FM bell", tags: ["bell", "keys", "bright"], text: "A bell: M1 on a 3:1 ratio and a slightly out-of-tune M2 ring out and fade together.", p: { c_ratio: 1, m1_ratio: 3, m2_ratio: 5, m2_fine: 14, m1_index: 3.2, m2_to_c: 0.8, m1_a: 0.001, m1_d: 1.6, m1_s: 0, m1_r: 1, m2_a: 0.001, m2_d: 1, m2_s: 0, m2_r: 0.8, attack: 0.001, decay: 2.2, sustain: 0, release: 1.2, keyscale: 0.3, level: -7.9 } },
  { id: "fm-epiano", name: "Electric piano", tags: ["keys", "piano", "tine"], text: "An electric piano: a soft body with a short bright tine on every key, brighter when played harder.", p: { c_ratio: 1, m1_ratio: 1, m2_ratio: 14, m1_index: 2.2, m2_to_c: 0.4, m1_a: 0.001, m1_d: 0.4, m1_s: 0.15, m1_r: 0.3, m2_a: 0.001, m2_d: 0.05, m2_s: 0, m2_r: 0.05, attack: 0.002, decay: 1.8, sustain: 0.15, release: 0.35, vel_index: 0.8, keyscale: 0.4, level: -7.9 } },
  { id: "fm-soft-pad", name: "Soft pad", tags: ["pad", "soft", "evolving"], text: "A soft evolving pad: slow modulator envelopes and a slow LFO on the M1 index.", p: { c_ratio: 1, m1_ratio: 1, m2_ratio: 2, m2_fine: 7, m1_index: 1.2, m2_to_m1: 0.8, m1_a: 1.5, m1_d: 2, m1_s: 0.5, m1_r: 2, m2_a: 2, m2_d: 2, m2_s: 0.4, m2_r: 2, attack: 1.2, decay: 1.5, sustain: 0.85, release: 1.8, unison: 1, detune: 9, width: 0.9, tone: 7000, lfo_shape: 0, lfo_target: 1, lfo_rate: 0.25, lfo_amount: 0.3, level: -8 } },
  { id: "fm-dark-atmos", name: "Dark atmosphere", tags: ["atmos", "pad", "dark", "half-sine"], text: "A dark atmosphere from half-sine, pulse-sine and abs-sine operators, with the tone cutoff swept slowly.", p: { c_wave: 1, m1_wave: 3, m2_wave: 2, c_ratio: 1, m1_ratio: 3, m2_ratio: 1, m2_fine: -9, m1_index: 2.5, m2_to_m1: 2, feedback: 0.5, m1_a: 2, m1_d: 3, m1_s: 0.6, m2_a: 2, m2_d: 3, m2_s: 0.5, attack: 2, decay: 2, sustain: 0.9, release: 2.5, unison: 1, detune: 18, width: 1, tone: 2200, lfo_shape: 0, lfo_target: 2, lfo_rate: 0.08, lfo_amount: 0.5, level: -3.8 } },
  { id: "fm-test", name: "test", tags: ["test", "growl"], text: "A growly mid test sound for the future Wob; not a bass.", p: { c_ratio: 1, m1_ratio: 1, m2_ratio: 2, m1_index: 6, m2_to_m1: 5, feedback: 0.8, m1_a: 0.005, m1_d: 0.3, m1_s: 0.8, m2_a: 0.005, m2_d: 0.3, m2_s: 0.8, attack: 0.005, decay: 0.3, sustain: 0.9, release: 0.2, mono: 1, tone: 5000, lfo_shape: 1, lfo_target: 1, lfo_rate: 4, lfo_amount: 0.6, level: -7.7 } },
]) {
  sounds.push({ id: f.id, name: f.name, module: FM, params: f.p, tags: f.tags, description: f.text });
}

const pads = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map((f, i) => ({ asset: KIT(f), name: ["Snare", "Clap", "Closed hat", "Open hat", "Crash", "Ride", "Rim", "Zap"][i] }));
sounds.push({ id: "drums-psy-starter", name: "Psy starter", module: { id: "drumkit", version: "0.1.0" }, params: { "pad3/choke": 1, "pad4/choke": 1 }, data: { pads }, tags: ["psy", "drums", "kit"], licence: LICENCE, description: "The starter kit on the eight pads, the two hats in one choke group." });

const SS = { id: "samplesynth", version: "0.1.0" };
const keys = (file) => ({ sample: KIT(file), root: 60, loop: "off" });
sounds.push({ id: "keys-zap", name: "Zap keys", module: SS, params: { sync: 1, sustain: 0.3 }, data: keys("zap"), tags: ["psy", "keys", "zap"], licence: LICENCE, description: "The kit's zap played across the keyboard, tempo-locked." });
sounds.push({ id: "keys-rim", name: "Rim keys", module: SS, params: { sync: 1, sustain: 0.3 }, data: keys("rim"), tags: ["psy", "keys", "rim"], licence: LICENCE, description: "The kit's rim played across the keyboard, tempo-locked." });

// DK3: four Sounds per instrument; kits use only the shipped starter pads.
sounds.push({ id: "kick-short-click", name: "Short click", module: KICK, params: { decay: 0.08, click: 0.65, click_tone: 5500, pitch_decay: 0.025 }, tags: ["kick", "tight", "bright"], description: "A short bright kick that leaves space for fast bass notes.", created: "2026-10-11" });
sounds.push({ id: "kick-round-body", name: "Round body", module: KICK, params: { tune: 48, decay: 0.18, click: 0.15, pitch_amount: 28, drive: 1.5 }, tags: ["kick", "warm"], description: "A lower round kick with a gentle pitch drop.", created: "2026-10-11" });
sounds.push({ id: "keys-reverse-zap", name: "Reverse zap", module: SS, params: { reverse: 1, attack: 0.04, release: 0.3, cutoff: 5000, level: -6 }, data: keys("zap"), tags: ["fx", "sweep"], licence: LICENCE, description: "A reversed filtered zap for transition pickups.", created: "2026-10-11" });
sounds.push({ id: "keys-ride-cloud", name: "Ride cloud", module: SS, params: { tune: -12, attack: 0.08, release: 0.8, cutoff: 3200, level: -9 }, data: keys("ride"), tags: ["pad", "dark"], licence: LICENCE, description: "A pitched down ride for soft metallic texture notes.", created: "2026-10-11" });
for (const [id, name, params, tags, description] of [
  ["drums-tight-roll", "Tight roll", { "pad1/decay": 0.15, "pad3/decay": 0.05, "pad4/decay": 0.14, "pad3/choke": 1, "pad4/choke": 1, "pad5/level": -8 }, ["drums", "tight"], "Short snare and hats for a busy rolling groove."],
  ["drums-wide-metal", "Wide metal", { "pad3/pan": -0.3, "pad4/pan": 0.3, "pad6/pan": 0.5, "pad6/level": -4, "pad3/choke": 1, "pad4/choke": 1 }, ["drums", "wide", "bright"], "Spread hats and ride around the central snare and clap."],
  ["drums-dark-break", "Dark break", { "pad1/tune": -3, "pad2/cutoff": 4500, "pad3/cutoff": 6000, "pad4/cutoff": 5000, "pad8/reverse": 1, "pad8/level": -6, "pad3/choke": 1, "pad4/choke": 1 }, ["drums", "dark", "fx"], "Filtered percussion and a reverse zap for breakdowns."],
]) sounds.push({ id, name, module: { id: "drumkit", version: "0.1.0" }, params, data: { pads }, tags, licence: LICENCE, description, created: "2026-10-11" });


// ---------- The psychedelic pack: bells, pads, plucks, lasers and psychedelic sounds (36) ----------
// Built from the engines as they are: FM, Lite Synth, Acid. No new DSP. Movement comes from the instrument's own LFO (the Lite Synth's runs
// free or on a note value, shape 4 is sample-and-hold), from the pitch envelope, from the Sound's own effects, and from NOTE cables: a note's velocity or
// accent moves an effect parameter (a vowel's formants, a filter) as it is played, so a running line talks. (Pitch is a weak source here: a cable reads
// pitch as note/127, so an octave covers under 10% of the reach.) A modulator node cannot travel in a Sound
// (apply_sound carries the head node only), so there are no LFO or random cables here. The channel in a cable is a placeholder that loading replaces.
// Levels are set so each Sound's audition (apps/web/scripts/audition-sounds.ts) lands between -20 and -12 LUFS.
// Effect versions come from the shipped descriptors, so a module's version bump reaches every Sound that uses it.
const FXV = Object.fromEntries(["delay", "room", "zita", "space", "vowel", "profilter", "proeq", "comp", "eq3", "utility"].map((id) => [id,
  JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), `../public/wam/${id}/descriptor.json`), "utf8")).version]));
/** A chain of effects as a Sound's inserts: [[module, params], ...] in order; node ids are module + position. */
const chainOf = (...fx) => ({ nodes: fx.map(([m, params], i) => ({ id: `${m}${i + 1}`, module: { id: m, version: FXV[m] }, state: { params, data: {} }, bypass: false })), edges: [], macros: [] });
/** A note cable: the velocity or accent of the notes played moves a parameter of an effect (`insert` = its node id) or of the instrument. */
const noteCable = (id, ref, where, param, min, max, extra = {}) => ({
  id, source: { kind: "note", channel: "inst", ref },
  target: where === "inst" ? { kind: "instrument", channel: "inst", param } : { kind: "insert", owner: "inst", node: where, param },
  min, max, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 0, on: true, ...extra,
});
const FMM = { id: "fm", version: "0.1.0" };
const LITEM = { id: "litesynth", version: "0.1.0" };
const ACIDM = { id: "acid", version: "0.2.0" };
const psy = [];
const add = (id, name, module, params, tags, description, more = {}) => psy.push({ id, name, module, params, tags, description, created: "2026-10-12", ...more });

// ----- Bells (FM, inharmonic: whole-number ratios plus a few cents of fine tune) -----
add("bell-glass", "Glass bell", FMM,
  { c_ratio: 1, m1_ratio: 5, m1_fine: 9, m2_ratio: 8, m2_fine: -17, m1_index: 1.6, m2_to_c: 0.5, m1_a: 0.001, m1_d: 1.4, m1_s: 0, m1_r: 1, m2_a: 0.001, m2_d: 0.6, m2_s: 0, m2_r: 0.5, attack: 0.001, decay: 2.4, sustain: 0, release: 1.5, keyscale: 0.5, tone: 16000, level: -7.8 },
  ["bell", "glass", "bright", "sparse"], "A thin, glassy bell that rings out for a couple of seconds: a few sparse notes high above the track, with a small room behind it.",
  { inserts: chainOf(["room", { size: 0.8, decay: 1.8, wet: 0.2, predelay: 12, low_cut: 200 }]) });
add("bell-tubular", "Tubular bell", FMM,
  { c_ratio: 1, m1_ratio: 2, m1_fine: 6, m2_ratio: 3, m2_fine: -9, m1_index: 2.8, m2_to_c: 0.9, feedback: 0.15, m1_a: 0.001, m1_d: 2.5, m1_s: 0, m1_r: 1.5, m2_a: 0.001, m2_d: 0.9, m2_s: 0, m2_r: 0.6, attack: 0.001, decay: 4, sustain: 0, release: 2.2, keyscale: 0.3, tone: 7000, level: -7.5 },
  ["bell", "tubular", "church", "long"], "A big tubular bell with a hard strike and a long, slowly closing ring: a hollow, near-harmonic bell for the low-mid register.",
  { inserts: chainOf(["room", { size: 1.2, decay: 3, wet: 0.22, damping: 0.5 }]) });
add("bell-music-box", "Music box", FMM,
  { c_ratio: 2, m1_ratio: 6, m1_fine: 20, m2_ratio: 11, m2_fine: -22, m1_index: 1.5, m2_to_c: 0.35, m1_a: 0.001, m1_d: 0.22, m1_s: 0, m1_r: 0.2, m2_a: 0.001, m2_d: 0.05, m2_s: 0, m2_r: 0.05, attack: 0.001, decay: 0.7, sustain: 0, release: 0.5, keyscale: 0.6, tone: 11000, level: 1.6 },
  ["bell", "music box", "toy", "short"], "A tiny music-box tine: a bright pluck that is gone in under a second. Sparse notes over a dark pad.",
  { inserts: chainOf(["delay", { sync: 3, feedback: 0.35, pingpong: 1, level: -9, fb_lowpass: 7000 }]) });
add("bell-ritual", "Ritual bell", FMM,
  { c_ratio: 1, m1_ratio: 4, m1_fine: -23, m2_ratio: 7, m2_fine: 31, m1_index: 3.2, m2_to_m1: 2.2, feedback: 0.2, m1_a: 0.002, m1_d: 2.2, m1_s: 0.1, m1_r: 1.5, m2_a: 0.002, m2_d: 0.8, m2_s: 0, m2_r: 0.8, attack: 0.002, decay: 3.2, sustain: 0, release: 2, unison: 1, detune: 22, width: 0.9, tone: 6000, level: -6.1 },
  ["bell", "ritual", "dark", "beating"], "A ritual bell: two detuned copies beat against each other while the tone rings for three seconds. Slow, dark and wide, for breakdowns.",
  { inserts: chainOf(["space", { size: 1.8, decay: 6, wet: 0.3, mod_depth: 0.3 }]) });
add("bell-psy", "Psy bell", FMM,
  { c_ratio: 1, m1_ratio: 3, m1_fine: 40, m2_ratio: 5, m2_fine: -28, m1_index: 2.4, m2_to_c: 0.6, m1_a: 0.001, m1_d: 0.9, m1_s: 0, m1_r: 0.6, m2_a: 0.001, m2_d: 0.3, m2_s: 0, m2_r: 0.3, attack: 0.001, decay: 1.3, sustain: 0, release: 0.8, unison: 1, detune: 30, width: 1, lfo_shape: 0, lfo_target: 0, lfo_rate: 5.5, lfo_amount: 0.1, tone: 12000, level: 0.4 },
  ["bell", "psy", "detuned", "delay"], "A wobbling, detuned bell with a dotted-eighth ping-pong delay: each note comes back twice, off the beat.",
  { inserts: chainOf(["delay", { sync: 4, feedback: 0.55, pingpong: 1, level: -4, fb_lowpass: 5500 }], ["room", { decay: 1.6, wet: 0.15 }]) });
add("bell-gong", "Dark gong", FMM,
  { c_ratio: 1, c_wave: 1, m1_ratio: 1, m1_fine: -35, m2_ratio: 2, m2_fine: 28, m1_index: 4, m2_to_m1: 3, feedback: 0.45, m1_a: 0.18, m1_d: 3.5, m1_s: 0.2, m1_r: 2, m2_a: 0.3, m2_d: 3, m2_s: 0.1, m2_r: 2, attack: 0.02, decay: 4, sustain: 0.05, release: 4.5, tone: 3000, level: -3.0 },
  ["bell", "gong", "dark", "low"], "A dark gong: it swells for a moment after the hit, then rings for five seconds. Use it once a phrase, low, for a drop or a breakdown.",
  { inserts: chainOf(["space", { size: 2, decay: 8, wet: 0.28, damping: 0.5 }]) });

// ----- Pads -----
add("pad-breathe", "Breathing pad", LITEM,
  { osc1_wave: 0, osc2_wave: 0, osc_mix: 0.5, osc2_detune: 14, filter_type: 0, cutoff: 700, reso: 0.25, key_track: 0.4, env_amount: 0, env_link: 0, sync: 0, attack: 1.4, decay: 1.5, sustain: 0.9, release: 2.2, lfo_shape: 0, lfo_target: 0, lfo_rate: 0.14, lfo_amount: 0.75, lfo_retrig: 0, pan_spread: 0.9, level: -5.5 },
  ["pad", "breathing", "slow", "warm"], "A warm saw pad whose filter opens and closes about every seven seconds, like breathing. Two long chords under a track.",
  { inserts: chainOf(["room", { size: 1.4, decay: 4, wet: 0.25 }]) });
add("pad-swirl", "Swirl pad", LITEM,
  { osc1_wave: 1, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 18, pulse_width: 0.2, osc2_octave: 1, filter_type: 2, cutoff: 2600, reso: 0.72, key_track: 0.6, env_amount: 0, env_link: 0, sync: 0, attack: 0.9, decay: 1.5, sustain: 0.9, release: 1.8, lfo_shape: 1, lfo_target: 0, lfo_rate: 0.6, lfo_amount: 1, lfo_retrig: 0, pan_spread: 1, level: 5.1 },
  ["pad", "swirl", "phaser", "wide"], "A band-pass pad swept by a triangle LFO, with a stereo-split filter and a moving reverb behind it: the sound swirls around the head.",
  { inserts: chainOf(["profilter", { type: 2, cutoff: 1800, reso: 0.5, spread: 0.85, mix: 0.6 }], ["space", { size: 1.5, decay: 5, wet: 0.3, mod_depth: 0.75 }]) });
add("pad-choir", "Choir pad", FMM,
  { c_ratio: 1, m1_ratio: 1, m2_ratio: 2, m2_fine: 6, m1_index: 0.9, m2_to_c: 0.35, m1_a: 1.2, m1_d: 2, m1_s: 0.6, m1_r: 2, m2_a: 1.2, m2_d: 2, m2_s: 0.5, m2_r: 2, attack: 1, decay: 1.5, sustain: 0.9, release: 2, unison: 1, detune: 16, width: 0.9, lfo_shape: 0, lfo_target: 0, lfo_rate: 4.8, lfo_amount: 0.08, tone: 9000, level: -5.2 },
  ["pad", "choir", "vowel", "voice"], "A choir-like pad: FM voices through an open 'ah' vowel filter, with a slow attack and a little vibrato.",
  { inserts: chainOf(["vowel", { f1: 700, f2: 1100, bite: 0.55, mix: 0.85, level: 2 }], ["room", { size: 1.3, decay: 3.5, wet: 0.25 }]) });
add("pad-drone", "Dark drone", FMM,
  { c_ratio: 0, c_wave: 1, m1_ratio: 1, m1_index: 2.2, m2_ratio: 2, m2_fine: -11, m2_to_m1: 1.5, feedback: 0.6, m1_a: 3, m1_d: 3, m1_s: 0.7, m1_r: 3, m2_a: 3, m2_d: 3, m2_s: 0.6, m2_r: 3, attack: 3, decay: 2, sustain: 1, release: 3.5, unison: 1, detune: 28, width: 1, lfo_shape: 0, lfo_target: 2, lfo_rate: 0.09, lfo_amount: 0.4, tone: 1100, level: -8.1 },
  ["pad", "drone", "dark", "low"], "A dark, low drone that fades in over three seconds, with feedback that gives it a rough edge and a very slow tone sweep. For the dark half of a breakdown.",
  { inserts: chainOf(["space", { size: 2, decay: 7, wet: 0.2 }]) });
add("pad-shimmer", "Shimmer pad", FMM,
  { c_ratio: 2, m1_ratio: 3, m1_fine: 7, m2_ratio: 4, m2_fine: -6, m1_index: 0.8, m2_to_c: 0.3, m1_a: 0.8, m1_d: 2, m1_s: 0.5, m1_r: 2.5, m2_a: 0.8, m2_d: 2, m2_s: 0.4, m2_r: 2.5, attack: 0.8, decay: 1.5, sustain: 0.9, release: 2.5, unison: 1, detune: 20, width: 1, keyscale: 0.4, tone: 15000, level: -13.8 },
  ["pad", "shimmer", "bright", "reverb"], "A bright, airy pad an octave up, drowned in a long reverb that has no low end: it hangs over the track like a haze.",
  { inserts: chainOf(["zita", { rt60_mid: 9, rt60_low: 4, hf_damping: 14000, low_cut: 250, wet: 0.55, predelay: 30 }]) });
add("pad-evolve", "Evolving texture", LITEM,
  { osc1_wave: 0, osc2_wave: 2, osc_mix: 0.5, osc2_detune: 11, osc2_octave: -1, sub: 0.3, filter_type: 0, cutoff: 500, reso: 0.45, key_track: 0.5, env_amount: 0, env_link: 0, sync: 0, attack: 1.5, decay: 1.5, sustain: 0.9, release: 2, lfo_shape: 4, lfo_sync: 1, lfo_target: 0, lfo_amount: 0.9, lfo_retrig: 0, pan_spread: 0.8, level: -3.5 },
  ["pad", "evolving", "random", "texture"], "A texture whose filter jumps to a new random point every dotted quarter note, so no two moments are alike. Steady underneath, restless on top.",
  { inserts: chainOf(["zita", { rt60_mid: 5, rt60_low: 3, wet: 0.35, low_cut: 150 }]) });

// ----- Plucks -----
add("pluck-psy", "Psy pluck (low layer)", LITEM,
  { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, pulse_width: 0.3, osc2_octave: -1, osc2_detune: 5, sub: 0.25, filter_type: 0, cutoff: 800, reso: 0.25, key_track: 0.5, env_amount: 3500, env_link: 1, sync: 1, attack: 0.001, hold: 0.01, sync_decay: 0.35, sync_release: 0.1, sustain: 0, pan_spread: 0.3, level: -0.8 },
  ["pluck", "psy", "tempo-locked", "short"], "A short saw pluck with a pulse wave an octave down and a sub, shut inside one 1/16: a fat, woody arp voice for running lines.",
  { inserts: chainOf(["room", { decay: 1.2, wet: 0.12 }]) });
add("pluck-reso-delay", "Resonant pluck + delay", LITEM,
  { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.3, pulse_width: 0.4, osc2_detune: 4, filter_type: 0, cutoff: 500, reso: 0.74, key_track: 0.8, env_amount: 7000, env_link: 1, sync: 1, attack: 0.001, hold: 0.02, sync_decay: 0.6, sync_release: 0.15, sustain: 0, level: 4.4 },
  ["pluck", "resonant", "delay", "squelchy"], "A pluck with a sharp, whistling resonance, with a plain eighth-note echo trailing it.",
  { inserts: chainOf(["delay", { sync: 3, feedback: 0.4, pingpong: 0, level: -5, fb_lowpass: 9000 }]) });
add("pluck-kalimba", "Kalimba pluck", FMM,
  { c_ratio: 1, m1_ratio: 4, m1_index: 1.1, m2_ratio: 10, m2_fine: -8, m2_to_c: 0.7, m1_a: 0.001, m1_d: 0.08, m1_s: 0, m1_r: 0.1, m2_a: 0.001, m2_d: 0.02, m2_s: 0, m2_r: 0.03, attack: 0.001, decay: 0.45, sustain: 0, release: 0.3, keyscale: 0.5, vel_index: 0.7, tone: 9000, level: -12.3 },
  ["pluck", "kalimba", "wooden", "FM"], "A kalimba: a soft body with a quick wooden tick on each note, harder notes sounding brighter.");
add("pluck-glassy", "Glassy pluck", FMM,
  { c_wave: 2, c_ratio: 2, m1_ratio: 5, m1_fine: 5, m1_index: 2.4, m1_a: 0.001, m1_d: 0.1, m1_s: 0.1, m1_r: 0.1, attack: 0.001, decay: 0.3, sustain: 0, release: 0.15, keyscale: 0.4, tone: 16000, level: 6 },
  ["pluck", "glass", "bright", "tick"], "A very bright, hard pluck with an abs-sine carrier an octave up: a glassy tick that sits above the rolling bass.",
  { inserts: chainOf(["delay", { sync: 5, feedback: 0.25, level: -12, pingpong: 0 }]) });
add("pluck-muted", "Muted pluck", ACIDM,
  { wave: 1, cutoff: 420, reso: 0.15, env_mod: 0.3, decay_sync: 1, accent: 0.2, fenv_sustain: 0, amp_release: 0.03, dist_type: 0, level: 3.0 },
  ["pluck", "muted", "dull", "short"], "A palm-muted square pluck: dull, short, with no ring. Fills the gaps between bass notes.");
add("pluck-dotted", "Dotted pluck", ACIDM,
  { wave: 1, cutoff: 1500, reso: 0.3, env_mod: 0.45, decay_sync: 3, accent: 0.5, fenv_sustain: 0, amp_release: 0.05, level: -4.1 },
  ["pluck", "dotted", "delay", "polyrhythm"], "A hollow square pluck into a ping-pong delay on a dotted eighth: against 1/16 notes it makes a second, offset rhythm.",
  { inserts: chainOf(["delay", { sync: 4, feedback: 0.6, pingpong: 1, level: -3, fb_lowpass: 5000 }], ["room", { decay: 1.8, wet: 0.15 }]) });

// ----- Lasers and zaps -----
add("laser-fall", "Falling laser", FMM,
  { c_ratio: 1, m1_ratio: 1, m1_index: 2.4, m1_a: 0.001, m1_d: 0.35, m1_s: 0, m1_r: 0.2, attack: 0.001, decay: 0.5, sustain: 0, release: 0.2, p_amount: 36, p_decay: 0.3, tone: 12000, level: -7.3 },
  ["laser", "falling", "fx", "pitch envelope"], "The classic laser: the pitch starts three octaves above the note and falls onto it in about a third of a second.");
add("laser-rise", "Rising laser", FMM,
  { c_ratio: 1, m1_ratio: 2, m1_index: 3, m1_a: 0.2, m1_d: 0.6, m1_s: 0.2, m1_r: 0.2, attack: 0.02, decay: 0.7, sustain: 0.2, release: 0.15, p_amount: -36, p_decay: 0.45, tone: 14000, level: -8.3 },
  ["laser", "rising", "fx", "riser"], "A laser that climbs: the pitch starts three octaves under the note and rises onto it. Good as a pickup before a downbeat.");
add("laser-zap", "Acid zap", ACIDM,
  { wave: 0, cutoff: 1800, reso: 0.85, env_mod: 0.9, decay: 0.2, accent: 0.8, slide_time: 0.1, dist_type: 2, drive: 0.45, dist_tone: 0.7, level: -1.5 },
  ["laser", "zap", "acid", "slide"], "A zap made from Acid's slide: each note glides in from the one before across the full 100 ms, through a screaming filter.");
add("laser-pew", "Pew", FMM,
  { c_wave: 3, c_ratio: 1, m1_ratio: 3, m1_index: 4, m2_ratio: 1, m2_to_c: 1.2, feedback: 0.35, m1_a: 0.001, m1_d: 0.06, m1_s: 0, m1_r: 0.05, m2_a: 0.001, m2_d: 0.05, m2_s: 0, m2_r: 0.05, attack: 0.001, decay: 0.14, sustain: 0, release: 0.05, p_amount: 24, p_decay: 0.06, tone: 15000, level: -1.1 },
  ["laser", "pew", "short", "shot"], "A short shot: a bright, noisy chirp that falls two octaves in 60 ms. Great on every beat.");
add("laser-dive", "Dive bomb", FMM,
  { c_ratio: 1, m1_ratio: 1, m1_index: 3.5, m2_ratio: 2, m2_to_m1: 1.5, feedback: 0.3, m1_a: 0.01, m1_d: 1.8, m1_s: 0, m1_r: 0.6, m2_a: 0.01, m2_d: 1.2, m2_s: 0, m2_r: 0.4, attack: 0.01, decay: 2, sustain: 0, release: 0.9, p_amount: 48, p_decay: 1.9, tone: 9000, level: -10.1 },
  ["laser", "dive", "long", "fx"], "A long dive bomb: the pitch drops four octaves over almost two seconds with the tone growing darker. One per bar at most.",
  { inserts: chainOf(["space", { size: 1.2, decay: 2.5, wet: 0.18 }]) });
add("laser-bubble", "Bubble", FMM,
  { c_ratio: 1, m1_ratio: 1, m1_index: 0.5, m1_a: 0.001, m1_d: 0.08, m1_s: 0, m1_r: 0.05, attack: 0.001, decay: 0.16, sustain: 0, release: 0.05, p_amount: -9, p_decay: 0.045, tone: 7000, level: 6 },
  ["laser", "bubble", "blip", "water"], "A round bubble: a sine blip whose pitch jumps up a sixth in 45 ms.",
  { inserts: chainOf(["delay", { sync: 3, feedback: 0.3, level: -9 }]) });

// ----- Psychedelic: moving, alien, trippy -----
add("psy-talking-lead", "Talking lead", LITEM,
  { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.4, osc2_detune: 8, pulse_width: 0.4, filter_type: 0, cutoff: 5000, reso: 0.15, key_track: 0.2, env_amount: 0, env_link: 0, sync: 0, attack: 0.005, decay: 0.2, sustain: 0.9, release: 0.18, glide: 0.07, lfo_shape: 0, lfo_target: 1, lfo_rate: 5.2, lfo_amount: 0.06, lfo_retrig: 1, level: 2.7 },
  ["psychedelic", "lead", "vowel", "talking"], "A lead that talks: a vowel filter is dragged from 'oo' to 'ee' by how hard each note is played, and opens to 'ah' on accented notes.",
  { inserts: chainOf(["vowel", { f1: 400, f2: 1000, bite: 0.6, mix: 0.9, level: 2 }], ["delay", { sync: 4, feedback: 0.4, level: -8, pingpong: 1 }]),
    connections: [noteCable("talk1", "velocity", "vowel1", "f2", 700, 2400), noteCable("talk2", "accent", "vowel1", "f1", 330, 800)] });
add("psy-gurgle", "Gurgle", ACIDM,
  { wave: 0, cutoff: 600, reso: 0.88, env_mod: 0.7, decay_sync: 3, accent: 0.7, slide_time: 0.06, dist_type: 1, drive: 0.4, level: -1.0 },
  ["psychedelic", "acid", "vowel", "gurgle"], "A gargle: a squelching Acid line through a vowel filter whose formants jump with every note's velocity and accent, so it never says the same thing twice.",
  { inserts: chainOf(["vowel", { f1: 450, f2: 1100, bite: 0.75, mix: 0.85, level: 3 }]),
    connections: [noteCable("gur1", "velocity", "vowel1", "f2", 600, 2400), noteCable("gur2", "accent", "vowel1", "f1", 280, 850)] });
add("psy-metal-warble", "Metal warble", FMM,
  { c_ratio: 1, m1_ratio: 3, m1_fine: 14, m2_ratio: 5, m1_index: 3, m2_to_m1: 3, feedback: 0.6, m1_a: 0.01, m1_d: 0.8, m1_s: 0.7, m2_a: 0.01, m2_d: 0.8, m2_s: 0.6, attack: 0.01, decay: 0.4, sustain: 0.85, release: 0.3, lfo_shape: 1, lfo_target: 0, lfo_rate: 4.2, lfo_amount: 0.9, tone: 3800, level: -9 },
  ["psychedelic", "metallic", "warble", "feedback"], "A metallic voice with feedback and a very wide, slow vibrato: it warbles like a siren made of tin.");
add("psy-ring-drone", "Ring drone", FMM,
  { c_ratio: 1, m1_ratio: 7, m1_fine: -6, m2_ratio: 5, m2_fine: 17, m1_index: 3.8, m2_to_c: 2.5, m1_a: 0.4, m1_d: 2, m1_s: 0.8, m1_r: 1.5, m2_a: 0.6, m2_d: 2, m2_s: 0.7, m2_r: 1.5, attack: 0.3, decay: 1, sustain: 1, release: 1.5, unison: 1, detune: 38, width: 1, lfo_shape: 1, lfo_target: 1, lfo_rate: 0.35, lfo_amount: 0.7, tone: 7000, level: -10 },
  ["psychedelic", "drone", "ring", "inharmonic"], "A bell-like drone that never settles: odd ratios and wide detune make a ring-modulated shimmer, with the brightness rocking slowly.",
  { inserts: chainOf(["space", { size: 1.5, decay: 5, wet: 0.2, mod_depth: 0.5 }]) });
add("psy-squelch-rise", "Squelch rise", ACIDM,
  { wave: 0, cutoff: 420, reso: 0.9, env_mod: 0.95, decay: 1.6, accent: 0.8, fenv_attack: 0.35, fenv_sustain: 0.7, amp_attack: 0.02, amp_sustain: 0.8, amp_release: 0.1, dist_type: 2, drive: 0.5, dist_tone: 0.6, level: -4.0 },
  ["psychedelic", "acid", "rise", "squelch"], "An Acid note that opens slowly: the filter attack takes a third of a second and stays open, so long notes squeal upward.");
add("psy-phase-sweep", "Phase sweep", LITEM,
  { osc1_wave: 0, osc2_wave: 0, osc_mix: 0.5, osc2_detune: 24, filter_type: 0, cutoff: 1800, reso: 0.5, key_track: 0.3, env_amount: 0, env_link: 0, sync: 0, attack: 0.02, decay: 0.3, sustain: 0.9, release: 0.3, lfo_shape: 1, lfo_sync: 9, lfo_target: 0, lfo_amount: 0.8, lfo_retrig: 0, pan_spread: 1, level: -6.9 },
  ["psychedelic", "sweep", "phaser", "filter"], "A wide detuned saw swept up and down every half note, through a notch filter whose centre follows how hard each note is played: a phaser that rides the melody.",
  { inserts: chainOf(["profilter", { type: 3, cutoff: 1500, reso: 0.75, spread: 0.7, mix: 0.9, drive: 3 }]),
    connections: [noteCable("ph1", "velocity", "profilter1", "cutoff", 350, 7000)] });
add("psy-water-drops", "Water drops", FMM,
  { c_ratio: 1, m1_ratio: 1, m1_index: 0.35, m1_a: 0.001, m1_d: 0.05, m1_s: 0, m1_r: 0.04, attack: 0.001, decay: 0.12, sustain: 0, release: 0.06, p_amount: -7, p_decay: 0.035, keyscale: 0.5, tone: 9000, level: 0.9 },
  ["psychedelic", "water", "drops", "ambient"], "Short, round drops that bend upward as they land, with an echo and a wet room: rain in a cave. Best a few octaves up.",
  { inserts: chainOf(["delay", { sync: 4, feedback: 0.55, pingpong: 1, level: -4, fb_lowpass: 4000 }], ["room", { size: 1.5, decay: 3, wet: 0.35, damping: 0.5 }]) });
add("psy-alien-chatter", "Alien chatter", FMM,
  { c_ratio: 1, m1_ratio: 5, m1_fine: 22, m2_ratio: 13, m2_fine: -18, m1_index: 2.8, m2_to_c: 3, feedback: 0.3, m1_a: 0.001, m1_d: 0.05, m1_s: 0, m1_r: 0.03, m2_a: 0.001, m2_d: 0.03, m2_s: 0, m2_r: 0.02, attack: 0.001, decay: 0.09, sustain: 0, release: 0.03, p_amount: 12, p_decay: 0.025, vel_index: 0.9, tone: 10000, level: 1.0 },
  ["psychedelic", "alien", "chatter", "random"], "Little clicks and chirps, each note a different squeak through a vowel that jumps with each note's velocity and accent: an alien language over a running line.",
  { inserts: chainOf(["vowel", { f1: 500, f2: 1500, bite: 0.8, mix: 0.7, level: 2 }]),
    connections: [noteCable("ch1", "velocity", "vowel1", "f2", 800, 2400), noteCable("ch2", "accent", "vowel1", "f1", 300, 900)] });
add("psy-reverse-swell", "Reverse swell", LITEM,
  { osc1_wave: 0, osc2_wave: 0, osc_mix: 0.5, osc2_detune: 15, filter_type: 0, cutoff: 350, reso: 0.3, key_track: 0.3, env_amount: 6000, env_link: 0, fenv_attack: 0.9, fenv_decay: 0.1, fenv_sustain: 1, fenv_release: 0.1, sync: 0, attack: 0.9, decay: 0.1, sustain: 1, release: 0.06, pan_spread: 0.8, level: 3.9 },
  ["psychedelic", "swell", "reverse", "riser"], "A reversed-feel swell: both the volume and the filter take nearly a second to open, then the note cuts. Play long notes into the beat.",
  { inserts: chainOf(["zita", { rt60_mid: 4, wet: 0.25 }]) });
add("psy-gated-stab", "1/16 gated stab", LITEM,
  { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 9, pulse_width: 0.35, osc2_octave: 1, filter_type: 0, cutoff: 3500, reso: 0.35, key_track: 0.5, env_amount: 0, env_link: 0, sync: 0, attack: 0.002, decay: 0.2, sustain: 1, release: 0.02, lfo_shape: 3, lfo_sync: 5, lfo_target: 2, lfo_amount: 1, lfo_retrig: 0, level: 3.7 },
  ["psychedelic", "gated", "stab", "tempo-locked"], "A held chord chopped into 1/16 pulses by a square LFO locked to the tempo: long notes become a rolling gate.",
  { inserts: chainOf(["delay", { sync: 3, feedback: 0.3, level: -9 }]) });
add("psy-wobble-lead", "Wobble lead", LITEM,
  { osc1_wave: 0, osc2_wave: 1, osc_mix: 0.5, osc2_detune: 10, pulse_width: 0.45, filter_type: 0, cutoff: 650, reso: 0.72, key_track: 0.4, env_amount: 0, env_link: 0, sync: 0, attack: 0.004, decay: 0.2, sustain: 0.9, release: 0.12, lfo_shape: 1, lfo_sync: 7, lfo_target: 0, lfo_amount: 0.95, lfo_retrig: 0, glide: 0.05, level: -2.7 },
  ["psychedelic", "wobble", "lead", "tempo-locked"], "A resonant lead whose filter wobbles on 1/8 triplets, locked to the tempo: the squelch moves in time with the track.");
add("psy-cosmic-sweep", "Cosmic sweep", FMM,
  { c_ratio: 1, m1_ratio: 2, m1_fine: 8, m2_ratio: 3, m2_fine: -12, m1_index: 2.2, m2_to_m1: 1.5, feedback: 0.25, m1_a: 0.6, m1_d: 2, m1_s: 0.7, m1_r: 2, m2_a: 0.8, m2_d: 2, m2_s: 0.6, m2_r: 2, attack: 0.5, decay: 1, sustain: 0.9, release: 2.5, unison: 1, detune: 24, width: 1, lfo_shape: 0, lfo_target: 2, lfo_rate: 0.17, lfo_amount: 0.95, tone: 4000, level: -3.0 },
  ["psychedelic", "cosmic", "sweep", "space"], "A wide FM tone whose brightness sweeps up and down about every six seconds, with a very long space reverb: a slow ride through the stars.",
  { inserts: chainOf(["space", { size: 2.8, decay: 16, wet: 0.5, mod_depth: 0.6, predelay: 40 }]) });
sounds.push(...psy);

// ---------- The Wavetable pack (WT4): leads, pads, plucks, basses and psychedelic sounds (30) ----------
// The Wavetable (apps/web/public/wam/wavetable/descriptor.json): two table oscillators (position, warp), a sub, noise, unison, the multimode filter, two
// envelopes, two LFOs, an eight-slot mod matrix, glide and mono. A Sound names its tables in `data` (a generated table is `factory`, a shipped one `asset`,
// `wt:<pack>/<name>`), moves position and warp with the matrix (the LFOs and the mod envelope) and, where it wants chance, with a Random modulator the
// Sound carries and a cable from it. Every Sound's `level` is set so its audition (apps/web/scripts/audition-sounds.ts) lands between -20 and -12 dBFS (RMS).
const WTM = { id: "wavetable", version: "0.1.0" };
const WTD = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/wam/wavetable/descriptor.json"), "utf8"));
const WT_SRC = WTD.modulation.sources, WT_TGT = WTD.modulation.targets;
const tab = (id) => ({ kind: id.startsWith("wt:") ? "asset" : "factory", id });
// The level of each Sound, written by the audition tuning (id -> dB); the default is 0.
const WT_LEVELS = {"wt-bass-growl":2.1,"wt-bass-reese":-3.1,"wt-bass-rolling":-3.9,"wt-bass-sub-table":-5.9,"wt-bass-warp":-3.3,"wt-lead-glass":5.2,"wt-lead-glide":3.9,"wt-lead-psy":1.6,"wt-lead-scream":-0.5,"wt-lead-super":-2.2,"wt-lead-talker":6,"wt-pad-breath":-2.6,"wt-pad-dark":-8.7,"wt-pad-evolve":-6.4,"wt-pad-harmonic":-6,"wt-pad-morph":-8.5,"wt-pad-shimmer":-3.7,"wt-pluck-digital":1.3,"wt-pluck-glass-mallet":-5.7,"wt-pluck-metal-key":-1.1,"wt-pluck-psy":4.9,"wt-pluck-stab":-1.3,"wt-psy-chatter":6,"wt-psy-crush-drift":-3.1,"wt-psy-fm-warble":3.7,"wt-psy-riser":-4.7,"wt-psy-scanner":-3.5,"wt-psy-swirl":-3.6,"wt-psy-sync-sweep":-0.7,"wt-psy-talking":3.4}; // WT_LEVELS
/** One Wavetable Sound. `t` = [osc 1 table, osc 2 table]; `mods` = matrix rows [source, target, depth] (at most 8). */
function wt(id, name, t, params, mods, tags, description, more = {}) {
  if (mods.length > 8) throw new Error(`${id}: more than eight matrix rows`);
  const m = {};
  mods.forEach(([s, g, d], i) => {
    if (!WT_SRC.includes(s) || !WT_TGT.includes(g)) throw new Error(`${id}: matrix ${s} -> ${g}`);
    m[`mod${i + 1}_source`] = WT_SRC.indexOf(s); m[`mod${i + 1}_target`] = WT_TGT.indexOf(g); m[`mod${i + 1}_depth`] = d;
  });
  wtSounds.push({ id, name, module: WTM, params: { ...params, ...m, level: WT_LEVELS[id] ?? 0 }, data: { osc1Table: tab(t[0]), osc2Table: tab(t[1] ?? "sine") },
    tags: ["wavetable", ...tags], description, created: "2026-10-12", ...more });
}
const wtSounds = [];
/** A Random modulator the Sound carries, and cables from it: [[param, min, max], ...] (reach in the parameter's own units, added to its value). */
const rnd = (ref, rate, smooth, cables) => ({
  modulators: [{ id: ref, module: { id: "random", version: "0.1.0" }, params: { rate_hz: rate, smooth_ms: smooth, retrig: 0 } }],
  connections: cables.map(([param, min, max], i) => ({ id: `${ref}-${i + 1}`, source: { kind: "modulator", channel: "inst", ref }, target: { kind: "instrument", channel: "inst", param }, min, max, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 0, on: true })),
});
const D = (sync, fb, lvl, extra = {}) => ["delay", { sync, feedback: fb, level: lvl, ...extra }];

// ----- Leads (6) -----
wt("wt-lead-psy", "Moving psy lead", ["saw-square", "digital"],
  { osc1_pos: 0.3, osc1_level: 1, osc1_unison: 3, osc1_detune: 14, osc1_spread: 0.7, osc2_level: 0.4, osc2_octave: 1, osc2_pos: 0.3, filter_cutoff: 5200, filter_resonance: 0.25, amp_attack: 0.004, amp_decay: 0.25, amp_sustain: 0.85, amp_release: 0.12, lfo1_sync: 1, lfo1_beats: 2, lfo1_shape: 1, lfo2_sync: 1, lfo2_beats: 0.75, lfo2_shape: 0 },
  [["lfo1", "osc1_pos", 0.6], ["lfo2", "osc2_pos", 0.5], ["lfo1", "filter_cutoff", 0.15]],
  ["lead", "psychedelic", "moving"], "A bright psy lead whose table position glides back and forth every two beats while a second table shimmers above it: a lead that never sits still.",
  { inserts: chainOf(D(4, 0.35, -9)) });
wt("wt-lead-scream", "Screaming sync lead", ["digital", "analog"],
  { osc1_pos: 0.45, osc1_warp: 2, osc1_warp_amt: 0.3, osc1_unison: 2, osc1_detune: 9, osc2_level: 0.3, osc2_warp: 2, osc2_warp_amt: 0.3, osc2_semi: 7, filter_cutoff: 9500, filter_resonance: 0.3, filter_drive: 0.2, amp_attack: 0.003, amp_decay: 0.2, amp_sustain: 0.9, amp_release: 0.1, mod_attack: 0.01, mod_decay: 0.55, mod_sustain: 0.15, lfo1_rate: 5.5 },
  [["env2", "osc1_warp_amt", 0.55], ["env2", "osc2_warp_amt", 0.4], ["lfo1", "osc1_warp_amt", 0.06]],
  ["lead", "sync", "screaming"], "A hard-sync lead: the sync amount snaps open on every note and settles back, so each note starts with a scream and ends in a buzz.");
wt("wt-lead-talker", "Vowel table talker", ["formant-tenor", "vowel-i-u"],
  { osc1_pos: 0.3, osc1_level: 1, osc1_unison: 2, osc1_detune: 8, osc2_level: 0.55, osc2_pos: 0.7, osc2_octave: 0, filter_cutoff: 9000, filter_resonance: 0.15, amp_attack: 0.006, amp_decay: 0.2, amp_sustain: 0.9, amp_release: 0.15, mono: 1, glide: 0.06, lfo1_sync: 1, lfo1_beats: 1.5, lfo1_shape: 1, lfo2_rate: 0.7 },
  [["lfo1", "osc1_pos", 0.55], ["lfo2", "osc2_pos", -0.5], ["velocity", "osc1_pos", 0.2]],
  ["lead", "vowel", "talking"], "A lead made of voice tables: the position walks through the vowels a, e, i, o, u in time with the track, so the line seems to speak.",
  { inserts: chainOf(D(3, 0.3, -10)) });
wt("wt-lead-super", "Detuned supersaw lead", ["analog", "saw-square"],
  { osc1_pos: 0, osc1_unison: 7, osc1_detune: 30, osc1_spread: 1, osc2_level: 0.4, osc2_unison: 5, osc2_detune: 22, osc2_fine: 7, osc2_pos: 0.1, filter_cutoff: 8500, filter_resonance: 0.12, amp_attack: 0.008, amp_decay: 0.3, amp_sustain: 0.85, amp_release: 0.2 },
  [],
  ["lead", "supersaw", "wide"], "A wall of detuned saws, twelve voices wide: the big open lead for the peak of a drop.",
  { inserts: chainOf(["room", { size: 0.7, decay: 1.4, wet: 0.15 }]) });
wt("wt-lead-glass", "Glassy digital lead", ["wt:akwf/fm-3", "metallic-1"],
  { osc1_pos: 0.4, osc1_level: 1, osc1_unison: 2, osc1_detune: 6, osc2_level: 0.35, osc2_octave: 1, osc2_pos: 0.3, filter_cutoff: 13000, filter_resonance: 0.1, amp_attack: 0.004, amp_decay: 0.35, amp_sustain: 0.75, amp_release: 0.3, lfo1_rate: 0.35, mod_attack: 0.003, mod_decay: 0.3, mod_sustain: 0 },
  [["lfo1", "osc1_pos", 0.35], ["env2", "osc2_pos", 0.5]],
  ["lead", "glass", "digital", "bright"], "A thin, glassy digital lead: FM tables that brighten and dull slowly, with a metallic ping on every note start.",
  { inserts: chainOf(D(4, 0.4, -9), ["room", { size: 1, decay: 2, wet: 0.2 }]) });
wt("wt-lead-glide", "Mono glide lead", ["tri-saw", "sine-saw"],
  { osc1_pos: 0.5, osc1_unison: 2, osc1_detune: 10, osc2_level: 0.4, osc2_octave: -1, osc2_pos: 0.3, filter_mode: 4, filter_cutoff: 2600, filter_resonance: 0.35, filter_env_amt: 2.2, mono: 1, legato: 1, glide: 0.09, amp_attack: 0.005, amp_decay: 0.3, amp_sustain: 0.8, amp_release: 0.12, mod_attack: 0.005, mod_decay: 0.35, mod_sustain: 0.3 },
  [],
  ["lead", "mono", "glide"], "A mono lead that slides between notes through a 24 dB ladder filter that opens on each new note: a classic gliding line.");

// ----- Pads (6) -----
wt("wt-pad-morph", "Morphing pad", ["odd-sweep", "analog"],
  { osc1_pos: 0.4, osc1_unison: 4, osc1_detune: 14, osc1_spread: 0.9, osc2_level: 0.3, osc2_unison: 3, osc2_detune: 10, osc2_octave: 1, osc2_pos: 0.1, filter_cutoff: 4200, filter_resonance: 0.12, amp_attack: 1.1, amp_decay: 1, amp_sustain: 0.85, amp_release: 1.8, lfo1_sync: 1, lfo1_beats: 16, lfo1_shape: 1, lfo1_retrigger: 0 },
  [["lfo1", "osc1_pos", 0.85]],
  ["pad", "morphing", "slow"], "A pad whose table position drifts slowly through odd harmonics, a full sweep every sixteen beats: the colour changes under held chords.",
  { inserts: chainOf(["zita", { rt60_mid: 3.5, wet: 0.22 }]) });
wt("wt-pad-harmonic", "Harmonic sweep pad", ["harmonic", "even-sweep"],
  { osc1_pos: 0.2, osc1_unison: 3, osc1_detune: 12, osc2_level: 0.25, osc2_octave: 1, osc2_pos: 0.6, filter_cutoff: 6000, amp_attack: 1.4, amp_decay: 1, amp_sustain: 0.9, amp_release: 2, lfo1_sync: 1, lfo1_beats: 24, lfo1_shape: 1, lfo1_retrigger: 0, lfo2_sync: 1, lfo2_beats: 32, lfo2_shape: 1, lfo2_retrigger: 0 },
  [["lfo1", "osc1_pos", 0.55], ["lfo2", "osc2_pos", -0.4]],
  ["pad", "harmonic", "sweep"], "A pad that opens one harmonic at a time, then closes again; a second layer sweeps the other way a little slower.",
  { inserts: chainOf(["space", { size: 1.8, decay: 6, wet: 0.25, mod_depth: 0.4 }]) });
wt("wt-pad-dark", "Dark drone", ["sine-saw", "formant-bass-low"],
  { osc1_pos: 0.25, osc1_unison: 3, osc1_detune: 20, osc1_octave: -1, osc2_level: 0.45, osc2_octave: -1, osc2_pos: 0.4, sub_level: 0.3, filter_cutoff: 900, filter_resonance: 0.25, amp_attack: 2.4, amp_decay: 1, amp_sustain: 1, amp_release: 3, lfo1_sync: 1, lfo1_beats: 32, lfo1_shape: 1, lfo1_retrigger: 0 },
  [["lfo1", "filter_cutoff", 0.35], ["lfo1", "osc2_pos", 0.3]],
  ["pad", "dark", "drone", "low"], "A low, dark drone: sub-heavy saws and a bass vowel under a filter that breathes once every eight bars. Hold it under a breakdown.",
  { inserts: chainOf(["room", { size: 1.4, decay: 3, wet: 0.2, damping: 0.6 }]) });
wt("wt-pad-shimmer", "Shimmer pad", ["bell-partials", "wt:akwf/sine-harmonics"],
  { osc1_pos: 0.5, osc1_unison: 6, osc1_detune: 22, osc1_spread: 1, osc2_level: 0.4, osc2_octave: 1, osc2_unison: 3, osc2_detune: 14, osc2_pos: 0.4, filter_cutoff: 15000, amp_attack: 1.6, amp_decay: 1, amp_sustain: 0.9, amp_release: 2.5, lfo1_rate: 0.12 },
  [["lfo1", "osc1_pos", 0.3]],
  ["pad", "shimmer", "bright", "airy"], "A bright, airy pad of bell partials an octave apart with a long reverb: sparkle that hangs above the chords.",
  { inserts: chainOf(["zita", { rt60_mid: 6, wet: 0.35 }]) });
wt("wt-pad-evolve", "Evolving texture", ["wt:akwf/granular", "wt:akwf/hand-drawn"],
  { osc1_pos: 0.3, osc1_unison: 3, osc1_detune: 16, osc2_level: 0.4, osc2_pos: 0.4, osc2_octave: 1, noise_level: 0.03, noise_colour: 0.7, filter_cutoff: 5000, filter_resonance: 0.15, amp_attack: 1.5, amp_decay: 1, amp_sustain: 0.9, amp_release: 2.4 },
  [],
  ["pad", "evolving", "texture", "random"], "A grainy texture that wanders: a Random modulator steers both table positions, so no two chords are quite the same.",
  { inserts: chainOf(["space", { size: 1.6, decay: 5, wet: 0.25, mod_depth: 0.5 }]), ...rnd("rnd1", 0.35, 900, [["osc1_pos", 0, 0.6], ["osc2_pos", 0, 0.6], ["filter_cutoff", 1000, 4000]]) });
wt("wt-pad-breath", "Breathing formant pad", ["vowel-a-o", "formant-tenor-low"],
  { osc1_pos: 0.3, osc1_unison: 3, osc1_detune: 10, osc2_level: 0.35, osc2_pos: 0.4, osc2_octave: -1, filter_cutoff: 3800, amp_attack: 0.9, amp_decay: 1, amp_sustain: 0.85, amp_release: 1.6, lfo1_sync: 1, lfo1_beats: 8, lfo1_shape: 0, lfo1_retrigger: 0 },
  [["lfo1", "osc1_pos", 0.35], ["lfo1", "filter_cutoff", 0.15], ["lfo1", "osc2_pos", 0.25]],
  ["pad", "formant", "choir", "breathing"], "A choir-like pad that breathes: the vowel and the brightness swell and fall together every two bars.",
  { inserts: chainOf(["room", { size: 1.2, decay: 2.6, wet: 0.25 }]) });

// ----- Plucks and keys (5) -----
wt("wt-pluck-psy", "Psy pluck", ["fm-2", "analog"],
  { osc1_pos: 0.25, osc1_level: 1, osc1_unison: 2, osc1_detune: 8, osc2_level: 0.3, osc2_octave: 1, filter_cutoff: 3600, filter_resonance: 0.3, filter_env_amt: 2.5, amp_attack: 0.002, amp_decay: 0.2, amp_sustain: 0, amp_release: 0.08, mod_attack: 0.002, mod_decay: 0.14, mod_sustain: 0 },
  [["env2", "osc1_pos", 0.45]],
  ["pluck", "psy", "short"], "A short psy pluck: the table opens and the filter closes in a tenth of a second, so a 1/16 arpeggio stays crisp.",
  { inserts: chainOf(D(3, 0.3, -10)) });
wt("wt-pluck-digital", "Digital pluck with delay", ["digital", "wt:akwf/chip-2"],
  { osc1_pos: 0.5, osc2_level: 0.25, osc2_octave: 1, osc2_pos: 0.4, filter_cutoff: 6000, filter_env_amt: 1.5, amp_attack: 0.002, amp_decay: 0.32, amp_sustain: 0, amp_release: 0.12, mod_attack: 0.002, mod_decay: 0.2, mod_sustain: 0 },
  [["env2", "osc1_pos", -0.5], ["env2", "osc2_pos", 0.4]],
  ["pluck", "digital", "delay"], "A steely digital pluck with a dotted echo trailing behind each note: a bright arpeggio that fills the space between hits.",
  { inserts: chainOf(D(4, 0.5, -6, { pingpong: 1 })) });
wt("wt-pluck-metal-key", "Metallic key", ["metallic-1", "bell-partials"],
  { osc1_pos: 0.4, osc2_level: 0.4, osc2_pos: 0.3, osc2_octave: 1, osc2_semi: 7, osc2_fine: 9, filter_cutoff: 9000, amp_attack: 0.001, amp_decay: 0.9, amp_sustain: 0, amp_release: 0.4, mod_attack: 0.001, mod_decay: 0.4, mod_sustain: 0 },
  [["env2", "osc1_pos", -0.35], ["env2", "osc2_pos", 0.3]],
  ["key", "metallic", "pluck"], "A clangy electric-piano-like key: a metallic strike that rings for most of a second.",
  { inserts: chainOf(["room", { size: 0.9, decay: 1.8, wet: 0.2 }]) });
wt("wt-pluck-glass-mallet", "Glass mallet", ["wt:akwf/sine-harmonics", "sine"],
  { osc1_pos: 0.15, osc1_octave: 1, osc2_level: 0.3, osc2_octave: 2, filter_cutoff: 14000, amp_attack: 0.001, amp_decay: 1.3, amp_sustain: 0, amp_release: 0.5, mod_attack: 0.001, mod_decay: 0.18, mod_sustain: 0 },
  [["env2", "osc1_pos", 0.5], ["velocity", "osc1_pos", 0.15]],
  ["mallet", "glass", "pluck"], "A glassy mallet: a sine with bright overtones that die away fast, then a pure ring. Harder notes are brighter.",
  { inserts: chainOf(["room", { size: 1.1, decay: 2.2, wet: 0.28 }]) });
wt("wt-pluck-stab", "Short stab", ["saw-square", "analog"],
  { osc1_pos: 0.3, osc1_unison: 4, osc1_detune: 16, osc2_level: 0.35, osc2_fine: 10, osc2_unison: 3, osc2_detune: 12, filter_cutoff: 2000, filter_resonance: 0.2, filter_env_amt: 3, amp_attack: 0.002, amp_decay: 0.16, amp_sustain: 0, amp_release: 0.06, mod_attack: 0.001, mod_decay: 0.13, mod_sustain: 0 },
  [],
  ["stab", "chord", "short"], "A very short, wide stab: detuned saws that snap shut in under a sixth of a second. Play chords on the off-beat.");

// ----- Basses (5): mono and low; levels are for the bass alone (the audition also plays the kick) -----
wt("wt-bass-growl", "Growl seed bass", ["growl-1", "growl-3"],
  { osc1_pos: 0.3, osc1_octave: -1, osc2_level: 0.2, osc2_octave: -1, osc2_pos: 0.5, sub_level: 0.35, filter_mode: 4, filter_cutoff: 1300, filter_resonance: 0.3, filter_drive: 0.3, mono: 1, legato: 1, glide: 0.05, amp_attack: 0.004, amp_decay: 0.3, amp_sustain: 0.8, amp_release: 0.1, lfo1_sync: 1, lfo1_beats: 0.5, lfo1_shape: 1, lfo1_retrigger: 1 },
  [["lfo1", "osc1_pos", 0.45], ["lfo1", "filter_cutoff", 0.15]],
  ["bass", "growl", "mono"], "A growling mono bass: the table position wobbles on 1/8 notes, locked to the tempo, with the glide on for slides between notes.");
wt("wt-bass-reese", "Reese-style bass", ["analog", "saw-square"],
  { osc1_pos: 0, osc1_octave: -1, osc1_unison: 5, osc1_detune: 24, osc1_spread: 0.25, osc2_level: 0.4, osc2_octave: -1, osc2_unison: 3, osc2_detune: 18, osc2_fine: 11, osc2_spread: 0.2, filter_cutoff: 800, filter_resonance: 0.25, filter_drive: 0.15, mono: 1, amp_attack: 0.006, amp_decay: 0.3, amp_sustain: 0.9, amp_release: 0.15, lfo1_sync: 1, lfo1_beats: 4, lfo1_shape: 1, lfo1_retrigger: 0 },
  [["lfo1", "filter_cutoff", 0.25]],
  ["bass", "reese", "unison"], "A thick, slowly beating bass of detuned saws an octave down, with the filter opening and closing once a bar.");
wt("wt-bass-sub-table", "Sub plus table bass", ["wt:akwf/digital-bass-1", "sine"],
  { osc1_pos: 0.3, osc1_octave: -1, osc1_level: 0.45, sub_level: 0.7, sub_shape: 0, sub_octave: -1, filter_cutoff: 1800, filter_resonance: 0.15, mono: 1, amp_attack: 0.004, amp_decay: 0.35, amp_sustain: 0.8, amp_release: 0.1, mod_attack: 0.003, mod_decay: 0.18, mod_sustain: 0.2 },
  [["env2", "osc1_pos", 0.4]],
  ["bass", "sub", "clean"], "A clean low end: a pure sub with a digital bass table above it that opens on each note for the attack.");
wt("wt-bass-warp", "Warp-bend bass", ["sine-saw", "analog"],
  { osc1_pos: 0.4, osc1_octave: -1, osc1_warp: 1, osc1_warp_amt: 0.35, osc2_level: 0.3, osc2_octave: -1, osc2_warp: 1, osc2_warp_amt: -0.3, sub_level: 0.3, filter_cutoff: 1500, filter_resonance: 0.2, mono: 1, glide: 0.04, amp_attack: 0.004, amp_decay: 0.25, amp_sustain: 0.85, amp_release: 0.1, mod_attack: 0.004, mod_decay: 0.22, mod_sustain: 0.25 },
  [["env2", "osc1_warp_amt", 0.5], ["env2", "osc2_warp_amt", -0.3]],
  ["bass", "warp", "bend"], "A bass that bends its own wave: each note starts with a hard bend that relaxes, a rubbery growl without a filter sweep.");
wt("wt-bass-rolling", "Rolling psy bass", ["sine-saw", "analog"],
  { osc1_pos: 0.2, osc1_octave: -1, osc2_level: 0.2, osc2_octave: -1, sub_level: 0.5, filter_cutoff: 450, filter_resonance: 0.35, filter_env_amt: 2.4, mono: 1, legato: 0, amp_attack: 0.002, amp_decay: 0.1, amp_sustain: 0.25, amp_release: 0.04, mod_attack: 0.001, mod_decay: 0.06, mod_sustain: 0 },
  [],
  ["bass", "psy", "rolling", "tempo-locked"], "The rolling off-beat psy bass: low and short, each note gone before the next 1/16, so it sits in the gaps between the kicks.");

// ----- Psychedelic (8) -----
wt("wt-psy-talking", "Talking table", ["formant-tenor", "vowel-a-o"],
  { osc1_pos: 0.2, osc1_level: 1, osc1_unison: 2, osc1_detune: 10, osc2_level: 0.6, osc2_pos: 0.6, filter_cutoff: 8500, filter_resonance: 0.2, amp_attack: 0.004, amp_decay: 0.15, amp_sustain: 0.8, amp_release: 0.12, lfo1_rate: 2.2, lfo1_shape: 1, lfo2_rate: 3.1, lfo2_shape: 0, lfo1_retrigger: 0, lfo2_retrigger: 0 },
  [["lfo1", "osc1_pos", 0.65], ["lfo2", "osc2_pos", 0.5]],
  ["psychedelic", "vowel", "talking", "lfo"], "Two voice tables with an LFO on each position, a little out of step with each other: it mumbles vowels over a running line.",
  { inserts: chainOf(D(4, 0.4, -9, { pingpong: 1 })) });
wt("wt-psy-scanner", "Table scanner", ["wt:akwf/classic-5", "wt:akwf/classic-8"],
  { osc1_pos: 0, osc1_unison: 2, osc1_detune: 8, osc2_level: 0.3, osc2_pos: 0.9, osc2_octave: 1, filter_cutoff: 7500, filter_resonance: 0.2, amp_attack: 0.003, amp_decay: 0.25, amp_sustain: 0.85, amp_release: 0.1, lfo1_sync: 1, lfo1_beats: 3, lfo1_shape: 2, lfo1_retrigger: 0, lfo2_sync: 1, lfo2_beats: 5, lfo2_shape: 2, lfo2_retrigger: 0 },
  [["lfo1", "osc1_pos", 0.5], ["lfo2", "osc2_pos", -0.45]],
  ["psychedelic", "scanner", "sweep"], "Two sixty-four-frame tables scanned in opposite directions, one over three beats and one over five: the pattern only repeats every fifteen.");
wt("wt-psy-chatter", "Alien chatter", ["wt:akwf/bitreduced-1", "wt:akwf/videogame-2"],
  { osc1_pos: 0.3, osc1_level: 1, osc1_warp: 2, osc1_warp_amt: 0.2, osc2_level: 0.6, osc2_pos: 0.5, osc2_octave: 1, filter_cutoff: 8000, filter_resonance: 0.3, amp_attack: 0.001, amp_decay: 0.12, amp_sustain: 0.3, amp_release: 0.05 },
  [],
  ["psychedelic", "alien", "chatter", "random"], "Short chirps and squeaks: a fast Random modulator throws the position and the sync amount somewhere new for every note.",
  { inserts: chainOf(D(3, 0.3, -11)), ...rnd("rnd1", 13, 6, [["osc1_pos", 0, 0.8], ["osc1_warp_amt", 0, 0.7], ["osc2_pos", 0, 0.7]]) });
wt("wt-psy-sync-sweep", "Sync sweep", ["analog", "saw-square"],
  { osc1_pos: 0, osc1_warp: 2, osc1_warp_amt: 0.05, osc1_unison: 2, osc1_detune: 12, osc2_level: 0.3, osc2_warp: 2, osc2_warp_amt: 0.05, osc2_octave: -1, filter_cutoff: 6500, filter_resonance: 0.25, amp_attack: 0.004, amp_decay: 0.3, amp_sustain: 0.9, amp_release: 0.12, lfo1_sync: 1, lfo1_beats: 4, lfo1_shape: 2, lfo1_retrigger: 0 },
  [["lfo1", "osc1_warp_amt", 0.9], ["lfo1", "osc2_warp_amt", 0.6]],
  ["psychedelic", "sync", "sweep", "tempo-locked"], "A hard-sync sweep: the sync amount climbs from nothing to full over a bar and snaps back, a rising laser in the middle of the track.");
wt("wt-psy-fm-warble", "FM warble", ["fm-1", "sine"],
  { osc1_pos: 0.4, osc1_warp: 5, osc1_warp_amt: 0.45, osc2_level: 0.0, osc2_octave: 1, osc2_pos: 0.5, filter_cutoff: 9000, amp_attack: 0.01, amp_decay: 0.3, amp_sustain: 0.9, amp_release: 0.15, lfo1_rate: 6.5, lfo1_shape: 0, lfo2_rate: 0.5, lfo2_shape: 1 },
  [["lfo1", "osc1_warp_amt", 0.3], ["lfo1", "osc1_fine", 0.06], ["lfo2", "osc1_pos", 0.4]],
  ["psychedelic", "fm", "warble"], "An FM voice that wobbles in tone and pitch together, like a siren made of glass; a slow second LFO moves the table underneath.",
  { inserts: chainOf(D(4, 0.35, -10)) });
wt("wt-psy-crush-drift", "Bit-crushed drift", ["wt:akwf/bitreduced-2", "wt:akwf/bitreduced-1"],
  { osc1_pos: 0.4, osc1_warp: 6, osc1_warp_amt: 0.5, osc2_level: 0.35, osc2_pos: 0.3, osc2_octave: -1, filter_cutoff: 7000, filter_resonance: 0.2, amp_attack: 0.003, amp_decay: 0.2, amp_sustain: 0.85, amp_release: 0.1, lfo1_sync: 1, lfo1_beats: 16, lfo1_shape: 1, lfo1_retrigger: 0, lfo2_sync: 1, lfo2_beats: 6, lfo2_shape: 4 },
  [["lfo1", "osc1_warp_amt", 0.5], ["lfo1", "osc1_pos", 0.4], ["lfo2", "osc2_pos", 0.4]],
  ["psychedelic", "crush", "quantise", "drift"], "A stair-stepped, bit-crushed tone whose steps get coarser and finer over sixteen beats, while a sample-and-hold LFO jumps the second table around.");
wt("wt-psy-swirl", "Swirling spread", ["sine-saw", "tri-saw"],
  { osc1_pos: 0.3, osc1_unison: 8, osc1_detune: 40, osc1_spread: 1, osc2_level: 0.5, osc2_unison: 6, osc2_detune: 32, osc2_octave: 1, osc2_pos: 0.4, filter_cutoff: 6000, filter_resonance: 0.2, amp_attack: 0.02, amp_decay: 0.3, amp_sustain: 0.9, amp_release: 0.3, lfo1_rate: 0.45, lfo1_shape: 0, lfo2_rate: 0.3, lfo2_shape: 1 },
  [["lfo1", "osc1_pan", 0.9], ["lfo1", "osc2_pan", -0.9], ["lfo2", "osc1_pos", 0.4], ["lfo2", "osc2_pos", -0.3]],
  ["psychedelic", "swirl", "stereo", "wide"], "Fourteen detuned voices swinging left and right in opposite directions: the sound circles the head while its colour drifts.",
  { inserts: chainOf(["space", { size: 1.4, decay: 4, wet: 0.2, mod_depth: 0.6 }]) });
wt("wt-psy-riser", "Envelope riser", ["harmonic", "metallic-2"],
  { osc1_pos: 0, osc1_level: 1, osc1_unison: 4, osc1_detune: 18, osc2_level: 0.5, osc2_pos: 0, osc2_octave: 1, noise_level: 0.1, noise_colour: 0.8, filter_mode: 0, filter_cutoff: 220, filter_resonance: 0.3, filter_env_amt: 6, amp_attack: 0.4, amp_decay: 1, amp_sustain: 1, amp_release: 0.08, mod_attack: 1.7, mod_decay: 1, mod_sustain: 1, mod_release: 0.1 },
  [["env2", "osc1_pos", 1], ["env2", "osc2_pos", 0.8], ["env2", "noise_level", 0.4]],
  ["psychedelic", "riser", "build", "envelope"], "A riser made by the mod envelope alone: a low-pass filter, the table position and the noise all open over about three seconds. Hold one note into the drop.",
  { inserts: chainOf(["zita", { rt60_mid: 3, wet: 0.2 }]) });
sounds.push(...wtSounds);
// ----- FX4 Psy FX: standalone block so the Wavetable lane can land independently. -----
// Matrix: sources 0/1 LFOs, 3 note progress, 5 Seq Pitch, 6 Seq Filter, 7 Seq FX;
// destinations 0 pitch, 1 cutoff, 2 resonance, 3 FX depth, 4 pan, 5 amp, 6 ring Hz, 7 density.
function makePsyFxSounds() {
  const module = { id: "psyfx", version: "0.2.0" };
  const base = { white: 0, pink: 0, crackle: 0, tone: 0, ring: 0, sub: 0, pitch_start: 0, pitch_end: 0,
    amp_start: 1, amp_end: 1, cutoff_start: 12000, cutoff_end: 12000, fx_depth_start: 1, fx_depth_end: 1,
    release: 0.08, level: -12, seq_on: 0 };
  const matrix = (slot, source, dest, amount) => ({ [`mod${slot}_source`]: source, [`mod${slot}_dest`]: dest, [`mod${slot}_amount`]: amount });
  const seq = (lanes, steps = 16, rate = "1/16", swing = 0) => ({ steps, rate, swing, lanes: {
    pitch: Array(steps).fill(0), filter: Array(steps).fill(0), gate: Array(steps).fill(1),
    fx: Array(steps).fill(0), prob: Array(steps).fill(1), ...lanes,
  } });
  const rise = { mode: 0, length: 4, amp_start: 0.18, amp_end: 1, cutoff_start: 180, cutoff_end: 14000, release: 0.04 };
  const fall = { mode: 1, length: 4, amp_start: 1, amp_end: 0.06, cutoff_start: 15000, cutoff_end: 180, release: 0.2 };
  const zap = { mode: 2, zap_ms: 180, tone: 1, tone_shape: 0, pitch_start: 24, pitch_end: -12, amp_end: 0.04, release: 0.04 };
  const impact = { mode: 3, zap_ms: 650, amp_start: 1, amp_end: 0.12, amp_bend: -0.6, cutoff_start: 10000, cutoff_end: 400, release: 0.12 };
  const texture = { mode: 4, length: 2, amp_start: 0.85, amp_end: 1, release: 0.4 };
  // Delay is a wet-only send module. In a Sound's inserts, preserve the direct hit
  // with an explicit parallel dry edge; following effects receive dry + echo.
  const dryDelay = (patch) => {
    if (!patch?.nodes.some((node) => node.module.id === "delay")) return patch;
    const edges = [];
    let inputs = ["in"];
    for (const node of patch.nodes) {
      for (const from of inputs) edges.push({ id: `fx-${from}-${node.id}`, kind: "audio", from: { node: from, port: "out" }, to: { node: node.id, port: "in" } });
      inputs = node.module.id === "delay" ? [...inputs, node.id] : [node.id];
    }
    for (const from of inputs) edges.push({ id: `fx-${from}-out`, kind: "audio", from: { node: from, port: "out" }, to: { node: "out", port: "in" } });
    return { ...patch, edges };
  };
  const list = [];
  const add = (id, name, group, params, description, extra = {}) => {
    const pattern = extra.data?.seq;
    list.push({ id: `fx-${id}`, name, module, params: { ...base, ...params,
      // Match both duration controls at the 145 BPM reference: the supplied
      // one-shot binary's sweep also responds to length (see the FX4 report).
      ...([2, 3].includes(params.mode) ? { length: Math.max(0.0625, params.zap_ms * 145 / 240000) } : {}),
      ...(pattern ? { seq_on: 1, seq_steps: pattern.steps, seq_rate: ["1/16", "1/8", "1/32", "1/8T", "1/16T"].indexOf(pattern.rate), seq_swing: pattern.swing } : {}),
    }, tags: ["psy", "fx", group, ...(pattern ? ["sequenced"] : [])], description, created: "2026-10-12", ...extra,
      ...(extra.inserts ? { inserts: dryDelay(extra.inserts) } : {}),
    });
  };

  add("riser-white", "White sweep", "riser", { ...rise, white: 1, length: 4, cutoff_bend: -0.45 }, "A four-bar white-noise sweep opening into the drop.");
  add("riser-tone", "Tone climb", "riser", { ...rise, tone: 1, tone_shape: 2, length: 8, pitch_start: -24, pitch_end: 36, pitch_bend: -0.4, reso: 0.4, chorus: 0.35 }, "An eight-bar saw climb that gains brightness and width before the drop.");
  add("riser-ring", "Ring tension", "riser", { ...rise, ring: 1, tone_shape: 1, ring_ratio: 3.713, length: 16, pitch_start: -12, pitch_end: 30, shifter: 0.35, shift_hz: 173 }, "A sixteen-bar inharmonic ring rise for a long tension build.");
  add("riser-phaser", "Phased lift", "riser", { ...rise, pink: 1, white: 0.25, length: 8, phaser: 0.95, feedback: 0.72, fx_depth_start: 0.25, fx_sync: 9, cutoff_end: 8000 }, "An eight-bar pink-noise lift with deep moving phaser notches.");
  add("riser-sequence", "Staircase lift", "riser", { ...rise, white: 0.7, tone: 0.25, tone_shape: 2, length: 4, cutoff_start: 220, cutoff_end: 1800, ...matrix(1, 6, 1, 0.65) }, "A four-bar riser whose filter climbs a sixty-four-step staircase into the drop.", { data: { seq: seq({ filter: Array.from({ length: 64 }, (_, i) => i / 63) }, 64) } });
  add("riser-vox", "Vowel lift", "riser", { ...rise, tone: 0.8, white: 0.3, tone_shape: 2, length: 8, pitch_start: -7, pitch_end: 19, tail_mode: 1, comb_vox: 0.95, vox_mouth: 0.8, vox_bite: 0.65, ...matrix(1, 0, 0, 0.03), lfo1_rate: 3 }, "An eight-bar vocal-coloured rise with a trembling pitched core.");
  add("riser-sub", "Underpressure", "riser", { ...rise, pink: 0.9, ring: 0.3, ring_ratio: 0.5, length: 16, sub: 0.8, sub_drop: 0, sub_decay: 2, amp_start: 0.55, cutoff_end: 4500, reso: 0.65, drive: 5 }, "A sixteen-bar dark pressure rise with an initial low sub pulse under the noise.");
  add("riser-snare", "Snare rush", "riser", { ...rise, white: 1, tone: 0.15, length: 1, filter_mode: 2, cutoff_start: 900, cutoff_end: 5000, reso: 0.45, amp_start: 0.45, lfo1_shape: 3, lfo1_sync: 5, ...matrix(1, 0, 5, 0.5) }, "A one-bar snare-like noise rush pulsing in sixteenths before the drop.");

  add("down-noise", "Noise fall", "downlifter", { ...fall, white: 1, length: 4, cutoff_bend: 0.5 }, "A four-bar white-noise fall clearing space after a transition.");
  add("down-pitch", "Pitch dive", "downlifter", { ...fall, tone: 1, tone_shape: 1.7, length: 4, pitch_start: 36, pitch_end: -36, pitch_bend: 0.5, cutoff_start: 12000, cutoff_end: 900 }, "A four-bar pitched dive falling six octaves into the low register.");
  add("down-flanger", "Closing flange", "downlifter", { ...fall, pink: 0.8, tone: 0.25, tone_shape: 2, length: 4, flanger: 1, feedback: -0.72, fx_rate: 0.47, cutoff_start: 6500, cutoff_end: 90 }, "A four-bar filter close with hollow flanger movement for the end of a phrase.");
  add("down-sequence", "Staircase fall", "downlifter", { ...fall, ring: 0.8, white: 0.35, ring_ratio: 2.43, length: 4, cutoff_start: 850, cutoff_end: 220, ...matrix(1, 6, 1, 0.8) }, "A four-bar ring-and-noise fall whose sixty-four filter steps descend into darkness.", { data: { seq: seq({ filter: Array.from({ length: 64 }, (_, i) => 1 - i / 63) }, 64) } });
  add("down-exhale", "Cosmic exhale", "downlifter", { ...fall, pink: 1, length: 8, drive: 24, phaser: 0.4, chorus: 0.8, shifter: 0.4, shift_hz: -83, amp_end: 0.35, cutoff_start: 4500, cutoff_end: 600, release: 1.2 }, "An eight-bar wide exhale with slowly sinking noise and a soft fading tail.");
  add("down-reverse", "Backward fall", "downlifter", { ...fall, white: 0.7, ring: 0.5, ring_ratio: 1.414, length: 4, pitch_start: 18, pitch_end: -18, amp_start: 0.02, amp_end: 1, amp_bend: -0.75, cutoff_end: 1200, release: 0.015 }, "A four-bar descending sweep that swells toward a sudden cut for a reverse feel.");

  add("zap-short", "Short zap", "laser", { ...zap, zap_ms: 90, pitch_start: 36, pitch_end: -6 }, "A ninety-millisecond sine zap for sharp punctuation on the beat.");
  add("zap-fall", "Laser fall", "laser", { ...zap, zap_ms: 340, tone_shape: 2, pitch_start: 30, pitch_end: -30, cutoff_start: 9500, cutoff_end: 1600, pitch_bend: 0.5 }, "A bright saw laser dropping five octaves between beats.");
  add("zap-rise", "Laser rise", "laser", { ...zap, zap_ms: 280, tone_shape: 1, pitch_start: -24, pitch_end: 30, amp_end: 0.35, cutoff_start: 800, cutoff_end: 11000 }, "A rounded laser rising out of the low register as a beat pickup.");
  add("zap-pew", "Pew shot", "laser", { ...zap, zap_ms: 200, tone_shape: 2, pitch_start: 19, pitch_end: -17, white: 0.15, filter_mode: 0, cutoff_start: 3600, cutoff_end: 1800, reso: 0.5, drive: 4, amp_end: 0.2, amp_bend: -0.4 }, "A short nasal pew with a noisy edge for call-and-response fills.");
  add("zap-burst", "Laser burst", "laser", { ...zap, zap_ms: 390, tone_shape: 1.4, pitch_start: 24, pitch_end: -12, amp_end: 0.4 }, "A beat-long laser chopped into three shots by a thirty-second gate pattern.", { data: { seq: seq({ gate: [1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0] }, 16, "1/32") } });
  add("zap-ring", "Ring zap", "laser", { ...zap, tone: 0, ring: 1, ring_ratio: 5.27, tone_shape: 0, zap_ms: 210, pitch_start: 12, pitch_end: -19, comb_vox: 0.35, comb_hz: 740, feedback: 0.55 }, "An inharmonic ring zap with a small metallic after-ring between beats.");
  add("zap-bubble", "Bubble pop", "laser", { ...zap, zap_ms: 170, pitch_start: -17, pitch_end: 7, pitch_bend: 0.8, cutoff_start: 1500, cutoff_end: 4500 }, "A soft sine bubble bending upward for watery fills.");
  add("zap-pingpong", "Stereo ricochet", "laser", { ...zap, zap_ms: 320, pitch_start: 7, pitch_end: -12, tone_shape: 1, pan_start: -0.8, pan_end: 0.8, chorus: 0.3 }, "A zap sweeping left to right with alternating echoes for stereo beat accents.", { inserts: chainOf(["delay", { sync: 3, feedback: 0.45, pingpong: 1, level: -8, fb_lowpass: 4800 }]) });

  add("impact-sub", "Sub drop", "impact", { ...impact, zap_ms: 800, pink: 0.2, sub: 1, sub_drop: 36, sub_decay: 0.9, amp_end: 0.4, pitch_start: 0, pitch_end: -12 }, "A low sub drop with a short noise strike for the first kick of a drop.");
  add("impact-crash", "Noise crash", "impact", { ...impact, zap_ms: 1100, white: 1, pink: 0.35, drive: 24, filter_mode: 1, cutoff_start: 900, cutoff_end: 4800, amp_bend: 0.5, chorus: 0.55 }, "A wide high-pass noise crash that leaves room below for the kick.");
  add("impact-metal", "Metal collision", "impact", { ...impact, zap_ms: 750, ring: 1, ring_ratio: 7.13, drive: 24, amp_end: 0.4, tone_shape: 1.5, pitch_start: 12, pitch_end: -5, comb_vox: 0.9, comb_hz: 327, feedback: 0.79, cutoff_end: 2500 }, "A ring-modulated metal hit feeding a resonant comb for a clang at the transition.");
  add("impact-boom", "Cinema boom", "impact", { ...impact, zap_ms: 1500, pink: 0.8, white: 0.1, tone: 0.35, tone_shape: 0, pitch_start: 0, pitch_end: -24, sub: 0.8, sub_drop: 19, sub_decay: 0.8, cutoff_start: 2300, cutoff_end: 100, amp_bend: 0.35, release: 0.4 }, "A long low boom with a heavy sub and a dark rumbling decay.");
  add("impact-tight", "Tight strike", "impact", { ...impact, zap_ms: 190, white: 0.5, tone: 1, tone_shape: 0, pitch_start: 12, pitch_end: -5, sub: 0.2, sub_decay: 0.14, sub_drop: 12, drive: 18, cutoff_start: 5000, cutoff_end: 2500, amp_end: 1, release: 0.12 }, "A tight pitched strike and short sub pulse for precise bar accents.");
  add("impact-reverse", "Swell and strike", "impact", { ...impact, zap_ms: 550, white: 0.6, drive: 24, ring: 0.4, ring_ratio: 2.71, sub: 0.6, sub_decay: 1.2, amp_start: 0.03, amp_end: 1, amp_bend: -0.25, cutoff_start: 200, cutoff_end: 12000, cutoff_bend: -0.8, release: 0.035 }, "A noise pickup swelling into a ring-and-sub strike on each bar.", { inserts: chainOf(["room", { decay: 1.2, wet: 0.12, low_cut: 180 }]) });

  add("texture-gurgle", "Liquid gurgle", "texture", { ...texture, tone: 0.8, tone_shape: 2, filter_mode: 5, cutoff_start: 700, cutoff_end: 1700, reso: 0.72, lfo1_rate: 5.8, lfo1_shape: 1, ...matrix(1, 0, 1, 0.25), ...matrix(2, 1, 0, 0.1), lfo2_rate: 2.3, comb_vox: 0.4, tail_mode: 1 }, "A low liquid gurgle rolling under a held note in the breakdown.");
  const randomCable = (id, param, min, max) => ({ id, source: { kind: "modulator", channel: "fx", ref: "chatter" }, target: { kind: "instrument", channel: "fx", param }, min, max, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 12, on: true });
  add("texture-chatter", "Alien conversation", "texture", { ...texture, tone: 1, tone_shape: 2, tail_mode: 1, comb_vox: 1, vox_bite: 0.8, pitch_start: 0, pitch_end: 0, lfo1_shape: 4, lfo1_rate: 11, ...matrix(1, 0, 0, 0.28), ...matrix(2, 1, 5, 0.6), lfo2_shape: 3, lfo2_rate: 7.2 }, "A held alien voice with random vowel size and pitch jumps for restless chatter.", { modulators: [{ id: "chatter", module: { id: "random", version: "0.1.0" }, params: { rate_hz: 8.3, smooth_ms: 12, retrig: 0 } }], connections: [randomCable("mouth", "vox_mouth", 0.5, 1.9)] });
  add("texture-water", "Water drops", "texture", { ...texture, tone: 1, tone_shape: 0, pitch_start: 12, pitch_end: 24, cutoff_start: 5000, cutoff_end: 5000, lfo1_shape: 2, lfo1_sync: 10, ...matrix(1, 0, 0, -0.2), lfo2_shape: 3, lfo2_sync: 10, ...matrix(2, 1, 5, 0.5), amp_start: 0.45, amp_end: 0.45 }, "A held high sine making triplet water drops with small echoes in a wet room.", { inserts: chainOf(["delay", { sync: 4, feedback: 0.4, pingpong: 1, level: -10 }], ["room", { decay: 1.6, wet: 0.15, low_cut: 400 }]) });
  add("texture-cosmic", "Cosmic drift", "texture", { ...texture, ring: 0.65, pink: 0.3, tone_shape: 1, ring_ratio: 1.618, length: 4, pitch_start: -12, pitch_end: 12, cutoff_start: 700, cutoff_end: 9500, phaser: 0.6, shifter: 0.7, shift_hz: 61, fx_rate: 0.08, pan_start: -0.55, pan_end: 0.55 }, "A slow ring-and-noise orbit drifting across the stereo field during a breakdown.");
  add("texture-steps", "Pitch mosaic", "texture", { ...texture, tone: 1, tone_shape: 1, cutoff_start: 7000, cutoff_end: 2500, ...matrix(1, 5, 0, 1), ...matrix(2, 7, 3, 0.6), fx_depth_start: 0.2, fx_depth_end: 0.2, comb_vox: 0.65, comb_hz: 430 }, "A held tone stepping through a sixteen-note psychedelic pitch mosaic.", { data: { seq: seq({ pitch: [0, 7, 12, -5, 3, 19, 1, -12, 0, 10, 5, 24, -7, 12, 3, 17], fx: [0, 0.4, 1, 0.2, 0.8, 0, 0.5, 1, 0.3, 0, 0.9, 0.5, 1, 0.2, 0.7, 0.1] }, 16, "1/16", 0.12) } });
  add("texture-flanger", "Flanger vortex", "texture", { ...texture, pink: 0.7, tone: 0.4, tone_shape: 2, cutoff_start: 1800, cutoff_end: 6500, flanger: 1, chorus: 0.55, feedback: 0.83, fx_rate: 0.19, lfo1_rate: 0.11, ...matrix(1, 0, 4, 0.65) }, "A wide swirling noise-and-saw bed with deep flanger feedback under long notes.");
  add("texture-crackle", "Crackle field", "texture", { ...texture, crackle: 1, noise_density: 2000, drive: 24, filter_mode: 1, cutoff_start: 350, cutoff_end: 1200, lfo1_shape: 4, lfo1_rate: 2.7, ...matrix(1, 0, 7, 0.7), pan_start: -0.3, pan_end: 0.6, release: 0.15 }, "A crackling field whose density flickers around the stereo edges.");
  add("texture-comb", "Talking comb", "texture", { ...texture, white: 0.5, tone: 0.6, tone_shape: 2, comb_vox: 1, comb_hz: 155, feedback: 0.85, cutoff_start: 1000, cutoff_end: 3500, lfo1_rate: 1.3, ...matrix(1, 0, 1, 0.4), lfo2_rate: 3.7, ...matrix(2, 1, 6, 0.5), ring: 0.25, ring_ratio: 1.37 }, "A resonant comb voice with moving filter and ring sidebands for a talking texture.");
  add("texture-rain", "Laser rain", "texture", { ...texture, tone: 0.7, ring: 0.5, tone_shape: 0, ring_ratio: 2.27, pitch_start: 12, pitch_end: 0, lfo1_shape: 2, lfo1_rate: 17.3, ...matrix(1, 0, 0, -0.6), lfo2_shape: 3, lfo2_rate: 13.1, ...matrix(2, 1, 5, 0.6), amp_start: 0.4, amp_end: 0.4, shifter: 0.3, shift_hz: 220, pan_start: 0.7, pan_end: -0.7 }, "A shower of fast falling sine lasers drifting across a held texture note.");
  add("texture-breath", "Breathing noise", "texture", { ...texture, pink: 1, length: 1, amp_start: 0.08, amp_end: 1, amp_bend: -0.4, cutoff_start: 350, cutoff_end: 6500, chorus: 0.8, release: 0.6 }, "A soft pink-noise pad breathing once per bar beneath a breakdown.");
  add("texture-glitch", "Chance stutter", "texture", { ...texture, tone: 0.65, white: 0.45, drive: 24, tone_shape: 2, filter_mode: 2, cutoff_start: 1100, cutoff_end: 4800, reso: 0.5, shifter: 0.5, shift_hz: -340, ...matrix(1, 5, 0, 1) }, "A held noisy tone cut into thirty-second stutters with seeded chance and pitch jumps.", { data: { seq: seq({ gate: [1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1], prob: [1, 0.8, 1, 0.9, 1, 0.75, 0.9, 1, 1, 1, 0.8, 1, 0.9, 0.7, 1, 0.95], pitch: [0, 12, 0, -7, 0, 19, 3, 0, -12, 0, 7, 0, 1, 24, 0, 5] }, 16, "1/32", 0.08) } });
  add("texture-wind", "Desert wind", "texture", { ...texture, white: 0.65, pink: 0.6, filter_mode: 2, reso: 0.6, length: 4, cutoff_start: 350, cutoff_end: 2200, lfo1_rate: 0.31, ...matrix(1, 0, 1, 0.2), lfo2_rate: 0.09, ...matrix(2, 1, 4, 0.8), phaser: 0.25, amp_start: 0.55, amp_end: 1 }, "A band-pass wind with drifting gusts and slow stereo movement behind the track.");
  // Measured at the page's -3 dB track fader, 145 BPM, soloed (level pass 2026-10-12): one-shots peak -4.5 dBFS (risers, downlifters, zaps,
  // impacts), textures sit at whole-file stereo RMS -17 dBFS, limited to a peak of -2.2 dBFS (the master limiter is near -1).
  // Values above the instrument's +6 dB cap use a final Utility gain stage.
  // The trim beyond the instrument's +6 dB: a Utility gain as the last stage of the Sound's own chain (after any delay or room), or the whole chain.
  const withGain = (patch, gain) => {
    const util = chainOf(["utility", { gain }]).nodes[0];
    if (!patch) return chainOf(["utility", { gain }]);
    const last = patch.nodes[patch.nodes.length - 1];
    const node = { ...util, id: `utility${patch.nodes.length + 1}` };
    const edges = patch.edges.length === 0 ? [] : [
      ...patch.edges.filter((e) => e.to.node !== "out"),
      ...patch.edges.filter((e) => e.to.node === "out").map((e) => ({ ...e, id: `fx-${e.from.node}-${node.id}`, to: { node: node.id, port: "in" } })),
      { id: `fx-${node.id}-out`, kind: "audio", from: { node: node.id, port: "out" }, to: { node: "out", port: "in" } },
    ];
    void last;
    return { ...patch, nodes: [...patch.nodes, node], edges };
  };
  const measuredLevels = {
    "fx-riser-white": 5.5,
    "fx-riser-tone": 7.8,
    "fx-riser-ring": 10.4,
    "fx-riser-phaser": -0.3,
    "fx-riser-sequence": 6.3,
    "fx-riser-vox": 12.5,
    "fx-riser-sub": 4.8,
    "fx-riser-snare": 5.8,
    "fx-down-noise": 5.3,
    "fx-down-pitch": 8.4,
    "fx-down-flanger": 9.3,
    "fx-down-sequence": 7.1,
    "fx-down-exhale": 19.2,
    "fx-down-reverse": 10.9,
    "fx-zap-short": 8.9,
    "fx-zap-fall": 7.1,
    "fx-zap-rise": 9.0,
    "fx-zap-pew": 4.0,
    "fx-zap-burst": 8.7,
    "fx-zap-ring": 7.2,
    "fx-zap-bubble": 8.9,
    "fx-zap-pingpong": 10.1,
    "fx-impact-sub": 3.5,
    "fx-impact-crash": 19.2,
    "fx-impact-metal": 11.9,
    "fx-impact-boom": 2.9,
    "fx-impact-tight": 10.9,
    "fx-impact-reverse": 12.2,
    "fx-texture-gurgle": 14.3,
    "fx-texture-chatter": 9.7,
    "fx-texture-water": 5.8,
    "fx-texture-cosmic": 8.5,
    "fx-texture-steps": 1.9,
    "fx-texture-flanger": 8.4,
    "fx-texture-crackle": 17.8,
    "fx-texture-comb": 4.1,
    "fx-texture-rain": 8.9,
    "fx-texture-breath": 13.6,
    "fx-texture-glitch": 17.9,
    "fx-texture-wind": 7.6,
  };
  for (const sound of list) {
    const trim = measuredLevels[sound.id];
    sound.params.level = Math.min(6, trim);
    if (trim > 6) sound.inserts = withGain(sound.inserts, Math.round((trim - 6) * 10) / 10);
  }
  return list;
}
sounds.push(...makePsyFxSounds());

// INV-035: Hats and Perc. Original synthesis only; no kit samples or insert FX.
// The instrument version follows its descriptor, like effect versions above.
function makePercSounds() {
  const descriptor = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/wam/perc/descriptor.json"), "utf8"));
  const module = { id: "perc", version: descriptor.version };
  const measured = {
    "perc-bell-psy": -9.4,
    "perc-clap-psy": -9,
    "perc-hat-air": -3,
    "perc-hat-dark": -4.4,
    "perc-hat-open-noise": -8.5,
    "perc-hat-open": -8.9,
    "perc-hat-rolling": 0.4,
    "perc-hat-tight": 1.8,
    "perc-ride-bright": -9.7,
    "perc-ride-dark": -16.7,
    "perc-shaker-sand": -1.6,
    "perc-shaker-tight": -3.3,
    "perc-snare-body": -9,
    "perc-snare-tight": -9.2,
    "perc-tom-high": -11,
    "perc-tom-low": -11
}; // Matched to -24 LUFS on the common 1/16 velocity line.
  return [
    ["hat-tight", "Tight closed hat", { model: 0, decay: 0.035, tone: 11000, metal: 0.8, noise_mix: 0.12, snap: 0.4, choke_group: 1 }, ["hat", "closed", "tight"]],
    ["hat-dark", "Dark closed hat", { model: 0, decay: 0.06, tone: 3500, metal: 0.35, noise_mix: 0.25, snap: 0.15, choke_group: 1 }, ["hat", "closed", "dark"]],
    ["hat-air", "Air closed hat", { model: 1, decay: 0.055, tone: 14000, noise_mix: 1, snap: 0.2, choke_group: 1 }, ["hat", "closed", "air"]],
    ["hat-open", "Open metal hat", { model: 0, decay: 0.42, tone: 9000, metal: 1, noise_mix: 0.15, snap: 0.3, choke_group: 1 }, ["hat", "open", "metal"]],
    ["hat-open-noise", "Open noise hat", { model: 1, decay: 0.3, tone: 6500, noise_mix: 1, snap: 0.25, choke_group: 1 }, ["hat", "open", "noise"]],
    ["shaker-tight", "Tight shaker", { model: 2, decay: 0.085, tone: 11000, snap: 0.1, noise_mix: 1, pan_spread: 0.3, choke_group: 0 }, ["shaker", "tight"]],
    ["shaker-sand", "Sand shaker", { model: 2, decay: 0.14, tone: 3200, snap: 0.03, noise_mix: 1, pan_spread: 0.45, choke_group: 0 }, ["shaker", "dark"]],
    ["ride-bright", "Bright ride", { model: 3, decay: 0.65, tone: 12500, metal: 1, noise_mix: 0.16, snap: 0.25, choke_group: 0 }, ["ride", "bright"]],
    ["ride-dark", "Dark ride", { model: 3, decay: 0.9, tone: 4500, metal: 0.45, noise_mix: 0.08, snap: 0.12, choke_group: 0 }, ["ride", "dark"]],
    ["bell-psy", "Psy bell", { model: 4, tune: 7, decay: 0.5, tone: 5200, metal: 0.7, noise_mix: 0.02, snap: 0.1, choke_group: 0 }, ["bell", "metal"]],
    ["clap-psy", "Psy clap", { model: 5, decay: 0.2, tone: 3800, noise_mix: 1, snap: 0.4, choke_group: 0 }, ["clap", "psy"]],
    ["snare-tight", "Tight snare", { model: 6, tune: 2, decay: 0.14, tone: 6000, noise_mix: 0.7, snap: 0.55, choke_group: 0 }, ["snare", "tight"]],
    ["snare-body", "Body snare", { model: 6, tune: -3, decay: 0.22, tone: 2800, noise_mix: 0.4, snap: 0.35, choke_group: 0 }, ["snare", "body"]],
    ["tom-low", "Low tom", { model: 7, tune: -10, decay: 0.25, tone: 1700, noise_mix: 0.05, snap: 0.55, choke_group: 0 }, ["tom", "low"]],
    ["tom-high", "High tom", { model: 7, tune: 8, decay: 0.18, tone: 3500, noise_mix: 0.1, snap: 0.7, choke_group: 0 }, ["tom", "high"]],
    ["hat-rolling", "Rolling 1/16 hats", { model: 0, sync: 1, sync_decay: 0.55, tone: 9500, metal: 0.6, noise_mix: 0.35, snap: 0.25, pan_spread: 0.2, choke_group: 1 }, ["hat", "rolling", "tempo-locked", "velocity"]],
  ].map(([id, name, params, tags]) => ({ id: `perc-${id}`, name, module, params: { ...params, level: measured[`perc-${id}`] ?? -12 }, tags: ["perc", "psy", ...tags],
    description: `${name}. Velocity shapes level and tone.${params.choke_group ? " Shares hat choke group 1; another hat cuts its tail with a 3 ms fade." : " Independent ringing tail."}${params.sync ? " The decay ends inside the host's 1/16; vary note velocities for the roll." : ""}`,
    licence: "MIT", created: "2026-10-12" }));
}
sounds.push(...makePercSounds());

fs.rmSync(out, { recursive: true, force: true });
const index = [];
for (const s of sounds) {
  const sound = { schemaVersion: 1, ...s, origin: "factory", created: s.created ?? CREATED };
  const file = `${s.module.id}/${s.id}.json`;
  fs.mkdirSync(path.join(out, s.module.id), { recursive: true });
  fs.writeFileSync(path.join(out, file), `${JSON.stringify(sound, null, 2)}\n`);
  index.push({ id: s.id, name: s.name, module: s.module.id, tags: s.tags, description: s.description, file });
}
fs.writeFileSync(path.join(out, "index.json"), `${JSON.stringify({ sounds: index }, null, 2)}\n`);
console.log(`${sounds.length} factory Sounds written to ${out}`);
