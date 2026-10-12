// Pro Multiband auditions: each factory preset is run alone (the processed source, nothing else in the mix) over a
// synthetic programme it is meant for, and measured against the same source unprocessed (BS.1770 loudness through ffmpeg
// ebur128, peak, crest, the module's own reduction meters; a sample difference is not reported: the all-pass crossover rotates phase). No samples, network or songs.
// Also: the psy-bass OTT ladder (neutral, 50 %, 100 %, band solos) and the pump-on-silence pad tail (floor on, and the
// no-floor variant when auditions/promb/_nofloor/ holds one). Renders go to auditions/promb/ (git-ignored).
//
//   node --import tsx packages/synth-dsp/scripts/audition-promb.ts
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { promb } from "../test/promb-fixture.ts";

const SR = 48000, BPM = 145, BEAT = 60 / BPM, BARS = 8;
const FRAMES = Math.ceil(BARS * 4 * BEAT * SR / 128) * 128;
const outDir = path.resolve("auditions/promb");
fs.mkdirSync(outDir, { recursive: true });

// ---- synthetic programme (deterministic) ----
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 * 2 - 1; };
const mk = () => new Float32Array(FRAMES);
const saw = (ph: number) => 2 * (ph - Math.floor(ph + 0.5));
const bar = (4 * BEAT) * SR, sixteenth = BEAT / 4 * SR;

function kick(buf: Float32Array, at: number) {
  let ph = 0;
  for (let n = 0; n < 0.35 * SR && at + n < FRAMES; n++) {
    const t = n / SR, f = 45 + 110 * Math.exp(-t * 28);
    ph += f / SR;
    buf[at + n]! += (Math.sin(2 * Math.PI * ph) * Math.exp(-t * 7) + (n < 60 ? 0.4 * rnd() : 0)) * 0.9;
  }
}
function hat(buf: Float32Array, at: number, amp: number) {
  let lp = 0;
  for (let n = 0; n < 0.05 * SR && at + n < FRAMES; n++) { const w = rnd(); const hp = w - lp; lp += 0.35 * hp; buf[at + n]! += hp * Math.exp(-n / SR * 70) * amp; }
}
function snare(buf: Float32Array, at: number) {
  for (let n = 0; n < 0.18 * SR && at + n < FRAMES; n++) { const t = n / SR; buf[at + n]! += (rnd() * 0.5 + Math.sin(2 * Math.PI * 190 * t) * 0.4) * Math.exp(-t * 22) * 0.6; }
}
const drums = mk(), bass = mk(), lead = mk(), pad = mk(), wob = mk();
for (let b = 0; b < BARS * 4; b++) {
  const at = Math.round(b * BEAT * SR);
  kick(drums, at);
  if (b % 2 === 1) snare(drums, at);
  hat(drums, Math.round(at + BEAT / 2 * SR), 0.35);
}
// Rolling psy bass: three 16ths of four, G1 with a sub, a one-pole low-pass opened per note.
for (let s = 0; s < BARS * 16; s++) {
  if (s % 4 === 0) continue;
  const at = Math.round(s * sixteenth), len = Math.round(sixteenth * 0.95);
  let lp = 0, ph = 0, sub = 0;
  const f0 = (s % 16 === 11 ? 55 : 49);
  for (let n = 0; n < len && at + n < FRAMES; n++) {
    const t = n / SR, env = Math.min(1, n / 40) * Math.exp(-t * 6), cut = 0.04 + 0.5 * Math.exp(-t * 40);
    ph += f0 / SR; sub += f0 / SR;
    lp += cut * (saw(ph) - lp);
    bass[at + n]! += (lp * 0.7 + Math.sin(2 * Math.PI * sub) * 0.45) * env;
  }
}
// A wobbling growl: a saw through a wobbling low-pass, hard-clipped.
{ let ph = 0, lp = 0, lp2 = 0;
  for (let n = 0; n < FRAMES; n++) {
    const t = n / SR, gate = (Math.floor(t / (BEAT * 2)) % 4) === 3 ? 0 : 1;
    ph += 55 / SR;
    const cut = 0.02 + 0.28 * (0.5 + 0.5 * Math.sin(2 * Math.PI * (BPM / 60 * 1.5) * t)) ** 2;
    lp += cut * (saw(ph) - lp); lp2 += cut * (lp - lp2);
    wob[n] = Math.tanh(lp2 * 5.5) * 0.55 * gate;
  } }
