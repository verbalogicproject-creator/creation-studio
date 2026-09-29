// SPDX-License-Identifier: Apache-2.0
// Ported from SAG-synth src/core/wav.ts (Copyright 2026 Eyal Nof, Apache-2.0).
// Changes: 24-bit PCM and 32-bit float added, and optional TPDF dither for the integer formats.
//
// PCM samples to a .wav file. The render is floating point; this is where it becomes
// integers, so clipping (a sample past ±1 is clamped, never wrapped into a loud click) and
// rounding (symmetric, so silence stays silence) are unit tests.

export const WAV_HEADER_BYTES = 44;

export type WavFormat = "s16" | "s24" | "f32";

export interface WavOptions {
  format?: WavFormat;
  /**
   * Uniform random numbers in [0, 1) for TPDF dither on s16/s24 (two per sample, ±1 LSB).
   * Pass a seeded RNG (rng.ts) to keep exports reproducible; omit for no dither.
   */
  dither?: () => number;
}

/** One float sample to a signed integer of `bits`: clamped to ±1, scaled, rounded. */
export function toInt(sample: number, bits: 16 | 24, dither = 0): number {
  if (!Number.isFinite(sample)) return 0;
  const clamped = Math.max(-1, Math.min(1, sample));
  const pos = 2 ** (bits - 1) - 1, neg = 2 ** (bits - 1);
  const scaled = (clamped < 0 ? clamped * neg : clamped * pos) + dither;
  // `+ 0` folds -0 into 0: silence is one value, not two.
  return Math.max(-neg, Math.min(pos, Math.round(scaled))) + 0;
}

/** Kept for SAG-synth callers: 16-bit without dither. */
export function toInt16(sample: number): number {
  return toInt(sample, 16);
}

/** Encode channels of equal length (stereo is [left, right]). Shorter channels are padded with silence. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number, options: WavOptions = {}): Uint8Array {
  if (channels.length === 0) throw new Error("encodeWav: no channels");
  const format = options.format ?? "s16";
  const bytesPerSample = format === "s16" ? 2 : format === "s24" ? 3 : 4;
  const frames = channels[0]!.length;
  const count = channels.length;
  const dataBytes = frames * count * bytesPerSample;
  const bytes = new Uint8Array(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };

  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, format === "f32" ? 3 : 1, true); // 3 = IEEE float, 1 = PCM
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * bytesPerSample, true);
  view.setUint16(32, count * bytesPerSample, true);
  view.setUint16(34, bytesPerSample * 8, true);
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);

  const rnd = options.dither;
  let offset = WAV_HEADER_BYTES;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < count; channel += 1) {
      const sample = channels[channel]![frame] ?? 0;
      if (format === "f32") {
        view.setFloat32(offset, Number.isFinite(sample) ? sample : 0, true);
      } else {
        const tpdf = rnd ? rnd() - rnd() : 0;
        if (format === "s16") view.setInt16(offset, toInt(sample, 16, tpdf), true);
        else {
          const v = toInt(sample, 24, tpdf);
          view.setUint8(offset, v & 0xff);
          view.setUint8(offset + 1, (v >> 8) & 0xff);
          view.setUint8(offset + 2, (v >> 16) & 0xff);
        }
      }
      offset += bytesPerSample;
    }
  }
  return bytes;
}
