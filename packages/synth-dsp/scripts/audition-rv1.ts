// RV1 — render Space 3D and the shipped Room, Zita and Space baselines through the
// real song compiler/EngineCore. Files and their measured report go to <repo>/auditions/
// (git-ignored): they are for the product owner's ear and do not ship.
//
//   node --import tsx packages/synth-dsp/scripts/audition-rv1.ts
//
// Sources: a 4-bar 145 BPM kick + rolling Psy Bass + the factory FM Wide lead
// (apps/web/public/sounds/fm/fm-wide-lead.json), and one dry FM lead stab. Every
// reverb is 100% wet on the lead's send, returned at -12 dB. The script level-matches
// the isolated wet return to Zita for each source/setting before writing the mix.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { cleanup, lufs, powerSpectrum, writeWav } from "./audition-lib.ts";

const SR = 48000, BPM = 145;
const ROOT = join(import.meta.dirname, "../../..");
const OUT = join(ROOT, "auditions");
mkdirSync(OUT, { recursive: true });

type Note = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean };
type Source = "loop" | "stab";
type Setting = "short" | "big";
type Reverb = { id: string; label: string; params: Record<Setting, Record<string, number>> };
type Metrics = { mixLufs: number; wetLufs: number; rt60: number; corr: number; envelopeSpread: number; spectralPeak: number; corrDrift: number; lowRatio: number };

// Shipped baselines retain RV0's exact controls. RV1 uses its factory presets.
const REVERBS: Reverb[] = [
  { id: "zita", label: "Zita", params: { short: { rt60_low: 1.2, rt60_mid: 1.2, hf_damping: 6000 }, big: { rt60_low: 8, rt60_mid: 8, hf_damping: 6000 } } },
  { id: "space", label: "Space / jpverb", params: { short: { decay: 1.2, size: 1, damping: 0.3 }, big: { decay: 8, size: 2.5, damping: 0.3 } } },
  { id: "room", label: "Room FDN", params: { short: { decay: 1.2, size: 1, damping: 0.3 }, big: { decay: 8, size: 2, damping: 0.3 } } },
  { id: "space3d", label: "Space 3D", params: {
    short: readPreset("short-room"), big: readPreset("big-psy-space"),
  } },
];
function readPreset(id: string): Record<string, number> {
  return JSON.parse(readFileSync(join(ROOT, "apps/web/public/presets/space3d", `${id}.json`), "utf8")).params;
}

const fmWideLead = {
  c_ratio: 1, m1_ratio: 1, m2_ratio: 2, m1_index: 2.2, m2_to_c: 0.5, feedback: 0.15,
  m1_a: 0.005, m1_d: 0.5, m1_s: 0.6, attack: 0.008, decay: 0.3, sustain: 0.85,
  release: 0.25, mono: 1, glide: 0.08, unison: 1, detune: 14, width: 0.8, level: -7.9,
};

const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const note = (id: string, pitch: number, start: number, duration: number, velocity = 0.9): Note => ({ id, pitch, start, duration, velocity, slide: false });

function leadRiff(bars: number): Note[] {
  const degrees = [67, 70, 74, 77, 74, 70, 72, 74];
  return Array.from({ length: bars }, (_, bar) => degrees.map((pitch, i) => note(`lead-${bar}-${i}`, pitch, bar * 4 + i * 0.5, 0.3, i === 0 ? 1 : 0.82))).flat();
}

function song(source: Source, reverb?: { id: string; params: Record<string, number>; returnGain?: number; freezeDemo?: boolean }): { song: Song; inputEnd: number; sourceSeconds: number } {
  const bars = source === "loop" ? 4 : 2;
  const beats = bars * 4;
  const loop = source === "loop";
  const pattern = psyPattern({ idPrefix: "rv1", bars });
  const lead = loop ? leadRiff(bars) : [note("stab", 74, 0, 0.25, 1)];
  const send = reverb ? [{ bus: "verb", levelDb: -12 }] : [];
  const built = Song.parse({
    schemaVersion: 1, id: "rv1", title: "RV1 audition", created: "x", updated: "x", tempo: [{ beat: 0, bpm: BPM }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] }, mute: !loop },
      { id: "bass", name: "Psy Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass")] }, volDb: -3, mute: !loop, duckFrom: { channel: "kick", depthDb: 3 } },
      { id: "lead", name: "FM Wide lead", kind: "instrument", instrument: { nodes: [node("inst", "fm", fmWideLead)] }, volDb: -2, sends: send },
    ],
    buses: reverb ? [{ id: "verb", name: "RV1 return", kind: "return", inserts: { nodes: [
      node("r", reverb.id, { wet: 1, predelay: 20, low_cut: 120, ...reverb.params }),
      ...(reverb.returnGain === undefined ? [] : [node("match", "utility", { gain: reverb.returnGain })]),
    ] } }] : [],
    patterns: [{ id: "p", kind: "midi", name: "RV1", lengthBeats: beats, notes: { kick: pattern.kick, bass: pattern.bass, lead } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: beats }] }],
  });
  return { song: built, inputEnd: (loop ? beats : 0.25) * 60 / BPM, sourceSeconds: beats * 60 / BPM };
}

