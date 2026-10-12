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
