// `studio song export`: the render, its file list, and the release report as plain lines (integrated LUFS, true peak and loudness range against the streaming targets).
import { releaseReport } from "@creation-studio/analysis";
import { prepareCanvasSong, closeCanvasCompiler, resolveLoudnessTarget } from "@creation-studio/synth/node";
import type { Song } from "@creation-studio/synth";
import type { ExportOptions, ExportResult, LoudnessTargetInput, ReleaseSummary } from "@creation-studio/synth/node";

type Node = { getSong: (id: string) => Song; exportSong: (song: Song, o: ExportOptions) => Promise<ExportResult> };

/** The release report in plain words, one line per fact; silence is said, never a number. */
export function releaseLines(r: ReleaseSummary): string[] {
  const t = r.targets, name = r.profile ?? "streaming";
  const lufs = r.integratedLufs === null ? "silent" : `${r.integratedLufs.toFixed(1)} LUFS (${name} target ${t.lufs} LUFS${r.lufsOverTarget === null ? "" : r.lufsOverTarget === 0 ? ", on target" : `, ${Math.abs(r.lufsOverTarget).toFixed(1)} LU ${r.lufsOverTarget > 0 ? "louder" : "quieter"}`})`;
  const peak = r.truePeakDb === null ? "silent" : `${r.truePeakDb.toFixed(1)} dBTP (limit ${t.truePeakDb} dBTP, ${r.truePeakOk ? "ok" : "over"})`;
  return ["Release report", `  integrated loudness  ${lufs}`, `  true peak            ${peak}`, `  loudness range       ${r.loudnessRange === null ? "silent" : `${r.loudnessRange.toFixed(1)} LU`}`];
}

/** The text `studio song export` prints for a result. */
export function exportLines(r: ExportResult): string[] {
  return [
    `Exported to ${r.dir} (beats ${r.from}-${r.to}, ${r.seconds.toFixed(1)} s)`,
    ...r.files.map((f) => `  ${f.kind.padEnd(7)} ${f.file.slice(r.dir.length + 1)}${f.detail ? `  ${f.detail}` : ""}`),
    ...(r.report ? releaseLines(r.report) : []),
    ...(r.guard ? [`the guard reduced ${r.guard.peaks} peaks, max ${r.guard.maxDb.toFixed(2)} dB`] : []),
    ...r.warnings.map((w) => `WARNING: ${w}`),
  ];
}

/** Export a song with the analysis package's `releaseReport` measuring the mix (so the result carries the report, like the server's). */
export async function exportWithReport(node: Node, id: string, options: ExportOptions, measure: typeof releaseReport = releaseReport): Promise<ExportResult> {
  let prepared: Song;
  try { prepared = await prepareCanvasSong(node.getSong(id)); } finally { await closeCanvasCompiler(); }
  return node.exportSong(prepared, { ...options, releaseReport: measure });
}

/** `--target` as an export option: a profile id (streaming, club), or custom as `<lufs>,<truePeakDb>` (for example `-10,-1`). Out-of-bounds custom values are refused with the same words as the export. */
export function exportTargetOption(target?: string): { target?: LoudnessTargetInput } {
  if (target === undefined) return {};
  if (target === "streaming" || target === "club") return { target };
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(target.trim());
  if (!m) throw new Error(`--target must be streaming, club or <lufs>,<truePeakDb> (for example -10,-1), not "${target}".`);
  const custom = { lufs: Number(m[1]), truePeakDb: Number(m[2]) };
  resolveLoudnessTarget(custom);
  return { target: custom };
}

/** `--format` and `--rate` as export options, with the same validation as the Export sheet (s16, s24 or f32; 44100 or 48000). */
export function exportFormatOptions(format?: string, rate?: string): Pick<ExportOptions, "format" | "sampleRate"> {
  const out: Pick<ExportOptions, "format" | "sampleRate"> = {};
  if (format !== undefined) {
    if (format !== "s16" && format !== "s24" && format !== "f32") throw new Error(`--format must be s16, s24 or f32, not "${format}".`);
    out.format = format;
  }
  if (rate !== undefined) {
    if (rate !== "44100" && rate !== "48000") throw new Error(`--rate must be 44100 or 48000, not "${rate}".`);
    out.sampleRate = Number(rate);
  }
  return out;
}
