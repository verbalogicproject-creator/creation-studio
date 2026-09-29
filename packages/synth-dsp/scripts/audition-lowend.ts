// Kick/bass low-end fixture (review finding F26): 4 bars at 145 BPM of kick alone, bass alone
// (rolling pattern) and the sum, with and without the note-scheduled duck (3 dB, 1 ms attack, 60 ms
// release, from the kick note times). Writes WAVs and PNGs to the Download folder and a report to
// docs/synth/auditions/<date>-lowend.md.   npm run audition:lowend -w packages/synth-dsp
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { duckPoints, type DuckPoint } from "../../synth/src/core/duck.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import {
  BEAT, SAMPLE_RATE, auditionDir, ffmpeg, fmt, lowBand, maxJump, peak, quantise, renderNotes, rms, today, toDb, writeWav,
  type AuditionNote,
} from "./audition-lib.ts";

const BARS = 4;
const SECONDS = BARS * 4 * BEAT + 0.4;
const SIXTEENTH = BEAT / 4;
const DUCK = { depthDb: 3, attackMs: 1, releaseMs: 60 };
const DECAYS = [0.12, 0.18, 0.25, 0.32];

const date = today();
const outDir = join(auditionDir(date), "lowend");
const repoDocs = join(dirname(fileURLToPath(import.meta.url)), "../../../docs/synth/auditions");
mkdirSync(outDir, { recursive: true });
mkdirSync(repoDocs, { recursive: true });

const pattern = psyPattern({ root: "G1", bars: BARS, style: "roll", idPrefix: "low" });
const toNotes = (p: { start: number; duration: number; pitch: number; velocity: number }[]): AuditionNote[] =>
  p.map((n) => ({ start: n.start * BEAT, duration: n.duration * BEAT, pitch: n.pitch, velocity: n.velocity }));
const kickNotes = toNotes(pattern.kick);
const bassNotes = toNotes(pattern.bass);
// The times the render really played (block-quantised); the duck is scheduled from these.
const kickTimes = kickNotes.map((n) => quantise(n.start));
const bassStarts = bassNotes.map((n) => quantise(n.start));

const mono = async (id: string, notes: AuditionNote[], params = {}) => (await renderNotes(id, notes, SECONDS, params))[0]!;
const kick = await mono("kick", kickNotes);
const bass = await mono("psybass", bassNotes);

// The duck as a per-sample gain curve, the same maths as gainAt() but with a moving index.
function duckCurve(length: number, points: readonly DuckPoint[]): Float32Array {
  const g = new Float32Array(length);
  let i = -1;
  for (let s = 0; s < length; s += 1) {
    const t = s / SAMPLE_RATE;
    while (i + 1 < points.length && points[i + 1]!.time <= t) i += 1;
    const prev = points[i];
    const next = points[i + 1];
    if (!prev) g[s] = 1;
    else if (!next) g[s] = prev.gain;
    else if (next.kind === "set") g[s] = prev.gain;
    else {
      const span = next.time - prev.time;
      g[s] = span <= 0 ? next.gain : prev.gain + (next.gain - prev.gain) * Math.min(1, (t - prev.time) / span);
    }
  }
  return g;
}
const curve = duckCurve(bass.length, duckPoints(kickTimes, DUCK));
const bassDucked = bass.map((v, i) => v * curve[i]!) as unknown as Float32Array;
const add = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + b[i]!);
const sum = add(kick, bass), sumDucked = add(kick, bassDucked);

const files: [string, Float32Array][] = [["kick", kick], ["bass", bass], ["sum", sum], ["bass-ducked", bassDucked], ["sum-ducked", sumDucked]];
for (const [name, x] of files) writeWav(join(outDir, `${name}.wav`), [x], "s24");

// --- Metrics ------------------------------------------------------------------------------------
const peaks = files.map(([name, x]) => `| ${name} | ${fmt(peak(x), 3)} | ${fmt(toDb(peak(x)))} |`);

// 30-120 Hz RMS per 16th slot, averaged over the beats (0 = the kick's slot).
const bands = { kick: lowBand(kick), bass: lowBand(bass), sum: lowBand(sum), ducked: lowBand(sumDucked) };
const slotDb = (x: Float32Array, slot: number) => {
  let s = 0;
  const beats = BARS * 4;
  for (let b = 0; b < beats; b += 1) s += rms(x, b * BEAT + slot * SIXTEENTH, b * BEAT + (slot + 1) * SIXTEENTH) ** 2;
  return toDb(Math.sqrt(s / beats));
};
const slotRows = [0, 1, 2, 3].map((k) => `| ${k === 0 ? "1 (kick)" : k + 1} | ${(["kick", "bass", "sum", "ducked"] as const).map((n) => fmt(slotDb(bands[n], k))).join(" | ")} |`);
// The second bar 16th by 16th, sum vs ducked sum.
const barRows = ["sum", "ducked"].map((n) => `| ${n} | ${Array.from({ length: 16 }, (_, k) => fmt(toDb(rms(bands[n as "sum" | "ducked"], (4 + k / 4) * BEAT, (4 + (k + 1) / 4) * BEAT)), 0)).join(" | ")} |`);
const shortMax = (x: Float32Array) => {
  let m = 0;
  for (let t = 0; t + 0.01 < SECONDS; t += 0.005) m = Math.max(m, rms(x, t, t + 0.01));
  return toDb(m);
};

