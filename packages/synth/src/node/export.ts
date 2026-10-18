// Full song export (task A18): the arranged song to a WAV (24 bit) and an MP3 (320 kbps CBR), one WAV per channel and return (stems), and a MIDI file, into one
// folder, with a sidecar that says exactly what was rendered. The page's Export view and `studio song export` call `exportSong`.
//
//   audio    `renderSongToFile` at 48 kHz, 24 bit with triangular dither, from the first beat (or `fromBar`) to the end of the last block (or `toBar`) plus a tail
//            (default 2 s) so reverbs and releases are not cut. The render is the engine's: controls, macros and modulation blocks are in it.
//   level    NEVER normalised; the master chain and engine output guard determine the mix level. The sample peak and the true peak (ffmpeg's ebur128, 4x oversampled)
//            are reported, with a warning when the render clips (peak at or above 0 dBFS, or a true peak above -0.1 dBTP); the MP3's decoded true peak is reported too
//            (an MP3 can overshoot its source by a fraction of a dB).
//   stems    see `renderSongToFile`: channels and return buses before the master chain, the master after it, all the same length, sample-aligned.
//   midi     `songToMidi` (midi/export.ts).
//   sidecar  `<name>.export.json`: song id and revision, engine version, the render identity (the cache key of renders), the settings, the peaks and every file.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { dataDir, transcode } from "@creation-studio/core";
import { songToMidi } from "../midi/export.ts";
import type { Song } from "../schema/song.ts";
import { secondsAt } from "../time.ts";
import { unroll } from "../unroll.ts";
import { ENGINE_VERSION, renderIdentity, renderSongToFile, type StemFile } from "./render.ts";
import type { SampleResolver } from "./faust.ts";

const run = promisify(execFile);

export type ExportOptions = {
  /** The folder the files go into (created). Default: `defaultExportDir(song)`. */
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
  outDir?: string;
  /** The files' base name (default: the song's title as a slug). */
  name?: string;
  wav?: boolean;
  mp3?: boolean;
  stems?: boolean;
  stemMode?: "tracks" | "groups" | "reference";
  midi?: boolean;
  /** Beats; or bars counted from 1 (`fromBar` is the start of that bar, `toBar` the end of that bar). Bars win over beats. */
  from?: number;
  to?: number;
  fromBar?: number;
  toBar?: number;
  /** Seconds of tail after the end (default 2). */
  tailSeconds?: number;
  /** 44100 or 48000 (the engine renders at 48000; another rate is converted with ffmpeg's soxr). */
  sampleRate?: number;
  /** The WAV's sample format: "s16" (16 bit, dithered), "s24" (default) or "f32" (32 bit float). */
  format?: "s16" | "s24" | "f32";
  resolveSample?: SampleResolver;
  /** The loudness target the report compares against: a profile id or `{ lufs, truePeakDb }` (default streaming). */
  target?: LoudnessTargetInput;
  /** Measures the finished mix (the server passes `releaseReport` from the analysis package, which this package does not depend on). */
  releaseReport?: ReleaseReportFn;
};

export type ExportedFile = { kind: "wav" | "mp3" | "stem" | "midi" | "readme" | "sidecar" | "report" | "routing"; file: string; detail?: string };

/** The rate the engine renders at; any other export rate is a conversion of the render. */
export const ENGINE_RATE = 48000;

/** The plain targets of the release report: what streaming services normalise to. */
export const STREAMING_TARGETS = { lufs: -14, truePeakDb: -1 } as const;

export type LoudnessProfileId = "streaming" | "club" | "custom";
export type LoudnessTarget = { lufs: number; truePeakDb: number };
/** The loudness goals a producer can compare a master against. The report only measures; the profile is the yardstick. */
export const LOUDNESS_PROFILES: Record<Exclude<LoudnessProfileId, "custom">, { id: LoudnessProfileId; label: string; description: string } & LoudnessTarget> = {
  streaming: { id: "streaming", label: "Streaming", lufs: STREAMING_TARGETS.lufs, truePeakDb: STREAMING_TARGETS.truePeakDb, description: "What streaming services normalise to: -14 LUFS, true peak -1 dBTP." },
  club: { id: "club", label: "Club", lufs: -8, truePeakDb: -0.5, description: "A club master: -8 LUFS, true peak -0.5 dBTP. A starting point to confirm by ear, not a standard." },
};
/** The bounds of a custom target. */
export const CUSTOM_LOUDNESS_BOUNDS = { lufs: { min: -24, max: -4 }, truePeakDb: { min: -3, max: 0 } } as const;
export const DEFAULT_LOUDNESS_PROFILE: LoudnessProfileId = "streaming";

