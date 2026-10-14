// Native WT1 instrument. Original project DSP; no imported synthesis code.
// Tables and mips belong to the Worker cache, never the song. Parameter IDs are
// automation IDs: append targets/sources, never reorder or rename them.
import { buildMips, prepareWarp, requestWarp, readyWarp, isTableWarp, factoryFrames, WT_MAX_FRAMES, WT_SIZE, WtVoice, WT_WARPS, type WtMips } from "./wt.ts";
import { VOICE, VoiceCycle } from "./voice.ts";
import { advanceAhdsr, matrixValue, type Ahdsr } from "./wtmod.ts";
import { compileLfoShape, parseLfoShape, readLfoShape } from "./lfoshape.ts";
import type { Song } from "../schema/song.ts";
import type { Program } from "./core.ts";
import { resolve, specOf } from "./convert.ts";
import type { SampleData } from "./sampler.ts";

export { factoryFrames, WT_FACTORY_IDS, WT_TABLE_INFO, type WtTableInfo } from "./wt.ts";

export type WavetableParam = { label: string; unit: string; min: number; max: number; def: number; curve: "lin" | "log"; plate: string; step?: number; hidden?: boolean; meter?: boolean; audioRate?: boolean; choices?: readonly string[] };
const specs: Record<string, WavetableParam> = {};
function spec(name: string, label: string, min: number, max: number, def: number, plate: string, unit = "", curve: "lin" | "log" = "lin", choices?: readonly string[]) {
  specs[name] = { label, min, max, def, plate, unit, curve, ...(choices ? { choices, step: 1 } : {}) };
}
for (const o of [1, 2]) {
  const p = `osc${o}_`, plate = `Oscillator ${o}`;
  spec(p + "pos", "Position", 0, 1, 0, plate);
  spec(p + "warp", "Warp", 0, WT_WARPS.length - 1, 0, plate, "", "lin", WT_WARPS);
  spec(p + "warp_amt", "Warp amount", -1, 1, 0, plate);
  spec(p + "octave", "Octave", -3, 3, 0, plate, "oct");
  spec(p + "semi", "Semitone", -12, 12, 0, plate, "st");
  spec(p + "fine", "Fine", -100, 100, 0, plate, "cent");
  spec(p + "level", "Level", 0, 1, o === 1 ? 0.65 : 0, plate);
  spec(p + "pan", "Pan", -1, 1, 0, plate);
  spec(p + "unison", "Unison voices", 1, 8, 1, plate, "", "lin", ["1", "2", "3", "4", "5", "6", "7", "8"]);
  spec(p + "detune", "Detune", 0, 100, 18, plate, "cent");
  spec(p + "spread", "Spread", 0, 1, 0.8, plate);
  spec(p + "blend", "Unison blend", 0, 1, 1, plate);
}
spec("sub_shape", "Sub shape", 0, 1, 0, "Sub / Noise", "", "lin", ["Sine", "Square"]);
spec("sub_octave", "Sub octave", -3, 0, -1, "Sub / Noise", "oct");
spec("sub_level", "Sub level", 0, 1, 0, "Sub / Noise");
spec("noise_level", "Noise level", 0, 1, 0, "Sub / Noise");
spec("noise_colour", "Noise colour", 0, 1, 0.5, "Sub / Noise");
spec("filter_mode", "Filter", 0, 4, 0, "Filter", "", "lin", ["LP", "HP", "BP", "Notch", "Ladder 24"]);
spec("filter_cutoff", "Cutoff", 20, 20000, 18000, "Filter", "Hz", "log");
spec("filter_resonance", "Resonance", 0, 1, 0.1, "Filter");
spec("filter_drive", "Drive", 0, 1, 0, "Filter");
spec("filter_keytrack", "Key tracking", 0, 1, 0, "Filter");
spec("filter_env_amt", "Mod envelope", -8, 8, 0, "Filter", "oct");
for (const e of ["amp", "mod"]) {
  const plate = e === "amp" ? "Amp envelope" : "Mod envelope";
  spec(e + "_attack", "Attack", 0.001, 10, 0.005, plate, "s", "log");
  spec(e + "_decay", "Decay", 0.005, 10, 0.3, plate, "s", "log");
  spec(e + "_sustain", "Sustain", 0, 1, e === "amp" ? 0.8 : 0.5, plate);
  spec(e + "_release", "Release", 0.002, 10, 0.15, plate, "s", "log");
}
for (const l of [1, 2]) {
  const p = `lfo${l}_`, plate = `LFO ${l}`;
  spec(p + "shape", "Shape", 0, 4, 0, plate, "", "lin", ["Sine", "Triangle", "Saw", "Square", "S&H"]);
  spec(p + "rate", "Rate", 0.01, 40, 1, plate, "Hz", "log");
  spec(p + "sync", "Sync", 0, 1, 0, plate, "", "lin", ["Hz", "Beats"]);
  spec(p + "beats", "Cycle length", 0.0625, 32, 1, plate, "beat", "log");
  spec(p + "phase", "Phase", 0, 1, 0, plate);
  spec(p + "retrigger", "Retrigger", 0, 1, 1, plate, "", "lin", ["Free", "Note"]);
}
spec("mono", "Voice mode", 0, 1, 0, "Output", "", "lin", ["Poly", "Mono"]);
spec("legato", "Legato", 0, 1, 1, "Output", "", "lin", ["Retrigger", "Legato"]);
spec("voices", "Polyphony", 1, 8, 8, "Output", "", "lin", ["1", "2", "3", "4", "5", "6", "7", "8"]);
spec("glide", "Glide", 0.001, 2, 0.06, "Output", "s", "log");
spec("level", "Output", -60, 6, 0, "Output", "dB");
spec("velocity", "Velocity sensitivity", 0, 1, 0.7, "Output");
spec("mod_wheel", "Mod wheel", 0, 1, 0, "Macros");
for (let m = 1; m <= 4; m++) spec(`macro${m}`, `Macro ${m}`, 0, 1, 0, "Macros");
spec("bpm", "Tempo", 20, 400, 145, "Output", "BPM");
specs.bpm.hidden = true;
// Numeric source/target IDs are persisted in Sounds: append only.
export const WT_MOD_SOURCES = ["off", "env2", "lfo1", "lfo2", "velocity", "key", "mod_wheel", "macro1", "macro2", "macro3", "macro4", "env3", "env4", "lfo3", "lfo4", "macro5", "macro6", "macro7", "macro8", "random", "aftertouch", "pitch_bend"] as const;
const modTargets = ["off", ...Object.keys(specs).filter((k) => !specs[k].step && k !== "bpm")];
for (let m = 1; m <= 8; m++) {
  spec(`mod${m}_source`, "Source", 0, WT_MOD_SOURCES.length - 1, 0, `Matrix ${m}`, "", "lin", WT_MOD_SOURCES);
  spec(`mod${m}_target`, "Target", 0, modTargets.length - 1, 0, `Matrix ${m}`, "", "lin", modTargets);
  spec(`mod${m}_depth`, "Depth", -1, 1, 0, `Matrix ${m}`);
}
for (const e of [3, 4]) {
  const p = `env${e}_`, plate = `Envelope ${e}`;
  spec(p + "attack", "Attack", 0.001, 10, 0.005, plate, "s", "log");
  spec(p + "hold", "Hold", 0, 10, 0, plate, "s");
  spec(p + "decay", "Decay", 0.005, 10, 0.3, plate, "s", "log");
  spec(p + "sustain", "Sustain", 0, 1, 0.5, plate);
  spec(p + "release", "Release", 0.002, 10, 0.15, plate, "s", "log");
  spec(p + "curve_a", "Attack curve", -1, 1, 0, plate);
  spec(p + "curve_d", "Decay curve", -1, 1, 0, plate);
  spec(p + "curve_r", "Release curve", -1, 1, 0, plate);
  spec(p + "sync", "Tempo sync", 0, 1, 0, plate, "", "lin", ["Seconds", "Beats"]);
}
spec("filter2_mode", "Filter 2", 0, 5, 0, "Filter 2", "", "lin", ["Bypass", "LP", "HP", "BP", "Notch", "Ladder 24"]);
spec("filter2_cutoff", "Filter 2 cutoff", 20, 20000, 18000, "Filter 2", "Hz", "log");
spec("filter2_resonance", "Filter 2 resonance", 0, 1, 0.1, "Filter 2");
spec("filter2_drive", "Filter 2 drive", 0, 1, 0, "Filter 2");
spec("filter2_keytrack", "Filter 2 key tracking", 0, 1, 0, "Filter 2");
spec("filter_routing", "Filter routing", 0, 2, 0, "Filter routing", "", "lin", ["Single", "Serial", "Parallel"]);
for (const source of ["osc1", "osc2", "sub", "noise"]) spec(`${source}_filter`, `${source === "osc1" ? "Oscillator 1" : source === "osc2" ? "Oscillator 2" : source[0]!.toUpperCase() + source.slice(1)} through filters`, 0, 1, 1, "Filter routing", "", "lin", ["Bypass", "Filters"]);
modTargets.push("filter2_cutoff");
// W2 appends after every W1 parameter and source: source/target indices are song data.
for (const l of [1, 2, 3, 4]) {
  const p = `lfo${l}_`, plate = `LFO ${l}`;
  if (l > 2) {
    spec(p + "shape", "Shape", 0, 5, 0, plate, "", "lin", ["Sine", "Triangle", "Saw", "Square", "S&H", "Drawn"]);
    spec(p + "rate", "Rate", 0.01, 40, 1, plate, "Hz", "log");
    spec(p + "sync", "Sync", 0, 1, 0, plate, "", "lin", ["Hz", "Beats"]);
    spec(p + "beats", "Cycle length", 1 / 64, 32, 1, plate, "beat", "log");
    spec(p + "phase", "Phase", 0, 1, 0, plate);
    spec(p + "retrigger", "Retrigger", 0, 1, 1, plate, "", "lin", ["Free", "Note"]);
  } else {
    // Existing IDs keep their original range and choice order; only the new drawn value is appended.
    specs[p + "shape"]!.max = 5;
    specs[p + "shape"]!.choices = ["Sine", "Triangle", "Saw", "Square", "S&H", "Drawn"];
  }
  spec(p + "mode", "Mode", 0, 2, 1, plate, "", "lin", ["Free", "Trigger", "Envelope"]);
  spec(p + "rise", "Rise", 0, 10, 0, plate, "s", "log");
  spec(p + "delay", "Delay", 0, 10, 0, plate, "s", "log");
  spec(p + "smooth", "Smooth", 0, 1000, 0, plate, "ms", "log");
  spec(p + "loop", "Loop envelope", 0, 1, 0, plate, "", "lin", ["Once", "Loop"]);
}
// W3 appends every parameter after W2. The old source/target and parameter IDs remain stable.
const LEGACY_PARAM_COUNT = Object.keys(specs).length;
for (let m = 5; m <= 8; m++) {
  spec(`macro${m}`, `Macro ${m}`, 0, 1, 0, "Macros");
  modTargets.push(`macro${m}`);
}
spec("aftertouch", "Aftertouch", 0, 1, 0, "Performance");
spec("pitch_bend", "Pitch bend", -1, 1, 0, "Performance");
for (let m = 1; m <= 16; m++) {
  const plate = `Matrix ${m}`;
  if (m > 8) {
    spec(`mod${m}_source`, "Source", 0, WT_MOD_SOURCES.length - 1, 0, plate, "", "lin", WT_MOD_SOURCES);
    spec(`mod${m}_target`, "Target", 0, modTargets.length - 1, 0, plate, "", "lin", modTargets);
    spec(`mod${m}_depth`, "Amount", -1, 1, 0, plate);
  }
  spec(`mod${m}_curve`, "Curve", -1, 1, 0, plate);
  // 1 preserves the native source polarity, including the old unipolar envelopes.
  spec(`mod${m}_bipolar`, "Bipolar", 0, 1, 1, plate, "", "lin", ["Unipolar", "Bipolar"]);
  spec(`mod${m}_aux_source`, "Aux source", 0, WT_MOD_SOURCES.length - 1, 0, plate, "", "lin", WT_MOD_SOURCES);
  spec(`mod${m}_aux_depth`, "Aux amount", -1, 1, 1, plate);
  spec(`mod${m}_bypass`, "Bypass", 0, 1, 0, plate, "", "lin", ["On", "Bypassed"]);
  specs[`mod${m}_source`].max = WT_MOD_SOURCES.length - 1;
  specs[`mod${m}_target`].max = modTargets.length - 1;
}
// Make every continuous knob a destination, including route amounts (one-sample delayed).
for (const [name, param] of Object.entries(specs)) if (!param.step && !param.hidden && !modTargets.includes(name)) modTargets.push(name);
for (let m = 1; m <= 16; m++) specs[`mod${m}_target`].max = modTargets.length - 1;
// Read-only voice-0 meters use the existing applied read-back, never a UI oscillator.
for (const source of WT_MOD_SOURCES.slice(1)) {
  spec(`mod_value_${source}`, source, -1, 1, 0, "Source values");
  specs[`mod_value_${source}`].hidden = true;
  specs[`mod_value_${source}`].meter = true;
}
// W4 parameters append after W3 meters; all persisted prefix indices stay intact.
for (const o of [1, 2]) {
  spec(`osc${o}_phase`, "Phase", 0, 1, 0, `Oscillator ${o}`, "cycle");
  spec(`osc${o}_rand_phase`, "Random phase", 0, 1, 0, `Oscillator ${o}`, "cycle");
  specs[`osc${o}_phase`].audioRate = true;
  modTargets.push(`osc${o}_phase`, `osc${o}_rand_phase`);
}
for (const n of [1, 2, 3, 4]) {
  specs[`lfo${n}_sync`].max = 2;
  specs[`lfo${n}_sync`].choices = ["Hz", "Beats", "Bars"];
  spec(`lfo${n}_bars`, "Bar division", 0, 3, 0, `LFO ${n}`, "", "lin", ["1 bar", "2 bars", "4 bars", "8 bars"]);
  spec(`lfo${n}_anchor`, "Anchor to bar", 0, 1, 0, `LFO ${n}`, "", "lin", ["Off", "On"]);
}
spec("beat", "Song beat", 0, 1e9, 0, "Clock");
spec("beats_per_bar", "Beats per bar", .125, 128, 4, "Clock");
spec("bar_origin", "Meter origin", 0, 1e9, 0, "Clock");
for (const name of ["beat", "beats_per_bar", "bar_origin"]) specs[name].hidden = true;
for (let m = 1; m <= 16; m++) specs[`mod${m}_target`].max = modTargets.length - 1;
export const WT_MOD_TARGETS = modTargets as readonly string[];
export const WAVETABLE_PARAMS: Readonly<Record<string, WavetableParam>> = specs;
const names = Object.keys(specs), ix = Object.fromEntries(names.map((k, i) => [k, i]));
const enum P {
  mono = 55,
  legato = 56,
  voices = 57,
  bpm = 66,
  glide = 58,
  mod_attack = 39,
  mod_decay = 40,
  mod_sustain = 41,
  mod_release = 42,
  mod_wheel = 61,
  amp_attack = 35,
  amp_decay = 36,
  amp_sustain = 37,
  amp_release = 38,
  sub_octave = 25,
  sub_level = 26,
  sub_shape = 24,
  noise_colour = 28,
  noise_level = 27,
  filter_cutoff = 30,
  filter_keytrack = 33,
  filter_env_amt = 34,
  filter_resonance = 31,
  filter_drive = 32,
  filter_mode = 29,
  level = 59,
  velocity = 60,
}
for (const [name, index] of Object.entries({"mono": 55, "legato": 56, "voices": 57, "bpm": 66, "glide": 58, "mod_attack": 39, "mod_decay": 40, "mod_sustain": 41, "mod_release": 42, "mod_wheel": 61, "amp_attack": 35, "amp_decay": 36, "amp_sustain": 37, "amp_release": 38, "sub_octave": 25, "sub_level": 26, "sub_shape": 24, "noise_colour": 28, "noise_level": 27, "filter_cutoff": 30, "filter_keytrack": 33, "filter_env_amt": 34, "filter_resonance": 31, "filter_drive": 32, "filter_mode": 29, "level": 59, "velocity": 60})) if (ix[name] !== index) throw new Error(`WT parameter index drift: ${name}`);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const clean = (v: number) => Math.abs(v) < 1e-30 ? 0 : v;
const wrap = (v: number) => v - Math.floor(v);
// Small tables for audio-rate pitch / gain / sine; no per-sample transcendental calls.
const powers = Float64Array.from({ length: 129 }, (_, i) => 2 ** (i - 64));
const exp = Float64Array.from({ length: 4097 }, (_, i) => 2 ** (i / 4096));
function exp2(v: number): number { if (v === 0) return 1; if (v <= -64) return powers[0]; if (v >= 64) return powers[128]; const n = Math.floor(v), x = (v - n) * 4096, i = Math.min(4095, Math.floor(x)); return (exp[i] + (x - i) * (exp[i + 1] - exp[i])) * powers[n + 64]; }
const sin = Float64Array.from({ length: 4097 }, (_, i) => Math.sin(i * Math.PI * 2 / 4096));
function sine(p: number): number { const x = wrap(p) * 4096, i = Math.floor(x); return sin[i] + (x - i) * (sin[i + 1] - sin[i]); }
function random(seed: number): number { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0 || 1; }