// Kick tail against the first bass 16th. The first bass note starts one 16th (103 ms) after the kick.
const tailWindow = (x: Float32Array, k: number, from: number, len: number) => rms(x, k + from, k + from + len);
interface Tail { relPeak: number; vsBass: number; vsBassLow: number }
function tails(kickX: Float32Array): Tail {
  const lowK = lowBand(kickX);
  const r = { relPeak: 0, vsBass: 0, vsBassLow: 0 };
  let count = 0;
  bassStarts.forEach((bs, i) => {
    if (i % 3 !== 0) return; // the first bass note after each kick
    const kt = kickTimes[Math.floor(i / 3)]!;
    let pk = 0;
    for (let t = 0; t < 0.05; t += 0.002) pk = Math.max(pk, tailWindow(kickX, kt, t, 0.01));
    const noteLen = bassNotes[i]!.duration;
    r.relPeak += toDb(tailWindow(kickX, kt, SIXTEENTH - 0.005, 0.01) / pk);
    r.vsBass += toDb(rms(kickX, bs, bs + noteLen) / rms(bass, bs, bs + noteLen));
    r.vsBassLow += toDb(rms(lowK, bs, bs + noteLen) / rms(bands.bass, bs, bs + noteLen));
    count += 1;
  });
  return { relPeak: r.relPeak / count, vsBass: r.vsBass / count, vsBassLow: r.vsBassLow / count };
}
const decayRows: string[] = [];
let defaultTail: Tail | undefined;
for (const decay of DECAYS) {
  const k = decay === 0.32 ? kick : await mono("kick", kickNotes, { decay });
  const t = tails(k);
  if (decay === 0.32) defaultTail = t;
  decayRows.push(`| ${decay} | ${fmt(t.relPeak)} | ${fmt(t.vsBass)} | ${fmt(t.vsBassLow)} | ${t.vsBassLow > -6 ? "masks" : "clear"} |`);
}

// Clicks: the largest sample-to-sample step at a bass note start (first 3 ms) against the rest of the note.
function clicks(x: Float32Array) {
  let atStart = 0, elsewhere = 0;
  bassNotes.forEach((n, i) => {
    const s = bassStarts[i]!;
    atStart = Math.max(atStart, maxJump(x, s, s + 0.003));
    elsewhere = Math.max(elsewhere, maxJump(x, s + 0.003, s + n.duration));
  });
  return { atStart, elsewhere, overall: maxJump(x, 0, SECONDS), pk: peak(x) };
}
const clickRows = [["bass", bass], ["bass-ducked", bassDucked]].map(([name, x]) => {
  const c = clicks(x as Float32Array);
  return `| ${name} | ${fmt(c.atStart, 4)} | ${fmt(c.elsewhere, 4)} | ${fmt(c.atStart / c.elsewhere, 2)} | ${fmt(c.atStart / c.pk, 3)} | ${c.atStart / c.pk > 0.25 ? "CLICK?" : "ok"} |`;
});

// What the duck actually does to these bass notes.
let minGain = 1, gainAtStart = 1, dip = 0;
bassNotes.forEach((n, i) => {
  const s = Math.round(bassStarts[i]! * SAMPLE_RATE), e = Math.round((bassStarts[i]! + n.duration) * SAMPLE_RATE);
  gainAtStart = Math.min(gainAtStart, curve[s]!);
  for (let j = s; j < e; j += 1) minGain = Math.min(minGain, curve[j]!);
});
dip = toDb(rms(bassDucked, 0, SECONDS) / rms(bass, 0, SECONDS));
const kickWindowBass = (x: Float32Array) => {
  let s = 0;
  kickTimes.forEach((kt) => { s += rms(x, kt - 0.05, kt + 0.07) ** 2; });
  return toDb(Math.sqrt(s / kickTimes.length));
};
const releaseDip = kickWindowBass(bassDucked) - kickWindowBass(bass);