/** What the caller asks for: a profile id, or `{ lufs, truePeakDb }` (a custom target). */
export type LoudnessTargetInput = LoudnessProfileId | "custom" | { lufs: number; truePeakDb: number };

/** The profile id and numbers of a target request; undefined means streaming. Throws a plain message when a custom target is out of bounds. */
export function resolveLoudnessTarget(input?: LoudnessTargetInput): { profile: LoudnessProfileId } & LoudnessTarget {
  if (input === undefined || input === "streaming") return { profile: "streaming", lufs: STREAMING_TARGETS.lufs, truePeakDb: STREAMING_TARGETS.truePeakDb };
  if (input === "club") return { profile: "club", lufs: LOUDNESS_PROFILES.club.lufs, truePeakDb: LOUDNESS_PROFILES.club.truePeakDb };
  if (input === "custom") throw new Error("A custom loudness target needs lufs and truePeakDb.");
  const { lufs, truePeakDb } = input, b = CUSTOM_LOUDNESS_BOUNDS;
  if (!Number.isFinite(lufs) || lufs < b.lufs.min || lufs > b.lufs.max) throw new Error(`The custom loudness target must be between ${b.lufs.min} and ${b.lufs.max} LUFS.`);
  if (!Number.isFinite(truePeakDb) || truePeakDb < b.truePeakDb.min || truePeakDb > b.truePeakDb.max) throw new Error(`The custom true peak must be between ${b.truePeakDb.min} and ${b.truePeakDb.max} dBTP.`);
  return { profile: "custom", lufs, truePeakDb };
}

/** The fields of the analysis package's `releaseReport` that the export uses. */
export type ReleaseMeasure = { integratedLufs: number; loudnessRange: number; truePeakDb: number; samplePeakDb: number; shortTermMaxLufs?: number; durationSeconds?: number };
export type ReleaseReportFn = (file: string) => Promise<ReleaseMeasure>;

/** The release report as saved and sent: finite numbers or null (silence), with the streaming targets and how far the mix is from them. */
export type ReleaseSummary = {
  integratedLufs: number | null; truePeakDb: number | null; loudnessRange: number | null;
  /** The numbers measured against (streaming unless a profile was chosen). */
  targets: LoudnessTarget;
  /** Which profile the targets came from; reports saved before profiles existed have none (read as streaming). */
  profile?: LoudnessProfileId;
  /** Integrated loudness minus the target: positive is louder than the target. */
  lufsOverTarget: number | null;
  /** True peak is at or under the target. */
  truePeakOk: boolean | null;
};

const finite = (n: number) => (Number.isFinite(n) ? n : null);
export function releaseSummary(m: ReleaseMeasure, target?: LoudnessTargetInput): ReleaseSummary {
  const t = resolveLoudnessTarget(target);
  const lufs = finite(m.integratedLufs), peak = finite(m.truePeakDb);
  return {
    integratedLufs: lufs, truePeakDb: peak, loudnessRange: finite(m.loudnessRange), targets: { lufs: t.lufs, truePeakDb: t.truePeakDb }, profile: t.profile,
    lufsOverTarget: lufs === null ? null : Math.round((lufs - t.lufs) * 10) / 10,
    truePeakOk: peak === null ? null : peak <= t.truePeakDb,
  };
}

const FORMAT_LABEL = { s16: "16 bit", s24: "24 bit", f32: "32 bit float" } as const;
const CODEC = { s16: "pcm_s16le", s24: "pcm_s24le", f32: "pcm_f32le" } as const;

