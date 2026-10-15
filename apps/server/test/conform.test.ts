import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
// The route's contract is the DSP/conform path, not ffmpeg's probe implementation.
vi.mock("../../../packages/core/src/ffmpeg.ts", () => ({ probe: async () => ({ duration: 24, sampleRate: 44100, channels: 1 }), loudness: async () => -12 }));
vi.mock("../../../packages/analysis/src/fingerprint/index.ts", () => ({ fingerprintAsset: async () => {} }));
import { addAsset, assetPath, getAsset } from "@creation-studio/core";
import { app } from "../src/app.ts";

const DEVICE = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const LOCAL = { host: "127.0.0.1:5174", origin: "http://127.0.0.1:5174", "content-type": "application/json" };

/** A 24-bit-free 16-bit click loop whose source grid is 140 BPM. */
function clickLoop(): Buffer {
  const rate = 44100, seconds = 24, frames = rate * seconds, samples = Buffer.alloc(frames * 2);
  const period = (60 * rate) / 140;
  for (let beat = 0; Math.round(beat * period) < frames; beat++) {
    const start = Math.round(beat * period);
    for (let i = 0; i < 500 && start + i < frames; i++) samples.writeInt16LE(Math.round(24000 * Math.exp(-i / 80) * Math.sin((2 * Math.PI * 1200 * i) / rate)), (start + i) * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + samples.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, samples]);
}

describe("POST /api/conform", () => {
  it("measures a synthetic 140 BPM loop, bakes it to the song's 145 BPM, and records provenance", async () => {
    const source = await addAsset({ source: "upload", model: "test", kind: "derived", title: "140 loop", prompt: "test loop", audio: clickLoop(), ext: "wav", mime: "audio/wav", licence: "yours" });
    const response = await app.request("http://127.0.0.1:5174/api/conform", {
      method: "POST", headers: LOCAL, body: JSON.stringify({ asset: source.id, bpm: 145, lengthBeats: 56, loop: true }),
    }, DEVICE);
    expect(response.status).toBe(201);
    const body = await response.json() as { asset: { id: string; parentAsset?: string }; lengthBeats: number; sourceBpm: number };
    expect(body.asset.parentAsset).toBe(source.id);
    expect(body.lengthBeats).toBe(56);
    expect(body.sourceBpm).toBeGreaterThan(0);
    const baked = getAsset(body.asset.id)!;
    expect(baked.parentId).toBe(source.id);
    expect(baked.meta.tempoConform).toMatchObject({ parentAsset: source.id, targetBpm: 145, loop: true });
    expect(fs.existsSync(assetPath(baked))).toBe(true);
  });

  it("refuses GET; baking is an Origin-guarded POST only", async () => {
    const response = await app.request("http://127.0.0.1:5174/api/conform", { method: "GET", headers: LOCAL }, DEVICE);
    expect(response.status).toBe(405);
  });
});