// --- Pictures: one bar (bar 2) of the sum, plain and ducked -------------------------------------
const bar = { start: (4 * BEAT).toFixed(3), length: (4 * BEAT).toFixed(3) };
const pics: string[] = [];
for (const name of ["sum", "sum-ducked"]) {
  const src = join(outDir, `${name}.wav`);
  ffmpeg(["-ss", bar.start, "-t", bar.length, "-i", src, "-lavfi", "showwavespic=s=1400x260:colors=0x4fc3f7", "-frames:v", "1", join(outDir, `bar-${name}-wave.png`)]);
  ffmpeg(["-ss", bar.start, "-t", bar.length, "-i", src, "-lavfi", "showspectrumpic=s=1400x500:fscale=log:legend=1:stop=4000", join(outDir, `bar-${name}-spectrum.png`)]);
  pics.push(`bar-${name}-wave.png`, `bar-${name}-spectrum.png`);
}

// --- Report -------------------------------------------------------------------------------------
const tail = defaultTail!;
const L: string[] = [];
L.push(`# Kick/bass low-end fixture, ${date}`, "");
L.push(`Files (mono, 24-bit, 48 kHz, ${BARS} bars at 145 BPM): \`${outDir}/\` : kick.wav, bass.wav, sum.wav, bass-ducked.wav, sum-ducked.wav, and PNGs of bar 2 of the sum (${pics.join(", ")}).`);
L.push("", `Kick module defaults (decay 0.32 s), PsyBass (Moog) defaults on G1 (49 Hz), roll pattern (bass on 16ths 2-4 of each beat). Duck: ${DUCK.depthDb} dB, ${DUCK.attackMs} ms attack, ${DUCK.releaseMs} ms release, from the kick note times, applied to the bass. Notes are placed on 128-frame blocks (at most 2.7 ms early); the duck uses the same times.`, "");
L.push("## Peaks (mono sum)", "", "| file | peak | dBFS |", "|---|---|---|", ...peaks, "");
L.push("## 30-120 Hz energy over time", "", "RMS in dBFS per 16th slot of the beat, averaged over 16 beats.", "", "| 16th | kick | bass | sum | sum ducked |", "|---|---|---|---|---|", ...slotRows, "");
L.push(`Highest 10 ms peak of 30-120 Hz energy over the whole render: sum ${fmt(shortMax(bands.sum))} dB, ducked sum ${fmt(shortMax(bands.ducked))} dB.`, "");
L.push("Bar 2, 30-120 Hz RMS per 16th (dB, rounded):", "", `| | ${Array.from({ length: 16 }, (_, k) => k + 1).join(" | ")} |`, `|---|${"---|".repeat(16)}`, ...barRows, "");
L.push("## Kick tail against the first bass 16th", "");
L.push(`The first bass note starts ${fmt(SIXTEENTH * 1000, 1)} ms after each kick. At the default decay (0.32 s) the kick is ${fmt(tail.relPeak)} dB below its own peak at that moment, and over the bass note's length its RMS is ${fmt(tail.vsBass)} dB against the bass (broadband), ${fmt(tail.vsBassLow)} dB in 30-120 Hz. Positive means the kick tail is louder than the bass; above -6 dB it counts as masking.`, "");
L.push("| kick decay s | tail vs kick peak dB | kick vs bass dB (full) | kick vs bass dB (30-120 Hz) | verdict |", "|---|---|---|---|---|", ...decayRows, "");
L.push("## Clicks at bass note starts", "", "Largest sample-to-sample step in the first 3 ms of a note, against the largest step later in the note.", "", "| signal | step at start | step later | ratio | start step / peak | |", "|---|---|---|---|---|---|", ...clickRows, "");
L.push("## What the duck does", "");
L.push(`- Lowest duck gain during any bass note: ${fmt(toDb(minGain), 2)} dB; at the start of any bass note: ${fmt(toDb(gainAtStart), 2)} dB. The duck is back at unity ${DUCK.attackMs + DUCK.releaseMs} ms after the kick, before the first bass 16th (${fmt(SIXTEENTH * 1000, 1)} ms), so it does not touch these notes.`);
L.push(`- Whole-render bass RMS change from ducking: ${fmt(dip, 2)} dB. Bass RMS in the window from 50 ms before to 70 ms after a kick: ${fmt(releaseDip, 2)} dB (this is the previous note's release tail, if any).`);
L.push(`- Sum peak: ${fmt(toDb(peak(sum)))} dBFS plain, ${fmt(toDb(peak(sumDucked)))} dBFS ducked.`, "");
const md = L.join("\n");
writeFileSync(join(repoDocs, `${date}-lowend.md`), md);
copyFileSync(join(repoDocs, `${date}-lowend.md`), join(outDir, "REPORT.md"));
console.log(md);
