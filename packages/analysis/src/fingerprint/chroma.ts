import crypto from "node:crypto";
import { ffmpegProvenance, run, type FingerprintProvenance } from "./process.ts";

export const CHROMA_FRAME_SECONDS = 4096 / 3 / 11025; // algorithm 2's subfingerprint hop
export type ChromaFingerprint = { schema: "fingerprint.chroma/v1"; raw: number[]; hash: string; provenance: FingerprintProvenance[] };

export function chromaHash(raw: readonly number[]): string {
  const bytes = Buffer.alloc(raw.length * 4);
  raw.forEach((v, i) => bytes.writeUInt32LE(v >>> 0, i * 4));
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export async function chromaprint(file: string): Promise<ChromaFingerprint> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-map", "0:a:0", "-vn", "-f", "chromaprint", "-algorithm", "2", "-fp_format", "raw", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  // The raw muxer writes little-endian uint32 words, NOT the fpcalc comma-separated text.
  if (stdout.length % 4) throw new Error("Invalid raw Chromaprint byte length");
  const raw: number[] = [];
  for (let i = 0; i < stdout.length; i += 4) raw.push(stdout.readUInt32LE(i));
  return { schema: "fingerprint.chroma/v1", raw, hash: chromaHash(raw), provenance: [
    await ffmpegProvenance(),
    { block: "identify exact", tool: "Chromaprint via ffmpeg chromaprint muxer (algorithm 2, raw); SHA-256", version: "2", licence: "Chromaprint: MIT, LGPL-2.1 as a whole (system helper only); project hash/alignment code" },
  ] };
}

function popcount(v: number): number {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export type ChromaSimilarity = { similarity: number; bitErrorRate: number; offsetFrames: number; offsetSeconds: number; comparedFrames: number };
/** Best alignment with >=80% of the shorter fingerprint; offset is b's time minus a's time.
 * Empty/short fingerprints supply no identity evidence. maxShift is optional for full-take lookup. */
export function chromaSimilarity(a: readonly number[], b: readonly number[], maxShift?: number): ChromaSimilarity {
  const shorter = Math.min(a.length, b.length), min = Math.max(16, Math.ceil(shorter * 0.8));
  let best: ChromaSimilarity = { similarity: 0, bitErrorRate: 1, offsetFrames: 0, offsetSeconds: 0, comparedFrames: 0 };
  if (shorter < min) return best;
  const lo = Math.max(min - a.length, maxShift === undefined ? -Infinity : -maxShift);
  const hi = Math.min(b.length - min, maxShift === undefined ? Infinity : maxShift);
  // Test zero first, then closest shifts. Exact matches terminate immediately.
  const shifts = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).sort((x, y) => Math.abs(x) - Math.abs(y));
  for (const shift of shifts) {
    const start = Math.max(0, -shift), end = Math.min(a.length, b.length - shift), n = end - start;
    let errors = 0;
    for (let i = start; i < end; i++) {
      errors += popcount((a[i]! ^ b[i + shift]!) >>> 0);
      if (errors > best.bitErrorRate * n * 32) break;
    }
    const ber = errors / (32 * n);
    if (ber < best.bitErrorRate || (ber === best.bitErrorRate && n > best.comparedFrames)) best = { similarity: 1 - ber, bitErrorRate: ber, offsetFrames: shift, offsetSeconds: shift * CHROMA_FRAME_SECONDS, comparedFrames: n };
    if (ber === 0 && n === shorter) break;
  }
  return best;
}

/** Constant chroma (silence/single tones) cannot identify a recording. */
export const informativeChroma = (raw: readonly number[]) => raw.length >= 16 && new Set(raw).size >= 8;
