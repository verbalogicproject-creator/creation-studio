// The listening report (AL0): what a take or a song render sounds like, as measured numbers and nothing
// else. Everything here is made from tools we already run (our own DSP in analyze(), releaseReport, ffmpeg
// ebur128 and aspectralstats); no model, no cloud, nothing that spends. `measured` is kept apart from any
// judged part (AL0 has none), so a later judged block cannot be mistaken for a measurement.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { assetPath, dataDir, getAsset } from "@creation-studio/core";
import { analyze, type Analysis } from "./index.ts";
import { releaseReport } from "./report.ts";

const run = promisify(execFile);

export type ListenInput = { file: string } | { asset: string } | { song: string; fromBar?: number; toBar?: number };
export type ListenOptions = {
  detail?: "summary" | "bars";
  /** Override the measured tempo grid (a test, or a tempo you know). Beats per bar default to 4. */
  bpm?: number;
  beatsPerBar?: number;
};

export type ListenEvent = { kind: "drop" | "fall" | "silence" | "brighter" | "darker"; bar: number; atSeconds: number; text: string };

export type ListenBar = {
  bar: number;
  startSeconds: number;
  lengthSeconds: number;
  /** Short-term loudness (3 s window) at the end of the bar (null in the first 3 s). */
  lufsS: number | null;
  /** Mean momentary loudness (400 ms windows) over the bar, floored at -70; the series the events are made from. */
  lufsM: number | null;
  centroidHz: number | null;
  flatness: number | null;
  rolloffHz: number | null;
  flux: number | null;
  events: ListenEvent[];
};

export type ListenProvenance = { block: string; tool: string; version: string | null; licence: string };

export type ListenReport = {
  schema: "listen.report/v1";
  source: { kind: "file" | "asset" | "song"; ref: string; fromBar?: number; toBar?: number };
  /** Every measured field name carries its unit or is listed here. */
  units: Record<string, string>;
  measured: {
    summary: {
      durationSeconds: number;
      lufsI: number | null;
      lraLu: number | null;
      truePeakDb: number | null;
      crestDb: number | null;
      tempo: { bpm: number; confidence: number };
      key: { name: string; confidence: number };
      flags: { clipping: boolean; dcOffset: boolean; longTail: boolean; monoIssue: boolean; notes: string[] };
    };
    /** Present with detail "bars" (the default). */
    timeline?: ListenBar[];
  };
  provenance: ListenProvenance[];
};

const UNITS: Record<string, string> = {
  durationSeconds: "s", startSeconds: "s", lengthSeconds: "s", atSeconds: "s",
  lufsI: "LUFS", lufsS: "LUFS", lufsM: "LUFS", lraLu: "LU", truePeakDb: "dBTP", crestDb: "dB",
  centroidHz: "Hz", rolloffHz: "Hz", flatness: "0..1 (1 = noise-like)", flux: "spectral change per frame (unitless)",
  bpm: "beats/min", confidence: "0..1",
};

const finite = (v: number | undefined | null): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const r = (v: number | null, d = 2): number | null => (v === null ? null : Number(v.toFixed(d)));

let ffmpegVersion: string | null | undefined;
async function ffmpegVer(): Promise<string | null> {
  if (ffmpegVersion === undefined) {
    try { ffmpegVersion = /ffmpeg version (\S+)/.exec((await run("ffmpeg", ["-version"])).stdout)?.[1] ?? null; } catch { ffmpegVersion = null; }
  }
  return ffmpegVersion;
}

/** Print ametadata frames as [{t, key: value}] from an ffmpeg filter chain. */
async function metadataSeries(file: string, chain: string): Promise<{ t: number; v: Record<string, number> }[]> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-nostats", "-i", file, "-af", `${chain},ametadata=mode=print:file=-`, "-f", "null", "-"], { maxBuffer: 1 << 28 });
  const frames: { t: number; v: Record<string, number> }[] = [];
  for (const line of stdout.split("\n")) {
    const f = /pts_time:([\d.]+)/.exec(line);
    if (f) { frames.push({ t: Number(f[1]), v: {} }); continue; }
    const kv = /^lavfi\.([^=]+)=(-?[\d.eE+-]+|-?inf|nan)$/.exec(line.trim());
    if (kv && frames.length) frames[frames.length - 1]!.v[kv[1]!] = Number(kv[2]);
  }
  return frames;
}

