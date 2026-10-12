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
import { musicalBars, musicEvents, type BarMusic, type BarSpan, type Bands, type Chord } from "./listen/musical.ts";
import { identifyAudio, type IdentifyReport } from "./fingerprint/index.ts";

const run = promisify(execFile);

export type ListenInput = { file: string } | { asset: string } | { song: string; fromBar?: number; toBar?: number };
export type ListenOptions = {
  detail?: "summary" | "bars";
  /** AL2: include local identity/copy evidence (default true). No cloud judging. */
  identify?: boolean;
  /** Override the measured tempo grid (a test, or a tempo you know). Beats per bar default to 4. */
  bpm?: number;
  beatsPerBar?: number;
};

export type ListenEvent = { kind: "drop" | "fall" | "silence" | "brighter" | "darker" | "bass-drop" | "breakdown" | "overlap"; bar: number; atSeconds: number; text: string };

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
  /** AL1: band energies in dB (power re a full-scale sine), sub under 60 Hz, low 60-250, low-mid 250-2k, high-mid 2-6k, air over 6k. */
  bandsDb: Bands;
  /** Peak over RMS of the bar's samples, in dB. */
  crestDb: number | null;
  onsets: number;
  onsetsPerSecond: number | null;
  /** Offsets of the onsets from the 1/16 grid (signed mean, spread) in ms, with the file's latency bias removed. */
  timing: { meanMs: number; spreadMs: number } | null;
  /** Late share of the off-beat 1/16s: 0 straight, about 0.33 a triplet feel. */
  swing: number | null;
  chord: Chord | null;
  /** Key of the 8 bars around this one. */
  key: Chord | null;
  /** The earlier bar this one repeats (the "same as bar 5" label), or null. */
  repeatOf: number | null;
  /** Beats where the sub is still held before the next kick (kick and bass sharing it), of the beats judged. */
  subOverlap: { shared: number; judged: number } | null;
  /** Sub + low power in dB, the series the drop and breakdown rules read. */
  bassDb: number | null;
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
      /** AL1, with detail "bars": the whole-file groove (swing of the off-beat 1/16s, the latency bias removed, onsets found). */
      groove?: { swing: number | null; biasMs: number | null; onsets: number };
    };
    /** Present with detail "bars" (the default). */
    timeline?: ListenBar[];
  };
  provenance: ListenProvenance[];
  /** AL2 is versioned independently; old listen.report/v1 readers may omit it. */
  identify?: IdentifyReport;
};

