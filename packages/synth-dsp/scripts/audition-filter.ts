// PsyBass filter A/B matrix: the Moog ladder (psybass-moog) against the two-stage TPT state-variable
// filter (psybass, v2), loudness-matched, for listening on the phone before M3 picks one.
//   npm run audition:filter          (from the repo root: npm run audition:filter -w packages/synth-dsp)
// Writes WAVs to /storage/emulated/0/Download/creation-studio-auditions/<date>/filter/ and a report
// to docs/synth/auditions/<date>-filter.md.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import {
  BEAT, auditionDir, bandLevelDb, cleanup, cpuPerVoice, fmt, gainBy, lufs, peak, renderNotes, spectralCentroid, today, toDb, writeWav,
  type AuditionNote,
} from "./audition-lib.ts";

const CUTOFFS = [150, 400, 1200];
const RESOS = [0.1, 0.5, 0.85];
const ENVS = [0, 1800, 5000];
const NOTES = [{ name: "G1", midi: 31 }, { name: "G2", midi: 43 }];
const TARGET_LUFS = -18;
const PEAK_CEILING = 0.9;
const SECONDS = 8 * BEAT + 0.3; // 2 bars plus the release tail

const date = today();
const outDir = join(auditionDir(date), "filter");
const repoDocs = join(dirname(fileURLToPath(import.meta.url)), "../../../docs/synth/auditions");
mkdirSync(join(outDir, "blind"), { recursive: true });
mkdirSync(repoDocs, { recursive: true });

// A seeded coin so the blind key is reproducible.
let seed = 145;
const coin = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296 < 0.5;
};

interface Row {
  index: string; cutoff: number; reso: number; env: number; note: string;
  cpu: { moog: number; tpt: number };
  peakDb: { moog: number; tpt: number };
  lufs: { moog: number; tpt: number };
  centroid: { moog: number; tpt: number };
  bandDiff: number; gainDb: { moog: number; tpt: number }; lufsDiff: number; blind: string;
}

const rows: Row[] = [];
const key: string[] = [];
let n = 0;
for (const note of NOTES) for (const cutoff of CUTOFFS) for (const reso of RESOS) for (const env of ENVS) {
  n += 1;
  const index = String(n).padStart(2, "0");
  const pattern = psyPattern({ root: note.midi, bars: 2, style: "roll", idPrefix: "aud" });
  const notes: AuditionNote[] = pattern.bass.map((b) => ({ start: b.start * BEAT, duration: b.duration * BEAT, pitch: b.pitch, velocity: b.velocity }));
  const params = { cutoff, reso, env_amount: env };

  const raw = { moog: (await renderNotes("psybass-moog", notes, SECONDS, params))[0]!, tpt: (await renderNotes("psybass", notes, SECONDS, params))[0]! };
  const rawLufs = { moog: lufs(raw.moog), tpt: lufs(raw.tpt) };
  // Static gain to the target; if either would pass the ceiling, both come down together.
  let gm = 10 ** ((TARGET_LUFS - rawLufs.moog) / 20), gt = 10 ** ((TARGET_LUFS - rawLufs.tpt) / 20);
  const over = Math.max(peak(raw.moog) * gm, peak(raw.tpt) * gt) / PEAK_CEILING;
  if (over > 1) { gm /= over; gt /= over; }
  const out = { moog: gainBy(raw.moog, gm), tpt: gainBy(raw.tpt, gt) };
  const finalLufs = { moog: lufs(out.moog), tpt: lufs(out.tpt) };
  const lufsDiff = finalLufs.tpt - finalLufs.moog;
  if (Math.abs(lufsDiff) > 0.5) console.warn(`${index}: loudness match off by ${lufsDiff.toFixed(2)} LU`);

  const tag = `c${cutoff}-r${reso}-e${env}-${note.name}`;
  writeWav(join(outDir, `${index}-moog-${tag}.wav`), [out.moog]);
  writeWav(join(outDir, `${index}-tpt-${tag}.wav`), [out.tpt]);
  const aIsMoog = coin();
  writeWav(join(outDir, "blind", `blind-${index}-A.wav`), [aIsMoog ? out.moog : out.tpt]);
  writeWav(join(outDir, "blind", `blind-${index}-B.wav`), [aIsMoog ? out.tpt : out.moog]);
  key.push(`| ${index} | ${aIsMoog ? "Moog" : "TPT"} | ${aIsMoog ? "TPT" : "Moog"} | ${note.name} | ${cutoff} | ${reso} | ${env} |`);

  const cpu = { moog: await cpuPerVoice("psybass-moog", params), tpt: await cpuPerVoice("psybass", params) };
  rows.push({
    index, cutoff, reso, env, note: note.name, cpu,
    peakDb: { moog: toDb(peak(out.moog)), tpt: toDb(peak(out.tpt)) },
    lufs: finalLufs,
    centroid: { moog: spectralCentroid(out.moog), tpt: spectralCentroid(out.tpt) },
    bandDiff: bandLevelDb(out.tpt) - bandLevelDb(out.moog),
    gainDb: { moog: 20 * Math.log10(gm), tpt: 20 * Math.log10(gt) },
    lufsDiff,
    blind: aIsMoog ? "A=Moog" : "A=TPT",
  });
  process.stdout.write(`\r${index}/54`);
}
console.log("");

