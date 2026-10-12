// Factory module presets. Run: node apps/web/scripts/make-presets.mjs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const out = path.join(publicDir, "presets");
// Each row: name, parameters, tags, purpose. Omitted parameters reset to descriptor defaults.
const sets = {
  eq3: [
    ["Kick tidy", { low_freq: 60, low_gain: -2, mid_freq: 300, mid_gain: -3 }, ["kick", "tight"], "Reduce low boom and boxiness on a kick."],
    ["Bass carve", { low_freq: 100, low_gain: -2, mid_freq: 450, mid_gain: -4 }, ["bass", "clean"], "Make room for the kick in a rolling bass."],
    ["Air lift", { high_freq: 9000, high_gain: 3 }, ["bright", "drums"], "Lift the top of hats and percussion."],
    ["Mid cut", { mid_freq: 1800, mid_gain: -5, high_gain: -1 }, ["subtle", "bus"], "Soften a crowded upper midrange."],
  ],
  proeq: [
    ["Kick tidy", { b1_on: 1, b1_type: 4, b1_freq: 25, b1_slope: 1, b3_on: 1, b3_freq: 300, b3_gain: -3, b3_q: 1.4 }, ["kick", "tight"], "Remove sub rumble and a kick's boxy midrange."],
    ["Bass carve", { b1_on: 1, b1_type: 4, b1_freq: 30, b2_on: 1, b2_freq: 65, b2_gain: -3, b2_q: 1.2, b4_on: 1, b4_freq: 450, b4_gain: -3, b4_q: 1.5 }, ["bass", "clean"], "Carve kick space and low mid mud from a rolling bass."],
    ["Air lift", { b8_on: 1, b8_type: 2, b8_freq: 9000, b8_gain: 3, b8_q: 0.7 }, ["bright", "drums"], "Add a broad high shelf to percussion or a bus."],
    ["Mid cut", { b4_on: 1, b4_freq: 1800, b4_gain: -5, b4_q: 1.8 }, ["subtle", "bus"], "Ease a harsh midrange without changing the lows."],
  ],
  profilter: [
    ["Comb crystal", { type: 5, cutoff: 440, reso: 0.72, comb_polarity: 0, mix: 0.7, level: -2 }, ["lead", "character", "bright"], "Positive tuned comb adds a ringing edge to a melody."],
    ["Comb hollow", { type: 5, cutoff: 330, reso: 0.8, comb_polarity: 1, mix: 0.65, level: -1 }, ["lead", "character", "dark"], "Negative tuned comb hollows a melody into metallic bands."],
    ["Formant talk", { type: 6, cutoff: 1000, reso: 0.55, vowel: 0, vowel_a: 5, vowel_b: 2, morph: 0.35, mix: 0.8, level: 9 }, ["vocal", "lead", "character"], "An A toward I vowel; ride Morph for a syllable."],
    ["Formant side whisper", { type: 6, cutoff: 1300, reso: 0.45, stereo_mode: 2, vowel: 4, vowel_a: 5, vowel_b: 1, morph: 0.6, mix: 0.85, level: 0 }, ["vocal", "wide", "pad"], "Colour the sides with U toward E while the centre passes cleanly."],
    ["Phaser liquid", { type: 7, cutoff: 850, reso: 0.6, spread: 0.3, mix: 0.8, level: -2 }, ["lead", "character", "wide"], "Six allpass stages make a liquid resonant melody; ride Cutoff."],
    ["Phaser mid focus", { type: 7, cutoff: 1800, reso: 0.35, stereo_mode: 1, mix: 0.7, level: -1 }, ["pad", "character", "subtle"], "Phase the centre while preserving the side detail."],
    ["Acid squelch", { cutoff: 700, reso: 0.8, drive: 6, character: 1, mix: 0.7 }, ["acid", "character"], "Add a driven resonant low pass to an acid melody."],
    ["Slow sweep", { cutoff: 400, reso: 0.35, slope: 0, mix: 1 }, ["sweep", "dark"], "Start a gentle low pass sweep from a dark position."],
    ["Vowel talk", { type: 2, cutoff: 1100, reso: 0.7, spread: 0.25, drive: 3 }, ["vocal", "character"], "Emphasize a moving resonant band for talking lines."],
    ["Band ride", { type: 2, cutoff: 2500, reso: 0.4, slope: 0, mix: 0.65 }, ["bright", "rhythmic"], "Focus a rhythmic line into a bright band."],
  ],
  comp: [
    ["Glue", { threshold: -18, ratio: 2, attack: 25, release: 180, knee: 9 }, ["bus", "subtle"], "Gently bring a rhythmic bus together."],
    ["Punch", { threshold: -20, ratio: 4, attack: 30, release: 70, knee: 3, makeup: 2 }, ["bass", "punchy"], "Keep the bass attack while controlling its body."],
    ["Bus squash", { threshold: -28, ratio: 8, attack: 2, release: 100, knee: 2, mix: 0.5, makeup: 3 }, ["bus", "heavy"], "Blend firm compression into a percussion bus."],
    ["Gentle", { threshold: -12, ratio: 1.5, attack: 15, release: 240, knee: 12 }, ["clean", "subtle"], "Catch louder phrases with a soft knee."],
  ],
  limiter: [
    ["Master safety", { ceiling: -1, release: 100 }, ["master", "clean"], "Catch accidental peaks on the master."],
    ["Kick catch", { ceiling: -3, release: 40 }, ["kick", "tight"], "Control fast kick peaks before the bus."],
    ["Bus hold", { ceiling: -4, release: 250 }, ["bus", "heavy"], "Hold a hot rhythmic bus under a lower ceiling."],
    ["Soft ceiling", { ceiling: -6, release: 500 }, ["subtle", "utility"], "Keep a sustained layer quiet with slow recovery."],
  ],
  delay: [
    ["Dotted 1/8", { sync: 4, feedback: 0.4, pingpong: 0, fb_lowpass: 4500 }, ["lead", "rhythmic"], "Fill melodic gaps with dotted eighth echoes."],
    ["Ping-pong 1/4", { sync: 1, feedback: 0.45, pingpong: 1, fb_highpass: 300 }, ["wide", "space"], "Alternate quarter note echoes across stereo."],
    ["Dub throw", { sync: 9, feedback: 0.72, fb_lowpass: 2500, fb_highpass: 450, level: -6 }, ["fx", "dark"], "Send isolated hits into a long dark echo."],
    ["Slap", { sync: 0, time_ms: 85, feedback: 0.12, pingpong: 0, fb_lowpass: 8000, level: -6 }, ["tight", "lead"], "Add a short slap behind a dry lead."],
  ],
  space3d: [
    ["Short room", { wet: 1, decay: 1.2, size: 0.8, predelay: 20, low_mult: 0.7, high_mult: 1.1, crossover: 700, diffusion: 0.85, mod_depth: 0.35, mod_rate: 0.35, width: 1, mono_low: 150, low_cut: 120, high_cut: 20000 }, ["drums", "tight"], "A diffuse short room with a clean low tail."],
    ["Plate-like", { wet: 1, decay: 2.4, size: 0.6, predelay: 10, low_mult: 0.5, high_mult: 0.85, diffusion: 1, mod_depth: 0.2, width: 0.85, low_cut: 180, high_cut: 16000 }, ["lead", "character"], "Dense compact reflections for melodic stabs."],
    ["Big psy space", { wet: 1, decay: 8, size: 2, predelay: 20, low_mult: 0.65, high_mult: 1, crossover: 700, diffusion: 0.95, mod_depth: 0.5, mod_rate: 0.35, width: 1, mono_low: 150, low_cut: 120, high_cut: 20000 }, ["fx", "space", "wide"], "A long moving space with independently shortened low decay."],
    ["Huge FX tail", { wet: 1, decay: 20, size: 2, predelay: 80, low_mult: 0.4, high_mult: 0.9, diffusion: 1, mod_depth: 0.7, mod_rate: 0.18, width: 1.3, mono_low: 200, low_cut: 250, high_cut: 16000 }, ["fx", "space"], "Stretch transition hits into a wide slowly moving tail."],
    ["Ducked lead space", { wet: 1, decay: 5, size: 1.4, predelay_sync: 5, low_mult: 0.5, high_mult: 0.9, diffusion: 0.95, mod_depth: 0.4, width: 1.1, low_cut: 180, duck: 0.85, duck_release: 0.3 }, ["lead", "space"], "Keep the lead forward and let its space bloom between phrases."],
  ],
  room: [
    ["Small room", { wet: 1, decay: 0.5, size: 0.6, predelay: 5, damping: 0.6, low_cut: 200 }, ["drums", "tight"], "Place percussion in a small damped room return."],
    ["Plate", { wet: 1, decay: 1.8, size: 0.8, predelay: 25, damping: 0.3, low_cut: 300 }, ["lead", "bright"], "Add a compact bright tail behind melodic hits."],
    ["Hall", { wet: 1, decay: 4, size: 1.6, predelay: 40, damping: 0.4, low_cut: 180 }, ["pad", "space"], "Spread sustained layers into a long hall return."],
    ["Psy space", { wet: 1, decay: 7, size: 2, predelay: 80, damping: 0.65, low_cut: 400, level: -3 }, ["fx", "space"], "Trail transition hits through a dark spacious return."],
  ],
  zita: [
    ["Small room", { wet: 1, rt60_mid: 0.6, rt60_low: 0.5, predelay: 5, hf_damping: 4000, low_cut: 220 }, ["drums", "tight"], "Add a short damped ambience to percussion."],
    ["Plate", { wet: 1, rt60_mid: 1.8, rt60_low: 1, predelay: 20, hf_damping: 9000, low_cut: 300 }, ["lead", "bright"], "Create a bright melodic return with a controlled low tail."],
    ["Hall", { wet: 1, rt60_mid: 4, rt60_low: 3, predelay: 45, hf_damping: 5500, low_cut: 200 }, ["pad", "space"], "Give pads a deep hall tail."],
    ["Psy space", { wet: 1, rt60_mid: 8, rt60_low: 4, predelay: 90, hf_damping: 3500, low_cut: 400, level: -3 }, ["fx", "space"], "Stretch transition hits into a long filtered tail."],
  ],
  space: [
    ["Small room", { wet: 1, decay: 0.6, size: 0.6, predelay: 5, damping: 0.6, diffusion: 0.5, mod_depth: 0, low_cut: 220 }, ["drums", "tight"], "Add compact ambience without pitch movement."],
    ["Plate", { wet: 1, decay: 2, size: 1, predelay: 25, diffusion: 1, mod_depth: 0.1, low_cut: 300 }, ["lead", "bright"], "Give melodic hits a dense smooth return."],
    ["Hall", { wet: 1, decay: 4.5, size: 2, predelay: 45, damping: 0.4, mod_depth: 0.25, low_cut: 200 }, ["pad", "space"], "Surround sustained pads with a gently moving hall."],
    ["Psy space", { wet: 1, decay: 9, size: 3, predelay: 100, diffusion: 0.9, mod_depth: 0.7, hf_decay: 0.35, low_cut: 400, level: -3 }, ["fx", "space"], "Turn sparse transition hits into a moving diffuse cloud."],
  ],
  vowel: [
    ["Open mouth", { f1: 800, f2: 1200, bite: 0.4, mix: 0.7 }, ["vocal", "lead"], "Add an open vowel colour to a melodic line."],
    ["Narrow talk", { f1: 350, f2: 2100, mouth: 0.7, bite: 0.6, mix: 0.65 }, ["vocal", "character"], "Focus a line into a narrow talking formant."],
    ["Dark throat", { f1: 300, f2: 700, mouth: 1.5, bite: 0.25, mix: 0.5 }, ["dark", "fx"], "Blend a low throaty colour into a texture."],
    ["Bright chatter", { f1: 550, f2: 2400, mouth: 0.8, bite: 0.8, mix: 0.8 }, ["bright", "rhythmic"], "Bring bright vowel edges to rhythmic stabs."],
  ],
  blend: [
    ["Dry focus", { mix: 0.2, law: 1 }, ["utility", "subtle"], "Keep the first branch dominant in a parallel patch."],
    ["Equal branches", { mix: 0.5, law: 1 }, ["utility", "bus"], "Balance two uncorrelated parallel branches."],
    ["Wet focus", { mix: 0.8, law: 1 }, ["fx", "heavy"], "Bring the second branch forward in a parallel patch."],
    ["Linear balance", { mix: 0.5, law: 0 }, ["utility", "clean"], "Blend correlated branches without the equal power lift."],
  ],
  utility: [
    ["Mono", { width: 0 }, ["bass", "utility"], "Collapse stereo to mono for a low frequency branch."],
    ["Phase flip", { invert_l: 1, invert_r: 1 }, ["utility"], "Reverse both channels' polarity for phase checks."],
    ["Gain trim -6 dB", { gain: -6 }, ["utility", "clean"], "Leave six decibels of headroom before processing."],
    ["Wide", { width: 1.5, gain: -2 }, ["wide", "pad"], "Widen a stereo layer while leaving a little headroom."],
  ],
  crossover: [
    ["Kick split", { low_freq: 90, high_freq: 3000 }, ["kick", "utility"], "Separate kick body, midrange and click for parallel processing."],
    ["Bass split", { low_freq: 140, high_freq: 1800 }, ["bass", "utility"], "Separate rolling bass fundamentals from its upper texture."],
    ["Mono low split", { low_freq: 120, high_freq: 4000 }, ["bus", "utility"], "Isolate the lows for a mono utility on the low branch."],
    ["Percussion split", { low_freq: 350, high_freq: 6500 }, ["drums", "utility"], "Separate percussion body from its bright hat band."],
  ],
  mix: [
    ["Four way headroom", { level1: -12, level2: -12, level3: -12, level4: -12 }, ["bus", "utility"], "Leave headroom when summing four parallel branches."],
    ["Low anchor", { level1: 0, level2: -6, level3: -9, level4: -12 }, ["bass", "utility"], "Keep the first low branch dominant in a multiband patch."],
    ["Two way sum", { level1: -6, level2: -6, level3: -60, level4: -60 }, ["utility", "clean"], "Sum two branches while silencing the unused inputs."],
    ["Texture lift", { level1: -6, level2: -9, level3: -3, level4: -12 }, ["fx", "character"], "Bring the third texture branch forward in a parallel patch."],
  ],
  lfo: [
    ["Wobble 1/8", { shape: 0, sync: 3, retrig: 0 }, ["bass", "rhythmic"], "Sweep the bass cutoff in smooth eighth note cycles."],
    ["Slow drift", { shape: 1, sync: 0, rate_hz: 0.08 }, ["pad", "subtle"], "Move a parameter slowly with a triangle wave."],
    ["Gate 1/16", { shape: 4, sync: 5, smooth_ms: 3 }, ["rhythmic", "tight"], "Alternate a parameter between two levels every sixteenth cycle."],
    ["Random steps", { shape: 5, sync: 3, smooth_ms: 10 }, ["fx", "character"], "Change a parameter to a held random level each eighth note."],
  ],
  envfollow: [
    ["Kick snap", { attack_ms: 1, release_ms: 60, floor_db: -48 }, ["kick", "tight"], "Follow a kick's fast transient for responsive modulation."],
    ["Bass body", { attack_ms: 10, release_ms: 140, floor_db: -54 }, ["bass", "rhythmic"], "Follow the body of a rolling bass."],
    ["Bus breath", { attack_ms: 80, release_ms: 500, floor_db: -60 }, ["bus", "subtle"], "Smooth a bus envelope into breathing control movement."],
    ["Long swell", { attack_ms: 350, release_ms: 1800, floor_db: -72 }, ["pad", "sweep"], "Turn sustained input into slow control swells."],
  ],
  random: [
    ["Step 1/16", { sync: 5, smooth_ms: 0 }, ["rhythmic", "character"], "Change cutoff to a new held random level every sixteenth."],
    ["Glide 1/8", { sync: 3, smooth_ms: 80 }, ["rhythmic", "subtle"], "Glide between random levels on eighth notes."],
    ["Slow wander", { sync: 0, rate_hz: 0.15, smooth_ms: 1500 }, ["pad", "subtle"], "Let a texture wander slowly between random values."],
    ["Fast scatter", { sync: 0, rate_hz: 18, smooth_ms: 8 }, ["fx", "heavy"], "Add fast deterministic random movement to a texture."],
  ],
  phaser: [
    ["Pad sweep", { sync: 9, stages: 6, center: 700, range: 1200, feedback: 0.5, stereo: 0.7, mix: 0.5, level: -1}, ["pad", "sweep", "wide"], "Slow half-note sweep across a sustained pad chord."],
    ["Lead 1/16", { sync: 5, stages: 8, center: 1400, range: 2400, feedback: 0.8, shape: 1, stereo: 0.4, mix: 0.6, level: -9}, ["lead", "rhythmic", "character"], "Fast resonant sixteenth note sweep that chops a lead into the groove."],
    ["Deep sweep", { sync: 0, rate: 0.12, stages: 12, center: 500, range: 3000, feedback: 0.7, shape: 2, stereo: 0.6, mix: 0.6, level: -5}, ["fx", "sweep", "heavy"], "Slow rising saw sweep through twelve stages for a long build."],
    ["Soft widener", { sync: 0, rate: 0.15, stages: 4, center: 1200, range: 500, feedback: 0.1, stereo: 1, mix: 0.3, level: 4.5}, ["pad", "wide", "subtle"], "Gentle stereo drift that widens a pad without an obvious sweep."],
    ["Liquid acid", { sync: 3, stages: 12, center: 900, range: 1800, feedback: -0.6, shape: 1, stereo: 0.5, mix: 0.55, level: 4.5}, ["acid", "lead", "character"], "Negative feedback gives an acid line a wet, vowel-like eighth note swirl."],
    ["Hat swirl", { sync: 4, stages: 6, center: 3500, range: 3000, feedback: 0.45, shape: 1, stereo: 0.8, mix: 0.5 }, ["drums", "bright", "rhythmic"], "Dotted eighth swirl over hats and percussion for off-grid motion."],
  ],
  flanger: [
    ["Jet sweep", { sync: 0, rate: 0.3, delay_ms: 3, depth_ms: 3, feedback: 0.7, shape: 1, stereo: 0.5, mix: 0.5, level: 1.5}, ["fx", "sweep", "heavy"], "Two bar jet sweep for the full mix or a drum break."],
    ["Riser flange", { sync: 0, rate: 0.25, delay_ms: 6, depth_ms: 5, feedback: 0.5, shape: 2, through_zero: 1, stereo: 0.4, mix: 0.5, level: 4.5}, ["fx", "sweep", "bright"], "Through-zero saw sweep that rises into a drop."],
    ["Metal comb", { sync: 0, rate: 0.05, delay_ms: 1.2, depth_ms: 0.3, feedback: -0.8, stereo: 0.3, mix: 0.5, level: 1.5}, ["lead", "character", "bright"], "Short comb with negative feedback for a hollow metallic edge."],
    ["Hat flange", { sync: 1, delay_ms: 2.5, depth_ms: 2.5, feedback: 0.45, shape: 1, stereo: 0.8, mix: 0.5, level: 1.5}, ["drums", "subtle", "bright"], "Quarter note flange that adds gentle motion to hats."],
    ["Pad ribbon", { sync: 0, rate: 0.1, delay_ms: 5, depth_ms: 4, feedback: 0.55, stereo: 1, mix: 0.55, level: 2.1}, ["pad", "wide", "warm"], "Slow wide ribbon of comb filtering across a pad."],
    ["Acid whoosh", { sync: 3, delay_ms: 2, depth_ms: 2.5, feedback: 0.7, shape: 3, stereo: 0.3, mix: 0.6, level: -2.2}, ["acid", "lead", "rhythmic"], "Square wave eighth note jumps between two comb positions on an acid line."],
  ],
  chorus: [
    ["Dimension pad", { rate: 0.4, delay_ms: 14, depth_ms: 3, dimension: 1, voices: 2, spread: 0.9, stereo: 0.8, mix: 0.5, level: 4.5}, ["pad", "wide", "warm"], "Dimension-style width for pad chords with little audible movement."],
    ["Wide lead", { rate: 0.5, delay_ms: 18, depth_ms: 6, voices: 4, spread: 1, stereo: 1, mix: 0.55, level: 6}, ["lead", "wide", "bright"], "Four voice chorus that thickens and widens a lead."],
    ["Bass narrow", { rate: 0.3, delay_ms: 10, depth_ms: 2.5, voices: 2, spread: 0.3, stereo: 0.3, mix: 0.4, level: 5.1}, ["bass", "subtle", "tight"], "Small, narrow thickening that keeps a bass centred."],
    ["Seasick", { rate: 0.12, delay_ms: 30, depth_ms: 16, voices: 3, spread: 0.8, stereo: 0.9, mix: 0.6, level: 5.5}, ["fx", "character", "dark"], "Slow deep detune that makes a texture sway."],
    ["Hat shimmer", { rate: 1.5, delay_ms: 8, depth_ms: 3.5, voices: 4, spread: 0.9, stereo: 0.7, mix: 0.55, level: 5.3}, ["drums", "bright", "wide"], "Fast light chorus that spreads hats and shakers."],
  ],
  shifter: [
    ["Detune widener", { shift_hz: 3, sweep_hz: 6, rate: 0.2, stereo: 0.5, feedback: 0, mix: 0.5, level: 3}, ["pad", "wide", "subtle"], "A few hertz of opposing drift between the sides to widen a pad."],
    ["Barber rise", { shift_hz: 60, feedback: 0.7, sweep_hz: 0, mix: 0.6, level: -5.5}, ["fx", "sweep", "character"], "Feedback stacks a rising shift into an endless climbing tail."],
    ["Alien ring", { shift_hz: 700, sweep_hz: 400, rate: 0.8, shape: 1, feedback: 0.3, stereo: 0.7, mix: 0.5, level: 1.5}, ["fx", "character", "bright"], "Large inharmonic shift with a moving offset for a ring-like voice."],
    ["Down spiral", { shift_hz: -180, feedback: 0.75, mix: 0.6, level: -7}, ["fx", "dark", "sweep"], "Feedback pulls the pitch down in a falling spiral."],
    ["Lead shimmer", { shift_hz: 12, sweep_hz: 30, sync: 5, shape: 1, feedback: 0.2, stereo: 0.8, mix: 0.45, level: 2}, ["lead", "rhythmic", "wide"], "Small sixteenth note shift movement that shimmers a lead."],
  ],
};
const index = [];
for (const [module, rows] of Object.entries(sets)) {
  const descriptor = JSON.parse(fs.readFileSync(path.join(publicDir, "wam", module, "descriptor.json"), "utf8"));
  for (const [name, params, tags, description] of rows) {
    for (const [key, value] of Object.entries(params)) {
      const spec = descriptor.parameters.find((p) => p.name === key);
      if (!spec || value < spec.min || value > spec.max) throw new Error(`${module}: invalid ${key}=${value}`);
    }
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "");
    const preset = { schemaVersion: 1, id, name, module: { id: module, version: module === "profilter" && (params.type ?? 0) < 5 ? "0.1.0" : descriptor.version }, params, tags, origin: "factory", description, created: "2026-10-11" };
    const file = `${module}/${id}.json`;
    fs.mkdirSync(path.join(out, module), { recursive: true });
    fs.writeFileSync(path.join(out, file), `${JSON.stringify(preset, null, 2)}\n`);
    index.push({ id, name, module, tags, description, file });
  }
}
fs.writeFileSync(path.join(out, "index.json"), `${JSON.stringify({ presets: index }, null, 2)}\n`);
console.log(`${index.length} factory presets written to ${out}`);