/** The ffmpeg arguments that convert `input` to `rate` Hz and `format` with soxr (16 bit gets triangular dither). */
export function convertArgs(input: string, output: string, rate: number, format: "s16" | "s24" | "f32"): string[] {
  return ["-v", "error", "-y", "-i", input, "-af", `aresample=resampler=soxr:precision=28${format === "s16" ? ":dither_method=triangular" : ""}`, "-ar", String(rate), "-c:a", CODEC[format], "-f", "wav", output];
}

/** Convert a WAV in place (through a temporary file next to it). */
async function convertInPlace(file: string, rate: number, format: "s16" | "s24" | "f32") {
  const tmp = `${file}.convert.wav`;
  await run("ffmpeg", convertArgs(file, tmp, rate, format));
  fs.renameSync(tmp, file);
}

export type ExportResult = {
  dir: string;
  files: ExportedFile[];
  /** Beats rendered and the length of the audio in seconds (tail included). */
  from: number;
  to: number;
  seconds: number;
  /** Sample peak (dBFS) and true peak (dBTP) of the mix; -Infinity for silence. Null when no WAV or MP3 was made. */
  peakDb: number | null;
  truePeakDb: number | null;
  /** The decoded true peak of the MP3. */
  mp3TruePeakDb: number | null;
  /** The release report of the mix (loudness, true peak, range, streaming targets); absent when no WAV, MP3 or stems were made or no measurer was given. */
  report?: ReleaseSummary;
  guard?: { peaks: number; maxDb: number };
  stemSum?: { residualPeak: number; residualPeakDb: number };
  warnings: string[];
  identity: string;
  stems: StemFile[];
  midi?: { tracks: { name: string; channel: number; notes: number; kind: string }[] };
};

/** `<data>/renders/<song id>`: where an export goes when nobody says. */
export const defaultExportDir = (song: Pick<Song, "id">) => path.join(dataDir, "renders", song.id);

/** The beat at which bar `bar` (counted from 1) starts, by the song's meter map (a whole number of bars in each stretch, as the engine counts them). */
export function barToBeat(song: Pick<Song, "meter">, bar: number): number {
  let remaining = Math.max(0, bar - 1);
  const m = song.meter;
  for (let k = 0; k < m.length; k++) {
    const pt = m[k]!, len = (pt.numerator * 4) / pt.denominator, next = m[k + 1]?.beat;
    const bars = next === undefined ? Infinity : Math.floor((next - pt.beat) / len);
    if (remaining < bars) return pt.beat + remaining * len;
    remaining -= bars;
  }
  return 0;
}

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "song";

/** Sample-rate-independent loudness figures of a file by ffmpeg's ebur128 (true peak with 4x oversampling). */
export async function measureFile(file: string): Promise<{ lufs: number; truePeakDb: number }> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const lufs = /Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+|-inf) LUFS/.exec(stderr), peak = /True peak:\s*\n\s*Peak:\s*(-?[\d.]+|-inf) dBFS/.exec(stderr);
  const n = (m: RegExpExecArray | null) => (m ? Number(m[1]!.replace("-inf", "-Infinity")) : -Infinity);
  return { lufs: n(lufs), truePeakDb: n(peak) };
}

