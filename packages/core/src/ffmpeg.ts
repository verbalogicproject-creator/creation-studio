// Audio processing with ffmpeg: probing, loudness, normalising, looping and export profiles.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Probe = { duration: number; sampleRate: number; channels: number; codec: string };

export async function probe(file: string): Promise<Probe> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels,codec_name:format=duration", "-of", "json", file]);
  const j = JSON.parse(stdout);
  const s = j.streams?.[0] ?? {};
  return { duration: Number(j.format?.duration ?? 0), sampleRate: Number(s.sample_rate ?? 0), channels: Number(s.channels ?? 0), codec: s.codec_name ?? "" };
}

/** Integrated loudness in LUFS (EBU R128). */
export async function loudness(file: string): Promise<number | null> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128", "-f", "null", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const m = /Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+) LUFS/.exec(stderr);
  return m ? Number(m[1]) : null;
}

/** Downsampled peak envelope for drawing waveforms (0..1 values). */
export async function peaks(file: string, points = 600): Promise<number[]> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 256 * 1024 * 1024 });
  const buf = stdout as unknown as Buffer;
  const samples = buf.length / 2;
  const step = Math.max(1, Math.floor(samples / points));
  const out: number[] = [];
  for (let i = 0; i < samples; i += step) {
    let max = 0;
    for (let j = i; j < Math.min(i + step, samples); j++) max = Math.max(max, Math.abs(buf.readInt16LE(j * 2)));
    out.push(Number((max / 32768).toFixed(3)));
  }
  return out;
}

export type ExportProfile = {
  id: string;
  label: string;
  format: "mp3" | "wav" | "flac";
  sampleRate: number;
  channels: 1 | 2;
  /** Target integrated loudness; null keeps the original level. */
  lufs: number | null;
  bitrate?: string;
  fadeIn?: number;
  fadeOut?: number;
};

export const PROFILES: Record<string, ExportProfile> = {
  web: { id: "web", label: "Web / app (MP3 192k, −16 LUFS)", format: "mp3", sampleRate: 44100, channels: 2, lufs: -16, bitrate: "192k", fadeOut: 0.5 },
  bed: { id: "bed", label: "Background bed (quiet, under voice)", format: "mp3", sampleRate: 44100, channels: 2, lufs: -24, bitrate: "160k", fadeIn: 1.5, fadeOut: 2 },
  podcast: { id: "podcast", label: "Podcast (−16 LUFS, 44.1k)", format: "mp3", sampleRate: 44100, channels: 2, lufs: -16, bitrate: "192k" },
  master: { id: "master", label: "Master (WAV 48k, original level)", format: "wav", sampleRate: 48000, channels: 2, lufs: null },
  archive: { id: "archive", label: "Archive (FLAC, original)", format: "flac", sampleRate: 48000, channels: 2, lufs: null },
};

export async function exportAudio(input: string, output: string, profile: ExportProfile, opts: { loopCrossfade?: number } = {}) {
  const { duration } = await probe(input);
  const filters: string[] = [];
  if (profile.lufs !== null) filters.push(`loudnorm=I=${profile.lufs}:TP=-1.5:LRA=11`);
  if (profile.fadeIn && !opts.loopCrossfade) filters.push(`afade=t=in:d=${profile.fadeIn}`);
  if (profile.fadeOut && !opts.loopCrossfade) filters.push(`afade=t=out:st=${Math.max(0, duration - profile.fadeOut)}:d=${profile.fadeOut}`);
  const src = opts.loopCrossfade ? await makeLoop(input, opts.loopCrossfade) : input;
  const args = ["-v", "error", "-y", "-i", src, ...(filters.length ? ["-af", filters.join(",")] : []), "-ar", String(profile.sampleRate), "-ac", String(profile.channels), "-map_metadata", "-1"];
  if (profile.format === "mp3") args.push("-c:a", "libmp3lame", "-b:a", profile.bitrate ?? "192k");
  if (profile.format === "wav") args.push("-c:a", "pcm_s16le");
  if (profile.format === "flac") args.push("-c:a", "flac");
  await run("ffmpeg", [...args, output]);
  return output;
}

