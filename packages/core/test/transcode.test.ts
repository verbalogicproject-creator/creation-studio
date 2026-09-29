import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transcode } from "../src/ffmpeg.ts";

const run = promisify(execFile);
let dir: string;
let input: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "transcode-test-"));
  input = join(dir, "mix.wav");
  await run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=0.1*sin(2*PI*440*t)|0.1*sin(2*PI*660*t):s=48000:d=3", "-c:a", "pcm_f32le", input]);
});
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

async function stream(file: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name,sample_rate,sample_fmt,bits_per_sample,bit_rate", "-of", "json", file]);
  return JSON.parse(stdout).streams[0];
}

describe("transcode", () => {
  for (const bits of [16, 24, 32] as const) for (const sampleRate of [44100, 48000] as const) {
    it(`writes ${bits}-bit WAV at ${sampleRate}`, async () => {
      const output = join(dir, `out-${bits}-${sampleRate}.wav`);
      const result = await transcode(input, output, { format: "wav", bits, sampleRate });
      const info = await stream(output);
      expect(info.codec_name).toBe(bits === 16 ? "pcm_s16le" : bits === 24 ? "pcm_s24le" : "pcm_f32le");
      expect(Number(info.sample_rate)).toBe(sampleRate);
      expect(Number(info.bits_per_sample)).toBe(bits);
      expect(result.bits).toBe(bits);
    });
  }
  for (const bitrateKbps of [192, 320] as const) {
    it(`writes ${bitrateKbps} kbps CBR MP3`, async () => {
      const output = join(dir, `out-${bitrateKbps}.mp3`);
      const result = await transcode(input, output, { format: "mp3", sampleRate: 44100, bitrateKbps });
      const info = await stream(output);
      expect(info.codec_name).toBe("mp3");
      expect(Number(info.sample_rate)).toBe(44100);
      expect(Number(info.bit_rate)).toBeGreaterThan(bitrateKbps * 1000 * 0.95);
      expect(Number(info.bit_rate)).toBeLessThan(bitrateKbps * 1000 * 1.05);
      expect(result.decodedTruePeak).toBeTypeOf("number");
    });
  }
  it("writes VBR MP3 q2", async () => {
    const output = join(dir, "out-vbr.mp3");
    const result = await transcode(input, output, { format: "mp3", sampleRate: 48000, vbrQuality: 2 });
    const info = await stream(output);
    expect(info.codec_name).toBe("mp3");
    expect(Number(info.sample_rate)).toBe(48000);
    expect(result.vbrQuality).toBe(2);
  });
  it("reaches the loudness target within the true-peak ceiling", async () => {
    const output = join(dir, "loud.wav");
    const result = await transcode(input, output, { format: "wav", bits: 24, sampleRate: 48000, loudness: { targetLufs: -20, truePeakDb: -1 } });
    expect(result.measured.lufsAfter).toBeCloseTo(-20, 0);
    expect(Math.abs(result.measured.lufsAfter + 20)).toBeLessThanOrEqual(0.5);
    expect(result.measured.truePeakAfter).toBeLessThanOrEqual(-1);
    expect(result.limited).toBe(false);
  });
  it("makes limiting explicit when static gain would exceed the ceiling", async () => {
    const output = join(dir, "limited.wav");
    const result = await transcode(input, output, { format: "wav", bits: 24, sampleRate: 44100, loudness: { targetLufs: -1, truePeakDb: -3 } }); // a sine peaks near its LUFS, so -1 LUFS must hit the -3 dBFS ceiling
    expect(result.limited).toBe(true);
    expect(result.measured.truePeakAfter).toBeLessThanOrEqual(-2.9);
  });
  it("keeps float conversion bit exact and dithers 16-bit only at the final step", async () => {
    const float = join(dir, "float.wav");
    const direct = join(dir, "direct.wav");
    const dithered = join(dir, "dithered.wav");
    const plain = join(dir, "plain.wav");
    await transcode(input, float, { format: "wav", bits: 32, sampleRate: 48000 });
    await run("ffmpeg", ["-v", "error", "-y", "-i", input, "-c:a", "pcm_f32le", direct]);
    expect(await readFile(float)).toEqual(await readFile(direct));
    await transcode(input, dithered, { format: "wav", bits: 16, sampleRate: 48000 });
    await run("ffmpeg", ["-v", "error", "-y", "-i", input, "-c:a", "pcm_s16le", plain]);
    const a = await readFile(dithered), b = await readFile(plain);
    let different = 0, maxDifference = 0;
    for (let i = 80; i + 1 < Math.min(a.length, b.length); i += 2) {
      const delta = Math.abs(a.readInt16LE(i) - b.readInt16LE(i));
      if (delta) different++;
      maxDifference = Math.max(maxDifference, delta);
    }
    expect(different).toBeGreaterThan(0);
    expect(maxDifference).toBeLessThanOrEqual(3);
  });
});
