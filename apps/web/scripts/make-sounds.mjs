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
  name: "Acid",
  module: BASS,
  params: { wave: 0, pulse_width: 0.5, sub: 0, sync: 0, cutoff: 300, reso: 0.85, env_amount: 2000, filter_decay: 0.3, fenv_attack: 0.0005, env_link: 0, attack: 0.003, decay: 0.4, sustain: 0.85, release: 0.03, hold: 0, slide_time: 0.06, drive: 0.25, level: -6 },
  connections: [acidCable("acid1", "accent", "env_amount", 0, 3000), acidCable("acid2", "accent", "filter_decay", 0.3, 0.12), acidCable("acid3", "accent", "level", -6, -4), acidCable("acid4", "accent_build", "cutoff", 300, 1500)],
  tags: ["acid", "bass", "303", "slide", "accent"],
  description: "A resonant saw bass with its own filter envelope and 60 ms slides. Accented notes open the filter further, decay faster and play louder, and a run of accents lifts the cutoff, as on a TB-303.",
});

// The Acid module takes accent and slide from the notes themselves (the engine hands it each note's accent flag and the slide), so these Sounds carry no cables.
// Built from the audition base (packages/synth-dsp/auditions/a12): saw, cutoff 350, reso 0.7, env_mod 0.55, decay 0.4, accent 0.7, drive 0.15. NOT TUNED BY EAR YET.
const ACID = { id: "acid", version: "0.1.0" };
const acidBase = { wave: 0, cutoff: 350, reso: 0.7, env_mod: 0.55, decay: 0.4, accent: 0.7, drive: 0.15 };
const UNTUNED = " Not tuned by ear yet.";
for (const a of [
  { id: "acid-classic", name: "Classic saw", p: {}, tags: ["classic"], text: "The audition base: a saw, a resonant filter, a medium decay and a light drive." },
  { id: "acid-hollow", name: "Hollow square", p: { wave: 1, cutoff: 500, reso: 0.55, env_mod: 0.45, decay: 0.5, accent: 0.6, drive: 0.1 }, tags: ["square", "hollow"], text: "The square wave through a gentler filter: hollow and woody." },
  { id: "acid-screamer", name: "Screamer", p: { cutoff: 600, reso: 0.92, env_mod: 0.8, decay: 0.3, accent: 0.9, drive: 0.3 }, tags: ["screaming", "high reso"], text: "A high resonance, a wide sweep and a hard accent: it screams on the accents." },
  { id: "acid-soft", name: "Soft and round", p: { cutoff: 220, reso: 0.3, env_mod: 0.25, decay: 0.9, accent: 0.3, drive: 0 }, tags: ["soft", "round"], text: "Low resonance, a small sweep and a longer decay: a round bass that sits under things." },
  { id: "acid-driven", name: "Driven", p: { wave: 1, cutoff: 400, reso: 0.65, env_mod: 0.6, decay: 0.35, accent: 0.8, drive: 0.8 }, tags: ["driven", "dirty"], text: "The square pushed into drive after the filter: thick and dirty." },
  { id: "acid-sweep", name: "Long sweep", p: { cutoff: 150, reso: 0.8, env_mod: 0.9, decay: 1.6, accent: 0.5, drive: 0.2 }, tags: ["sweep", "long"], text: "A closed filter that a long decay opens slowly after each note: for slow, wide lines." },
]) {
  sounds.push({ id: a.id, name: a.name, module: ACID, params: { ...acidBase, ...a.p }, tags: ["acid", "bass", "303", ...a.tags, "untuned"], description: `${a.text}${UNTUNED}` });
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

const pads = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"].map((f, i) => ({ asset: KIT(f), name: ["Snare", "Clap", "Closed hat", "Open hat", "Crash", "Ride", "Rim", "Zap"][i] }));
sounds.push({ id: "drums-psy-starter", name: "Psy starter", module: { id: "drumkit", version: "0.1.0" }, params: { "pad3/choke": 1, "pad4/choke": 1 }, data: { pads }, tags: ["psy", "drums", "kit"], licence: LICENCE, description: "The starter kit on the eight pads, the two hats in one choke group." });

const SS = { id: "samplesynth", version: "0.1.0" };
const keys = (file) => ({ sample: KIT(file), root: 60, loop: "off" });
sounds.push({ id: "keys-zap", name: "Zap keys", module: SS, params: { sync: 1, sustain: 0.3 }, data: keys("zap"), tags: ["psy", "keys", "zap"], licence: LICENCE, description: "The kit's zap played across the keyboard, tempo-locked." });
sounds.push({ id: "keys-rim", name: "Rim keys", module: SS, params: { sync: 1, sustain: 0.3 }, data: keys("rim"), tags: ["psy", "keys", "rim"], licence: LICENCE, description: "The kit's rim played across the keyboard, tempo-locked." });

fs.rmSync(out, { recursive: true, force: true });
const index = [];
for (const s of sounds) {
  const sound = { schemaVersion: 1, ...s, origin: "factory", created: CREATED };
  const file = `${s.module.id}/${s.id}.json`;
  fs.mkdirSync(path.join(out, s.module.id), { recursive: true });
  fs.writeFileSync(path.join(out, file), `${JSON.stringify(sound, null, 2)}\n`);
  index.push({ id: s.id, name: s.name, module: s.module.id, tags: s.tags, description: s.description, file });
}
fs.writeFileSync(path.join(out, "index.json"), `${JSON.stringify({ sounds: index }, null, 2)}\n`);
console.log(`${sounds.length} factory Sounds written to ${out}`);