function render(source: Source, reverb: { id: string; params: Record<string, number>; returnGain?: number; freezeDemo?: boolean } | undefined, tailSeconds: number): { audio: Float32Array[]; inputEnd: number } {
  const built = song(source, reverb);
  const compiled = compileSong(built.song, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  const frames = Math.round((built.sourceSeconds + tailSeconds) * SR);
  core.push(songEvents(built.song, compiled, 0, built.song.patterns[0]!.lengthBeats + tailSeconds * BPM / 60, SR));
  if (reverb?.freezeDemo) {
    const key = compiled.program.units.find((u) => u.kind === "effect" && u.type === "space3d")!.key;
    core.push([
      { frame: Math.round(8 * 60 / BPM * SR), key, param: "freeze", value: 1 },
      { frame: Math.round((built.sourceSeconds + 4) * SR), key, param: "freeze", value: 0 },
    ]);
  }
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
  return { audio: out, inputEnd: built.inputEnd };
}

const mono = (channels: Float32Array[]) => Float32Array.from(channels[0]!, (v, i) => (v + channels[1]![i]!) * 0.5);
const difference = (full: Float32Array[], dry: Float32Array[]) => full.map((c, ch) => Float32Array.from(c, (v, i) => v - dry[ch]![i]!));
const db = (v: number) => v > 0 ? 20 * Math.log10(v) : -Infinity;
const rms = (x: Float32Array, a: number, b: number) => {
  let s = 0;
  for (let i = a; i < b; i += 1) s += x[i]! * x[i]!;
  return Math.sqrt(s / Math.max(1, b - a));
};
const percentile = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))]!;
};
const correlation = (a: Float32Array, b: Float32Array, from: number, to: number) => {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
  for (let i = from; i < to; i += 1) { const x = a[i]!, y = b[i]!; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; n += 1; }
  const top = sab - (sa * sb) / Math.max(1, n), aa = saa - (sa * sa) / Math.max(1, n), bb = sbb - (sb * sb) / Math.max(1, n);
  return aa > 0 && bb > 0 ? top / Math.sqrt(aa * bb) : 0;
};

