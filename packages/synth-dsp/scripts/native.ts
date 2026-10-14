// The descriptor of the native modules (modules the engine core runs itself, not as WASM): today the Drum Kit.
// It has the same fields as a Faust module's descriptor.json (parameters, latency, licence, measured CPU) so the
// panels and the licence audit read it the same way; `native` says the engine core runs it, and there is no WASM
// file and no import list. Written by build.ts, which measures the CPU when asked.
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineEvent, Program } from "../../synth/src/engine/core.ts";
import { ACCENT_GAIN, PAD_BASE_NOTE, PAD_COUNT, PAD_PARAMS } from "../../synth/src/engine/sampler.ts";
import { SYNTH_PARAMS, SYNTH_VOICES } from "../../synth/src/engine/samplesynth.ts";
import { MOD_PARAMS, MOD_TYPES, type ModPlan, type ModType } from "../../synth/src/engine/modulators.ts";
import { deviceNote, median, runner, type Cpu } from "./measure.ts";
import { OWN } from "./licence.ts";

const SR = 48000;

/** Sounding voices of the Drum Kit in the real engine core, as a share of one core (worst case: stereo samples, filter on, resampled). */
export function measureSamplerCpu(opts: { seconds?: number; reps?: number; voices?: number } = {}): Cpu {
  const seconds = opts.seconds ?? 10, reps = Math.max(3, opts.reps ?? 5), n = Math.min(opts.voices ?? PAD_COUNT, PAD_COUNT);
  const len = SR * (seconds * reps + 6);
  let seed = 1;
  const noise = () => Float32Array.from({ length: len }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 0.5 - 0.25; });
  const params: Record<string, number> = {};
  for (let p = 1; p <= PAD_COUNT; p++) { params[`pad${p}/cutoff`] = 8000; params[`pad${p}/tune`] = 3; }
  const program: Program = {
    modules: {}, buffers: 1, output: 0,
    units: [{ kind: "sampler", key: "i", type: "drumkit", out: 0, pads: Array(PAD_COUNT).fill("noise") }],
    samples: { noise: { rate: SR, channels: [noise(), noise()] } },
    params: { i: params },
  };
  const events: EngineEvent[] = Array.from({ length: n }, (_, v) => ({ frame: 0, key: "i", midi: [0x90, PAD_BASE_NOTE + v, 110] }));
  const heldRun = runner(program, events), idleRun = runner(program, []);
  const runs: number[] = [];
  for (let r = 0; r < reps; r++) {
    const a = heldRun(seconds), b = idleRun(seconds);
    runs.push(Math.round(((a - b) / (seconds * 1000)) * 100 / n * 1000) / 1000);
  }
  return {
    percentOfCore: median(runs), per: "voice", runs, seconds, sampleRate: SR, blockFrames: 128, device: deviceNote(), date: new Date().toISOString().slice(0, 10),
    method: `EngineCore in Node, ${n} pads sounding (stereo noise samples, filter on at 8 kHz, tuned +3 st so every frame is interpolated) minus the same program with no note, divided by ${n}; ${reps} alternating runs of ${seconds} s after a 2 s warm-up, median`,
  };
}

