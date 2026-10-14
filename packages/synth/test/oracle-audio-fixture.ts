// Ordinary AudioPlayer renders captured BEFORE the Oracle gain hook (2026-10-14).
// Sources and arithmetic are deterministic fixtures, not measured DSP levels.
import { createHash } from "node:crypto";
import { AudioPlayer, type AudioPlay } from "../src/engine/audioplayer.ts";
import type { SampleData } from "../src/engine/sampler.ts";

export function ordinaryAudioFixture(mode: "tape" | "late" | "stretch", chunk: number): string {
  const sr = 48000, n = 8192;
  const source: SampleData = { rate: mode === "tape" ? 44100 : sr, channels: [0, 1].map((channel) =>
    Float32Array.from({ length: sr }, (_, i) => 0.15 * Math.sin(i * (0.057 + channel * 0.016)) + 0.02 * Math.cos(i * 0.123))) };
  const player = new AudioPlayer({ source }, sr);
  const p: AudioPlay = { id: "first", asset: "source", startFrame: mode === "late" ? -713 : 97,
    endFrame: 7301, src0: 0.003, rate: 0.83, srcIn: 0.003, srcOut: 0.02, loop: true, fadeIn: true, fadeOut: true,
    ...(mode === "stretch" ? { stretch: { semitones: 7 } } : {}) };
  const out = new Float32Array(n * 2);
  const actions = new Map<number, () => void>([
    [0, () => player.play(p, 0)],
    [1703, () => player.play({ ...p, id: "second", startFrame: 1703, endFrame: 6009, rate: 1.37, fadeIn: false }, 1703)],
    [3209, () => player.stop("first", 3209)],
    [4001, () => player.reconcile([{ ...p, id: "third", startFrame: 2907, endFrame: 7301, rate: 0.91 }], 4001)],
  ]);
  const boundaries = [...actions.keys(), n];
  for (let at = 0; at < n; ) {
    actions.get(at)?.();
    const next = Math.min(at + chunk, boundaries.find((b) => b > at)!);
    player.render(out, 0, n, at, next, at);
    at = next;
  }
  player.panic();
  return createHash("sha256").update(Buffer.from(out.buffer)).digest("hex");
}