export async function exportSong(song: Song, o: ExportOptions = {}): Promise<ExportResult> {
  const progress = (value: number) => { o.signal?.throwIfAborted(); o.onProgress?.(value); };
  progress(0);
  resolveLoudnessTarget(o.target); // a bad custom target is refused before anything renders
  const stemMode = o.stemMode ?? "tracks";
  if (!["tracks", "groups", "reference"].includes(stemMode)) throw new Error("stemMode must be tracks, groups or reference.");
  const wantAny = o.wav || o.mp3 || o.stems || o.midi;
  const wav = o.wav ?? !wantAny, mp3 = !!o.mp3, stems = !!o.stems, midi = !!o.midi;
  const linear: Song = { ...song, loop: { ...song.loop, enabled: false } };
  const end = unroll(linear).endBeat;
  const from = o.fromBar !== undefined ? barToBeat(song, o.fromBar) : (o.from ?? 0);
  const to = o.toBar !== undefined ? barToBeat(song, o.toBar + 1) : (o.to ?? end);
  if (!(to > from)) throw new Error("Nothing to export: the song has no blocks in that range.");
  const dir = o.outDir ?? defaultExportDir(song), name = o.name ?? slug(song.title);
  fs.mkdirSync(dir, { recursive: true });
  const files: ExportedFile[] = [], warnings: string[] = [];
  const fmt = o.format ?? "s24", rate = o.sampleRate ?? ENGINE_RATE, convert = rate !== ENGINE_RATE;
  if (rate !== 44100 && rate !== 48000) throw new Error("The sample rate must be 44100 or 48000.");
  const settings = { from, to, sampleRate: rate, tailSeconds: o.tailSeconds ?? 2 };
  // The engine renders at its own rate; a converted export renders in 32 bit float and converts once at the end (stems too, so all files line up).
  const base = { from, to, sampleRate: ENGINE_RATE, tailSeconds: settings.tailSeconds, ...(o.resolveSample ? { resolveSample: o.resolveSample } : {}) };
  const identity = renderIdentity(song, { ...base, format: fmt });
  let report: ReleaseSummary | undefined;
  let outputGuard: ReturnType<typeof renderSongToFile>["outputGuard"] | undefined;
  let guard: ExportResult["guard"], stemSum: ExportResult["stemSum"];
  let peakDb: number | null = null, truePeakDb: number | null = null, mp3TruePeakDb: number | null = null, seconds = 0, stemFiles: StemFile[] = [];

  progress(0.05);
  if (wav || mp3 || stems) {
    const wavFile = path.join(dir, `${name}.wav`);
    const r = renderSongToFile(song, wavFile, { ...base, format: convert ? "f32" : fmt, ...(stems ? { stems: { dir: path.join(dir, "stems"), mode: stemMode } } : {}) });
    if ("guard" in r) {
      const g = r.guard;
      if (g && typeof g === "object" && "peaks" in g && typeof g.peaks === "number" && "maxDb" in g && typeof g.maxDb === "number") guard = { peaks: g.peaks, maxDb: g.maxDb };
    }
    outputGuard = r.outputGuard;
    stemSum = r.stemSum;
    if (stemSum && stemSum.residualPeakDb > -90) warnings.push(`Stem sum residual is ${stemSum.residualPeakDb.toFixed(2)} dBFS, above -90 dBFS. Check the group handoff before approving it.`);
    if (stems) warnings.push(...returnRoutingWarnings(song));
    progress(0.55);
    seconds = r.seconds; peakDb = r.peakDb; stemFiles = r.stems;
    if (convert) {
      await convertInPlace(wavFile, rate, fmt);
      for (const x of stemFiles) await convertInPlace(x.file, rate, fmt);
    }
    if (o.releaseReport) {
      const measured = await o.releaseReport(wavFile);
      report = releaseSummary(measured, o.target);
      if (convert) peakDb = measured.samplePeakDb;
    }
    truePeakDb = (await measureFile(wavFile)).truePeakDb;
    if (peakDb >= 0) warnings.push(`The mix clips: its peak is ${peakDb.toFixed(2)} dBFS. Nothing was normalised; lower the master or a channel and check the master chain and output guard before exporting again.`);
    else {
      // The chosen profile's ceiling (Grok, 2026-10-14): a club or custom report and this warning must agree.
      const ceiling = report?.targets.truePeakDb ?? resolveLoudnessTarget(o.target).truePeakDb;
      if (truePeakDb > ceiling) warnings.push(`The mix's true peak is ${truePeakDb.toFixed(2)} dBTP, above the ${ceiling} dBTP ceiling: converting it (to MP3, say) can clip.`);
    }
    if (wav) files.push({ kind: "wav", file: wavFile, detail: `${FORMAT_LABEL[fmt]}, ${rate} Hz, peak ${peakDb.toFixed(2)} dBFS, true peak ${truePeakDb.toFixed(2)} dBTP` });
    progress(0.65);
    if (mp3) {
      const mp3File = path.join(dir, `${name}.mp3`);
      const t = await transcode(wavFile, mp3File, { format: "mp3", sampleRate: rate, bitrateKbps: 320 });
      mp3TruePeakDb = t.measured.truePeakAfter;
      if (mp3TruePeakDb > 0) warnings.push(`The MP3 decodes to a true peak of ${mp3TruePeakDb.toFixed(2)} dBTP: the encoder overshot the WAV. Lower the master by a dB for the MP3.`);
      files.push({ kind: "mp3", file: mp3File, detail: `320 kbps CBR, decoded true peak ${mp3TruePeakDb.toFixed(2)} dBTP` });
    }
    progress(0.8);
    if (!wav) fs.rmSync(wavFile, { force: true }); // the 24 bit file was only the source of the MP3 or the stems' companion
    if (stems) {
      for (const s of stemFiles) files.push({ kind: "stem", file: s.file, detail: `${s.kind} ${s.name}, peak ${s.peakDb.toFixed(2)} dBFS` });
      const readme = path.join(dir, "stems", "README.txt");
      fs.writeFileSync(readme, stemsReadme(song, stemFiles, { ...settings, format: fmt }, stemMode, outputGuard));
      if (stemMode === "tracks") {
        const routing = path.join(dir, "stems", "routing.json");
        fs.writeFileSync(routing, JSON.stringify(routingManifest(song), null, 2) + "\n");
        files.push({ kind: "routing", file: routing });
      }
      files.push({ kind: "readme", file: readme });

    }
  }
  if (report) {
    const reportFile = path.join(dir, `${name}.release-report.json`);
    fs.writeFileSync(reportFile, JSON.stringify({ ...report, ...(guard ? { guard, guardReport: guardLine(guard) } : {}) }, null, 2) + "\n");
    files.push({ kind: "report", file: reportFile, detail: reportLine(report) });
  }
  progress(0.85);
  let midiInfo: ExportResult["midi"];
  if (midi) {
    const m = songToMidi(song, { from, to });
    const midiFile = path.join(dir, `${name}.mid`), readme = path.join(dir, `${name}.midi-readme.txt`);
    fs.writeFileSync(midiFile, m.bytes);
    fs.writeFileSync(readme, m.readme);
    files.push({ kind: "midi", file: midiFile, detail: `${m.tracks.length} tracks` }, { kind: "readme", file: readme });
    midiInfo = { tracks: m.tracks };
  }
  progress(0.95);
  const sidecar = path.join(dir, `${name}.export.json`);
  const result: ExportResult = { dir, files, from, to, seconds, peakDb, truePeakDb, mp3TruePeakDb, ...(report ? { report } : {}), warnings, identity, ...(guard ? { guard } : {}), ...(stemSum ? { stemSum } : {}), stems: stemFiles, ...(midiInfo ? { midi: midiInfo } : {}) };
  fs.writeFileSync(sidecar, JSON.stringify({
    song: { id: song.id, title: song.title, revision: song.revision, tempo: song.tempo[0]!.bpm },
    engineVersion: ENGINE_VERSION, identity, settings: { ...settings, format: fmt, ...(stems ? { stemMode } : {}), mp3: mp3 ? "320 kbps CBR" : undefined },
    ...(guard ? { guard, guardReport: guardLine(guard) } : {}), ...(stemSum ? { stemSum } : {}),
    ...(stems && stemMode === "reference" ? { reference: { approved: true, revision: song.revision, master: song.master, outputGuard } } : {}),
    seconds, peakDb, truePeakDb, mp3TruePeakDb, ...(report ? { report } : {}), warnings,
    files: files.map((f) => ({ kind: f.kind, file: path.relative(dir, f.file), ...(f.detail ? { detail: f.detail } : {}) })),
  }, null, 2) + "\n");
  files.push({ kind: "sidecar", file: sidecar });
  progress(1);
  return result;
}