/** apps/web/public/wam/drumkit/descriptor.json. `measure` runs the CPU measurement; otherwise the last measured value is kept. */
export function writeDrumkitDescriptor(outRoot: string, measure: boolean): string {
  const dir = join(outRoot, "drumkit"), file = join(dir, "descriptor.json");
  mkdirSync(dir, { recursive: true });
  const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const parameters = Array.from({ length: PAD_COUNT }, (_, p) => Object.entries(PAD_PARAMS).map(([name, s]) => ({
    address: `pad${p + 1}/${name}`, name: `pad${p + 1}/${name}`, type: "hslider", min: s.min, max: s.max, default: s.def,
    step: name === "reverse" || name === "choke" || name === "mute" ? 1 : 0, ...(s.unit ? { unit: s.unit } : {}), curve: s.curve, label: `Pad ${p + 1} ${s.label}`,
  }))).flat();
  // Kit level, not per pad: how much louder an accented note plays (the note's accent flag, not its velocity).
  parameters.push({ address: "accent_gain", name: "accent_gain", type: "hslider", min: ACCENT_GAIN.min, max: ACCENT_GAIN.max, default: ACCENT_GAIN.def, step: 0, unit: "dB", curve: "lin", label: "Accent" } as never);
  const descriptor: Record<string, unknown> = {
    identifier: "studio.synth.drumkit", name: "Drum Kit", vendor: "Creation Studio", version: "0.1.0", apiVersion: "2.0.0",
    isInstrument: true, hasAudioInput: false, hasAudioOutput: true, hasMidiInput: true, hasMidiOutput: false,
    native: "sampler",
    faustMeta: { poly: false, voices: 8 },
    imports: [], importsAllowed: {},
    latency: 0,
    latencyMethod: "instrument: no audio input, so 0. A hit sounds on the frame of its note-on (the first sample is read at the event frame)",
    onsetFrames: 0,
    midiMap: { note: Object.fromEntries(Array.from({ length: PAD_COUNT }, (_, p) => [PAD_BASE_NOTE + p, `pad${p + 1}`])), note_offs: "ignored: a hit plays to its end" },
    samples: { reference: "state.data.pads[i] = { asset: AssetRef, name? }, i = 0..7; the asset id `kit:<kit>/<sound>` names a built-in kit sound", interpolation: "4-point Hermite", voices: 8, fadeMs: 5 },
    parameters,
    licence: OWN,
    licenceDetail: { licence: OWN, own: { licence: OWN, note: "Engine code written for this project (packages/synth/src/engine/sampler.ts); no library code." }, functions: [], derived: [], declarations: [], notes: ["The samples a pad plays carry their own licences (AssetRef.licence); the built-in kit is original work, LicenseRef-Creation-Studio-Original."] },
  };
  if (old?.cpu) descriptor.cpu = old.cpu;
  if (measure || !descriptor.cpu) descriptor.cpu = measureSamplerCpu();
  writeFileSync(file, JSON.stringify(descriptor, null, 2) + "\n");
  return `drumkit: ${parameters.length} parameters, cpu ${(descriptor.cpu as Cpu).percentOfCore}% of a core per voice`;
}


/** Sounding voices of the Sample Synth in the real engine core (worst case: a stereo sample, resampled and pitched, filter on, looping so no voice ends). */
export function measureSynthCpu(opts: { seconds?: number; reps?: number; voices?: number } = {}): Cpu {
  const seconds = opts.seconds ?? 10, reps = Math.max(3, opts.reps ?? 5), n = Math.min(opts.voices ?? SYNTH_VOICES, SYNTH_VOICES);
  let seed = 1;
  const noise = () => Float32Array.from({ length: SR }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 0.5 - 0.25; });
  const program: Program = {
    modules: {}, buffers: 1, output: 0,
    units: [{ kind: "samplesynth", key: "i", type: "samplesynth", out: 0, sample: "noise", root: 60, loop: true }],
    samples: { noise: { rate: 44100, channels: [noise(), noise()] } },
    params: { i: { cutoff: 8000, env_amount: 1000, tune: 3, sustain: 1 } },
  };
  const events: EngineEvent[] = Array.from({ length: n }, (_, v) => ({ frame: 0, key: "i", midi: [0x90, 60 + v, 110] }));
  const heldRun = runner(program, events), idleRun = runner(program, []);
  const runs: number[] = [];
  for (let r = 0; r < reps; r++) {
    const a = heldRun(seconds), b = idleRun(seconds);
    runs.push(Math.round(((a - b) / (seconds * 1000)) * 100 / n * 1000) / 1000);
  }
  return {
    percentOfCore: median(runs), per: "voice", runs, seconds, sampleRate: SR, blockFrames: 128, device: deviceNote(), date: new Date().toISOString().slice(0, 10),
    method: `EngineCore in Node, ${n} voices sounding (a looping stereo 44.1 kHz noise sample, pitched so every frame is interpolated, filter on at 8 kHz with an envelope of 1 kHz, sustain 1 so no voice ends) minus the same program with no note, divided by ${n}; ${reps} alternating runs of ${seconds} s after a 2 s warm-up, median`,
  };
}

