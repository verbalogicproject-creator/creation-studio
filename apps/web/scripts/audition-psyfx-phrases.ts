// The Psy FX audition phrases and measurements (FX4): one-shot sweeps play their real length, never a repeating starter
// line. Split from audition-sounds.ts when FX4 and the Wavetable pack (WT4) merged; that script renders, this module decides.
import fs from "node:fs";
import path from "node:path";
import type { Song, Sound } from "@creation-studio/synth";

type PhraseNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean };
const mk = (list: [number, number, number, number?, boolean?, boolean?][]): PhraseNote[] => list.map(([pitch, start, duration, velocity = 0.8, slide = false, accent = false], i) => ({ id: `n${i + 1}`, pitch, start, duration, velocity, slide, accent }));

export function psyfxPhrase(sound: Pick<Sound, "id" | "params" | "tags">) {
  const group = sound.tags.find((tag) => ["riser", "downlifter", "laser", "impact", "texture"].includes(tag));
  const length = (sound.params.length ?? 4) * 4;
  const secondsInBeats = (seconds: number) => seconds * 145 / 60;
  let notes: PhraseNote[], kicks: PhraseNote[] = [], endBeat = 16;
  if (group === "riser" || group === "downlifter") {
    notes = mk([[60, 0, length, 0.9]]);
    endBeat = length + 1;
    // The task's final restriction allows kick accompaniment for risers and impacts only.
    if (group === "riser") kicks = mk([[36, length, 0.25, 0.85]]);
  } else if (group === "laser") {
    notes = mk(Array.from({ length: 16 }, (_, i) => [60, i, Math.min(0.95, secondsInBeats((sound.params.zap_ms ?? 180) / 1000) + 0.03), 0.9]));
  } else if (group === "impact") {
    const reverse = sound.id === "fx-impact-reverse";
    const duration = secondsInBeats((sound.params.zap_ms ?? 650) / 1000);
    const hits = reverse ? [4, 8, 12, 16] : [0, 4, 8, 12];
    notes = mk(hits.map((at) => [48, reverse ? at - duration : at, Math.min(3.95, duration + 0.03), 0.95]));
    kicks = mk(hits.map((at) => [36, at, 0.25, 0.85]));
    endBeat = reverse ? 17 : 16;
  } else {
    notes = mk([[sound.id === "fx-texture-water" ? 72 : 60, 0, 16, 0.9]]);
  }
  return { group: group ?? "texture", notes, kicks, endBeat, tailSeconds: 1.5 };
}

/** Same phrase and faders for the Sound and init reference; accompaniment never masks the solo measurement. */
export function psyfxAudition(song: Song, channel: string, sound: Pick<Sound, "id" | "params" | "tags">, withKick = true): Song {
  const out = structuredClone(song), phrase = psyfxPhrase(sound);
  const kicks = withKick ? phrase.kicks : [];
  for (const c of out.channels) {
    c.solo = c.id === channel || (c.id === "kick" && kicks.length > 0);
    // A quiet timing marker; the FX track keeps the page's default -3 dB fader.
    if (c.id === "kick") c.volDb = -36;
  }
  out.patterns = [{ id: "fx-audition", kind: "midi", name: sound.id, lengthBeats: phrase.endBeat,
    notes: { [channel]: phrase.notes, ...(kicks.length ? { kick: kicks } : {}) } }];
  out.lanes = [{ id: "fx-audition", name: "Solo audition", muted: false, blocks: [{ id: "fx-audition", pattern: "fx-audition", start: 0, length: phrase.endBeat, offset: 0, muted: false }] }];
  out.loop = { enabled: false, start: 0, end: phrase.endBeat };
  return out;
}