function reportLine(r: ReleaseSummary) {
  const f = (n: number | null, unit: string) => (n === null ? "silent" : `${n.toFixed(1)} ${unit}`);
  return `${f(r.integratedLufs, "LUFS")}, true peak ${f(r.truePeakDb, "dBTP")}, range ${f(r.loudnessRange, "LU")}`;
}

export const guardLine = (g: { peaks: number; maxDb: number }) => `the guard reduced ${g.peaks} peaks, max ${g.maxDb.toFixed(2)} dB`;

/** Keep the graph as well as the readable node list: branches and bypass matter in FL. */
export function routingManifest(song: Song) {
  const owner = (c: Song["channels"][number] | Song["buses"][number]) => ({
    id: c.id, name: c.name, output: c.output ?? "master", sends: c.sends,
    inserts: c.inserts, volDb: c.volDb, pan: c.pan, mute: c.mute,
    keys: [...("instrument" in c ? c.instrument?.nodes ?? [] : []), ...c.inserts.nodes].filter((n) => n.key).map((n) => ({ node: n.id, source: n.key })),
    ...("duckFrom" in c && c.duckFrom ? { duckFrom: c.duckFrom } : {}),
  });
  return { version: 1, song: song.id, revision: song.revision,
    tracks: song.channels.map(owner), buses: song.buses.map((b) => ({ ...owner(b), kind: b.kind })),
    master: song.master, connections: song.connections,
    rebuild: "Track inserts, fader, pan and duck are printed. Rebuild group processing and routing; returns are already printed shared FX. Do not enable sends into those printed FX again. Keys feeding printed compressors are already baked in; rebuild keys only when replacing that processing. Rebuild the master chain, automation and cables for an editable mix; compare against a reference export.",
  };
}

