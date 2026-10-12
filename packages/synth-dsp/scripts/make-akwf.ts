// Converts the AKWF-FREE single cycles (CC0, 600 samples) into WT2 wavetables: 2048-sample frames, band-limited.
//   node --import tsx packages/synth-dsp/scripts/make-akwf.ts <path to AKWF-FREE> [out dir]
// Each 600-sample cycle is analysed as 299 harmonics (a periodic signal: the DFT is exact) and re-synthesised at 2048 samples
// with the shared inverse FFT, so the resampling is band-limited by construction (nothing above the source's own Nyquist is
// invented, nothing aliases). DC is dropped, the fundamental's phase is set to zero so neighbouring frames morph without
// cancelling, and every frame is normalised to a peak of 1. Frames are ordered by brightness (the mean harmonic number,
// weighted by amplitude) and stacked into tables. Only the original `AKWF/` folder is read; the vendor folders are not.
// The raw files are never copied into the repository: only the converted tables, the index and the licence text are.
import fs from "node:fs";
import path from "node:path";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { tableFromHarmonics, WT_SIZE } from "../../synth/src/engine/wt.ts";

const SOURCE_URL = "https://github.com/KristofferKarlAxelEkstrand/AKWF-FREE";
type Spec = { id: string; name: string; folders: string[]; description: string; slice?: [number, number]; sample?: number };

/** One table per spec: `slice [i, k]` is the i-th of k contiguous brightness bands; `sample n` is n frames spread evenly over the whole brightness range. */
const SPECS: Spec[] = [
  ...[1, 2, 3].map((i): Spec => ({ id: `fm-${i}`, name: `FM synth ${i}`, folders: ["fmsynth"], slice: [i - 1, 3], description: `Two-operator FM cycles, band ${i} of 3 from dark to bright.` })),
  { id: "overtone", name: "Overtone", folders: ["overtone"], description: "Stacked overtone series, from a few partials to many." },
  { id: "granular", name: "Granular", folders: ["granular"], description: "Grainy, lumpy cycles cut from granular sources." },
  { id: "distorted", name: "Distorted", folders: ["distorted"], description: "Hard-clipped and folded cycles: gritty, from mild to harsh." },
  ...[1, 2].map((i): Spec => ({ id: `bitreduced-${i}`, name: `Bit reduced ${i}`, folders: ["bitreduced"], slice: [i - 1, 2], description: `Low-bit-depth stair-step cycles, half ${i} of 2 from dark to bright.` })),
  { id: "hand-drawn", name: "Hand drawn", folders: ["hdrawn"], description: "Cycles drawn by hand: wobbly, odd and characterful." },
  { id: "raw", name: "Raw", folders: ["raw"], description: "Raw, unfiltered cycles with mixed character." },
  ...[1, 2].map((i): Spec => ({ id: `linear-${i}`, name: `Linear ${i}`, folders: ["linear"], slice: [i - 1, 2], description: `Straight-line segment shapes, half ${i} of 2 from dark to bright.` })),
  { id: "symmetric", name: "Symmetric", folders: ["symetric"], description: "Mirror-symmetric cycles: clean, odd-harmonic tones." },
  { id: "snippets", name: "Snippets", folders: ["snippets"], description: "Short snippets of recorded sound looped as a cycle." },
  { id: "sine-harmonics", name: "Sine harmonics", folders: ["sinharm"], description: "Sines with added harmonics, from pure to rich." },
  ...[1, 2, 3].map((i): Spec => ({ id: `chip-${i}`, name: `Chip ${i}`, folders: ["oscchip"], slice: [i - 1, 3], description: `Classic chip-synth oscillator shapes, band ${i} of 3 from dark to bright.` })),
  ...[1, 2].map((i): Spec => ({ id: `videogame-${i}`, name: `Video game ${i}`, folders: ["vgame"], slice: [i - 1, 2], description: `Console-era game sound shapes, half ${i} of 2 from dark to bright.` })),
  ...[1, 2].map((i): Spec => ({ id: `blended-${i}`, name: `Blended ${i}`, folders: ["bw_blended"], slice: [i - 1, 2], description: `Blends of basic waves, half ${i} of 2 from dark to bright.` })),
  { id: "c604", name: "C604", folders: ["c604"], description: "Digital-synth style cycles with a hollow, stringy edge." },
  ...[1, 2].map((i): Spec => ({ id: `digital-bass-${i}`, name: `Digital bass ${i}`, folders: ["dbass"], slice: [i - 1, 2], description: `Bass-friendly digital cycles, half ${i} of 2 from dark to bright.` })),
  ...[1, 2].map((i): Spec => ({ id: `human-voice-${i}`, name: `Human voice ${i}`, folders: ["hvoice"], slice: [i - 1, 2], description: `Vowel-like cycles from a voice, half ${i} of 2 from dark to bright.` })),
  ...[1, 2].map((i): Spec => ({ id: `electric-organ-${i}`, name: `Electric organ ${i}`, folders: ["eorgan"], slice: [i - 1, 2], description: `Drawbar-organ style cycles, half ${i} of 2 from dark to bright.` })),
  { id: "basic-saw", name: "Basic saw", folders: ["bw_saw"], description: "Saw-like cycles with changing edge and tilt." },
  { id: "saw-gap", name: "Saw with a gap", folders: ["bw_sawgap"], description: "Saws with a missing slice: nasal and reedy." },
  { id: "saw-rounded", name: "Rounded saw", folders: ["bw_sawrounded"], description: "Saws with softened corners, from smooth to sharp." },
  ...[1, 2].map((i): Spec => ({ id: `basic-square-${i}`, name: `Basic square ${i}`, folders: ["bw_squ"], slice: [i - 1, 2], description: `Pulse and square cycles, half ${i} of 2 from dark to bright.` })),
  { id: "square-rounded", name: "Rounded square", folders: ["bw_squrounded"], description: "Squares with softened corners, from smooth to sharp." },
  { id: "basic-triangle", name: "Basic triangle", folders: ["bw_tri"], description: "Triangle-like cycles with a growing bite." },
  ...Array.from({ length: 10 }, (_, k): Spec => ({ id: `classic-${k + 1}`, name: `Classic ${k + 1}`, folders: [`${String(k + 1).padStart(4, "0")}`], sample: 64, description: `Numbered classic set ${k + 1}: 64 cycles spread from dark to bright.` })),
];

