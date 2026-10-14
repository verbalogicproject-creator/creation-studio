// Offline Oracle bake. Signalsmith (MIT) owns tempo/pitch processing; the remaining operations are finite buffer edits.
import { encodeWav } from "../core/wav.ts";
import { decodeWav, type SampleData } from "../engine/sampler.ts";
import { STRETCH_BLOCK, Stretcher } from "../engine/stretch.ts";
import type { OracleGate } from "../schema/oracle.ts";

export { decodeWav as decodeOracleWav };
export type ConformOptions = {
  bpm: number; key?: string; lengthBeats: number; oneShot?: boolean; seamSeconds?: number;
};
export type ConformedAudio = { audio: Uint8Array; gate: OracleGate; srcIn: number; srcOut: number; lengthBeats: number };

/** Crossfade the continuation after bar N into the start of the N-bar crop, without shortening the grid length. */
export function oracleLoop(channels: readonly Float32Array[], frames: number, fadeFrames: number): Float32Array[] {
  const fade = Math.max(2, Math.min(Math.round(fadeFrames), Math.floor(frames / 2)));
  if (frames < 4 || channels.some((c) => c.length < frames + fade)) throw new Error("Oracle needs extra audio after the loop for its seam. Import N+1 bars or generate again.");
  return channels.map((input) => {
    const out = input.slice(0, frames);
    for (let i = 0; i < fade; i++) {
      const w = i / (fade - 1);
      out[i] = input[frames + i]! * (1 - w) + input[i]! * w;
    }
    return out;
  });
}

export function conformOracle(bytes: Uint8Array, gate: OracleGate, options: ConformOptions): ConformedAudio {
  if (gate.verdict === "rejected") throw new Error("Rejected Oracle audio cannot be conformed.");
  const data = decodeWav(bytes);
  if (!data.channels.length || !data.channels[0]!.length || !(data.rate > 0) || data.channels.some((c) => c.some((v) => !Number.isFinite(v)))) throw new Error("Oracle audio is empty or non-finite.");
  const rate = gate.verdict === "skipped" ? 1 : options.bpm / (gate.sourceBpm ?? options.bpm);
  const frames = Math.floor(data.channels[0]!.length / rate);
  let channels = data.channels;
  if (rate !== 1 || gate.semitones !== 0) {
    const s = Stretcher.create(data.rate);
    if (!s) throw new Error(`Oracle conform needs Signalsmith: ${Stretcher.reason ?? "unavailable"}.`);
    const base = -Math.ceil(s.latencyFrames / STRETCH_BLOCK) * STRETCH_BLOCK;
    s.start(channels[0]!, channels[1] ?? channels[0]!, base / data.rate, base * rate / data.rate, rate, gate.semitones);
    channels = [new Float32Array(frames), new Float32Array(frames)];
    // Match AudioPlayer's deterministic latency warm-up. Never substitute tape for a failed stretcher.
    for (let at = base; at < frames; at += STRETCH_BLOCK) {
      const block = s.block(at / data.rate);
      if (at >= 0) for (let c = 0; c < 2; c++) channels[c]!.set(block[c]!.subarray(0, Math.min(STRETCH_BLOCK, frames - at)), at);
    }
  }
  const count = options.oneShot ? frames : Math.round(options.lengthBeats * 60 / options.bpm * data.rate);
  channels = options.oneShot ? channels : oracleLoop(channels, count, Math.round((options.seamSeconds ?? 0.02) * data.rate));
  if (channels.some((c) => c.some((v) => !Number.isFinite(v)))) throw new Error("Oracle conform returned non-finite audio.");
  return { audio: encodeWav(channels, data.rate, { format: "s24" }), srcIn: 0, srcOut: count / data.rate,
    lengthBeats: options.oneShot ? count / data.rate * options.bpm / 60 : options.lengthBeats,
    gate: { ...gate, conformedAt: { bpm: options.bpm, ...(options.key ? { key: options.key } : {}) } } };
}

/** Offline stem mix, pre-summed once so launch/view changes never allocate or mix stems live. */
export function sumOracleStems(stems: readonly Uint8Array[]): Uint8Array {
  const data = stems.map((s) => decodeWav(s)), first = data[0];
  if (!first || data.some((d) => d.rate !== first.rate || d.channels[0]!.length !== first.channels[0]!.length)) throw new Error("Oracle stems must have the same sample rate and length.");
  const channels = Array.from({ length: Math.max(...data.map((d) => d.channels.length)) }, () => new Float32Array(first.channels[0]!.length));
  for (const d of data) for (let c = 0; c < channels.length; c++) {
    const source = d.channels[c] ?? d.channels[0]!;
    for (let i = 0; i < source.length; i++) channels[c]![i] += source[i]!;
  }
  // Float WAV preserves sums above full scale; the engine's output guard remains the playback authority.
  return encodeWav(channels, first.rate, { format: "f32" });
}

/** Mono input at its actual sample rate for the existing DSP measurement functions. */
export function oracleMono(data: SampleData): Float32Array {
  const out = new Float32Array(data.channels[0]!.length);
  for (const ch of data.channels) for (let i = 0; i < out.length; i++) out[i] += ch[i]! / data.channels.length;
  return out;
}
