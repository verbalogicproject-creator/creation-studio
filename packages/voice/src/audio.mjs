// Shared audio helpers for the narration tools: WAV header checks, PCM wrapping and
// MP3 encoding (the ffmpeg binary in a separate process: libmp3lame is LGPL, so it stays out of our code and our dependencies).
import { execFileSync } from "node:child_process";

// Format of a WAV buffer, or null if it isn't one.
export function wavInfo(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12;
  let fmt;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") {
      fmt = { format: buf.readUInt16LE(off + 8), channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    }
    if (id === "data" && fmt) {
      const dataBytes = Math.min(size, buf.length - off - 8);
      return { ...fmt, dataOffset: off + 8, dataBytes, seconds: dataBytes / (fmt.rate * fmt.channels * (fmt.bits / 8)) };
    }
    off += 8 + size + (size % 2);
  }
  return null;
}

// Headerless 16-bit mono PCM (audio/l16) gets a standard WAV header.
export function wrapPcm(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// 16-bit mono PCM WAV to MP3 at the WAV's own sample rate, constant `kbps`, mono, no ID3 or Xing header (bare frames, as before).
// Throws on any other format, or if ffmpeg fails.
export function wavToMp3(buf, name = "clip", kbps = 96) {
  const w = wavInfo(buf);
  if (!w || w.format !== 1 || w.channels !== 1 || w.bits !== 16) throw new Error(`${name}: want 16-bit mono PCM WAV, got ${JSON.stringify(w)}`);
  let mp3;
  try {
    mp3 = execFileSync("ffmpeg", ["-v", "error", "-f", "wav", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", `${kbps}k`, "-ac", "1", "-ar", String(w.rate), "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "pipe:1"], { input: buf, maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    throw new Error(`${name}: ffmpeg could not encode the MP3: ${String(e.stderr || e.message).trim().slice(0, 200)}`);
  }
  return { mp3: Buffer.from(mp3), rate: w.rate, seconds: w.seconds };
}