const UNITS: Record<string, string> = {
  durationSeconds: "s", startSeconds: "s", lengthSeconds: "s", atSeconds: "s",
  lufsI: "LUFS", lufsS: "LUFS", lufsM: "LUFS", lraLu: "LU", truePeakDb: "dBTP", crestDb: "dB",
  centroidHz: "Hz", rolloffHz: "Hz", flatness: "0..1 (1 = noise-like)", flux: "spectral change per frame (unitless)",
  bpm: "beats/min", confidence: "0..1",
  subDb: "dB (power re a full-scale sine, under 60 Hz)", lowDb: "dB (60-250 Hz)", lowMidDb: "dB (250 Hz-2 kHz)", highMidDb: "dB (2-6 kHz)", airDb: "dB (over 6 kHz)", bassDb: "dB (sub + low)",
  onsetsPerSecond: "onsets/s", meanMs: "ms (signed, from the 1/16 grid)", spreadMs: "ms (standard deviation)",
  swing: "0..1 of a 1/16 (late share of the off-beat 1/16s; 0 straight, ~0.33 triplet)", repeatOf: "bar number", biasMs: "ms (latency of the onset detector, removed)",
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
      centroidHz: r(col("centroid"), 0), flatness: r(col("flatness"), 3), rolloffHz: r(col("rolloff"), 0), flux: r(col("flux"), 3),
      bandsDb: { subDb: null, lowDb: null, lowMidDb: null, highMidDb: null, airDb: null }, crestDb: null, onsets: 0, onsetsPerSecond: null, timing: null, swing: null, chord: null, key: null, repeatOf: null, subOverlap: null, bassDb: null, events: [],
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

type Resolved = { file: string; source: ListenReport["source"]; cleanup?: () => void; bars?: { starts: number[]; offsetSeconds: number; firstBar: number; beatsPerBar: number; bpm: number; /** Per bar: 1/16 slots and quarter-note beats. */ meters: { sixteenths: number; beats: number }[] } };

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
  const starts: number[] = [], meters: { sixteenths: number; beats: number }[] = [];
  let beat = fromBeat;
  while (starts.length < guard) {
    const s = secondsAt(song.tempo, beat) - base;
    if (s >= dur - 1e-6 || (toBeat !== undefined && beat >= toBeat)) break;
    starts.push(s);
    meters.push({ sixteenths: Math.round(barSpan(beat) * 4), beats: Math.max(1, Math.round(barSpan(beat))) });
    beat += barSpan(beat);
  }
  const m0 = meterAt(fromBeat);
  return {
    file: wav, cleanup,
    source: { kind: "song", ref: input.song, fromBar: firstBar, ...(input.toBar !== undefined ? { toBar: input.toBar } : {}) },
    bars: { starts, offsetSeconds: base, firstBar, beatsPerBar: m0.numerator, bpm: song.tempo[0]!.bpm, meters },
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
      // AL1: the musical layer, from the signal and the same bar spans.
      const spans: BarSpan[] = grid.map((st, i) => ({ start: st, end: i + 1 < grid.length ? grid[i + 1]! : duration, sixteenths: res.bars?.meters[i]?.sixteenths ?? bpb * 4, beats: res.bars?.meters[i]?.beats ?? bpb }));
      const music = musicalBars(await decodeMono44(res.file), spans);
      music.bars.forEach((m, i) => mergeMusic(rows[i]!, m, rows[0]?.bar ?? 1));
      for (const e of musicEvents(rows)) rows.find((b) => b.bar === e.bar)?.events.push(e);
      out.measured.summary.groove = music.groove;
      out.measured.timeline = rows;
      out.provenance.push(
        { block: "timeline lufsS, lufsM", tool: "ffmpeg ebur128 (metadata=1)", version: ver, licence: "ffmpeg: LGPL-2.1+ (system build, separate process)" },
        { block: "timeline centroidHz, flatness, rolloffHz, flux", tool: "ffmpeg aspectralstats (2048 window, mono mix)", version: ver, licence: "ffmpeg: LGPL-2.1+ (system build, separate process)" },
        { block: "timeline bars", tool: res.bars ? "the song's tempo and meter map" : opts.bpm ? "the given bpm grid" : "analyze beats, four to a bar", version: null, licence: "project code" },
        { block: "timeline events", tool: "rules in listen.ts (step of 6 LU or more, silence, centroid x1.4)", version: null, licence: "project code" },
        { block: "timeline bandsDb, crestDb, onsets, timing, swing, chord, key, repeatOf, subOverlap; summary.groove; events bass-drop, breakdown, overlap", tool: "listen/musical.ts (own DSP: STFT bands, log-flux onsets refined to 1 ms, beat-synchronous chroma against chord templates, Temperley key profiles over 8 bars, chroma and band matching, a sub-band envelope rule)", version: null, licence: "project code (own DSP)" },
      );
    }
    if (opts.identify !== false) {
      out.identify = await identifyAudio(res.source.kind === "asset" ? res.source.ref : res.file, { excerpt: true });
      out.provenance.push(...out.identify.provenance.map((p) => ({ ...p, block: `identify: ${p.block}` })));
    }
    return out;
  } finally {
    res.cleanup?.();
  }
}

async function decodeMono44(file: string): Promise<Float32Array> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-i", file, "-t", "900", "-ac", "1", "-ar", "44100", "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 30 });
  const b = stdout as unknown as Buffer;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

function mergeMusic(row: ListenBar, m: BarMusic, firstBar: number) {
  row.bandsDb = m.bands; row.crestDb = m.crestDb; row.onsets = m.onsets; row.onsetsPerSecond = m.onsetsPerSecond; row.timing = m.timing; row.swing = m.swing;
  row.chord = m.chord; row.key = m.key; row.subOverlap = m.subOverlap; row.bassDb = m.bassDb;
  row.repeatOf = m.repeatOfIndex === null ? null : firstBar + m.repeatOfIndex;
}