export type WtTableRef = { kind: "factory" | "asset"; id: string };
export type WavetableData = { osc1Table: WtTableRef; osc2Table: WtTableRef;
  /** Compiler/host preparation metadata, never serialized as song state or parameter ports. */
  warmWarps?: readonly [readonly number[], readonly number[]]; slicedPreparation?: boolean;
};
type WavetableLfoData = WavetableData & { lfo1Shape?: unknown; lfo2Shape?: unknown; lfo3Shape?: unknown; lfo4Shape?: unknown };
export function wavetableData(state?: { data?: Record<string, unknown> }, warmWarps?: WavetableData["warmWarps"]): WavetableData {
  const read = (key: string): WtTableRef => {
    const v = state?.data?.[key] as Partial<WtTableRef> | undefined;
    if (!v) return { kind: "factory", id: "analog" };
    if ((v.kind !== "factory" && v.kind !== "asset") || typeof v.id !== "string") throw new Error(`Invalid ${key} wavetable reference`);
    return { kind: v.kind, id: v.id };
  };
  // `compile.sampleAssets` intentionally iterates enumerable table references.
  // Keep LFO drawings available to this native unit without presenting them as
  // sample references to that generic compiler path.
  const result: WavetableData = { osc1Table: read("osc1Table"), osc2Table: read("osc2Table") };
  if (warmWarps) Object.defineProperty(result, "warmWarps", { value: warmWarps, enumerable: false });
  for (const n of [1, 2, 3, 4]) {
    const shape = state?.data?.[`lfo${n}Shape`];
    if (shape !== undefined) Object.defineProperty(result, `lfo${n}Shape`, { value: shape, enumerable: false });
  }
  return result;
}
/** Saved values include applied Sounds: apply_sound writes the node's state.params in this song. */
export function wavetableWarmModes(song: Song, channel: string, node: string, params: Record<string, number>): [number[], number[]] {
  return [1, 2].map((osc) => {
    const param = `osc${osc}_warp`, base = params[param] ?? 0, modes = new Set([Math.round(clamp(base, 0, WT_WARPS.length - 1))]);
    const rows = song.connections.filter((r) => r.on && ((r.target.kind === "instrument" && r.target.channel === channel) || (r.target.kind === "insert" && r.target.owner === channel && r.target.node === node)) && "param" in r.target && r.target.param === param);
    // A live cable/macro can reach any mode; do not allocate all of them at load.
    if (rows.some((r) => r.source.kind !== "shape")) return [...modes];
    const low: Parameters<typeof resolve>[2][number][] = [], high: typeof low = [];
    for (const row of rows) {
      if (row.source.kind !== "shape") continue;
      const source = row.source, layer = song.shapes.find((s) => s.id === source.ref)?.layers.find((l) => l.id === source.layer);
      if (!layer || layer.muted) continue;
      const points = source.axis === "z" ? layer.z : layer.points;
      if (!points) continue;
      const values = points.map((p) => p.value), lo = values.length ? Math.min(...values) : 0, hi = values.length ? Math.max(...values) : 0;
      const ascending = (row.max - row.min) * (row.invert ? -1 : 1) >= 0;
      low.push({ c: row, source: ascending ? lo : hi }); high.push({ c: row, source: ascending ? hi : lo });
    }
    const spec = specOf(specs[param]), lo = resolve(spec, base, low), hi = resolve(spec, base, high);
    // Shape interpolation and cable smoothing can pass every integer between the extrema.
    for (let mode = Math.min(lo, hi); mode <= Math.max(lo, hi); mode++) modes.add(mode);
    return [...modes].sort((a, b) => a - b);
  }) as [number[], number[]];
}

