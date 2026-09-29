// Shared audio helpers for the narration tools: WAV header checks, PCM wrapping and
// MP3 encoding (pure JS, since native encoders don't run from the SD card).
import { Mp3Encoder } from "@breezystack/lamejs";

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

// 16-bit mono PCM WAV to MP3 at the WAV's own sample rate. Throws on any other format.
export function wavToMp3(buf, name = "clip", kbps = 96) {
  const w = wavInfo(buf);
  if (!w || w.format !== 1 || w.channels !== 1 || w.bits !== 16) throw new Error(`${name}: want 16-bit mono PCM WAV, got ${JSON.stringify(w)}`);
  const pcm = new Int16Array(w.dataBytes / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = buf.readInt16LE(w.dataOffset + i * 2);
  const enc = new Mp3Encoder(1, w.rate, kbps);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) parts.push(enc.encodeBuffer(pcm.subarray(i, i + 1152)));
  parts.push(enc.flush());
  return { mp3: Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.length))), rate: w.rate, seconds: w.seconds };
}