// 16th arpeggio lead
for (let s = 0; s < BARS * 16; s++) {
  if (s % 2) continue;
  const at = Math.round(s * sixteenth), len = Math.round(sixteenth * 1.6);
  const f = 392 * 2 ** (([0, 3, 7, 10, 12, 10, 7, 3][(s / 2) % 8]!) / 12);
  let ph = 0, lp = 0;
  for (let n = 0; n < len && at + n < FRAMES; n++) { const t = n / SR; ph += f / SR; lp += (0.1 + 0.3 * Math.exp(-t * 18)) * (saw(ph) - lp); lead[at + n]! += lp * Math.exp(-t * 9) * 0.28; }
}
// Pad: a minor chord that holds 6 s and is released, then silence (the pump-on-silence source).
{ const notes = [98, 116.5, 147, 196].flatMap((f) => [f * 0.997, f * 1.003]);
  const phs = notes.map(() => 0);
  const hold = 6 * SR;
  for (let n = 0; n < Math.min(FRAMES, hold + 4 * SR); n++) {
    const t = n / SR, env = Math.min(1, t / 0.8) * (n < hold ? 1 : Math.exp(-(n - hold) / SR * 2.2));
    if (n >= hold + 4 * SR) break;
    let v = 0; notes.forEach((f, i) => { phs[i]! += f / SR; v += saw(phs[i]!) * 0.06; });
    pad[n] = v * env;
  } }
const sum = (...bs: Float32Array[]) => { const o = mk(); for (const b of bs) for (let n = 0; n < FRAMES; n++) o[n]! += b[n]!; return o; };
// Each programme is scaled to a -3 dBFS peak, so the bypass is a plausible stem and nothing clips.
const norm = (x: Float32Array) => { let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v)); const g = 10 ** (-3 / 20) / pk; return x.map((v) => v * g); };
const sources: Record<string, Float32Array> = { psybass: norm(bass), drums: norm(drums), loop: norm(sum(drums, bass, lead)), pad: norm(pad), wob: norm(wob) };
// The pad with a -84 dBFS noise floor under it: what an upward compressor must not lift while the pad dies away.
const noisyPad = (() => { const o = Float32Array.from(sources.pad!); const a = 10 ** (-84 / 20); for (let n = 0; n < FRAMES; n++) o[n]! += a * rnd(); return o; })();