/** Only the render-ahead host enables sliced mode. EngineCore/offline consumers stay synchronous. */
export function warmWavetableProgram(program: Pick<Program, "units" | "params">, sampleRate: number, samples: Record<string, SampleData>, synchronous: boolean): void {
  for (const unit of program.units) {
    if (unit.kind !== "wavetable") continue;
    Object.defineProperty(unit.data, "slicedPreparation", { value: true, enumerable: false, configurable: true });
    const refs = [unit.data.osc1Table, unit.data.osc2Table];
    for (let o = 0; o < 2; o++) {
      const table = loadWavetable(refs[o]!, sampleRate, samples);
      const saved = program.params?.[unit.key]?.[`osc${o + 1}_warp`] ?? 0;
      for (const mode of new Set([saved, ...(unit.data.warmWarps?.[o] ?? [])])) {
        const warp = WT_WARPS[Math.round(clamp(mode, 0, WT_WARPS.length - 1))]!;
        if (synchronous) prepareWarp(table, warp); else requestWarp(table, warp);
      }
    }
  }
}

const tableCache = new Map<string, WtMips>();
/** The frames an asset table holds: channel 0 cut into 2048-sample frames. Undefined when it is empty, not a whole number of frames, longer than 256 frames or not finite. */
export function assetFrames(data: SampleData | undefined): Float32Array[] | undefined {
  const ch = data?.channels[0];
  if (!ch || ch.length === 0 || ch.length % WT_SIZE !== 0 || ch.length / WT_SIZE > WT_MAX_FRAMES) return undefined;
  const frames: Float32Array[] = [];
  for (let at = 0; at < ch.length; at += WT_SIZE) {
    const frame = ch.slice(at, at + WT_SIZE);
    for (let i = 0; i < WT_SIZE; i++) if (!Number.isFinite(frame[i])) return undefined;
    frames.push(frame);
  }
  return frames;
}
const assetCache = new WeakMap<Float32Array, Map<number, WtMips>>();
let silent: WtMips | undefined;
/** One silent frame: what a missing or malformed asset table plays. Never another table. */
function silentTable(sampleRate: number): WtMips {
  if (!silent || silent.sampleRate !== sampleRate) silent = buildMips([new Float32Array(WT_SIZE)], sampleRate);
  return silent;
}
/**
 * The mips of a table reference. A factory table is cached by id and rate; an asset table is built from the decoded sample
 * in `samples` (cached by the sample's own buffer and rate). A missing or malformed asset plays silence: the engine reports its
 * id as a missing sample (`assetFrames` is the shared test), and no other table is substituted.
 */
export function loadWavetable(ref: WtTableRef, sampleRate: number, samples?: Record<string, SampleData>): WtMips {
  if (ref.kind === "asset") {
    const data = samples?.[ref.id], frames = assetFrames(data);
    if (!frames) return silentTable(sampleRate);
    const buffer = data!.channels[0]!;
    let byRate = assetCache.get(buffer);
    if (!byRate) { byRate = new Map(); assetCache.set(buffer, byRate); }
    let table = byRate.get(sampleRate);
    if (!table) { table = buildMips(frames, sampleRate); byRate.set(sampleRate, table); }
    return table;
  }
  const key = `${sampleRate}:${ref.id}`;
  let table = tableCache.get(key);
  if (!table) { table = buildMips(factoryFrames(ref.id), sampleRate); tableCache.set(key, table); }
  return table;
}

