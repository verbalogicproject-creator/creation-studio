// System helpers only: no linked Chromaprint library, no network or model calls.
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

export type FingerprintProvenance = { block: string; tool: string; version: string | null; licence: string };
export const run = promisify(execFile);
let helper: Promise<FingerprintProvenance> | undefined;

export function ffmpegProvenance(): Promise<FingerprintProvenance> {
  return helper ??= run("ffmpeg", ["-version"]).then(({ stdout }) => ({
    block: "identify audio decode", tool: "ffmpeg (system binary, separate process)",
    version: /ffmpeg version (\S+)/.exec(stdout)?.[1] ?? null,
    licence: stdout.includes("--enable-nonfree") ? "nonfree system build (separate process)" : stdout.includes("--enable-gpl") ? "GPL-2.0+ system build (separate process)" : "LGPL-2.1+ (separate process)",
  }));
}

/** Stream all mono PCM, retaining only the overlap needed by the caller. No duration truncation. */
export async function decodeFrames(file: string, sampleRate: number, size: number, hop: number, onFrame: (x: Float32Array, t: number) => void): Promise<number> {
  const child = spawn("ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-map", "0:a:0", "-ac", "1", "-ar", String(sampleRate), "-f", "f32le", "-"], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (b: Buffer) => { stderr = (stderr + b.toString()).slice(-8192); });
  // Install before reading: even a synchronous spawn failure is always observed.
  const finished = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg PCM decode failed (${code}): ${stderr}`)));
  });
  void finished.catch(() => {});
  let pending = Buffer.alloc(0), totalBytes = 0, frame = 0;
  try {
    for await (const chunk of child.stdout) {
      const b = chunk as Buffer;
      totalBytes += b.length;
      pending = Buffer.concat([pending, b]);
      let at = 0;
      while (at + size * 4 <= pending.length) {
        const x = new Float32Array(size);
        for (let i = 0; i < size; i++) x[i] = pending.readFloatLE(at + i * 4);
        onFrame(x, frame++);
        at += hop * 4;
      }
      pending = pending.subarray(at);
    }
    await finished;
    return totalBytes / 4 / sampleRate;
  } catch (e) {
    child.kill();
    await finished.catch(() => {});
    throw e;
  }
}
