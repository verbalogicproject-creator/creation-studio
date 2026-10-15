import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../pages/Synth/packs.ts", async (actual) => ({ ...await actual<typeof import("../../pages/Synth/packs.ts")>(), takePackFile: vi.fn(async () => ({ asset: { id: "taken", title: "Clap", duration: 0.3 }, ref: { id: "taken", provider: "pack", licence: "pack licence" } })) }));
vi.mock("../../pages/Synth/samplesApi.ts", async (actual) => ({ ...await actual<typeof import("../../pages/Synth/samplesApi.ts")>(), toWavAsset: vi.fn(async () => ({ asset: { id: "wav-copy" } })) }));
import { droppedSample } from "./sample.ts";
import { takePackFile } from "../../pages/Synth/packs.ts";
import { toWavAsset } from "../../pages/Synth/samplesApi.ts";
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe("sample drop resolution", () => {
  it("takes pack files through the phone picker path and keeps the licence", async () => {
    // A one-shot: the DSP finds no confident tempo, so the drop keeps its natural speed (no `tempo`).
    const measure = vi.fn(async () => new Response(JSON.stringify({ bpm: null, confidence: 0.1, duration: 0.3 })));
    vi.stubGlobal("fetch", measure);
    const sample = await droppedSample({ kind: "pack-file", pack: "pack1", path: "drums/clap.wav", midi: false });
    expect(takePackFile).toHaveBeenCalledWith("pack1", "drums/clap.wav");
    expect(measure).toHaveBeenCalledWith("/api/conform/measure", expect.objectContaining({ method: "POST", body: JSON.stringify({ asset: "taken" }) }));
    expect(sample).toEqual({ name: "Clap", asset: { id: "taken", provider: "pack", licence: "pack licence" }, duration: 0.3 });
  });
  it("uses library picker WAV conversion and preserves the parent asset", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "mp3-original", title: "Clap", mime: "audio/mpeg", kind: "sfx", model: "upload", meta: {}, parentId: null, duration: 0.3 }))));
    const sample = await droppedSample({ kind: "sample", asset: "mp3-original" });
    expect(toWavAsset).toHaveBeenCalledWith("mp3-original");
    expect(sample.asset).toMatchObject({ id: "wav-copy", parentAsset: "mp3-original", provider: "upload", licence: "yours" });
  });
  it("rejects missing assets in words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    await expect(droppedSample({ kind: "sample", asset: "gone" })).rejects.toThrow("not found");
  });
});