/** FX0 handover boundary: configure coefficients and process one channel sample. */
export interface WavetableFilter { configure(cutoff: number, resonance: number, drive: number, mode: number): void; process(sample: number, channel: 0 | 1): number }
export class NativeWavetableFilter implements WavetableFilter {
  private s = new Float64Array(4);
  private z = new Float64Array(8);
  private g = 0; private h = 1; private damp = 1; private G = 0; private feedback = 0; private drive = 0;
  private weights = Float64Array.from([1, 0, 0, 0, 0]); private target = 0; private transitioning = false; private bypass = false;
  constructor(private sr: number) {}
  configure(cutoff: number, resonance: number, drive: number, mode: number) {
    if (mode < 0) { this.bypass = true; this.transitioning = false; return; }
    this.bypass = false;
    const x = Math.PI * clamp(cutoff, 20, this.sr * 0.38) / this.sr, x2 = x * x;
    this.g = x * (15 - x2) / (15 - 6 * x2);
    this.damp = 2 - 1.95 * resonance; this.h = 1 / (1 + this.damp * this.g + this.g * this.g);
    this.G = this.g / (1 + this.g); this.feedback = resonance * 3.8; this.drive = drive * 8;
    const next = Math.round(clamp(mode, 0, 4));
    if (next !== this.target) this.transitioning = true;
    this.target = next;
  }
  process(input: number, channel: 0 | 1): number {
    if (this.bypass) return input;
    if (channel === 0 && this.transitioning) {
      let moving = false;
      for (let i = 0; i < 5; i++) {
        const d = (i === this.target ? 1 : 0) - this.weights[i];
        if (Math.abs(d) < 1e-8) this.weights[i] = i === this.target ? 1 : 0;
        else { this.weights[i] += d / (this.sr * 0.005); moving = true; }
      }
      this.transitioning = moving;
    }
    if (this.drive > 0) { const x = input * (1 + this.drive); input = x / (1 + this.drive * Math.abs(input)); }
    const j = channel * 2, g = this.g;
    const hp = (input - (this.damp + g) * this.s[j] - this.s[j + 1]) * this.h;
    const bp = g * hp + this.s[j], lp = g * bp + this.s[j + 1];
    this.s[j] = clean(g * hp + bp); this.s[j + 1] = clean(g * bp + lp);
    let out = this.transitioning ? lp * this.weights[0] + hp * this.weights[1] + bp * this.weights[2] + (hp + lp) * this.weights[3]
      : this.target === 0 ? lp : this.target === 1 ? hp : this.target === 2 ? bp : this.target === 3 ? hp + lp : 0;
    if (this.weights[4] === 0) return clean(out);
    // Solve the feedback of four trapezoidal one-poles algebraically (ZDF),
    // with a saturating input drive. LP24 is a separate state from the SVF.
    const G = this.G, a = 1 - G, b = channel * 4, G2 = G * G, G4 = G2 * G2;
    const S = a * (G2 * G * this.z[b] + G2 * this.z[b + 1] + G * this.z[b + 2] + this.z[b + 3]);
    const y4 = (G4 * input + S) / (1 + this.feedback * G4);
    let y = input - this.feedback * y4;
    for (let i = b; i < b + 4; i++) { y = G * y + a * this.z[i]; this.z[i] = clean(2 * y - this.z[i]); }
    out += y * this.weights[4];
    return clean(Number.isFinite(out) ? out : 0);
  }
}
type Envelope = { value: number; stage: number };
function envelope(e: Envelope, gate: boolean, a: number, d: number, s: number, r: number, sr: number): number {
  if (!gate) e.stage = 3;
  if (e.stage === 0) { e.value = Math.min(1, e.value + 1 / (a * sr)); if (e.value >= 1) e.stage = 1; }
  else if (e.stage === 1 || e.stage === 2) {
    const delta = 1 / (d * sr);
    e.value += clamp(s - e.value, -delta, delta); if (e.value === s) e.stage = 2;
  } else e.value = Math.max(0, e.value - 1 / (r * sr));
  return e.value;
}
function envelopeSeconds(value: number, sync: number, bpm: number): number { return sync > 0.5 ? value * 60 / bpm : value; }
type Lfo = { phase: number; seed: number; seedStart: number; hold: number; age: number; value: number; ended: boolean };
const freshLfo = (seed: number): Lfo => ({ phase: 0, seed, seedStart: seed, hold: 0, age: 0, value: 0, ended: false });
function lfoTick(l: Lfo, rate: number, sr: number, shape: number, phase: number, evaluate = true, table?: Float64Array): number {
  const previous = shape === 4 ? wrap(l.phase + phase) : 0;
  l.phase += rate / sr;
  const cycle = l.phase >= 1;
  if (cycle) l.phase -= Math.floor(l.phase);
  if (shape === 4 ? wrap(l.phase + phase) < previous : cycle) {
    l.seed = random(l.seed); l.hold = l.seed / 2147483648 - 1;
  }
  if (!evaluate) return 0;
  const p = wrap(l.phase + phase);
  switch (Math.round(shape)) { case 1: return 1 - 4 * Math.abs(p - 0.5); case 2: return 2 * p - 1; case 3: return p < 0.5 ? 1 : -1; case 4: return l.hold; case 5: return table ? readLfoShape(table, p) : 0; default: return sine(p); }
}
function lfoShapeValue(shape: number, phase: number, hold: number, table?: Float64Array): number {
  const p = Math.min(1, Math.max(0, phase));
  switch (Math.round(shape)) { case 1: return 1 - 4 * Math.abs(p - .5); case 2: return 2 * p - 1; case 3: return p < .5 ? 1 : -1; case 4: return hold; case 5: return table ? (p === 1 ? table[table.length - 1]! : readLfoShape(table, p)) : 0; default: return sine(p); }
}
type Voice = {
  active: boolean; gate: boolean; seq: number; note: number; semi: number; target: number; velocity: number; velocityTarget: number; fade: number; stealing: boolean;
  amp: Envelope; mod: Envelope; env3: Ahdsr; env4: Ahdsr; lfos: Lfo[]; osc: WtVoice[]; filter: WavetableFilter; filter2: WavetableFilter; sub: number; seed: number; noise: number;
  phaseRandom: number[]; values: Float64Array; offsets: Float64Array; legacyOffsets: Float64Array; sources: Float64Array; age: number; randomValue: number; extendedTargets: boolean; preview?: { lfos: Lfo[]; envs: Ahdsr[] }; modulated: Set<number>; modValues: Float64Array; fmPrevious: number; lowPrevious: number; controls: Float64Array[]; version: number; gain: number; gainDb: number; subPitch: number; subStep: number; filterControls: Float64Array; filter2Controls: Float64Array; subblockFrom: Float64Array; subblockTo: Float64Array; subblockAt: number;
};
const oscIndices = [1, 2].map((o) => Object.fromEntries(["pos", "warp", "warp_amt", "octave", "semi", "fine", "level", "pan", "unison", "detune", "spread", "blend", "phase", "rand_phase"].map((k) => [k, ix[`osc${o}_${k}`]])));
const lfoIndices = [1, 2, 3, 4].map((n) => Object.fromEntries(["shape", "rate", "sync", "beats", "phase", "retrigger", "mode", "rise", "delay", "smooth", "loop", "bars", "anchor"].map((k) => [k, ix[`lfo${n}_${k}`]])));
// The matrix source index of each LFO (WT_MOD_SOURCES: lfo1, lfo2, then lfo3/lfo4 appended after env4).
const LFO_SOURCE = [1, 2, 3, 4].map((n) => WT_MOD_SOURCES.indexOf(`lfo${n}` as (typeof WT_MOD_SOURCES)[number]));
const macroIndices = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ix[`macro${n}`]);
const oscillatorOrder = [1, 0];
const slots = Array.from({ length: 16 }, (_, i) => Object.fromEntries(["source", "target", "depth", "curve", "bipolar", "aux_source", "aux_depth", "bypass"].map((key) => [key, ix[`mod${i + 1}_${key}`]])));
const targetIndices = WT_MOD_TARGETS.map((t) => ix[t] ?? -1);
const ranges = Float64Array.from(names, (k) => specs[k].max - specs[k].min);
const logRanges = Float64Array.from(names, (k) => specs[k].curve === "log" ? Math.log2(specs[k].max / specs[k].min) : 0);
const envIndices = [3, 4].map((n) => Object.fromEntries(["attack", "hold", "decay", "sustain", "release", "curve_a", "curve_d", "curve_r", "sync"].map((key) => [key, ix[`env${n}_${key}`]])));
const filter2Indices = Object.fromEntries(["mode", "cutoff", "resonance", "drive", "keytrack"].map((key) => [key, ix[`filter2_${key}`]]));
const filterRoutingIndex = ix.filter_routing;
const filterSourceIndices = Object.fromEntries(["osc1", "osc2", "sub", "noise"].map((key) => [key, ix[`${key}_filter`]]));

