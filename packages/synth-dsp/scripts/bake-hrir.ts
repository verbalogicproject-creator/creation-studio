// Deterministic, offline SADIE II D1 bake. Raw measurements are never shipped.
// node --import tsx packages/synth-dsp/scripts/bake-hrir.ts [64|128] [6|8]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../../..");
const N = 2048;
const ringSize = Number(process.argv[3] ?? 6);
if (![6, 8].includes(ringSize)) throw new Error("Choose 6 or 8 speakers");
const taps = Number(process.argv[2] ?? 64);
if (![64, 128].includes(taps)) throw new Error("Choose 64 or 128 taps");
export function fft(re: number[], im: number[], inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
  }
  for (let len = 2; len <= n; len *= 2) for (let start = 0; start < n; start += len) {
    for (let j = 0; j < len / 2; j++) {
      const a = (inverse ? 2 : -2) * Math.PI * j / len, c = Math.cos(a), s = Math.sin(a);
      const k = start + j, l = k + len / 2;
      const r = re[l]! * c - im[l]! * s, v = re[l]! * s + im[l]! * c;
      re[l] = re[k]! - r; im[l] = im[k]! - v; re[k]! += r; im[k]! += v;
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i]! /= n; im[i]! /= n; }
}
function spectrum(x: number[]) {
  const re = Array.from({ length: N }, (_, i) => x[i] ?? 0), im = Array<number>(N).fill(0);
  fft(re, im);
  return re.map((r, i) => Math.hypot(r, im[i]!));
}
function wav(angle: number) {
  const file = `azi_${(360 - angle) % 360},0_ele_0,0.wav`; // SADIE positive = left; our positive = right.
  const b = readFileSync(join(root, ".hrir/D1_HRIR_WAV/48K_24bit", file));
  let offset = 12, data = 0, bytes = 0, format = 0;
  while (offset + 8 <= b.length) {
    const id = b.toString("ascii", offset, offset + 4), size = b.readUInt32LE(offset + 4);
    if (id === "fmt ") format = offset + 8;
    if (id === "data") { data = offset + 8; bytes = size; }
    offset += 8 + size + (size % 2);
  }
  if (!data || b.readUInt16LE(format) !== 1 || b.readUInt16LE(format + 2) !== 2 || b.readUInt32LE(format + 4) !== 48000 || b.readUInt16LE(format + 14) !== 24 || bytes !== 256 * 6) throw new Error(`Unexpected PCM: ${file}`);
  return [0, 1].map((ear) => Array.from({ length: 256 }, (_, i) => b.readIntLE(data + i * 6 + ear * 3, 3) / 8388608));
}
function onset(x: number[]) {
  const threshold = Math.max(...x.map(Math.abs)) * 0.2;
  const i = x.findIndex((v) => Math.abs(v) >= threshold);
  return i - 1 + (threshold - Math.abs(x[i - 1] ?? 0)) / (Math.abs(x[i]!) - Math.abs(x[i - 1] ?? 0));
}
function minimum(magnitude: number[]) {
  const re = magnitude.map((v) => Math.log(Math.max(1e-8, v))), im = Array<number>(N).fill(0);
  fft(re, im, true);
  for (let i = 1; i < N / 2; i++) re[i]! *= 2;
  for (let i = N / 2 + 1; i < N; i++) re[i] = 0;
  im.fill(0); fft(re, im);
  for (let i = 0; i < N; i++) { const a = Math.exp(re[i]!); re[i] = a * Math.cos(im[i]!); im[i] = a * Math.sin(im[i]!); }
  fft(re, im, true); return re;
}
const angles = Array.from({ length: ringSize }, (_, i) => i * 360 / ringSize);
const raw = angles.map(wav), mags = raw.map((p) => p.map(spectrum));
// Mirror-average measured magnitudes and ITDs. This removes the dummy head's left/right calibration bias,
// guarantees exact centre symmetry, and retains measured head shadow/pinna spectral cues.
const speakers = angles.map((angle, i) => {
  const mirror = (ringSize - i) % ringSize;
  const full = [0, 1].map((ear) => minimum(mags[i]![ear]!.map((v, k) => Math.sqrt(v * mags[mirror]![1 - ear]![k]!))));
  const itd = ((onset(raw[i]![0]!) - onset(raw[i]![1]!)) - (onset(raw[mirror]![0]!) - onset(raw[mirror]![1]!))) / 2;
  const fir = full.map((x) => x.slice(0, taps));
  const error = full.map((x, ear) => {
    const before = spectrum(x), after = spectrum(fir[ear]!);
    const db = before.slice(9, 854).map((v, k) => 20 * Math.log10(Math.max(1e-8, after[k + 9]!) / Math.max(1e-8, v)));
    return { discardedEnergyDb: 10 * Math.log10(x.slice(taps).reduce((s, v) => s + v * v, 0) / x.reduce((s, v) => s + v * v, 0)), rmsMagnitudeErrorDb: Math.sqrt(db.reduce((s, v) => s + v * v, 0) / db.length), maxMagnitudeErrorDb: Math.max(...db.map(Math.abs)) };
  });
  return { angle, itdFrames: itd, fir, error };
});
const notice = "SADIE II D1 (Neumann KU100), modified minimum-phase horizontal HRIRs. Copyright 2018 University of York. Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0 . Armstrong, Thresh, Murphy and Kearney (2018), SADIE II, Applied Sciences 8(11), 2029, doi:10.3390/app8112029. Phase removed, common onset removed, mirror-averaged for centre symmetry; 20%-peak onset ITD retained separately. 48 kHz coefficients; at other sample rates the HRIR colour/ITD scales in physical frequency/time (not resampled).";
const table = { sampleRate: 48000, ringSize, taps, fftSize: N, errorBandHz: [210.9375, 19992.1875], notice, licenseText: readFileSync(join(root, ".hrir/LICENSE.txt"), "utf8"), speakers };
mkdirSync(join(root, "packages/synth-dsp/src"), { recursive: true });
writeFileSync(join(root, "packages/synth-dsp/src/hrir-sadie-ku100.mjs"), `// Generated by scripts/bake-hrir.ts; do not edit.\nexport const hrir = ${JSON.stringify(table, null, 2)};\n`);
writeFileSync(join(root, "packages/synth-dsp/src/hrir-sadie-ku100.d.mts"), "export const hrir: { sampleRate: number; ringSize: number; taps: number; fftSize: number; errorBandHz: number[]; notice: string; licenseText: string; speakers: { angle: number; itdFrames: number; fir: number[][]; error: { discardedEnergyDb: number; rmsMagnitudeErrorDb: number; maxMagnitudeErrorDb: number }[] }[] };\n");
const fir = speakers.flatMap((s, i) => s.fir.map((c, ear) => `bin_fir${i}_${ear}(x) = ${c.map((v, k) => `${v.toPrecision(12)} * ${k ? `x@${k}` : "x"}`).join(" + ")};`)).join("\n");
const left = speakers.map((s, i) => `de.fdelay(64, ${Math.max(0, s.itdFrames).toPrecision(12)}, bin_fir${i}_0(x${i}))`).join(" + ");
const right = speakers.map((s, i) => `de.fdelay(64, ${Math.max(0, -s.itdFrames).toPrecision(12)}, bin_fir${i}_1(x${i}))`).join(" + ");
writeFileSync(join(root, "packages/synth-dsp/dsp/binaural.lib"), `// Generated by scripts/bake-hrir.ts. ${notice}\n// Ring: ${ringSize} x ${360/ringSize} degrees, covering front, sides AND rear; fixed FIR cost after summing all sources per speaker.\n// Requires stdfaust.lib and dyn.lib in the importing module. No JS trigonometry at audio rate.\nbin_sqrt(x) = sqrt(max(0, x));\nbin_air(dist, x) = ((1-dist)*x + dist*dyn_follow(1 - 1/(1 + ma.SR/(6.28318530718 * (18000 - 15000 * dist))), x))/(1 + 2 * dist);\n// Equal-power pair via square roots of a shared smoothstep: power sums to 1, continuous at sector edges.\nbin_weight(i, az) = select2(d < 1, 0, bin_sqrt(1 - dyn_sq(d)*(3-2*d))) with { p = ma.frac(az/360.0)*${ringSize}; a = abs(p-i); d = min(a, ${ringSize}-a); };\nbin_encode(az, dist, x) = bin_air(dist, x) <: par(i, ${ringSize}, *(bin_weight(i, az)));\nbin_ring(az, x) = x <: par(i, ${ringSize}, *(bin_weight(i, az)));\n${fir}\nbin_decode(${angles.map((_, i) => `x${i}`).join(", ")}) = ${left}, ${right};\n// Speakers: measured positions, equal-power head-model pan; zero ITD is the mono-safe cap.\nbin_pan(i) = ba.take(i+1, (${angles.map((a) => Math.abs(Math.sin(a*Math.PI/180))<1e-14 ? 0 : Math.sin(a*Math.PI/180)).join(", ")}));\nbin_speakers = si.bus(${ringSize}) <: (par(i,${ringSize}, *(sqrt((1-bin_pan(i))/2))) :> _), (par(i,${ringSize}, *(sqrt((1+bin_pan(i))/2))) :> _);\n`);
console.log(JSON.stringify({ taps, ringSize, speakers: speakers.map(({ angle, itdFrames, error }) => ({ angle, itdFrames, error })) }, null, 2));