// ---- processing and measuring ----
type Run = { wet: Float32Array[]; reduction: number[]; gr: number[][] };
function process(src: Float32Array, params: Record<string, number>, dir?: string): Run {
  const m = dir ? promb(params, SR, dir) : promb(params, SR);
  const r = m.run(FRAMES / SR, (_c, n) => src[n] ?? 0, undefined, ["gr_low", "gr_mid", "gr_high"]);
  return { wet: r.out, reduction: r.meters.reduction!, gr: [r.meters.gr_low!, r.meters.gr_mid!, r.meters.gr_high!] };
}
function lufs(file: string) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr}`);
  const tail = run.stderr.slice(run.stderr.lastIndexOf("Integrated loudness"));
  const m = /I:\s+(-?[\d.]+)\s+LUFS/.exec(tail);
  if (!m) throw new Error("no integrated loudness");
  return Number(m[1]);
}
const write = (name: string, ch: Float32Array[]) => { const f = path.join(outDir, `${name}.wav`); fs.writeFileSync(f, encodeWav(ch, SR, { format: "f32" })); return f; };
const db = (x: number) => 20 * Math.log10(Math.max(1e-12, x));
function stats(ch: Float32Array[]) {
  let p = 0, pk = 0, c = 0; for (const x of ch) for (const v of x) { p += v * v; pk = Math.max(pk, Math.abs(v)); c++; }
  const rms = Math.sqrt(p / c); return { peakDb: db(pk), crestDb: db(pk / rms), rmsDb: db(rms) };
}
/** Level spread: the 10th to 90th percentile of the 100 ms RMS levels (dB) over the part that is not digital silence. */
function spreadDb(x: Float32Array) {
  const win = SR / 10, ls: number[] = [];
  for (let i = 0; i + win <= x.length; i += win) { let p = 0; for (let k = 0; k < win; k++) p += x[i + k]! ** 2; if (p / win > 1e-9) ls.push(10 * Math.log10(p / win)); }
  ls.sort((a, b) => a - b);
  return ls.length ? ls[Math.floor(0.9 * (ls.length - 1))]! - ls[Math.floor(0.1 * (ls.length - 1))]! : 0;
}
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);

const plan: Record<string, string> = { "ott-100": "loop", "ott-soft": "loop", "glue-bus": "loop", "kick-punch": "drums", "bass-tame": "psybass", "air-lift": "loop", "wob-squash": "wob", "mid-crush": "loop", "growl-squash": "wob", "parallel-crush": "drums", "pad-swell": "pad" };
const presetDir = path.resolve("apps/web/public/presets/promb");
const rows: unknown[] = [];
const bypassCache = new Map<string, { file: string; lufs: number } & ReturnType<typeof stats>>();
const bypassOf = (source: string) => {
  let b = bypassCache.get(source);
  if (!b) { const s = sources[source]!; const file = write(`source-${source}`, [s, s]); b = { file, lufs: lufs(file), ...stats([s, s]) }; bypassCache.set(source, b); }
  return b;
};
for (const file of fs.readdirSync(presetDir).filter((f) => f.endsWith(".json")).sort()) {
  const preset = JSON.parse(fs.readFileSync(path.join(presetDir, file), "utf8"));
  const source = plan[preset.id]; if (!source) throw new Error(`no source for ${preset.id}`);
  const s = sources[source]!, ref = bypassOf(source);
  const r = process(s, preset.params);
  const wetFile = write(preset.id, r.wet);
  const row = { id: preset.id, source, wet: { lufs: lufs(wetFile), ...stats(r.wet) }, bypass: { lufs: ref.lufs, peakDb: ref.peakDb, crestDb: ref.crestDb },
    loudnessDeltaLu: lufs(wetFile) - ref.lufs, spreadDb: spreadDb(r.wet[0]!), bypassSpreadDb: spreadDb(s),
    reductionMeanDb: mean(r.reduction.map((v) => -20 * Math.log10(Math.max(1e-6, 1 - v)))), grMeanDb: r.gr.map(mean), wetFile };
  // The same preset with every drive at zero: what the drive adds (loudness and the file for an A/B).
  const flat = process(s, { ...preset.params, b1_drive: 0, b2_drive: 0, b3_drive: 0 });
  if (JSON.stringify(preset.params).includes("drive")) { const f0 = write(`${preset.id}-drive0`, flat.wet); (row as Record<string, unknown>).drive0Lufs = lufs(f0); (row as Record<string, unknown>).driveAddsLu = row.wet.lufs - lufs(f0); }
  rows.push(row); console.log(JSON.stringify(row));
}

// The psy-bass OTT ladder (research 5.8.1): neutral, OTT at 50 % and 100 %, and each band soloed at 100 %.
const ladder: Record<string, Record<string, number>> = {
  "ladder-neutral": { b1_ratio: 1, b2_ratio: 1, b3_ratio: 1, b1_up_ratio: 1, b2_up_ratio: 1, b3_up_ratio: 1 }, "ladder-ott-50": { mode: 1, depth: 0.5 }, "ladder-ott-100": { mode: 1, depth: 1 },
  "ladder-solo-low": { mode: 1, b1_solo: 1 }, "ladder-solo-mid": { mode: 1, b2_solo: 1 }, "ladder-solo-high": { mode: 1, b3_solo: 1 },
};
const ref = bypassOf("psybass");
for (const [name, params] of Object.entries(ladder)) {
  const r = process(sources.psybass!, params), f = write(name, r.wet);
  const row = { id: name, source: "psybass", lufs: lufs(f), loudnessDeltaLu: lufs(f) - ref.lufs, peakDb: stats(r.wet).peakDb, reductionMeanDb: mean(r.reduction.map((v) => -20 * Math.log10(Math.max(1e-6, 1 - v)))) };
  rows.push(row); console.log(JSON.stringify(row));
}

// Pump on silence (research 5.8.3): the pad dies away into a -84 dBFS noise floor through the strongest upward setting;
// the level of the last three seconds is measured against the input's. "Floor off" is the build without the upward floor,
// when auditions/promb/_nofloor/ holds one (made by the coordinator's recipe in LABS 105).
const extreme = { b2_up_thr: -10, b2_up_ratio: 8, b3_up_thr: -10, b3_up_ratio: 8, b2_release: 600, b3_release: 500 };
const tailStart = Math.round(10.2 * SR);
const tailDb = (x: Float32Array[]) => { let p = 0; for (let n = tailStart; n < FRAMES; n++) p += x[0]![n]! ** 2; return db(Math.sqrt(p / (FRAMES - tailStart))); };
const withFloor = process(noisyPad, extreme); write("pump-floor-on", withFloor.wet);
const pump: Record<string, unknown> = { id: "pump-on-silence", inputTailDb: tailDb([noisyPad]), floorOnTailDb: tailDb(withFloor.wet) };
const nofloor = path.join(outDir, "_nofloor");
if (fs.existsSync(path.join(nofloor, "dsp-meta.json"))) {
  const nf = process(noisyPad, extreme, nofloor); write("pump-floor-off", nf.wet);
  pump.floorOffTailDb = tailDb(nf.wet);
}
const silent = process(new Float32Array(FRAMES), extreme);
pump.digitalSilenceOut = silent.wet[0]!.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
rows.push(pump); console.log(JSON.stringify(pump));
fs.writeFileSync(path.join(outDir, "measurements.json"), JSON.stringify({ sampleRate: SR, bpm: BPM, bars: BARS, rows }, null, 2) + "\n");