const HARMONICS = 299;
type Cycle = { name: string; centroid: number; amp: number[]; phase: number[] };

function analyse(file: string): Cycle {
  const x = decodeWav(new Uint8Array(fs.readFileSync(file))).channels[0]!;
  const n = x.length;
  if (n < 64) throw new Error(`${file}: too short`);
  const amp: number[] = [], phase: number[] = [];
  const limit = Math.min(HARMONICS, Math.floor((n - 1) / 2));
  for (let h = 1; h <= limit; h++) {
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) { const t = 2 * Math.PI * h * i / n; a += x[i]! * Math.cos(t); b += x[i]! * Math.sin(t); }
    a *= 2 / n; b *= 2 / n;
    amp.push(Math.hypot(a, b)); phase.push(Math.atan2(a, b)); // a cos + b sin = amp sin(t + phase)
  }
  const total = amp.reduce((s, v) => s + v, 0) || 1;
  return { name: path.basename(file), centroid: amp.reduce((s, v, i) => s + v * (i + 1), 0) / total, amp, phase };
}

function frameOf(c: Cycle): Float32Array {
  const lead = c.amp[0]! > 1e-3 ? c.phase[0]! : 0; // set the fundamental's phase to zero: harmonic h turns by -h * lead
  const raw = tableFromHarmonics((h) => (h <= c.amp.length ? { amplitude: c.amp[h - 1]!, phase: c.phase[h - 1]! - h * lead } : 0), false);
  let peak = 0;
  for (const v of raw) peak = Math.max(peak, Math.abs(v));
  return peak > 0 ? raw.map((v) => v / peak) : raw;
}

function wavBytes(frames: Float32Array[]): Uint8Array {
  const n = frames.length * WT_SIZE, buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(44100, 24); buf.writeUInt32LE(88200, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  frames.forEach((f, k) => f.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + (k * WT_SIZE + i) * 2)));
  return buf;
}

function main() {
  const root = process.argv[2];
  if (!root) throw new Error("usage: make-akwf.ts <path to AKWF-FREE> [out dir]");
  const out = path.resolve(process.argv[3] ?? path.join(import.meta.dirname, "../../../apps/web/public/wavetables"));
  const dir = path.join(out, "akwf");
  fs.mkdirSync(dir, { recursive: true });
  const index: unknown[] = [];
  for (const spec of SPECS) {
    const files = spec.folders.flatMap((f) => {
      const d = path.join(root, "AKWF", `AKWF_${f}`);
      return fs.readdirSync(d).filter((n) => n.endsWith(".wav")).sort().map((n) => path.join(d, n));
    });
    const cycles = files.map(analyse).sort((a, b) => a.centroid - b.centroid || a.name.localeCompare(b.name));
    let pick = cycles;
    if (spec.slice) { const [i, k] = spec.slice; pick = cycles.slice(Math.floor(cycles.length * i / k), Math.floor(cycles.length * (i + 1) / k)); }
    else if (spec.sample && cycles.length > spec.sample) pick = Array.from({ length: spec.sample }, (_, j) => cycles[Math.round(j * (cycles.length - 1) / (spec.sample! - 1))]!);
    if (pick.length < 16) throw new Error(`${spec.id}: only ${pick.length} frames`);
    if (pick.length > 64) pick = Array.from({ length: 64 }, (_, j) => pick[Math.round(j * (pick.length - 1) / 63)]!);
    const bytes = wavBytes(pick.map(frameOf));
    fs.writeFileSync(path.join(dir, `${spec.id}.wav`), bytes);
    index.push({
      id: `wt:akwf/${spec.id}`, name: spec.name, frames: pick.length, pack: "akwf", licence: "CC0-1.0",
      source: `${SOURCE_URL}/tree/main/AKWF/AKWF_${spec.folders[0]}`, description: spec.description, bytes: bytes.length,
    });
  }
  fs.writeFileSync(path.join(out, "index.json"), `${JSON.stringify({ format: 1, tables: index }, null, 1)}\n`);
  const licence = fs.readFileSync(path.join(root, "LICENSE.md"), "utf8");
  fs.writeFileSync(path.join(dir, "LICENSE.txt"), [
    "AKWF-FREE (Adventure Kid Waveforms) by Kristoffer Ekstrand and contributors",
    `Source: ${SOURCE_URL}`,
    "The repository's own licence is CC0 1.0 Universal (public domain dedication). Its text follows unchanged.",
    "The tables in this folder are converted from the repository's AKWF/ folder: each 600-sample cycle is resampled to 2048 samples",
    "(band-limited), phase-aligned, peak-normalised and stacked into a table by brightness (packages/synth-dsp/scripts/make-akwf.ts).",
    "The converted tables are derived from CC0 material and are offered under the same CC0 1.0 terms.",
    "", "-----", "", licence,
  ].join("\n"));
  const total = (index as { bytes: number }[]).reduce((s, t) => s + t.bytes, 0);
  console.log(`${index.length} tables, ${(total / 1e6).toFixed(2)} MB`);
}
main();