async function crestDb(file: string): Promise<number | null> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "astats=metadata=0:measure_perchannel=none", "-f", "null", "-"], { maxBuffer: 1 << 26 });
  const overall = stderr.slice(stderr.lastIndexOf("Overall"));
  const peak = /Peak level dB:\s*(-?[\d.]+)/.exec(overall)?.[1], rms = /RMS level dB:\s*(-?[\d.]+)/.exec(overall)?.[1];
  return peak !== undefined && rms !== undefined ? r(Number(peak) - Number(rms)) : null;
}

/** Bar start times (seconds from the file's start) from measured beats; extrapolated by the bar length to the end. */
export function barStartsFromBeats(beats: number[], bpm: number, beatsPerBar: number, duration: number): number[] {
  const barLen = (beatsPerBar * 60) / bpm;
  const starts: number[] = [];
  if (beats.length >= beatsPerBar) {
    if (beats[0]! >= barLen / 2) starts.push(0);
    for (let i = 0; i < beats.length; i += beatsPerBar) starts.push(beats[i]!);
  } else starts.push(0);
  const lastLen = starts.length >= 2 ? starts.at(-1)! - starts.at(-2)! : barLen;
  while (starts.at(-1)! + (lastLen > 0 ? lastLen : barLen) < duration) starts.push(starts.at(-1)! + (lastLen > 0 ? lastLen : barLen));
  return starts.filter((s) => s < duration);
}

/** Silence reads as -70 LUFS (ebur128's own absolute floor), so a quiet bar stays a number that sorts below the rest. */
const FLOOR = -70;
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const powerMean = (db: number[]): number | null => (db.length ? 10 * Math.log10(db.reduce((a, d) => a + 10 ** (d / 10), 0) / db.length) : null);

function buildTimeline(starts: number[], duration: number, offsetSeconds: number, firstBar: number, ebur: { t: number; v: Record<string, number> }[], spec: { t: number; v: Record<string, number> }[]): ListenBar[] {
  const rows: ListenBar[] = [];
  for (let i = 0; i < starts.length; i++) {
    const a = starts[i]!, b = i + 1 < starts.length ? starts[i + 1]! : duration;
    if (b - a <= 0) continue;
    const m = ebur.filter((f) => f.t >= a && f.t < b).map((f) => f.v["r128.M"]).filter((x): x is number => finite(x) !== null).map((x) => Math.max(x, FLOOR));
    // ebur128's short-term window needs 3 s of audio; before that its value is a warm-up, not a measurement.
    const sFrame = ebur.filter((f) => f.t < b).at(-1);
    const sEnd = sFrame && sFrame.t >= 3 ? sFrame.v["r128.S"] : undefined;
    const sp = spec.filter((f) => f.t >= a && f.t < b);
    const col = (k: string) => mean(sp.map((f) => f.v[`aspectralstats.1.${k}`]).filter((x): x is number => finite(x) !== null));
    rows.push({
      bar: firstBar + i, startSeconds: r(a + offsetSeconds, 3)!, lengthSeconds: r(b - a, 3)!,
      lufsS: finite(sEnd) !== null ? r(Math.max(sEnd!, FLOOR)) : null, lufsM: r(powerMean(m)),
      centroidHz: r(col("centroid"), 0), flatness: r(col("flatness"), 3), rolloffHz: r(col("rolloff"), 0), flux: r(col("flux"), 3), events: [],
    });
  }
  return rows;
}