export function returnRoutingWarnings(song: Song): string[] {
  return [...song.channels, ...song.buses].flatMap((c) => {
    const destination = song.buses.find((b) => b.id === c.output && b.kind === "return");
    return destination ? [`${c.name} (${c.id}) outputs to return ${destination.name} (${destination.id}): in tracks mode the ${c.name} and ${destination.name} stems hold the same signal before and after return processing. Summing both double-counts it. Groups mode includes only the final master inputs.`] : [];
  });
}

function stemsReadme(song: Song, stems: StemFile[], s: { from: number; to: number; sampleRate: number; format: "s16" | "s24" | "f32" }, mode: NonNullable<ExportOptions["stemMode"]>, outputGuard: ReturnType<typeof renderSongToFile>["outputGuard"] | undefined): string {
  const description = mode === "tracks"
    ? "Editable tracks: each channel after its inserts, fader, pan, mute and duck; sends excluded. Return stems include shared FX. Group inserts are missing from these tracks. Read routing.json for every output, send, key and group insert with module id, parameters, fader and pan. " + routingManifest(song).rebuild
    : mode === "groups"
      ? "Mix-preserving groups: one stem per direct master input, including group inserts and fader, ungrouped tracks and final returns labelled FX. Intermediate buses routed onward are included downstream. Shared nonlinear FX remain shared. The sidecar checks the float sum against the master input BEFORE the master chain, before WAV quantisation. Rebuild the master chain to match the reference."
      : `Approved reference master, revision ${song.revision}: the full mix after the master chain and engine output guard. Do not sum this with other stems. Master chain: ${JSON.stringify(song.master)}. Output guard: ${JSON.stringify(outputGuard)}. The sidecar records the engine version.`;
  return [
    `Stems of "${song.title}" (song ${song.id}, revision ${song.revision}), mode: ${mode}`,
    `All files are ${s.sampleRate} Hz, ${FORMAT_LABEL[s.format]} stereo WAV, the same length, starting at beat ${s.from} (second ${secondsAt(song.tempo, s.from).toFixed(3)}). Place all at the same FL timeline position.`,
    description,
    "Each stem skips its own strip latency; all files align. No stem is normalised. Track and group stems are BEFORE the master chain. The master file is a comparison reference; never sum it with its components.",
    ...returnRoutingWarnings(song),
    "Files:", ...stems.map((x) => `  ${path.basename(x.file)} (${x.kind}: ${x.name}, peak ${x.peakDb.toFixed(2)} dBFS)`), "",
  ].join("\n");
}