/** RT60 from the wet-tail regression between -5 and -35 dB below its peak (estimate, not a DSP declaration). */
function metrics(mixed: Float32Array[], wet: Float32Array[], inputEnd: number): Metrics {
  const m = mono(mixed), w = mono(wet), start = Math.min(w.length - 1, Math.round(inputEnd * SR));
  const win = Math.round(0.1 * SR), hop = Math.round(0.05 * SR);
  const envelope: { t: number; db: number }[] = [];
  for (let at = start; at + win <= w.length; at += hop) envelope.push({ t: at / SR, db: db(rms(w, at, at + win)) });
  const peak = Math.max(...envelope.map((x) => x.db));
  const fit = envelope.filter((x) => x.db <= peak - 5 && x.db >= peak - 35);
  const mt = fit.reduce((s, x) => s + x.t, 0) / Math.max(1, fit.length), md = fit.reduce((s, x) => s + x.db, 0) / Math.max(1, fit.length);
  const slope = fit.reduce((s, x) => s + (x.t - mt) * (x.db - md), 0) / Math.max(1e-12, fit.reduce((s, x) => s + (x.t - mt) ** 2, 0));
  const rt60 = slope < 0 ? -60 / slope : NaN;
  // Decay itself should not be mistaken for sparse echoes: compare the envelope only
  // in its first 40 dB of usable tail.
  const activeEnvelope = envelope.filter((x) => x.db >= peak - 40).map((x) => x.db);
  const spread = percentile(activeEnvelope, 0.9) - percentile(activeEnvelope, 0.1);
  const corr = correlation(wet[0]!, wet[1]!, start, w.length);
  const correlations: number[] = [];
  for (let at = start; at + win <= w.length; at += win) correlations.push(correlation(wet[0]!, wet[1]!, at, at + win));
  const corrMean = correlations.reduce((s, x) => s + x, 0) / Math.max(1, correlations.length);
  const corrDrift = Math.sqrt(correlations.reduce((s, x) => s + (x - corrMean) ** 2, 0) / Math.max(1, correlations.length));
  const spectrum = powerSpectrum(w.subarray(start));
  const powers = [...spectrum.slice(3)].filter((x) => x > 0);
  const spectralPeak = 10 * Math.log10(Math.max(...powers) / percentile(powers, 0.5));
  const hz = SR / 4096;
  const low = spectrum.reduce((s, p, i) => s + (i * hz >= 30 && i * hz < 160 ? p : 0), 0);
  const total = spectrum.reduce((s, p) => s + p, 0);
  return { mixLufs: lufs(m), wetLufs: lufs(w), rt60, corr, envelopeSpread: spread, spectralPeak, corrDrift, lowRatio: 10 * Math.log10((low + 1e-30) / (total + 1e-30)) };
}

function fmt(n: number, digits = 1): string { return Number.isFinite(n) ? n.toFixed(digits) : "—"; }
function save(file: string, channels: Float32Array[]): void { writeWav(join(OUT, file), channels, "f32"); }

type Row = { source: Source; setting: string; reverb: string; file: string; trim?: number; metrics?: Metrics };
const rows: Row[] = [];
for (const source of ["loop", "stab"] as const) {
  // A dry comparison has the natural 4 bars (loop) or requested two-bar stab tail;
  // it is deliberately not peak-normalised.
  const dryTail = source === "loop" ? 0 : 2 * 4 * 60 / BPM;
  const dry = render(source, undefined, dryTail).audio;
  const dryFile = `rv1-${source}-bypass.wav`;
  save(dryFile, dry);
  rows.push({ source, setting: "bypass", reverb: "dry", file: dryFile, metrics: { mixLufs: lufs(mono(dry)), wetLufs: NaN, rt60: NaN, corr: correlation(dry[0]!, dry[1]!, 0, dry[0]!.length), envelopeSpread: NaN, spectralPeak: NaN, corrDrift: NaN, lowRatio: NaN } });

  for (const setting of ["short", "big"] as const) {
    const tailSeconds = setting === "short" ? 5 : 12;
    const dryLong = render(source, undefined, tailSeconds);
    const reference = REVERBS[0]!;
    const refMixed = render(source, { id: reference.id, params: reference.params[setting] }, tailSeconds);
    const targetWetLufs = lufs(mono(difference(refMixed.audio, dryLong.audio)));
    for (const reverb of REVERBS.filter((r) => !process.argv.includes("--only-space3d") || r.id === "space3d")) {
      const raw = render(source, { id: reverb.id, params: reverb.params[setting] }, tailSeconds);
      const rawWet = difference(raw.audio, dryLong.audio);
      const rawWetLufs = lufs(mono(rawWet));
      // The only difference between candidates is their wet return trim; every send
      // itself is exactly -12 dB and every effect is 100% wet.
      let trim = targetWetLufs - rawWetLufs;
      if (Math.abs(trim) > 24) throw new Error(`${source}/${setting}/${reverb.id} needs ${trim.toFixed(1)} dB return gain, outside Utility's safe range.`);
      // Level is kept at each reverb's neutral value. A transparent Utility after the
      // return supplies the matching trim, so a module's own ±6 dB range cannot bias
      // the ear comparison. The send remains exactly -12 dB in every render.
      let done = trim === 0 ? raw : render(source, { id: reverb.id, params: reverb.params[setting], returnGain: trim }, tailSeconds);
      let wet = difference(done.audio, dryLong.audio);
      // BS.1770's gate and Utility's 10 ms click-free gain glide make a simple dB
      // prediction slightly inexact for sparse stabs. Close the loop until every
      // comparison is comfortably inside the requested 0.5 LU matching tolerance.
      for (let pass = 0; pass < 2; pass += 1) {
        const correction = targetWetLufs - lufs(mono(wet));
        if (Math.abs(correction) <= 0.2) break;
        trim += correction;
        if (Math.abs(trim) > 24) throw new Error(`${source}/${setting}/${reverb.id} needs ${trim.toFixed(1)} dB return gain after loudness correction.`);
        done = render(source, { id: reverb.id, params: reverb.params[setting], returnGain: trim }, tailSeconds);
        wet = difference(done.audio, dryLong.audio);
      }
      const matched = metrics(done.audio, wet, done.inputEnd);
      if (!Number.isFinite(matched.wetLufs) || Math.abs(matched.wetLufs - targetWetLufs) > 0.5) {
        cleanup();
        throw new Error(`${source}/${setting}/${reverb.id}: wet return failed the 0.5 LU matching gate.`);
      }
      const file = `rv1-${source}-${setting}-${reverb.id}.wav`;
      save(file, done.audio);
      rows.push({ source, setting, reverb: reverb.label, file, trim, metrics: matched });
    }
  }
}