/** Simple rules over the series: a level step of 6 LU or more, silence, a brightness change of 40 % or more. */
export function findEvents(rows: ListenBar[]): ListenEvent[] {
  const events: ListenEvent[] = [];
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1]!, c = rows[i]!;
    const add = (e: Omit<ListenEvent, "bar" | "atSeconds">) => { const ev = { ...e, bar: c.bar, atSeconds: c.startSeconds }; c.events.push(ev); events.push(ev); };
    const pl = p.lufsM ?? -70, cl = c.lufsM ?? -70;
    if (cl <= -60 && pl > -60) add({ kind: "silence", text: `silence from ${c.startSeconds.toFixed(1)} s (bar ${c.bar})` });
    else if (cl - pl >= 6) add({ kind: "drop", text: `drop at ${c.startSeconds.toFixed(1)} s, +${(cl - pl).toFixed(0)} LU` });
    else if (pl - cl >= 6 && cl > -60) add({ kind: "fall", text: `level falls ${(pl - cl).toFixed(0)} LU at bar ${c.bar}` });
    if (cl > -60 && pl > -60 && p.centroidHz && c.centroidHz) {
      const ratio = c.centroidHz / p.centroidHz;
      if (ratio >= 1.4) add({ kind: "brighter", text: `brighter at bar ${c.bar}, centroid x${ratio.toFixed(1)}` });
      else if (ratio <= 1 / 1.4) add({ kind: "darker", text: `darker at bar ${c.bar}, centroid x${ratio.toFixed(1)}` });
    }
  }
  return events;
}

type Resolved = { file: string; source: ListenReport["source"]; cleanup?: () => void; bars?: { starts: number[]; offsetSeconds: number; firstBar: number; beatsPerBar: number; bpm: number } };

async function resolve(input: ListenInput): Promise<Resolved> {
  if ("file" in input) {
    if (!fs.existsSync(input.file)) throw new Error(`No file ${input.file}`);
    return { file: input.file, source: { kind: "file", ref: input.file } };
  }
  if ("asset" in input) {
    const a = getAsset(input.asset);
    if (!a) throw new Error(`No take ${input.asset}`);
    return { file: assetPath(a), source: { kind: "asset", ref: input.asset } };
  }
  // A song: render it to a temp WAV (free, local), and take its bars from its own tempo and meter map.
  const { getSong, renderSongToFile } = await import("@creation-studio/synth/node");
  const { secondsAt } = await import("@creation-studio/synth");
  const song = getSong(input.song);
  const meterAt = (beat: number) => [...song.meter].sort((x, y) => x.beat - y.beat).filter((m) => m.beat <= beat).at(-1) ?? song.meter[0]!;
  const barBeats: number[] = [0];
  const barSpan = (beat: number) => { const m = meterAt(beat); return (m.numerator * 4) / m.denominator; };
  const firstBar = Math.max(1, Math.floor(input.fromBar ?? 1));
  const guard = 4000;
  while (barBeats.length <= Math.max(firstBar, (input.toBar ?? 0)) + 1 && barBeats.length < guard) barBeats.push(barBeats.at(-1)! + barSpan(barBeats.at(-1)!));
  const fromBeat = barBeats[firstBar - 1]!;
  const toBeat = input.toBar !== undefined ? barBeats[Math.floor(input.toBar)] : undefined;
  if (toBeat !== undefined && !(toBeat > fromBeat)) throw new Error("toBar must be at or after fromBar.");
  const dir = path.join(dataDir, "renders", "listen");
  fs.mkdirSync(dir, { recursive: true });
  const wav = path.join(dir, `${input.song}-${process.pid}-${Date.now()}.wav`);
  const cleanup = () => { fs.rmSync(wav, { force: true }); try { fs.rmdirSync(dir); } catch { /* not empty: another listen is using it */ } };
  try { renderSongToFile(song, wav, { from: fromBeat, ...(toBeat !== undefined ? { to: toBeat } : {}), tailSeconds: 0 }); } catch (e) { cleanup(); throw e; }
  // Bar starts relative to the render's first sample; the renderer already compensates latency so the file starts on the beat.
  const base = secondsAt(song.tempo, fromBeat);
  const dur = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wav])).stdout);
  const starts: number[] = [];
  let beat = fromBeat;
  while (starts.length < guard) {
    const s = secondsAt(song.tempo, beat) - base;
    if (s >= dur - 1e-6 || (toBeat !== undefined && beat >= toBeat)) break;
    starts.push(s);
    beat += barSpan(beat);
  }
  const m0 = meterAt(fromBeat);
  return {
    file: wav, cleanup,
    source: { kind: "song", ref: input.song, fromBar: firstBar, ...(input.toBar !== undefined ? { toBar: input.toBar } : {}) },
    bars: { starts, offsetSeconds: base, firstBar, beatsPerBar: m0.numerator, bpm: song.tempo[0]!.bpm },
  };
}

