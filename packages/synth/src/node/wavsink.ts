// A streaming stereo WAV writer for the exports: the header is written first (the length is known), samples follow chunk by chunk.
import fs from "node:fs";
import path from "node:path";
import { toInt } from "../core/wav.ts";
import { rng } from "../rng.ts";

export type WavFormat = "f32" | "s24" | "s16";

export class WavSink {
  /** The largest absolute sample written (linear). */
  peak = 0;
  written = 0;
  private fd: number;
  private bytes: number;
  private dither: (() => number) | null;
  private pcm: Buffer;

  constructor(readonly file: string, readonly frames: number, readonly sampleRate: number, readonly format: WavFormat, seed: number, chunk = 4096) {
    this.bytes = format === "s16" ? 2 : format === "s24" ? 3 : 4;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.fd = fs.openSync(file, "w");
    const header = Buffer.alloc(44), dataBytes = frames * 2 * this.bytes;
    header.write("RIFF", 0); header.writeUInt32LE(36 + dataBytes, 4); header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16); header.writeUInt16LE(format === "f32" ? 3 : 1, 20); header.writeUInt16LE(2, 22);
    header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2 * this.bytes, 28); header.writeUInt16LE(2 * this.bytes, 32);
    header.writeUInt16LE(this.bytes * 8, 34); header.write("data", 36); header.writeUInt32LE(dataBytes, 40);
    fs.writeSync(this.fd, header);
    this.dither = format === "f32" ? null : rng(seed);
    this.pcm = Buffer.alloc(chunk * 2 * this.bytes);
  }

  /** Append `n` frames (at most the chunk size given to the constructor per call). Samples past the declared length are ignored. */
  write(l: Float32Array, r: Float32Array, n: number) {
    n = Math.min(n, this.frames - this.written);
    if (n <= 0) return;
    if (this.pcm.length < n * 2 * this.bytes) this.pcm = Buffer.alloc(n * 2 * this.bytes);
    const out = [l, r], { bytes, format, pcm } = this;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 2; c++) {
        const x = out[c]![i]!, o = (i * 2 + c) * bytes;
        if (Math.abs(x) > this.peak) this.peak = Math.abs(x);
        if (format === "f32") pcm.writeFloatLE(Number.isFinite(x) ? x : 0, o);
        else {
          const v = toInt(x, format === "s16" ? 16 : 24, this.dither!() - this.dither!());
          if (format === "s16") pcm.writeInt16LE(v, o);
          else pcm.writeIntLE(v, o, 3);
        }
      }
    }
    fs.writeSync(this.fd, pcm, 0, n * 2 * bytes);
    this.written += n;
  }

  close() { fs.closeSync(this.fd); }
  get peakDb() { return this.peak > 0 ? 20 * Math.log10(this.peak) : -Infinity; }
}