/** apps/web/public/wam/samplesynth/descriptor.json. `measure` runs the CPU measurement; otherwise the last measured value is kept. */
export function writeSamplesynthDescriptor(outRoot: string, measure: boolean): string {
  const dir = join(outRoot, "samplesynth"), file = join(dir, "descriptor.json");
  mkdirSync(dir, { recursive: true });
  const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const parameters = Object.entries(SYNTH_PARAMS).map(([name, s]) => ({
    address: name, name, type: "hslider", min: s.min, max: s.max, default: s.def,
    step: "step" in s ? s.step : 0, ...(s.unit ? { unit: s.unit } : {}), curve: s.curve, label: s.label, plate: s.plate, ...("hidden" in s ? { hidden: true } : {}),
  }));
  const descriptor: Record<string, unknown> = {
    identifier: "studio.synth.samplesynth", name: "Sample Synth", vendor: "Creation Studio", version: "0.1.0", apiVersion: "2.0.0",
    isInstrument: true, hasAudioInput: false, hasAudioOutput: true, hasMidiInput: true, hasMidiOutput: false,
    native: "samplesynth",
    faustMeta: { poly: false, voices: SYNTH_VOICES },
    imports: [], importsAllowed: {},
    latency: 0,
    latencyMethod: "instrument: no audio input, so 0. A note sounds on the frame of its note-on (the first sample is read at the event frame, the envelope attack starts there)",
    onsetFrames: 0,
    midiMap: { note: "chromatic", root: "state.data.root (MIDI note at which the sample sounds at its own pitch, default 60)", note_offs: "release: a note-off starts the envelope's release" },
    samples: {
      reference: "state.data = { sample: AssetRef (only `id` is read), root?: MIDI note (default 60), pitched?: boolean (a hint for the page: the engine transposes either way), loop?: \"off\" | \"forward\" }",
      interpolation: "4-point Hermite", voices: SYNTH_VOICES, fadeMs: 5, loopCrossfadeMs: 5,
    },
    parameters,
    licence: OWN,
    licenceDetail: { licence: OWN, own: { licence: OWN, note: "Engine code written for this project (packages/synth/src/engine/samplesynth.ts); the envelope maths follows psybass.dsp, which is also our own code; no library code." }, functions: [], derived: [], declarations: [], notes: ["The sample it plays carries its own licence (AssetRef.licence)."] },
  };
  if (old?.cpu) descriptor.cpu = old.cpu;
  if (measure || !descriptor.cpu) descriptor.cpu = measureSynthCpu();
  writeFileSync(file, JSON.stringify(descriptor, null, 2) + "\n");
  return `samplesynth: ${parameters.length} parameters, cpu ${(descriptor.cpu as Cpu).percentOfCore}% of a core per voice`;
}

/** The cost of one modulator in the real engine core: N of one type ticking every block (no cable), minus the same program without them, divided by N. */
export function measureModulatorCpu(type: ModType, opts: { seconds?: number; reps?: number; count?: number } = {}): Cpu {
  const seconds = opts.seconds ?? 10, reps = Math.max(3, opts.reps ?? 5), n = opts.count ?? 64;
  const base: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "clear", buf: 0 }] };
  const song = { tempo: [{ beat: 0, bpm: 145 }], loop: { enabled: false, start: 0, end: 0 }, sections: [], meter: [{ beat: 0, numerator: 4, denominator: 4 }] };
  const modulators: ModPlan[] = Array.from({ length: n }, (_, i) => ({ key: `c/m${i}`, type, seed: i + 1, strip: "s", params: type === "envfollow" ? {} : { shape: i % 6, smooth_ms: 5, rate_hz: 3 + i * 0.1 } }));
  const withMods: Program = { ...base, bay: { targets: [], rows: [], modulators, song } };
  const a = runner(withMods, []), b = runner(base, []);
  const runs: number[] = [];
  for (let r = 0; r < reps; r++) {
    const x = a(seconds), y = b(seconds);
    runs.push(Math.round(((x - y) / (seconds * 1000)) * 100 / n * 10000) / 10000);
  }
  return {
    percentOfCore: median(runs), per: "instance", runs, seconds, sampleRate: SR, blockFrames: 128, device: deviceNote(), date: new Date().toISOString().slice(0, 10),
    method: `EngineCore in Node, ${n} ${type} modulators (every shape, smoothing on) ticking each 128-frame block with no cable, minus the same program without them, divided by ${n}; ${reps} alternating runs of ${seconds} s after a 2 s warm-up, median. Cables cost extra, see the bay tests`,
  };
}