export async function listen(input: ListenInput, opts: ListenOptions = {}): Promise<ListenReport> {
  const res = await resolve(input);
  try {
    const detail = opts.detail ?? "bars";
    const [a, rel, crest, ver]: [Analysis, Awaited<ReturnType<typeof releaseReport>>, number | null, string | null] = await Promise.all([analyze(res.file), releaseReport(res.file), crestDb(res.file), ffmpegVer()]);
    const duration = rel.durationSeconds || a.duration;
    const notes: string[] = [];
    const clipping = rel.clippedSamples.some((n) => n > 0);
    if (clipping) notes.push(`${rel.clippedSamples.reduce((x, y) => x + y, 0)} samples at full scale`);
    const dcOffset = rel.dcOffset.some((d) => Math.abs(d) > 0.01);
    if (dcOffset) notes.push("DC offset above 0.01");
    const longTail = rel.tailSeconds > 0.5;
    if (longTail) notes.push(`${rel.tailSeconds.toFixed(1)} s of near-silence at the end`);
    const monoIssue = rel.lowBandCorrelation < 0.3 || Math.abs(rel.balanceDb) > 3;
    if (rel.lowBandCorrelation < 0.3) notes.push("low band (under 120 Hz) is out of phase between the channels");
    if (Math.abs(rel.balanceDb) > 3) notes.push(`left/right balance off by ${rel.balanceDb.toFixed(1)} dB`);

    const out: ListenReport = {
      schema: "listen.report/v1", source: res.source, units: UNITS,
      measured: {
        summary: {
          durationSeconds: r(duration, 3)!, lufsI: r(finite(rel.integratedLufs)), lraLu: r(finite(rel.loudnessRange)), truePeakDb: r(finite(rel.truePeakDb)), crestDb: crest,
          tempo: { bpm: r(res.bars?.bpm ?? a.bpm, 1)!, confidence: r(res.bars ? 1 : a.bpmConfidence)! },
          key: { name: a.key, confidence: r(a.keyStrength)! },
          flags: { clipping, dcOffset, longTail, monoIssue, notes },
        },
      },
      provenance: [
        { block: "tempo, key", tool: "analyze (packages/analysis/src/dsp.ts)", version: null, licence: "project code (own DSP)" },
        { block: "lufsI, lraLu, truePeakDb, flags", tool: "releaseReport (ffmpeg ebur128 + astats + PCM scan)", version: ver, licence: "ffmpeg: LGPL-2.1+ (system build, separate process)" },
        { block: "crestDb", tool: "ffmpeg astats", version: ver, licence: "ffmpeg: LGPL-2.1+ (system build, separate process)" },
      ],
    };
    if (res.bars) out.provenance[0] = { block: "tempo", tool: "the song's own tempo map", version: null, licence: "project data" }, out.provenance.push({ block: "key", tool: "analyze (packages/analysis/src/dsp.ts)", version: null, licence: "project code (own DSP)" });
    if (detail === "bars") {
      const bpb = opts.beatsPerBar ?? res.bars?.beatsPerBar ?? 4;
      const bpm = opts.bpm ?? a.bpm;
      const starts = res.bars?.starts ?? barStartsFromBeats(opts.bpm ? [] : a.beats, bpm, bpb, duration);
      // With a bpm override (or no beats), a plain grid from 0.
      const grid = res.bars || !opts.bpm ? starts : Array.from({ length: Math.ceil(duration / ((bpb * 60) / bpm) - 1e-6) }, (_, i) => i * ((bpb * 60) / bpm));
      const [ebur, spec] = await Promise.all([
        metadataSeries(res.file, "ebur128=metadata=1"),
        metadataSeries(res.file, "aformat=channel_layouts=mono,aspectralstats=win_size=2048:overlap=0.5"),
      ]);
      const rows = buildTimeline(grid, duration, res.bars?.offsetSeconds ?? 0, res.bars?.firstBar ?? 1, ebur, spec);
      findEvents(rows);
      out.measured.timeline = rows;
      out.provenance.push(
        { block: "timeline lufsS, lufsM", tool: "ffmpeg ebur128 (metadata=1)", version: ver, licence: "ffmpeg: LGPL-2.1+ (system build, separate process)" },
        { block: "timeline centroidHz, flatness, rolloffHz, flux", tool: "ffmpeg aspectralstats (2048 window, mono mix)", version: ver, licence: "ffmpeg: LGPL-2.1+ (system build, separate process)" },
        { block: "timeline bars", tool: res.bars ? "the song's tempo and meter map" : opts.bpm ? "the given bpm grid" : "analyze beats, four to a bar", version: null, licence: "project code" },
        { block: "timeline events", tool: "rules in listen.ts (step of 6 LU or more, silence, centroid x1.4)", version: null, licence: "project code" },
      );
    }
    return out;
  } finally {
    res.cleanup?.();
  }
}

