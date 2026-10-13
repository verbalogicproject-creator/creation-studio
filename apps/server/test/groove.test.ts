import { describe, expect, it, vi } from "vitest";
vi.mock("../../../packages/core/src/ffmpeg.ts", () => ({ probe: async () => ({ duration: 1, sampleRate: 44100, channels: 1 }), loudness: async () => -12 }));
vi.mock("../../../packages/analysis/src/fingerprint/index.ts", () => ({ fingerprintAsset: async () => {} }));
import { addAsset, assetPath } from "@creation-studio/core";
import { captureGroove, drumGroove } from "@creation-studio/analysis";
import { createGrooveRoutes } from "../src/groove.ts";

const take = () => addAsset({ source: "upload", model: "upload", kind: "clip", title: "Fixture", prompt: "test", audio: Buffer.alloc(44), ext: "wav", mime: "audio/wav" });
const post = (routes: ReturnType<typeof createGrooveRoutes>, body: unknown) => routes.request("/groove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
describe("groove route", () => {
  it("resolves an audio WAV, captures synthetic drum notes and returns notes only", async () => {
    const signal = new Float32Array(44100);
    for (let i = 0; i < 3000; i++) signal[11025 + i] = Math.sin(2 * Math.PI * 80 * i / 44100) * Math.exp(-i / 1000);
    const capture: typeof captureGroove = vi.fn(async (_file, options) => drumGroove(signal, options.bpm, options.startSeconds));
    const routes = createGrooveRoutes(capture), asset = await take();
    const response = await post(routes, { asset: asset.id, part: "drums", bpm: 120, startSeconds: 0.25 });
    expect(response.status).toBe(200);
    const result = await response.json() as { notes: { pitch: number; beat: number }[] };
    expect(Object.keys(result)).toEqual(["notes"]);
    expect(result.notes).toMatchObject([{ pitch: 36, beat: 0 }]);
    expect(capture).toHaveBeenCalledWith(assetPath(asset), { part: "drums", bpm: 120, startSeconds: 0.25 });
    expect((await routes.request("/groove")).status).toBe(404);
  });
  it("validates requests and refuses missing/non-audio assets before capture", async () => {
    const capture = vi.fn<typeof captureGroove>(), routes = createGrooveRoutes(capture);
    expect((await post(routes, { asset: "missing", part: "drums", bpm: 120 })).status).toBe(404);
    for (const body of [{ asset: "missing", part: "voice", bpm: 120 }, { asset: "missing", part: "bass", bpm: 0 }, { asset: "missing", part: "bass", bpm: 120, startSeconds: -1 }]) expect((await post(routes, body)).status).toBe(422);
    const image = await addAsset({ source: "image", model: "fixture", kind: "image", title: "Image", prompt: "test", audio: Buffer.from("fixture"), ext: "png", mime: "image/png" });
    expect((await post(routes, { asset: image.id, part: "drums", bpm: 120 })).status).toBe(415);
    expect(capture).not.toHaveBeenCalled();
  });
  it("propagates the existing Basic Pitch missing message without a success fallback", async () => {
    const asset = await take();
    const routes = createGrooveRoutes((file, options) => captureGroove(file, options, { decode: async () => new Float32Array(), toMidi: async () => null }));
    const response = await post(routes, { asset: asset.id, part: "bass", bpm: 145 });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Basic Pitch isn't installed (see README: Python helpers)." });
  });
});
