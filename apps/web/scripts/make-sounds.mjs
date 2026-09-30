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
const KIT = (file, name) => ({ id: `kit:psy-starter/${file}`, provider: "creation-studio", licence: LICENCE });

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

const KICK = { id: "kick", version: "0.2.0" };
sounds.push({ id: "kick-tight", name: "Tight", module: KICK, params: {}, tags: ["psy", "kick"], description: "The kick's own defaults." });
sounds.push({ id: "kick-long", name: "Long", module: KICK, params: { decay: 0.32, hold: 0.03 }, tags: ["psy", "kick", "long"], description: "A longer body for a slower pulse." });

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
