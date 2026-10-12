// Full song export (task A18): the arranged song to a WAV (24 bit) and an MP3 (320 kbps CBR), one WAV per channel and return (stems), and a MIDI file, into one
// folder, with a sidecar that says exactly what was rendered. The page's Export view and `studio song export` call `exportSong`.
//
//   audio    `renderSongToFile` at 48 kHz, 24 bit with triangular dither, from the first beat (or `fromBar`) to the end of the last block (or `toBar`) plus a tail
//            (default 2 s) so reverbs and releases are not cut. The render is the engine's: controls, macros and modulation blocks are in it.
//   level    NEVER normalised and never limited here beyond what the song's own master chain does. The sample peak and the true peak (ffmpeg's ebur128, 4x oversampled)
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
  midi?: boolean;
  /** Beats; or bars counted from 1 (`fromBar` is the start of that bar, `toBar` the end of that bar). Bars win over beats. */
  from?: number;
  to?: number;
  fromBar?: number;
  toBar?: number;
  /** Seconds of tail after the end (default 2). */
  tailSeconds?: number;
  sampleRate?: number;
  resolveSample?: SampleResolver;
};

export type ExportedFile = { kind: "wav" | "mp3" | "stem" | "midi" | "readme" | "sidecar"; file: string; detail?: string };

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
  const settings = { from, to, sampleRate: o.sampleRate ?? 48000, tailSeconds: o.tailSeconds ?? 2 };
  const base = { from, to, sampleRate: settings.sampleRate, tailSeconds: settings.tailSeconds, ...(o.resolveSample ? { resolveSample: o.resolveSample } : {}) };
  const identity = renderIdentity(song, { ...base, format: "s24" });
  let peakDb: number | null = null, truePeakDb: number | null = null, mp3TruePeakDb: number | null = null, seconds = 0, stemFiles: StemFile[] = [];

  progress(0.05);
  if (wav || mp3 || stems) {
    const wavFile = path.join(dir, `${name}.wav`);
    const r = renderSongToFile(song, wavFile, { ...base, format: "s24", ...(stems ? { stems: { dir: path.join(dir, "stems") } } : {}) });
    progress(0.55);
    seconds = r.seconds; peakDb = r.peakDb; stemFiles = r.stems;
    truePeakDb = (await measureFile(wavFile)).truePeakDb;
    if (peakDb >= 0) warnings.push(`The mix clips: its peak is ${peakDb.toFixed(2)} dBFS. Nothing was normalised or limited; lower the master or a channel, or add a limiter, and export again.`);
    else if (truePeakDb > -0.1) warnings.push(`The mix's true peak is ${truePeakDb.toFixed(2)} dBTP, above -0.1: converting it (to MP3, say) can clip.`);
    if (wav) files.push({ kind: "wav", file: wavFile, detail: `24 bit, ${settings.sampleRate} Hz, peak ${peakDb.toFixed(2)} dBFS, true peak ${truePeakDb.toFixed(2)} dBTP` });
    progress(0.65);
    if (mp3) {
      const mp3File = path.join(dir, `${name}.mp3`);
      const t = await transcode(wavFile, mp3File, { format: "mp3", sampleRate: 48000, bitrateKbps: 320 });
      mp3TruePeakDb = t.measured.truePeakAfter;
      if (mp3TruePeakDb > 0) warnings.push(`The MP3 decodes to a true peak of ${mp3TruePeakDb.toFixed(2)} dBTP: the encoder overshot the WAV. Lower the master by a dB for the MP3.`);
      files.push({ kind: "mp3", file: mp3File, detail: `320 kbps CBR, decoded true peak ${mp3TruePeakDb.toFixed(2)} dBTP` });
    }
    progress(0.8);
    if (!wav) fs.rmSync(wavFile, { force: true }); // the 24 bit file was only the source of the MP3 or the stems' companion
    if (stems) {
      for (const s of stemFiles) files.push({ kind: "stem", file: s.file, detail: `${s.kind} ${s.name}, peak ${s.peakDb.toFixed(2)} dBFS` });
      const readme = path.join(dir, "stems", "README.txt");
      fs.writeFileSync(readme, stemsReadme(song, stemFiles, settings));
      files.push({ kind: "readme", file: readme });
      if (!wav) { /* the master stem is the mix itself */ }
    }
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
  const result: ExportResult = { dir, files, from, to, seconds, peakDb, truePeakDb, mp3TruePeakDb, warnings, identity, stems: stemFiles, ...(midiInfo ? { midi: midiInfo } : {}) };
  fs.writeFileSync(sidecar, JSON.stringify({
    song: { id: song.id, title: song.title, revision: song.revision, tempo: song.tempo[0]!.bpm },
    engineVersion: ENGINE_VERSION, identity, settings: { ...settings, format: "s24", mp3: mp3 ? "320 kbps CBR" : undefined },
    seconds, peakDb, truePeakDb, mp3TruePeakDb, warnings,
    files: files.map((f) => ({ kind: f.kind, file: path.relative(dir, f.file), ...(f.detail ? { detail: f.detail } : {}) })),
  }, null, 2) + "\n");
  files.push({ kind: "sidecar", file: sidecar });
  progress(1);
  return result;
}

function stemsReadme(song: Song, stems: StemFile[], s: { from: number; to: number; sampleRate: number }): string {
  const sec = (beats: number) => secondsAt(song.tempo, beats).toFixed(3);
  return [
    `Stems of "${song.title}" (song ${song.id}, revision ${song.revision})`,
    "",
    `All files are ${s.sampleRate} Hz, 24 bit stereo WAV, the same length, and start on the same sample: the arrangement's beat ${s.from} (second ${sec(s.from)} of the song). Drop them all at bar 1 of a DAW project at the song's tempo and they line up.`,
    "",
    "What each one is:",
    "  channel   one instrument or audio channel after its own inserts and its fader, pan and mute (and the duck, if it has one). The channel's SENDS are not in it.",
    "  return    one return bus (reverb, delay...) after its own inserts: the wet part of the channels that send to it.",
    "  master    the whole mix after the master chain (limiter and so on): the same as the full mix WAV, at this level.",
    "",
    "Latency: every path is delayed to the slowest one inside the engine, and the files start after that delay, so nothing is late. Stems are taken BEFORE the master chain (its look-ahead",
    "delays only the master), so the master stem is skipped by the extra look-ahead and still lines up.",
    "The master limiter (and any insert on a group bus or the master) is NOT in the channel and return stems: summing the channel and return stems gives the mix before the master chain,",
    "which is what you want to feed your own limiter. Group buses are not stems (their children are); an insert on a group bus is missing from the stems.",
    "No stem is normalised. A stem that clips (see the sidecar) was that loud in the engine.",
    "",
    "Files:",
    ...stems.map((x) => `  ${path.basename(x.file)}  (${x.kind}: ${x.name}, peak ${x.peakDb.toFixed(2)} dBFS)`),
    "",
  ].join("\n");
}