export type TranscodeOptions = {
  format: "wav" | "mp3";
  sampleRate: 44100 | 48000;
  bits?: 16 | 24 | 32;
  bitrateKbps?: number;
  vbrQuality?: number;
  loudness?: { targetLufs: number; truePeakDb: number };
};

async function loudnessStats(file: string) {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const lufs = /Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+|-inf) LUFS/.exec(stderr);
  const peak = /True peak:\s*\n\s*Peak:\s*(-?[\d.]+|-inf) dBFS/.exec(stderr);
  return { lufs: lufs ? Number(lufs[1]) : -Infinity, truePeak: peak ? Number(peak[1]) : -Infinity };
}

let soxrAvailable: Promise<boolean> | undefined;
function hasSoxr() {
  soxrAvailable ??= run("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "0.01", "-af", "aresample=resampler=soxr:osr=44100", "-f", "null", "-"]).then(() => true, () => false);
  return soxrAvailable;
}

export async function transcode(input: string, output: string, opts: TranscodeOptions) {
  if (![44100, 48000].includes(opts.sampleRate)) throw new Error("sampleRate must be 44100 or 48000");
  if (opts.format === "wav" && ![16, 24, 32].includes(opts.bits ?? 0)) throw new Error("WAV bits must be 16, 24 or 32");
  if (opts.format === "mp3" && ((opts.bitrateKbps === undefined) === (opts.vbrQuality === undefined))) throw new Error("MP3 needs exactly one of bitrateKbps or vbrQuality");
  if (opts.format === "mp3" && opts.bitrateKbps !== undefined && (!Number.isInteger(opts.bitrateKbps) || opts.bitrateKbps < 128 || opts.bitrateKbps > 320)) throw new Error("MP3 bitrate must be 128..320 kbps");
  if (opts.format === "mp3" && opts.vbrQuality !== undefined && (!Number.isInteger(opts.vbrQuality) || opts.vbrQuality < 0 || opts.vbrQuality > 9)) throw new Error("MP3 VBR quality must be 0..9");
  if (opts.format !== "wav" && opts.format !== "mp3") throw new Error("format must be wav or mp3");
  if (opts.loudness && (!Number.isFinite(opts.loudness.targetLufs) || !Number.isFinite(opts.loudness.truePeakDb) || opts.loudness.truePeakDb > 0 || opts.loudness.truePeakDb < -24)) throw new Error("loudness requires a finite target and a true-peak ceiling from -24 to 0 dBFS");

  const before = await loudnessStats(input);
  const gainDb = opts.loudness && Number.isFinite(before.lufs) ? opts.loudness.targetLufs - before.lufs : 0;
  const limited = !!opts.loudness && before.truePeak + gainDb > opts.loudness.truePeakDb;
  const filters: string[] = [];
  if (gainDb) filters.push(`volume=${gainDb}dB`);
  const source = await probe(input);
  const soxr = await hasSoxr();
  const resample = (rate: number) => soxr
    ? `aresample=resampler=soxr:osr=${rate}:precision=28`
    : `aresample=resampler=swr:osr=${rate}:filter_size=64`;
  if (limited) {
    // Limit at 4x the delivery rate so intersample peaks are included before downsampling.
    // MP3 can still overshoot after encoding; its decoded peak is reported below.
    filters.push(resample(opts.sampleRate * 4));
    filters.push(`alimiter=limit=${Math.pow(10, opts.loudness!.truePeakDb / 20)}:attack=5:release=50:level=0`);
    filters.push(resample(opts.sampleRate));
  } else if (source.sampleRate !== opts.sampleRate) filters.push(resample(opts.sampleRate));
  if (opts.format === "wav" && opts.bits !== 32) filters.push(`aresample=dither_method=triangular:osf=${opts.bits === 16 ? "s16" : "s32"}${opts.bits === 24 ? ":output_sample_bits=24" : ""}`);
  const args = ["-v", "error", "-y", "-i", input, ...(filters.length ? ["-af", filters.join(",")] : []), "-ar", String(opts.sampleRate), "-map_metadata", "-1"];
  if (opts.format === "wav") args.push("-c:a", opts.bits === 16 ? "pcm_s16le" : opts.bits === 24 ? "pcm_s24le" : "pcm_f32le");
  else args.push("-c:a", "libmp3lame", ...(opts.bitrateKbps !== undefined ? ["-b:a", `${opts.bitrateKbps}k`] : ["-q:a", String(opts.vbrQuality)]));
  await run("ffmpeg", [...args, output], { maxBuffer: 64 * 1024 * 1024 });
  const after = await loudnessStats(output);
  return {
    output, format: opts.format, sampleRate: opts.sampleRate,
    ...(opts.format === "wav" ? { bits: opts.bits } : opts.bitrateKbps !== undefined ? { bitrateKbps: opts.bitrateKbps } : { vbrQuality: opts.vbrQuality }),
    gainDb, limited,
    measured: { lufsBefore: before.lufs, lufsAfter: after.lufs, truePeakAfter: after.truePeak },
    ...(opts.format === "mp3" ? { decodedTruePeak: after.truePeak } : {}),
  };
}

/**
 * A seamless loop: the last `crossfade` seconds are blended into the start, so the file's
 * end flows back into its beginning when played on repeat. Writes <input>.loop.wav.
 */
export async function makeLoop(input: string, crossfade = 2): Promise<string> {
  const { duration } = await probe(input);
  const cf = Math.min(crossfade, duration / 4);
  const out = input.replace(/\.[a-z0-9]+$/i, "") + `.loop${cf}.wav`;
  const body = duration - cf;
  // [head] = the first cf seconds, [tail] = the last cf seconds; tail fades out while head
  // fades in, and that blend replaces the start. The result is `body` seconds long.
  const graph = [
    `[0:a]asplit=3[a][b][c]`,
    `[a]atrim=0:${cf},asetpts=PTS-STARTPTS,afade=t=in:d=${cf}[head]`,
    `[b]atrim=${body}:${duration},asetpts=PTS-STARTPTS,afade=t=out:d=${cf}[tail]`,
    `[head][tail]amix=inputs=2:normalize=0[blend]`,
    `[c]atrim=${cf}:${body},asetpts=PTS-STARTPTS[mid]`,
    `[blend][mid]concat=n=2:v=0:a=1[out]`,
  ].join(";");
  await run("ffmpeg", ["-v", "error", "-y", "-i", input, "-filter_complex", graph, "-map", "[out]", "-c:a", "pcm_s16le", out]);
  return out;
}

/** Mix a voice track over a music bed with sidechain ducking (the bed dips under speech). */
export async function duckUnder(bed: string, voice: string, output: string, opts: { bedGainDb?: number } = {}) {
  const graph = [
    `[0:a]volume=${opts.bedGainDb ?? -6}dB[bed]`,
    `[1:a]asplit=2[v1][v2]`,
    `[bed][v1]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[ducked]`,
    `[ducked][v2]amix=inputs=2:duration=longest:normalize=0[out]`,
  ].join(";");
  await run("ffmpeg", ["-v", "error", "-y", "-i", bed, "-i", voice, "-filter_complex", graph, "-map", "[out]", "-ar", "44100", output]);
  return output;
}

/** Wrap raw 16-bit PCM (RealTime) into a WAV/FLAC file. */
export async function pcmToFile(pcmFile: string, output: string, sampleRate = 48000, channels = 2) {
  await run("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", String(sampleRate), "-ac", String(channels), "-i", pcmFile, output]);
  return output;
}

/** Scene-cut timestamps in a video (for scoring a video to its cuts). */
export async function sceneCuts(video: string, threshold = 0.3): Promise<number[]> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-i", video, "-vf", `select='gt(scene,${threshold})',showinfo`, "-f", "null", "-"], { maxBuffer: 64 * 1024 * 1024 });
  return [...stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
}

/** Extract JPEG frames at the given times (for image-conditioned music). */
export async function frames(video: string, times: number[], outPrefix: string): Promise<string[]> {
  const out: string[] = [];
  for (const [i, t] of times.entries()) {
    const f = `${outPrefix}-${i}.jpg`;
    await run("ffmpeg", ["-v", "error", "-y", "-ss", String(t), "-i", video, "-frames:v", "1", "-q:v", "3", "-vf", "scale=768:-2", f]);
    out.push(f);
  }
  return out;
}

export async function muxAudioVideo(video: string, audio: string, output: string) {
  await run("ffmpeg", ["-v", "error", "-y", "-i", video, "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", output]);
  return output;
}