export class WavetableSynth {
  private beatNow = 0;
  private base = Float64Array.from(names, (k) => specs[k].def);
  private targets = this.base.slice(); private version = 0; private moving = new Set<number>();
  private voices: Voice[] = []; private seq = 0;
  private tables: WtMips[];
  private slicedPreparation: boolean;
  private held: { note: number; velocity: number }[] = [];
  private globalLfos: Lfo[] = [11, 23, 37, 47].map((seed) => ({ phase: 0, seed, seedStart: seed, hold: 0, age: 0, value: 0, ended: false }));
  private globalValues = new Float64Array(4);
  private legacyBase = this.base.subarray(0, LEGACY_PARAM_COUNT);
  private lfoTables: Float64Array[];
  private legacyLfoMode: boolean[];
  private scratch = [new Float32Array(1), new Float32Array(1), new Float32Array(1), new Float32Array(1)];
  private fm = new Float32Array(1);
  private lowSources = [new Float32Array(1), new Float32Array(1)];
  private capture?: { seq: number; cycles: [VoiceCycle, VoiceCycle]; globalLfos: Lfo[]; globalValues: Float64Array };
  watchVoice(on: boolean) {
    if (on && !this.capture) this.capture = { seq: -1, cycles: [new VoiceCycle(), new VoiceCycle()], globalLfos: this.globalLfos.map((lfo) => ({ ...lfo })), globalValues: new Float64Array(4) };
    if (!on) { this.capture = undefined; for (const voice of this.voices) voice.preview = undefined; }
  }
  /** Copy the first active voice only, into the host's reused row. */
  copyVoice(out: Float64Array) {
    let v: Voice | undefined;
    for (const voice of this.voices) if (voice.active && !voice.stealing) { v = voice; break; }
    out[VOICE.KIND] = 1; out[VOICE.ACTIVE] = v ? 1 : 0; out[VOICE.NOTE] = v?.note ?? -1;
    for (let o = 0; o < 2; o++) {
      out[VOICE.POS1 + o] = v?.osc[o].position ?? this.base[oscIndices[o].pos];
      const cycle = v && this.capture?.seq === v.seq ? this.capture.cycles[o] : undefined;
      out[VOICE.READY1 + o] = cycle?.ready ? 1 : 0;
      if (cycle?.ready) for (let i = 0; i < VOICE.POINTS; i++) out[VOICE.DATA + o * VOICE.POINTS + i] = cycle.cycle[i];
    }
  }
  constructor(readonly sampleRate: number, data: WavetableData = wavetableData(), params: Record<string, number> = {}, samples?: Record<string, SampleData>) {
    this.slicedPreparation = data.slicedPreparation ?? false;
    this.tables = [loadWavetable(data.osc1Table, sampleRate, samples), loadWavetable(data.osc2Table, sampleRate, samples)];
    if (!this.slicedPreparation) for (let o = 0; o < 2; o++) for (const mode of data.warmWarps?.[o] ?? []) prepareWarp(this.tables[o], WT_WARPS[mode]);
    const lfoData = data as WavetableLfoData;
    this.lfoTables = [lfoData.lfo1Shape, lfoData.lfo2Shape, lfoData.lfo3Shape, lfoData.lfo4Shape].map((shape) => compileLfoShape(parseLfoShape(shape)));
    this.legacyLfoMode = [1, 2, 3, 4].map((n) => !Object.hasOwn(params, `lfo${n}_mode`));
    for (const [k, v] of Object.entries(params)) this.setParam(k, v, true);
  }
  get activeVoices(): number { return this.voices.filter((v) => v.active).length; }
  private preparingWarp(): number {
    for (let o = 0; o < 2; o++) {
      const mode = WT_WARPS[this.base[oscIndices[o].warp]];
      if (isTableWarp(mode) && !readyWarp(this.tables[o], mode)) return 1;
    }
    return this.voices.some((v) => v.active && v.osc.some((o) => o.preparingWarp)) ? 1 : 0;
  }
  param(name: string): number | undefined { return name === "preparing_warp" ? this.preparingWarp() : this.targets[ix[name]]; }
  currentParam(name: string): number | undefined { return this.base[ix[name]]; }
  /** Face read-back for voice 0, including native matrix modulation. Saved targets remain on param(). */
  appliedParam(name: string): number | undefined {
    if (name === "preparing_warp") return this.preparingWarp();
    const i = ix[name];
    if (i === undefined) return undefined;
    const voice = this.voices.find((v) => v.active && !v.stealing);
    if (name.startsWith("mod_value_")) {
      const source = name.slice(10);
      if (!voice) return 0;
      if (source === "random") return voice.randomValue;
      if (/^macro[5-8]$/.test(source) || source === "aftertouch" || source === "pitch_bend") return voice.values[ix[source]];
      return voice.sources[WT_MOD_SOURCES.indexOf(source as typeof WT_MOD_SOURCES[number])] ?? 0;
    }
    if (!voice?.active) return this.base[i];
    if (name === "osc1_pos") return voice.osc[0].position;
    if (name === "osc2_pos") return voice.osc[1].position;
    return voice.values[i];
  }
  /** Read-only diagnostics for the face/contract tests; audio state remains engine owned. */
  get voiceState(): readonly { note: number; pitch: number; amp: number; position: number; frequency: number }[] {
    return this.voices.filter((v) => v.active && !v.stealing).map((v) => ({ note: v.note, pitch: v.semi, amp: v.amp.value, position: v.osc[0].position, frequency: v.osc[0].frequency }));
  }
  setParam(name: string, value: number, now = false): void {
    const s = specs[name], i = ix[name];
    if (!s || !Number.isFinite(value)) return;
    value = clamp(value, s.min, s.max); if (s.step) value = Math.round(value);
    if (this.targets[i] !== value) this.version++;
    this.targets[i] = value;
    if (/^osc[12]_warp$/.test(name)) {
      const table = this.tables[Number(name[3]) - 1], mode = WT_WARPS[value];
      if (this.slicedPreparation) requestWarp(table, mode); else prepareWarp(table, mode);
    }
    if (name === "beat") this.beatNow = value;
    if (now || s.step || name === "bpm" || name === "beat" || name === "beats_per_bar" || name === "bar_origin") { this.base[i] = value; this.moving.delete(i); }
    else if (this.base[i] !== value) this.moving.add(i);
    const lfoMode = /^lfo([1-4])_mode$/.exec(name);
    if (lfoMode) this.legacyLfoMode[Number(lfoMode[1]) - 1] = false;
    if (name === "voices" || (name === "mono" && value === 1)) {
      const limit = this.base[P.mono] > 0.5 ? 1 : this.base[P.voices];
      const sounding = this.voices.filter((v) => v.active && !v.stealing).sort((a, b) => b.seq - a.seq);
      for (let n = limit; n < sounding.length; n++) sounding[n].stealing = true;
    }
  }
  noteOn(note: number, velocity: number, slide = false): void {
    note = clamp(note, 0, 127); velocity = clamp(velocity / 127, 0, 1);
    this.held.push({ note, velocity });
    const mono = this.base[P.mono] > 0.5;
    const previous = this.voices.filter((v) => v.active && v.gate && !v.stealing).sort((a, b) => b.seq - a.seq)[0];
    if (previous && (slide || mono)) {
      previous.note = previous.target = note; previous.velocityTarget = velocity;
      if (!(slide || this.base[P.legato] > 0.5)) {
        previous.amp.stage = previous.mod.stage = 0; previous.preview = undefined;
        previous.env3.stage = previous.env4.stage = 0; previous.env3.elapsed = previous.env4.elapsed = 0;
        for (let i = 0; i < 4; i++) if (this.lfoMode(i, this.base) !== 0) previous.lfos[i] = freshLfo(previous.lfos[i].seed);
      }
      previous.seq = ++this.seq;
      return;
    }
    const sounding = this.voices.filter((v) => v.active && !v.stealing);
    if (sounding.length >= (mono ? 1 : this.base[P.voices])) {
      const oldest = sounding.reduce((a, b) => a.seq < b.seq ? a : b); oldest.stealing = true;
    }
    // Retain at most eight 5 ms steal tails beside the eight sounding voices.
    if (this.voices.length >= 16) this.voices = this.voices.filter((v) => v.active).sort((a, b) => b.seq - a.seq).slice(0, 15);
    else this.voices = this.voices.filter((v) => v.active);
    const seq = ++this.seq, p = this.base;
    const phaseRandom = [0, 1].map((o) => random(seq * 65537 + o + 1) / 4294967296);
    const osc = this.tables.map((table, o) => {
      const ids = oscIndices[o];
      const voice = new WtVoice(table, { frequency: 440 * exp2((note - 69 + p[ids.octave] * 12 + p[ids.semi] + p[ids.fine] / 100) / 12), position: p[ids.pos], seed: seq * 17 + o,
        slicedPreparation: this.slicedPreparation, warp: WT_WARPS[p[ids.warp]], warpAmount: p[ids.warp_amt], unison: p[ids.unison], detune: p[ids.detune], spread: p[ids.spread], blend: p[ids.blend] });
      voice.setPhaseOffset(p[ids.phase] + p[ids.rand_phase] * phaseRandom[o], true);
      return voice;
    });
    const offsets = new Float64Array(names.length);
    this.voices.push({ active: true, gate: true, note, semi: note, target: note, seq, velocity, velocityTarget: velocity, fade: 1, stealing: false,
      amp: { value: 0, stage: 0 }, mod: { value: 0, stage: 0 }, env3: { value: 0, stage: 0, elapsed: 0, releaseStart: 0 }, env4: { value: 0, stage: 0, elapsed: 0, releaseStart: 0 },
      lfos: [0, 1, 2, 3].map((i) => freshLfo(seq * 31 + i + 1)), osc, filter: new NativeWavetableFilter(this.sampleRate), filter2: new NativeWavetableFilter(this.sampleRate), sub: 0, seed: seq * 113 + 1, noise: 0,
      version: this.version, gain: 0, gainDb: NaN, subPitch: NaN, subStep: 0, filterControls: new Float64Array(4).fill(NaN), filter2Controls: new Float64Array(4).fill(NaN), controls: [new Float64Array(9).fill(NaN), new Float64Array(9).fill(NaN)], modulated: new Set<number>(), modValues: new Float64Array(names.length), fmPrevious: 0, lowPrevious: 0, phaseRandom, values: p.slice(), offsets, legacyOffsets: offsets.subarray(0, LEGACY_PARAM_COUNT), sources: new Float64Array(WT_MOD_SOURCES.length), subblockFrom: p.slice(), subblockTo: new Float64Array(names.length).fill(NaN), subblockAt: 0, age: 0, extendedTargets: false, randomValue: random(seq * 7919 + 17) / 4294967296 });
  }
  noteOff(note: number): void {
    const h = this.held.findIndex((v) => v.note === note); if (h >= 0) this.held.splice(h, 1);
    const v = this.voices.filter((v) => v.active && v.gate && v.note === note).sort((a, b) => a.seq - b.seq)[0];
    if (!v) return;
    const last = this.held.at(-1);
    if (this.base[P.mono] > 0.5 && last) { v.note = v.target = last.note; v.velocityTarget = last.velocity; }
    else v.gate = false;
  }
  panic(cut: boolean): void { this.held = []; for (const v of this.voices) { v.gate = false; if (cut) { v.active = false; for (const osc of v.osc) osc.releaseBanks(); } } }
  private lfoMode(i: number, q: Float64Array): number {
    // Old data does not contain mode. Its retrigger flag is the authoritative
    // compatibility mapping, rather than the descriptor's default Trigger.
    return this.legacyLfoMode[i]! ? (q[lfoIndices[i]!.retrigger]! > .5 ? 1 : 0) : Math.round(q[lfoIndices[i]!.mode]!);
  }
  private lfoRate(ids: Record<string, number>, q: Float64Array): number {
    if (q[ids.sync] < .5) return q[ids.rate];
    const beats = q[ids.sync] > 1.5 ? this.base[ix.beats_per_bar] * (1 << Math.round(q[ids.bars])) : q[ids.beats];
    return q[P.bpm] / (60 * beats);
  }
  private anchored(ids: Record<string, number>, q: Float64Array): boolean {
    return q[ids.anchor] > .5 && q[ids.sync] > .5;
  }
  private tickLfo(i: number, l: Lfo, q: Float64Array, evaluate: boolean): number {
    const ids = lfoIndices[i]!, rate = this.lfoRate(ids, q);
    const delay = Math.round(q[ids.delay]! * this.sampleRate);
    if (l.age < delay) { l.age++; l.value = 0; return 0; }
    const anchored = this.anchored(ids, q);
    if (anchored && this.lfoMode(i, q) !== 2) {
      const beats = q[ids.sync] > 1.5 ? this.base[ix.beats_per_bar] * (1 << Math.round(q[ids.bars])) : q[ids.beats];
      l.phase = wrap((this.beatNow - this.base[ix.bar_origin]) / beats);
    }
    const mode = this.lfoMode(i, q), before = l.phase, crosses = before + rate / this.sampleRate >= 1;
    let raw: number;
    if (mode === 2 && l.ended && q[ids.loop]! < .5) raw = l.value;
    else {
      raw = lfoTick(l, rate, this.sampleRate, q[ids.shape]!, q[ids.phase]!, true, this.lfoTables[i]);
      if (mode === 2 && crosses && q[ids.loop]! < .5) {
        // A one-shot holds the value it reached at the end, rather than the
        // wrapped start of a periodic oscillator.
        raw = lfoShapeValue(q[ids.shape]!, 1 + q[ids.phase]!, l.hold, this.lfoTables[i]);
        l.ended = true;
      }
    }
    if (anchored && mode !== 2 && Math.round(q[ids.shape]) === 4) {
      const beats = q[ids.sync] > 1.5 ? this.base[ix.beats_per_bar] * (1 << Math.round(q[ids.bars])) : q[ids.beats];
      const cycle = Math.floor((this.beatNow - this.base[ix.bar_origin]) / beats + q[ids.phase] + rate / this.sampleRate);
      raw = random((cycle + l.seedStart) * 2654435761) / 2147483648 - 1;
    }
    const sinceDelay = l.age++ - delay + 1, rise = Math.max(1, Math.round(q[ids.rise]! * this.sampleRate));
    raw *= Math.min(1, sinceDelay / rise);
    if (!evaluate) return 0;
    const smooth = q[ids.smooth]! * .001;
    const amount = smooth === 0 ? 1 : Math.min(1, 1 / (smooth * this.sampleRate));
    l.value += (raw - l.value) * amount;
    return l.value;
  }
  render(f32: Float32Array, oL: number, oR: number, pos: number, next: number): void {
    for (const v of this.voices) if (v.active) for (const osc of v.osc) osc.beginBlock();
    const sr = this.sampleRate, p = this.base, smoothing = 1 / (sr * 0.005);
    const activeSlots = slots.filter((s) => p[s.source] > 0 && p[s.target] > 0 && p[s.bypass] < .5);
    const uses = (source: number) => activeSlots.some((s) => p[s.source] === source || p[s.aux_source] === source);
    // Meter capture activates otherwise unused modulators only while a face watches them.
    const showSources = !!this.capture;
    const legacyRoutes = activeSlots.every((s) => p[s.curve] === 0 && this.targets[s.curve] === 0 && p[s.bipolar] > .5 && p[s.aux_source] === 0 && targetIndices[p[s.target]] < LEGACY_PARAM_COUNT && !/^mod\d+_/.test(names[targetIndices[p[s.target]]]));
    const extendedSources = showSources || activeSlots.some((s) => p[s.source] >= 15 || p[s.aux_source] >= 15);
    const usedLfos = [2, 3, 13, 14].map(uses);
    const usedEnvs = [uses(11), uses(12)];
    for (let k = pos; k < next; k++) {
      const changing = this.moving.size > 0;
      for (const i of this.moving) {
        const d = this.targets[i] - p[i]; p[i] += d * smoothing;
        if (Math.abs(d) < 1e-8) { p[i] = this.targets[i]; this.moving.delete(i); }
      }
      for (let i = 0; i < 4; i++) {
        const ids = lfoIndices[i]!;
        if (i < 2 && this.legacyLfoMode[i] && p[ids.sync] < 1.5 && p[ids.anchor] < .5) {
          const rate = p[ids.sync]! > 0.5 ? p[P.bpm] / (60 * p[ids.beats]!) : p[ids.rate]!;
          this.globalValues[i] = lfoTick(this.globalLfos[i]!, rate, sr, p[ids.shape]!, p[ids.phase]!, usedLfos[i] || showSources);
        } else if ((usedLfos[i] || this.capture) && this.lfoMode(i, p) === 0) {
          if (usedLfos[i]) this.globalValues[i] = this.tickLfo(i, this.globalLfos[i]!, p, true);
          else if (this.capture) this.capture.globalValues[i] = this.tickLfo(i, this.capture.globalLfos[i]!, p, true);
        }
      }
      let left = 0, right = 0;
      const capture = this.capture;
      let first: Voice | undefined;
      if (capture) for (const voice of this.voices) if (voice.active && !voice.stealing) { first = voice; break; }
      if (capture && capture.seq !== (first?.seq ?? -1)) {
        capture.seq = first?.seq ?? -1; capture.cycles[0].reset(); capture.cycles[1].reset();
      }
      for (const v of this.voices) {
        if (!v.active) continue;
        const q = v.values, source = v.sources;
        const preview = capture && first === v ? v.preview ??= { lfos: v.lfos.map((lfo) => ({ ...lfo })), envs: [{ ...v.env3 }, { ...v.env4 }] } : undefined;
        if (v.velocity !== v.velocityTarget) { v.velocity += (v.velocityTarget - v.velocity) * smoothing; if (Math.abs(v.velocityTarget - v.velocity) < 1e-8) v.velocity = v.velocityTarget; }
        if (v.semi !== v.target) { v.semi += (v.target - v.semi) * Math.min(1, 5 / (q[P.glide] * sr)); if (Math.abs(v.target - v.semi) < 1e-8) v.semi = v.target; }
        source[1] = envelope(v.mod, v.gate, q[P.mod_attack], q[P.mod_decay], q[P.mod_sustain], q[P.mod_release], sr);
        for (let i = 0; i < 4; i++) {
          const ids = lfoIndices[i]!;
          if (i < 2 && this.legacyLfoMode[i] && q[ids.sync] < 1.5 && q[ids.anchor] < .5) {
            const rate = q[ids.sync]! > 0.5 ? q[P.bpm] / (60 * q[ids.beats]!) : q[ids.rate]!;
            const value = lfoTick(v.lfos[i]!, rate, sr, q[ids.shape]!, q[ids.phase]!, (usedLfos[i] || !!preview) && q[ids.retrigger]! > .5);
            source[LFO_SOURCE[i]!] = q[ids.retrigger]! > .5 ? value : this.globalValues[i]!;
          } else {
            // An LFO no matrix slot reads is never heard, so it costs nothing (W2 bench: +27 % on a patch without new LFOs).
            if (!usedLfos[i] && !preview) continue;
            const mode = this.lfoMode(i, q);
            source[LFO_SOURCE[i]!] = usedLfos[i] ? (mode === 0 ? this.globalValues[i]! : this.tickLfo(i, v.lfos[i]!, q, true))
              : mode === 0 ? capture!.globalValues[i]! : this.tickLfo(i, preview!.lfos[i]!, q, true);
          }
        }
        source[4] = v.velocity; source[5] = v.note / 127; source[6] = q[P.mod_wheel];
        for (let i = 0; i < 4; i++) source[i + 7] = q[macroIndices[i]];
        if (extendedSources) {
          for (let i = 4; i < 8; i++) source[i + 11] = q[macroIndices[i]];
          source[19] = v.randomValue;
          source[20] = q[ix.aftertouch]; source[21] = q[ix.pitch_bend];
        }
        for (let i = 0; i < 2; i++) {
          if (!usedEnvs[i] && !preview) continue;
          const ids = envIndices[i], e = usedEnvs[i] ? (i === 0 ? v.env3 : v.env4) : preview!.envs[i]!;
          source[i + 11] = advanceAhdsr(e, v.gate,
            envelopeSeconds(q[ids.attack], q[ids.sync], q[P.bpm]), envelopeSeconds(q[ids.hold], q[ids.sync], q[P.bpm]),
            envelopeSeconds(q[ids.decay], q[ids.sync], q[P.bpm]), q[ids.sustain], envelopeSeconds(q[ids.release], q[ids.sync], q[P.bpm]),
            q[ids.curve_a], q[ids.curve_d], q[ids.curve_r], sr);
        }
        if (activeSlots.length || v.modulated.size) (v.extendedTargets ? v.offsets : v.legacyOffsets).fill(0);
        const subblock = activeSlots.some((s) => p[s.source] >= 11 || targetIndices[p[s.target]] === filter2Indices.cutoff) && !activeSlots.some((s) => specs[names[targetIndices[p[s.target]]]]?.audioRate);
        if (!subblock) {
          for (const s of activeSlots) {
            const target = targetIndices[p[s.target]], src = p[s.source];
            if (target >= 0 && src > 0) { v.offsets[target] += (legacyRoutes ? source[src] * p[s.depth] : matrixValue(source[src], v.modulated.has(s.curve) ? q[s.curve] : p[s.curve], p[s.bipolar] > .5, src === 2 || src === 3 || src === 13 || src === 14 || src === 21) * (v.modulated.has(s.depth) ? q[s.depth] : p[s.depth]) * (p[s.aux_source] > 0 ? source[p[s.aux_source]] * (v.modulated.has(s.aux_depth) ? q[s.aux_depth] : p[s.aux_depth]) : 1)); v.modulated.add(target); if (target >= LEGACY_PARAM_COUNT) v.extendedTargets = true; }
          }
          // The WT1 path remains byte-for-byte intact for existing Sounds.
          if (changing || v.version !== this.version) { q.set(p); v.version = this.version; }
          else if (v.modulated.size) q.set(legacyRoutes && !v.extendedTargets ? this.legacyBase : p);
          for (const i of v.modulated) {
            const s = specs[names[i]], offset = v.offsets[i];
            const target = clamp(offset === 0 ? p[i] : logRanges[i] ? p[i] * exp2(offset * logRanges[i]) : p[i] + offset * ranges[i], s.min, s.max) - p[i];
            v.modValues[i] += (target - v.modValues[i]) * smoothing;
            q[i] = clamp(p[i] + v.modValues[i], s.min, s.max);
            v.subblockTo[i] = NaN;
            if (offset === 0 && Math.abs(v.modValues[i]) < 1e-8) { v.modValues[i] = 0; v.modulated.delete(i); }
          }
        } else {
          // W1 controls are sampled every eight frames, then ramped between the
          // two endpoints. The audio loop still advances envelopes per sample.
          if (v.subblockAt === 0) {
            for (const s of activeSlots) {
              const target = targetIndices[p[s.target]], src = p[s.source];
              if (target >= 0 && src > 0) { v.offsets[target] += (legacyRoutes ? source[src] * p[s.depth] : matrixValue(source[src], v.modulated.has(s.curve) ? q[s.curve] : p[s.curve], p[s.bipolar] > .5, src === 2 || src === 3 || src === 13 || src === 14 || src === 21) * (v.modulated.has(s.depth) ? q[s.depth] : p[s.depth]) * (p[s.aux_source] > 0 ? source[p[s.aux_source]] * (v.modulated.has(s.aux_depth) ? q[s.aux_depth] : p[s.aux_depth]) : 1)); v.modulated.add(target); if (target >= LEGACY_PARAM_COUNT) v.extendedTargets = true; }
            }
            if (changing || v.version !== this.version) { q.set(p); v.version = this.version; }
            else if (v.modulated.size) q.set(legacyRoutes && !v.extendedTargets ? this.legacyBase : p);
            for (const i of v.modulated) {
              const s = specs[names[i]], offset = v.offsets[i];
              const target = clamp(offset === 0 ? p[i] : logRanges[i] ? p[i] * exp2(offset * logRanges[i]) : p[i] + offset * ranges[i], s.min, s.max) - p[i];
              v.modValues[i] += (target - v.modValues[i]) * (8 * smoothing);
              // Ramp from the value last heard (the previous end point); only a newly modulated target starts from the dry value.
              const heard = v.subblockTo[i];
              v.subblockFrom[i] = Number.isNaN(heard) ? q[i] : heard; v.subblockTo[i] = clamp(p[i] + v.modValues[i], s.min, s.max);
              if (offset === 0 && Math.abs(v.modValues[i]) < 1e-8) { v.modValues[i] = 0; v.modulated.delete(i); v.subblockTo[i] = NaN; }
            }
          }
          const t = (v.subblockAt + 1) / 8;
          for (const i of v.modulated) q[i] = v.subblockFrom[i] + (v.subblockTo[i] - v.subblockFrom[i]) * t;
          v.subblockAt = (v.subblockAt + 1) & 7;
        }
        const amp = envelope(v.amp, v.gate, q[P.amp_attack], q[P.amp_decay], q[P.amp_sustain], q[P.amp_release], sr);
        if (!v.gate && amp === 0) { v.active = false; for (const osc of v.osc) osc.releaseBanks(); continue; }
        if (v.stealing) { v.fade -= 1 / (sr * 0.005); if (v.fade <= 0) { v.active = false; for (const osc of v.osc) osc.releaseBanks(); continue; } }
        let l = 0, r = 0, filteredL = 0, filteredR = 0;
        const w1Routing = p[filterRoutingIndex] !== 0 || p[filter2Indices.mode] !== 0 || p[filterSourceIndices.osc1] < 0.5 || p[filterSourceIndices.osc2] < 0.5 || p[filterSourceIndices.sub] < 0.5 || p[filterSourceIndices.noise] < 0.5;
        // Oscillator 2 is the FM source for oscillator 1; reverse feedback is
        // explicitly a one-sample delay, so there is never a cyclic evaluation.
        const multiplication = ((p[oscIndices[0].warp] === 10 || p[oscIndices[0].warp] === 11) && q[oscIndices[0].warp_amt] !== 0) || ((p[oscIndices[1].warp] === 10 || p[oscIndices[1].warp] === 11) && q[oscIndices[1].warp_amt] !== 0) || v.osc[0].needsModulationBandwidth || v.osc[1].needsModulationBandwidth;
        for (const o of oscillatorOrder) {
          const ids = oscIndices[o], osc = v.osc[o], mode = WT_WARPS[p[ids.warp]];
          const c = v.controls[o];
          const phase = q[ids.phase] + q[ids.rand_phase] * v.phaseRandom[o];
          if (c[8] !== phase) { osc.setPhaseOffset(phase); c[8] = phase; }
          osc.setBandwidth(multiplication ? 2 : 1);
          if (c[7] !== q[ids.pos]) { osc.setPosition(q[ids.pos]); c[7] = q[ids.pos]; }
          if (c[5] !== p[ids.warp] || c[6] !== q[ids.warp_amt]) {
            osc.setWarp(mode, q[ids.warp_amt]);
            osc.setWarpControls(1 + Math.abs(q[ids.warp_amt]) * 15, Math.abs(q[ids.warp_amt]) * 4000);
            c[5] = p[ids.warp]; c[6] = q[ids.warp_amt];
          }
          {
            const pitch = v.semi - 69 + q[ids.octave] * 12 + q[ids.semi] + q[ids.fine] / 100;
            if (c[4] !== pitch) { osc.setPitch(440 * exp2(pitch / 12), false); c[4] = pitch; }
            if (c[0] !== p[ids.unison] || c[1] !== q[ids.detune] || c[2] !== q[ids.spread] || c[3] !== q[ids.blend]) {
              osc.setUnison(p[ids.unison], q[ids.detune], q[ids.spread], q[ids.blend]);
              c[0] = p[ids.unison]; c[1] = q[ids.detune]; c[2] = q[ids.spread]; c[3] = q[ids.blend];
            }
          }
          const a = this.scratch[o * 2], b = this.scratch[o * 2 + 1]; a[0] = b[0] = 0;
          this.fm[0] = mode === "am" || mode === "ring" || osc.needsModulationBandwidth ? (o === 0 ? this.lowSources[1][0] : v.lowPrevious) : o === 0 ? this.scratch[2][0] : v.fmPrevious;
          if (multiplication) osc.setModulationFrequency(Math.max(v.osc[0].frequency * exp2(q[oscIndices[0].detune] / 1200), v.osc[1].frequency * exp2(q[oscIndices[1].detune] / 1200)));
          osc.render(1, a, b, 0, this.fm, multiplication ? this.lowSources[o] : undefined);
          if (capture && v === first) capture.cycles[o].push((a[0] + b[0]) * 0.5, osc.frequency, sr);
          const oscL = a[0] * q[ids.level] * Math.min(1, 1 - q[ids.pan]), oscR = b[0] * q[ids.level] * Math.min(1, 1 + q[ids.pan]);
          if (!w1Routing) { l += oscL; r += oscR; }
          else if (p[o === 0 ? filterSourceIndices.osc1 : filterSourceIndices.osc2] > 0.5) { filteredL += oscL; filteredR += oscR; }
          else { l += oscL; r += oscR; }
        }
        v.fmPrevious = this.scratch[0][0];
        if (multiplication) v.lowPrevious = this.lowSources[0][0];
        const subPitch = (v.semi - 69) / 12 + q[P.sub_octave];
        if (subPitch !== v.subPitch) { v.subPitch = subPitch; v.subStep = 440 * exp2(subPitch) / sr; }
        v.sub = wrap(v.sub + v.subStep);
        const sub = q[P.sub_level] === 0 ? 0 : (p[P.sub_shape] > 0.5 ? 2 / Math.PI * (sine(v.sub) + (v.subStep * 3 < 0.5 ? sine(v.sub * 3) / 3 : 0) + (v.subStep * 5 < 0.5 ? sine(v.sub * 5) / 5 : 0)) : sine(v.sub)) * q[P.sub_level];
        v.seed = random(v.seed); const white = v.seed / 2147483648 - 1;
        v.noise += 0.06 * (white - v.noise);
        const noise = (white * (1 - q[P.noise_colour]) + v.noise * q[P.noise_colour] * 3) * q[P.noise_level];
        const cutoff = q[P.filter_cutoff] * exp2(q[P.filter_keytrack] * (v.semi - 60) / 12 + q[P.filter_env_amt] * source[1]), fc = v.filterControls;
        if (fc[0] !== cutoff || fc[1] !== q[P.filter_resonance] || fc[2] !== q[P.filter_drive] || fc[3] !== p[P.filter_mode]) {
          v.filter.configure(cutoff, q[P.filter_resonance], q[P.filter_drive], p[P.filter_mode]);
          fc[0] = cutoff; fc[1] = q[P.filter_resonance]; fc[2] = q[P.filter_drive]; fc[3] = p[P.filter_mode];
        }
        if (!w1Routing) {
          // The exact WT1 expression is deliberately retained for old Sounds.
          l = v.filter.process(l + sub + noise, 0); r = v.filter.process(r + sub + noise, 1);
        } else {
          if (p[filterSourceIndices.sub] > 0.5) { filteredL += sub; filteredR += sub; } else { l += sub; r += sub; }
          if (p[filterSourceIndices.noise] > 0.5) { filteredL += noise; filteredR += noise; } else { l += noise; r += noise; }
          const f1L = v.filter.process(filteredL, 0), f1R = v.filter.process(filteredR, 1);
          const f2Cutoff = q[filter2Indices.cutoff] * exp2(q[filter2Indices.keytrack] * (v.semi - 60) / 12), f2 = v.filter2Controls;
          if (f2[0] !== f2Cutoff || f2[1] !== q[filter2Indices.resonance] || f2[2] !== q[filter2Indices.drive] || f2[3] !== p[filter2Indices.mode]) {
            v.filter2.configure(f2Cutoff, q[filter2Indices.resonance], q[filter2Indices.drive], p[filter2Indices.mode] - 1);
            f2[0] = f2Cutoff; f2[1] = q[filter2Indices.resonance]; f2[2] = q[filter2Indices.drive]; f2[3] = p[filter2Indices.mode];
          }
          const routing = p[filterRoutingIndex];
          if (routing === 1) { l += v.filter2.process(f1L, 0); r += v.filter2.process(f1R, 1); }
          else if (routing === 2) { l += (f1L + v.filter2.process(filteredL, 0)) * .5; r += (f1R + v.filter2.process(filteredR, 1)) * .5; }
          else { l += f1L; r += f1R; }
        }
        if (v.gainDb !== q[P.level]) { v.gainDb = q[P.level]; v.gain = exp2(q[P.level] / 6.020599913); }
        const gain = amp * v.fade * ((1 - q[P.velocity]) + q[P.velocity] * v.velocity) * v.gain;
        left += l * gain; right += r * gain; v.age++;
      }
      f32[oL + k] += clean(left); f32[oR + k] += clean(right);
      this.beatNow += p[P.bpm] / (60 * sr);
    }
  }
}