/** Read float WAVs directly: no ffprobe process or codec dependency in this worker. */
export function measurePsyfxWav(file: string) {
  const bytes = fs.readFileSync(file);
  let start = 0, size = 0, channels = 0, rate = 0, format = 0, bits = 0;
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") throw new Error(`Not a WAV: ${file}`);
  for (let at = 12; at + 8 <= bytes.length;) {
    const tag = bytes.toString("ascii", at, at + 4), n = bytes.readUInt32LE(at + 4);
    if (tag === "fmt ") { format = bytes.readUInt16LE(at + 8); channels = bytes.readUInt16LE(at + 10); rate = bytes.readUInt32LE(at + 12); bits = bytes.readUInt16LE(at + 22); }
    if (tag === "data") { start = at + 8; size = n; break; }
    at += 8 + n + (n % 2);
  }
  if (format !== 3 || bits !== 32 || channels !== 2 || !size) throw new Error(`Expected stereo float32: ${file}`);
  const frames = size / 8, mono = new Float32Array(frames), envelope = Array(32).fill(0) as number[];
  let square = 0, peak = 0, nonfinite = 0, clipped = 0, sideSquare = 0;
  for (let i = 0; i < frames; i++) {
    const l = bytes.readFloatLE(start + i * 8), r = bytes.readFloatLE(start + i * 8 + 4);
    if (!Number.isFinite(l) || !Number.isFinite(r)) { nonfinite++; continue; }
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    if (Math.max(Math.abs(l), Math.abs(r)) >= 1) clipped++;
    const energy = (l * l + r * r) / 2;
    square += energy; sideSquare += (l - r) ** 2 / 4;
    mono[i] = (l + r) / 2;
    envelope[Math.min(31, Math.floor(i / frames * 32))]! += energy;
  }
  const rms = Math.sqrt(square / frames), db = (n: number) => 20 * Math.log10(Math.max(1e-12, n));
  const env = envelope.map((n) => Math.sqrt(n / Math.ceil(frames / 32)) / Math.max(rms, 1e-12));
  // Time-normalised, gain-normalised samples support the requested group-average difference.
  const wave = Array.from({ length: 65536 }, (_, i) => mono[Math.min(frames - 1, Math.floor(i / 65536 * frames))]! / Math.max(rms, 1e-12));
  // Average Hann-windowed spectra: logarithmic bands + RMS envelope prevent the noise seed
  // alone from passing a pair of perceptually similar noise patches as different sounds.
  const bands = Array(24).fill(0) as number[], n = 2048;
  let centroidNum = 0, centroidDen = 0;
  for (let slice = 0; slice < 64; slice++) {
    const offset = Math.floor(slice / 64 * Math.max(0, frames - n));
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (mono[offset + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const v = re[i]!; re[i] = re[j]!; re[j] = v; }
    }
    for (let len = 2; len <= n; len *= 2) {
      for (let at = 0; at < n; at += len) {
        for (let j = 0; j < len / 2; j++) {
          const angle = -2 * Math.PI * j / len, c = Math.cos(angle), s = Math.sin(angle), a = at + j, b = a + len / 2;
          const tr = re[b]! * c - im[b]! * s, ti = re[b]! * s + im[b]! * c;
          re[b] = re[a]! - tr; im[b] = im[a]! - ti; re[a]! += tr; im[a]! += ti;
        }
      }
    }
    for (let i = 1; i < n / 2; i++) {
      const hz = i * rate / n, power = re[i]! ** 2 + im[i]! ** 2;
      const band = Math.max(0, Math.min(23, Math.floor(Math.log(hz / 20) / Math.log(20000 / 20) * 24)));
      bands[band]! += power; centroidNum += hz * power; centroidDen += power;
    }
  }
  const bandSum = bands.reduce((a, b) => a + b, 0);
  const spectrum = bands.map((p) => Math.sqrt(p / Math.max(bandSum, 1e-12)));
  return { file: path.basename(file), seconds: frames / rate, peakDb: db(peak), rmsDb: db(rms), clipped, nonfinite,
    centroidHz: centroidNum / Math.max(centroidDen, 1e-12), stereoSide: Math.sqrt(sideSquare / Math.max(square, 1e-12)), envelope: env, spectrum, wave };
}

export function psyfxDifferences(rows: ReturnType<typeof measurePsyfxWav>[]) {
  const mean = Array.from({ length: 65536 }, (_, i) => rows.reduce((sum, r) => sum + r.wave[i]!, 0) / rows.length);
  const rmsDiff = (a: number[], b: number[]) => Math.sqrt(a.reduce((sum, n, i) => sum + (n - b[i]!) ** 2, 0) / a.length);
  return rows.map((row) => {
    const distances = rows.filter((other) => other !== row).map((other) => ({ file: other.file,
      // Dimensionless gain-invariant feature distance; separate weight for envelope and spectrum.
      distance: Math.sqrt(rmsDiff(row.spectrum, other.spectrum) ** 2 + (rmsDiff(row.envelope, other.envelope) / 4) ** 2 + (row.stereoSide - other.stereoSide) ** 2 / 4),
      waveDistance: rmsDiff(row.wave, other.wave),
    })).sort((a, b) => a.distance - b.distance);
    const nearest = distances[0] ?? { file: "No other Sound in this filtered group", distance: 1, waveDistance: 1 };
    const { envelope, spectrum, wave, ...measurement } = row;
    void envelope; void spectrum; void wave;
    return { ...measurement, groupDifferenceDb: row.rmsDb + 20 * Math.log10(Math.max(1e-12, rmsDiff(row.wave, mean))), nearest,
      nearlyIdentical: distances.some((d) => d.distance < 0.05 || d.waveDistance < 0.1) };
  });
}