// Demo matching uses the same Big Space trim as the ordinary loop. Matching a
// ducked output back up would obscure the very reduction the owner should hear.
const bigRow = rows.find((r) => r.source === "loop" && r.setting === "big" && r.reverb === "Space 3D")!;
const demos: { file: string; mixLufs: number }[] = [];
for (const demo of ["freeze", "duck"] as const) {
  const file = `rv1-loop-${demo}-space3d.wav`;
  const done = render("loop", { id: "space3d", params: { ...readPreset("big-psy-space"), ...(demo === "duck" ? { duck: 1, duck_release: 0.3 } : {}) }, returnGain: bigRow.trim, freezeDemo: demo === "freeze" }, 12);
  save(file, done.audio);
  demos.push({ file, mixLufs: lufs(mono(done.audio)) });
}
writeFileSync(join(OUT, "rv1-demos.json"), JSON.stringify(demos, null, 2) + "\n");
writeFileSync(join(OUT, "rv1-metrics.json"), JSON.stringify(rows, null, 2) + "\n");

const output = [
  "# RV1 auditions (unshipped)",
  "",
  "48 kHz float WAV. Each reverb is 100% wet on the FM lead's send, returned at -12 dB. `wet LUFS` is the isolated return (mix minus deterministic dry render), matched to Zita per source/setting; `mix LUFS` is the file's integrated BS.1770 loudness. RT60 is a regression over the wet tail from -5 to -35 dB; it is an estimate.",
  "",
  "| source | setting | reverb | file | mix LUFS | wet LUFS | wet trim dB | RT60 s | tail L/R corr | env spread dB | spectral peak dB | corr drift | 30–160 Hz share dB |",
  "|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ...rows.map((r) => `| ${r.source} | ${r.setting} | ${r.reverb} | ${r.file} | ${fmt(r.metrics!.mixLufs)} | ${fmt(r.metrics!.wetLufs)} | ${r.trim === undefined ? "—" : fmt(r.trim)} | ${fmt(r.metrics!.rt60, 2)} | ${fmt(r.metrics!.corr, 3)} | ${fmt(r.metrics!.envelopeSpread)} | ${fmt(r.metrics!.spectralPeak)} | ${fmt(r.metrics!.corrDrift, 3)} | ${fmt(r.metrics!.lowRatio)} |`),
  "",
  "Interpretation aids: lower envelope spread means a smoother/dense tail; a high spectral-peak figure flags resonant/metallic modes; correlation drift is a measured stereo-motion proxy, not proof of audible chorus; a less-negative low share means more low-end mud.",
  "",
  "Demos use the Big Space return trim, preserving duck's audible reduction. Compare against `rv1-loop-big-space3d.wav`. Freeze engages at the start of bar 3 (3.310 s), then releases 4 s after bar 4 (10.621 s).",
  ...demos.map((d) => `${d.file}: ${fmt(d.mixLufs)} mix LUFS.`),
  "",
].join("\n");
writeFileSync(join(OUT, "rv1-report.md"), output);
cleanup();
console.log(`RV1 wrote ${rows.length} WAVs + 2 demos and ${join(OUT, "rv1-report.md")}`);
console.log(output);