const fmt = (v: number | null, w: number, d = 1) => (v === null ? "-" : v.toFixed(d)).padStart(w);

/** A compact text form for a small model's context: one header line, then one line per bar in fixed columns. */
export function toText(rep: ListenReport): string {
  const s = rep.measured.summary;
  const head = `${rep.schema} ${rep.source.kind}:${rep.source.ref} dur=${s.durationSeconds.toFixed(1)}s I=${s.lufsI ?? "-"}LUFS LRA=${s.lraLu ?? "-"}LU TP=${s.truePeakDb ?? "-"}dBTP crest=${s.crestDb ?? "-"}dB tempo=${s.tempo.bpm}bpm(${s.tempo.confidence}) key=${s.key.name}(${s.key.confidence}) flags=${s.flags.notes.length ? s.flags.notes.join("; ") : "none"}`;
  const rows = rep.measured.timeline;
  if (!rows) return head;
  const cols = "bar   t[s]  lufsS  lufsM  centHz  flat  rollHz  flux  events";
  return [head, cols, ...rows.map((b) => `${String(b.bar).padStart(3)} ${fmt(b.startSeconds, 6)} ${fmt(b.lufsS, 6)} ${fmt(b.lufsM, 6)} ${fmt(b.centroidHz, 7, 0)} ${fmt(b.flatness, 5, 2)} ${fmt(b.rolloffHz, 7, 0)} ${fmt(b.flux, 5, 2)}  ${b.events.map((e) => e.text).join("; ")}`.trimEnd())].join("\n");
}

/**
 * Write a spectrogram PNG. "spectrum" is ffmpeg showspectrumpic over the whole file. "cqt" is showcqt (a constant-Q,
 * musical-note axis), which is a live view, so the PNG is a snapshot of the sonogram and note bars at the middle of the file.
 */
export async function spectrogram(file: string, out: string, kind: "spectrum" | "cqt" = "spectrum"): Promise<string> {
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  if (kind === "cqt") {
    const dur = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])).stdout) || 0;
    await run("ffmpeg", ["-v", "error", "-y", "-ss", String(Math.max(0, dur / 2 - 0.5)), "-i", file, "-t", "2", "-lavfi", "showcqt=s=1280x720:fps=25", "-frames:v", "1", "-update", "1", out], { maxBuffer: 1 << 26 });
  } else {
    await run("ffmpeg", ["-v", "error", "-y", "-i", file, "-lavfi", "showspectrumpic=s=1280x512:legend=1", "-frames:v", "1", "-update", "1", out], { maxBuffer: 1 << 26 });
  }
  return out;
}
