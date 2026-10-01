// The voice package's audio helpers: WAV checks and the ffmpeg-based MP3 encoder (no in-process encoder library).
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs
import { wavInfo, wavToMp3, wrapPcm } from "../src/audio.mjs";

const tone = (rate: number, seconds: number) => {
  const pcm = Buffer.alloc(Math.round(rate * seconds) * 2);
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), i * 2);
  return wrapPcm(pcm, rate) as Buffer;
};

describe("wavInfo and wrapPcm", () => {
  it("reads back what wrapPcm wrote", () => {
    const w = wavInfo(tone(24000, 0.5));
    expect(w).toMatchObject({ format: 1, channels: 1, rate: 24000, bits: 16 });
    expect(w.seconds).toBeCloseTo(0.5, 3);
    expect(wavInfo(Buffer.from("not a wav file at all"))).toBeNull();
  });
});

describe("wavToMp3 (ffmpeg)", () => {
  for (const [rate, kbps] of [[24000, 96], [44100, 128]] as const) {
    it(`encodes a ${rate} Hz mono WAV to a constant ${kbps} kbps mono MP3 at the same rate, bare frames, the same length`, () => {
      const { mp3, rate: r, seconds } = wavToMp3(tone(rate, 2), "t", kbps) as { mp3: Buffer; rate: number; seconds: number };
      expect(r).toBe(rate);
      expect(seconds).toBeCloseTo(2, 2);
      // MPEG audio frame sync at the start, and no ID3 tag.
      expect(mp3[0]).toBe(0xff);
      expect((mp3[1]! & 0xe0)).toBe(0xe0);
      expect(mp3.toString("latin1", 0, 3)).not.toBe("ID3");
      // About kbps x seconds / 8 bytes.
      expect(Math.abs(mp3.length - (kbps * 1000 * 2) / 8) / ((kbps * 1000 * 2) / 8)).toBeLessThan(0.08);
      const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,channels,sample_rate,bit_rate", "-of", "json", "-f", "mp3", "-i", "pipe:0"], { input: mp3 }).toString());
      expect(probe.streams[0]).toMatchObject({ codec_name: "mp3", channels: 1, sample_rate: String(rate), bit_rate: String(kbps * 1000) });
    });
  }
  it("refuses anything but 16-bit mono PCM, naming the clip", () => {
    const stereo = Buffer.from(tone(24000, 0.1));
    stereo.writeUInt16LE(2, 22);
    expect(() => wavToMp3(stereo, "line-7")).toThrow(/line-7: want 16-bit mono PCM WAV/);
    expect(() => wavToMp3(Buffer.from("junk"), "x")).toThrow();
  });
});