/** apps/web/public/wam/{lfo,envfollow,random}/descriptor.json: the modulators as modules the page lists and edits like any other (no audio, no WASM, `native: "modulator"`). */
export function writeModulatorDescriptors(outRoot: string, measure: boolean): string[] {
  const names: Record<ModType, { name: string; about: string }> = {
    lfo: { name: "LFO", about: "A low-frequency oscillator: a unit value (0..1) per block for the patch bay. Free (Hz) or synced to the song's tempo (note values, or 1 to 8 bars on the bar lines); free-running from the song position or restarted on each note." },
    envfollow: { name: "Envelope Follower", about: "Follows the post-fader level of a channel strip (its own, or `state.data.source_channel`) and gives it as a unit value (0..1) over a dB window." },
    random: { name: "Random", about: "A seeded random value (0..1) each cycle, free or synced to the tempo, with an optional glide; the same values at every seek and chunk size." },
  };
  const out: string[] = [];
  for (const type of MOD_TYPES) {
    const dir = join(outRoot, type), file = join(dir, "descriptor.json");
    mkdirSync(dir, { recursive: true });
    const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
    const parameters = Object.entries(MOD_PARAMS[type]).map(([name, s]) => ({
      address: name, name, type: "hslider", min: s.min, max: s.max, default: s.def, step: s.step ?? 0,
      ...(s.unit ? { unit: s.unit } : {}), curve: s.curve, label: s.label, ...(s.choices ? { choices: s.choices } : {}),
    }));
    const descriptor: Record<string, unknown> = {
      identifier: `studio.synth.${type}`, name: names[type].name, vendor: "Creation Studio", version: "0.1.0", apiVersion: "2.0.0",
      isInstrument: false, hasAudioInput: false, hasAudioOutput: false, hasMidiInput: false, hasMidiOutput: false,
      native: "modulator", modulator: type,
      faustMeta: { poly: false, voices: 0 },
      imports: [], importsAllowed: {},
      latency: 0,
      latencyMethod: "no audio: the modulator gives a value per 128-frame engine block, read at the block's first frame",
      onsetFrames: 0,
      output: { range: [0, 1], rate: "per block", meter: "value (engine readParam, or watch on the unit key channel/node)", source: "connection source { kind: modulator, channel, ref: node id }" },
      ...(type === "envfollow" ? { data: { source_channel: "state.data.source_channel: a channel id (default: the channel of the node)" } } : {}),
      description: names[type].about,
      parameters,
      licence: OWN,
      licenceDetail: { licence: OWN, own: { licence: OWN, note: "Engine code written for this project (packages/synth/src/engine/modulators.ts); no library code." }, functions: [], derived: [], declarations: [], notes: [] },
    };
    if (old?.cpu) descriptor.cpu = old.cpu;
    if (measure || !descriptor.cpu) descriptor.cpu = measureModulatorCpu(type);
    writeFileSync(file, JSON.stringify(descriptor, null, 2) + "\n");
    out.push(`${type}: ${parameters.length} parameters, cpu ${(descriptor.cpu as Cpu).percentOfCore}% of a core per instance`);
  }
  return out;
}
