// A local release report: loudness (EBU R128), peaks, clipping, DC, balance, low-band mono
// compatibility and tail, measured with ffmpeg and streamed PCM (no whole file in memory).
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

function metric(text: string, pattern: RegExp) {
  const value = pattern.exec(text)?.[1];
  return value === undefined ? -Infinity : Number(value);
}

async function scanPcm(file: string, channels: number, onFrame: (bytes: Buffer, offset: number) => void, filters: string[] = []) {
  const child = spawn("ffmpeg", ["-v", "error", "-i", file, "-map", "0:a:0", ...(filters.length ? ["-af", filters.join(",")] : []), "-f", "f32le", "-acodec", "pcm_f32le", "-"]);
  const errors: Buffer[] = [];
  child.stderr.on("data", (chunk: Buffer) => errors.push(chunk));
  const done = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg PCM decode failed: ${Buffer.concat(errors).toString("utf8")}`)));
  });
  const frameBytes = channels * 4;
  let pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  try {
    for await (const chunk of child.stdout) {
      const bytes = pending.length ? Buffer.concat([pending, chunk as Buffer]) : chunk as Buffer;
      const complete = bytes.length - bytes.length % frameBytes;
      for (let offset = 0; offset < complete; offset += frameBytes) onFrame(bytes, offset);
      pending = bytes.subarray(complete);
    }
    await done;
    if (pending.length) throw new Error("Incomplete PCM frame");
  } catch (error) {
    child.kill();
    await done.catch(() => {});
    throw error;
  }
}

export async function releaseReport(file: string) {
  const { stdout: probeOut } = await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels:format=duration", "-of", "json", file]);
  const probe = JSON.parse(probeOut);
  const channels = Number(probe.streams?.[0]?.channels ?? 0);
  const sampleRate = Number(probe.streams?.[0]?.sample_rate ?? 0);
  if (!channels || !sampleRate) throw new Error("No audio stream");
  const durationSeconds = Number(probe.format?.duration ?? 0);
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true,astats=metadata=0", "-f", "null", "-"], { maxBuffer: 128 * 1024 * 1024 });
  const integratedLufs = metric(stderr, /Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+|-inf) LUFS/);
  const loudnessRange = metric(stderr, /Loudness range:\s*\n\s*LRA:\s*(-?[\d.]+) LU/);
  const truePeakDb = metric(stderr, /True peak:\s*\n\s*Peak:\s*(-?[\d.]+|-inf) dBFS/);
  const shortTerm = [...stderr.matchAll(/\bS:\s*(-?[\d.]+)\s+I:/g)].map((m) => Number(m[1])).filter((v) => v > -100);
  const shortTermMaxLufs = shortTerm.length ? Math.max(...shortTerm) : -Infinity;
  const channelStats = [...stderr.matchAll(/Channel: (\d+)\n([\s\S]*?)(?=\[[^\n]+\] (?:Channel:|Overall))/g)];
  const rms = channelStats.map((m) => metric(m[2], /RMS level dB:\s*(-?[\d.]+|-inf)/));
  const samplePeakDb = channelStats.length ? Math.max(...channelStats.map((m) => metric(m[2], /Peak level dB:\s*(-?[\d.]+|-inf)/))) : -Infinity;
  const clippedSamples = Array<number>(channels).fill(0);
  const sums = Array<number>(channels).fill(0);
  let lastAudibleFrame = -1;
  let frames = 0;
  await scanPcm(file, channels, (bytes, offset) => {
    for (let ch = 0; ch < channels; ch++) {
      const value = bytes.readFloatLE(offset + ch * 4);
      sums[ch] += value;
      if (Math.abs(value) >= 0.999) clippedSamples[ch]++;
      if (Math.abs(value) >= 0.001) lastAudibleFrame = frames;
    }
    frames++;
  });
  const dcOffset = sums.map((sum) => frames ? sum / frames : 0);
  const tailSeconds = frames ? (frames - 1 - lastAudibleFrame) / sampleRate : 0;
  let xy = 0, xx = 0, yy = 0, x = 0, y = 0, lowFrames = 0;
  if (channels >= 2) await scanPcm(file, channels, (bytes, offset) => {
    const left = bytes.readFloatLE(offset), right = bytes.readFloatLE(offset + 4);
    xy += left * right;
    xx += left * left;
    yy += right * right;
    x += left;
    y += right;
    lowFrames++;
  }, ["lowpass=f=120", "aresample=8000"]);
  // Remove DC so a shared offset cannot hide out-of-phase bass.
  const covariance = xy - x * y / (lowFrames || 1);
  const leftPower = xx - x * x / (lowFrames || 1);
  const rightPower = yy - y * y / (lowFrames || 1);
  const lowBandCorrelation = channels < 2 ? 1 : leftPower > 0 && rightPower > 0 ? covariance / Math.sqrt(leftPower * rightPower) : 0;
  const balanceDb = channels < 2 ? 0 : rms[0] === -Infinity && rms[1] === -Infinity ? 0 : (rms[0] ?? -Infinity) - (rms[1] ?? -Infinity);
  return { integratedLufs, shortTermMaxLufs, loudnessRange, truePeakDb, samplePeakDb, clippedSamples, dcOffset, balanceDb, lowBandCorrelation, tailSeconds, durationSeconds };
}