writeFileSync(join(outDir, "blind", "KEY.md"), [
  "# Blind key (do not open before listening)",
  "",
  "Files `blind-<n>-A.wav` and `blind-<n>-B.wav` are the same phrase through the two filters, loudness-matched.",
  "",
  "| pair | A is | B is | note | cutoff Hz | reso | env_amount Hz |",
  "|---|---|---|---|---|---|---|",
  ...key,
  "",
].join("\n"));

const mean = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0) / rows.length;
const cpuM = mean((r) => r.cpu.moog), cpuT = mean((r) => r.cpu.tpt);
const byBand = [...rows].sort((a, b) => Math.abs(b.bandDiff) - Math.abs(a.bandDiff));
const byCentroid = [...rows].sort((a, b) => Math.abs(b.centroid.tpt - b.centroid.moog) - Math.abs(a.centroid.tpt - a.centroid.moog));
const desc = (r: Row) => `#${r.index} (${r.note}, cutoff ${r.cutoff} Hz, reso ${r.reso}, env ${r.env} Hz)`;
const groupMean = (pick: (r: Row) => boolean, f: (r: Row) => number) => {
  const g = rows.filter(pick);
  return g.reduce((s, r) => s + f(r), 0) / g.length;
};

const lines: string[] = [];
lines.push(`# PsyBass filter audition, ${date}`, "");
lines.push(`WAVs (mono, 16-bit, 48 kHz, 2 bars of the rolling bass at 145 BPM, no kick): \`${outDir}/\``);
lines.push("Named `<index>-<moog|tpt>-c<cutoff>-r<reso>-e<env>-<note>.wav`. Blind pairs in `blind/` (`blind-<n>-A.wav`, `-B.wav`), key in `blind/KEY.md`.");
lines.push("", `Each pair is loudness-matched to ${TARGET_LUFS} LUFS integrated (ffmpeg ebur128, one static gain per file, both lowered together if a peak would pass ${PEAK_CEILING}). Largest remaining difference in a pair: ${fmt(Math.max(...rows.map((r) => Math.abs(r.lufsDiff))), 1)} LU.`);
lines.push("", "Moog = `psybass-moog` (ve.moog_vcf_2bn). TPT = `psybass` (v2) (two TPT SVF low-pass stages, Pade tan; reso mapped to damping sqrt(1 - reso), see the header of `psybass-tpt.dsp`). Both use the module defaults except cutoff, reso and env_amount.", "");
lines.push("## Cost", "");
lines.push(`Mean over all 54 renders, 4 held voices, 10 s render after 2 s warm-up (Node, one core, this phone): Moog **${fmt(cpuM, 2)} %** of a core per voice, TPT **${fmt(cpuT, 2)} %** per voice (${fmt(cpuM / cpuT, 1)}x cheaper). LABS 19 measured 2.57 % and 0.92 %.`, "");
lines.push("## Plain-English notes", "");
lines.push(`- Low band (30-120 Hz) level, TPT minus Moog, after loudness matching: mean ${fmt(mean((r) => r.bandDiff), 1)} dB. Biggest gaps: ${byBand.slice(0, 3).map((r) => `${desc(r)} ${fmt(r.bandDiff, 1)} dB`).join("; ")}.`);
lines.push(`- Brightness (spectral centroid), TPT minus Moog: mean ${fmt(mean((r) => r.centroid.tpt - r.centroid.moog), 0)} Hz. Biggest gaps: ${byCentroid.slice(0, 3).map((r) => `${desc(r)} ${fmt(r.centroid.tpt - r.centroid.moog, 0)} Hz`).join("; ")}.`);
lines.push(`- By resonance, mean band difference (dB) and centroid difference (Hz), TPT minus Moog: ${RESOS.map((x) => `reso ${x}: ${fmt(groupMean((r) => r.reso === x, (r) => r.bandDiff), 1)} dB, ${fmt(groupMean((r) => r.reso === x, (r) => r.centroid.tpt - r.centroid.moog), 0)} Hz`).join("; ")}.`);
lines.push(`- By envelope depth: ${ENVS.map((x) => `env ${x}: ${fmt(groupMean((r) => r.env === x, (r) => r.bandDiff), 1)} dB, ${fmt(groupMean((r) => r.env === x, (r) => r.centroid.tpt - r.centroid.moog), 0)} Hz`).join("; ")}.`);
lines.push(`- By cutoff: ${CUTOFFS.map((x) => `${x} Hz: ${fmt(groupMean((r) => r.cutoff === x, (r) => r.bandDiff), 1)} dB, ${fmt(groupMean((r) => r.cutoff === x, (r) => r.centroid.tpt - r.centroid.moog), 0)} Hz`).join("; ")}.`);
const rawDiff = (r: Row) => r.gainDb.moog - r.gainDb.tpt; // how much louder TPT is before matching
lines.push(`- Level BEFORE matching (TPT louder than Moog by, dB, mean): ${RESOS.map((x) => `reso ${x}: ${fmt(groupMean((r) => r.reso === x, rawDiff), 1)}`).join("; ")}. The ladder loses passband (bass) level as resonance rises; the cascade does not. Presets moved from Moog to TPT need a level trim that depends on reso (or the mapping needs a compensation gain, about -${fmt(groupMean((r) => r.reso === 0.85, rawDiff), 0)} dB at reso 0.85).`);
lines.push("- The numbers say where to listen first; only the ears decide. Start with the blind pairs at the rows named above, then the high-reso rows where a ladder and a cascade resonate differently.", "");
lines.push("## Matrix", "");
lines.push("| # | note | cutoff | reso | env | CPU % Moog | CPU % TPT | peak dB Moog | peak dB TPT | LUFS Moog | LUFS TPT | centroid Hz Moog | centroid Hz TPT | 30-120 Hz TPT-Moog dB | gain dB Moog | gain dB TPT |");
lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  lines.push(`| ${r.index} | ${r.note} | ${r.cutoff} | ${r.reso} | ${r.env} | ${fmt(r.cpu.moog, 2)} | ${fmt(r.cpu.tpt, 2)} | ${fmt(r.peakDb.moog)} | ${fmt(r.peakDb.tpt)} | ${fmt(r.lufs.moog)} | ${fmt(r.lufs.tpt)} | ${fmt(r.centroid.moog, 0)} | ${fmt(r.centroid.tpt, 0)} | ${fmt(r.bandDiff)} | ${fmt(r.gainDb.moog)} | ${fmt(r.gainDb.tpt)} |`);
}
lines.push("");
const md = lines.join("\n");
writeFileSync(join(repoDocs, `${date}-filter.md`), md);
copyFileSync(join(repoDocs, `${date}-filter.md`), join(outDir, "REPORT.md"));
cleanup();
console.log(`report: docs/synth/auditions/${date}-filter.md\nwavs: ${outDir}`);