type Col = { id: string; head: string; width: number; cell: (b: ListenBar) => string };
const pad = (t: string, w: number) => t.padStart(w);
const num = (v: number | null | undefined, w: number, d = 1) => pad(v === null || v === undefined ? "-" : v.toFixed(d), w);
const COLS: Col[] = [
  { id: "t", head: "t[s]", width: 6, cell: (b) => num(b.startSeconds, 6) },
  { id: "lufsS", head: "lufsS", width: 6, cell: (b) => num(b.lufsS, 6) },
  { id: "lufsM", head: "lufsM", width: 6, cell: (b) => num(b.lufsM, 6) },
  { id: "cent", head: "centHz", width: 6, cell: (b) => num(b.centroidHz, 6, 0) },
  { id: "flat", head: "flat", width: 4, cell: (b) => num(b.flatness, 4, 2) },
  { id: "roll", head: "rollHz", width: 6, cell: (b) => num(b.rolloffHz, 6, 0) },
  { id: "flux", head: "flux", width: 4, cell: (b) => num(b.flux, 4, 2) },
  { id: "sub", head: "sub", width: 5, cell: (b) => num(b.bandsDb.subDb, 5, 0) },
  { id: "low", head: "low", width: 5, cell: (b) => num(b.bandsDb.lowDb, 5, 0) },
  { id: "lmid", head: "lmid", width: 5, cell: (b) => num(b.bandsDb.lowMidDb, 5, 0) },
  { id: "hmid", head: "hmid", width: 5, cell: (b) => num(b.bandsDb.highMidDb, 5, 0) },
  { id: "air", head: "air", width: 5, cell: (b) => num(b.bandsDb.airDb, 5, 0) },
  { id: "crest", head: "crest", width: 5, cell: (b) => num(b.crestDb, 5) },
  { id: "on", head: "on", width: 3, cell: (b) => pad(String(b.onsets), 3) },
  { id: "dens", head: "on/s", width: 5, cell: (b) => num(b.onsetsPerSecond, 5) },
  { id: "dev", head: "devMs", width: 5, cell: (b) => num(b.timing?.meanMs, 5) },
  { id: "sprd", head: "sprMs", width: 5, cell: (b) => num(b.timing?.spreadMs, 5) },
  { id: "swing", head: "swing", width: 5, cell: (b) => num(b.swing, 5, 2) },
  { id: "chord", head: "chord", width: 5, cell: (b) => pad(b.chord?.name ?? "-", 5) },
  { id: "cconf", head: "cc", width: 4, cell: (b) => num(b.chord?.confidence, 4, 2) },
  { id: "key", head: "key", width: 8, cell: (b) => pad(b.key ? b.key.name.replace(" major", "M").replace(" minor", "m") : "-", 8) },
  { id: "kconf", head: "kc", width: 4, cell: (b) => num(b.key?.confidence, 4, 2) },
  { id: "rep", head: "same", width: 4, cell: (b) => pad(b.repeatOf === null ? "-" : `=${b.repeatOf}`, 4) },
];
/** The default column order of the text form; the first set is AL0's, the rest are AL1's, in a fixed order. */
export const TEXT_COLUMNS = COLS.map((c) => c.id);
/** A reduced default for a long track or a small context: what changes bar to bar. */
export const TEXT_COLUMNS_SHORT = ["t", "lufsM", "sub", "low", "lmid", "hmid", "air", "crest", "on", "swing", "chord", "key", "rep"];

/**
 * A compact text form for a small model's context: one header line, a legend, then one line per bar in fixed columns (`opts.columns`
 * chooses and orders them; ids are in TEXT_COLUMNS), and the events at the end of each line. 64 bars with every column stay under
 * 8k tokens (about 150 characters a bar).
 */
export function toText(rep: ListenReport, opts: { columns?: string[] } = {}): string {
  const s = rep.measured.summary;
  const g = s.groove;
  const head = `${rep.schema} ${rep.source.kind}:${rep.source.ref} dur=${s.durationSeconds.toFixed(1)}s I=${s.lufsI ?? "-"}LUFS LRA=${s.lraLu ?? "-"}LU TP=${s.truePeakDb ?? "-"}dBTP crest=${s.crestDb ?? "-"}dB tempo=${s.tempo.bpm}bpm(${s.tempo.confidence}) key=${s.key.name}(${s.key.confidence}) flags=${s.flags.notes.length ? s.flags.notes.join("; ") : "none"}${g ? ` swing=${g.swing ?? "-"} onsets=${g.onsets}` : ""}${rep.identify?.copyCheck.flagged ? ` copy-check=FLAGGED matches=${rep.identify.matches.map((m) => `${m.id}@${m.offsetSeconds.toFixed(2)}s(${m.method},${m.confidence.toFixed(2)})`).join(",")}` : ""}`;
  const rows = rep.measured.timeline;
  if (!rows) return head;
  const want = opts.columns ?? TEXT_COLUMNS;
  const unknown = want.filter((c) => !COLS.some((k) => k.id === c));
  if (unknown.length) throw new Error(`Unknown column ${unknown.join(", ")}. Columns: ${TEXT_COLUMNS.join(" ")}`);
  const cols = want.map((id) => COLS.find((c) => c.id === id)!);
  const header = ["bar", ...cols.map((c) => pad(c.head, c.width))].join(" ") + "  events";
  const legend = "# sub..air = band dB re full-scale sine (<60, 60-250, 250-2k, 2-6k, >6k Hz); devMs/sprMs = onset offset from the 1/16 grid; swing = late share of off-beat 1/16s (0.33 = triplet); cc/kc = confidence; same = repeats that bar";
  const line = (b: ListenBar) => [String(b.bar).padStart(3), ...cols.map((c) => c.cell(b))].join(" ") + "  " + b.events.map((e) => e.text).join("; ");
  return [head, ...(cols.some((c) => !["t", "lufsS", "lufsM", "cent", "flat", "roll", "flux"].includes(c.id)) ? [legend] : []), header, ...rows.map((b) => line(b).trimEnd())].join("\n");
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
