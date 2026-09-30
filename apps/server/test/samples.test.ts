// The sample routes through the sub-app's .request(), on the throwaway data folder vitest sets, with generated
// sounds (a sine written by a tiny WAV writer). No network, no spending.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { addAsset, assetPath, dataDir, getAsset, updateAsset } from "@creation-studio/core";
import { describe, expect, it } from "vitest";
import { decodeWav } from "../../../packages/synth/src/engine/sampler.ts";
import { sampleRoutes } from "../src/samples.ts";

const run = promisify(execFile);

/** A mono 16-bit PCM WAV: a sine, `seconds` long. */
function sineWav(seconds: number, hz = 440, rate = 48000): Buffer {
  const n = Math.round(seconds * rate), data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 20000), i * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

const upload = (bytes: Buffer, name = "boom.wav") => sampleRoutes.request("/upload", { method: "POST", headers: { "content-type": "audio/wav", "x-filename": encodeURIComponent(name) }, body: bytes });
const post = (p: string, body: unknown) => sampleRoutes.request(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
type A = { id: string; kind: string; mime: string; model: string; title: string; duration: number; sampleRate: number; parentId: string | null; meta: Record<string, unknown> };
const wavOf = (a: { id: string }) => decodeWav(new Uint8Array(fs.readFileSync(assetPath(getAsset(a.id)!))));

async function takeAsset(seconds: number, ext: "wav" | "mp3" = "wav", title = "Take") {
  const wav = sineWav(seconds);
  let audio = wav;
  if (ext === "mp3") {
    const tmp = path.join(os.tmpdir(), `sample-test-${process.pid}-${Math.random().toString(36).slice(2)}`);
    fs.writeFileSync(`${tmp}.wav`, wav);
    await run("ffmpeg", ["-v", "error", "-y", "-i", `${tmp}.wav`, `${tmp}.mp3`]);
    audio = fs.readFileSync(`${tmp}.mp3`);
  }
  return addAsset({ model: "lyria-test", kind: "clip", title, prompt: "a test take", audio, ext, mime: ext === "wav" ? "audio/wav" : "audio/mpeg" });
}

describe("upload", () => {
  it("stores a 48 kHz 24-bit WAV asset named after the file, and returns its reference", async () => {
    const res = await upload(sineWav(0.4), "my boom.wav");
    expect(res.status).toBe(201);
    const { asset, ref } = (await res.json()) as { asset: A; ref: { id: string; provider: string; licence: string } };
    expect(asset).toMatchObject({ kind: "derived", mime: "audio/wav", model: "upload", title: "my boom.wav", sampleRate: 48000 });
    expect(asset.duration).toBeCloseTo(0.4, 2);
    expect(ref).toMatchObject({ id: asset.id, provider: "upload", licence: "yours" });
    const decoded = wavOf(asset);
    expect(decoded.rate).toBe(48000);
    expect(decoded.channels[0]!.length).toBeGreaterThan(19000);
    expect(fs.readFileSync(assetPath(getAsset(asset.id)!)).readUInt16LE(34)).toBe(24);
  });
  it("resamples a 44.1 kHz file to 48 kHz", async () => {
    const { asset } = (await (await upload(sineWav(0.2, 440, 44100), "cd.wav")).json()) as { asset: A };
    expect(wavOf(asset).rate).toBe(48000);
  });
  it("refuses what is not audio, an empty file, and one over 20 MB, in plain words", async () => {
    const junk = await upload(Buffer.from("this is not audio at all, just some text"), "notes.txt");
    expect(junk.status).toBe(415);
    expect(((await junk.json()) as { error: string }).error).toMatch(/not audio/);
    expect((await upload(Buffer.alloc(0))).status).toBe(400);
    const big = await upload(Buffer.alloc(20 * 1024 * 1024 + 1, 1), "big.wav");
    expect(big.status).toBe(413);
    expect(((await big.json()) as { error: string }).error).toMatch(/20 MB/);
  });
});

describe("slices", () => {
  it("cuts a take on its beat grid into library assets, one per beat or four per beat", async () => {
    const take = await takeAsset(2, "wav", "Groove");
    updateAsset(take.id, { meta: { analysis: { firstBeats: [0, 0.5, 1, 1.5, 2] } } });
    const beats = await post(`/${take.id}/slices`, { grid: "beat" });
    expect(beats.status).toBe(201);
    const b = (await beats.json()) as { assets: A[]; refs: { id: string; provider: string; parentAsset: string }[] };
    expect(b.assets).toHaveLength(4);
    expect(b.assets.map((a) => a.title)).toEqual(["Groove · slice 1", "Groove · slice 2", "Groove · slice 3", "Groove · slice 4"]);
    for (const a of b.assets) expect(a).toMatchObject({ kind: "derived", mime: "audio/wav", model: "slice", parentId: take.id, sampleRate: 48000 });
    expect(b.assets[0]!.duration).toBeCloseTo(0.5, 2);
    expect(b.refs[2]).toMatchObject({ id: b.assets[2]!.id, provider: "slice", parentAsset: take.id });
    const sixteenths = (await (await post(`/${take.id}/slices`, { grid: "1/16", max: 8 })).json()) as { assets: A[] };
    expect(sixteenths.assets).toHaveLength(8);
    expect(sixteenths.assets[0]!.duration).toBeCloseTo(0.125, 2);
  });
  it("answers 404 for a take that is not there and 422 for a bad grid", async () => {
    expect((await post("/nope-nothing/slices", {})).status).toBe(404);
    const take = await takeAsset(0.5);
    expect((await post(`/${take.id}/slices`, { grid: "1/3" })).status).toBe(422);
  });
});

describe("convert to WAV", () => {
  it("gives a WAV asset for an MP3 take, and the same one the second time; a WAV take is returned as it is", async () => {
    const mp3 = await takeAsset(0.5, "mp3", "Lyria take");
    const r = await post(`/${mp3.id}/wav`, {});
    expect(r.status).toBe(201);
    const { asset } = (await r.json()) as { asset: A };
    expect(asset).toMatchObject({ mime: "audio/wav", model: "wav", parentId: mp3.id, sampleRate: 48000 });
    expect(wavOf(asset).rate).toBe(48000);
    const again = (await (await post(`/${mp3.id}/wav`, {})).json()) as { asset: A };
    expect(again.asset.id).toBe(asset.id);
    const wav = await takeAsset(0.3);
    expect(((await (await post(`/${wav.id}/wav`, {})).json()) as { asset: A }).asset.id).toBe(wav.id);
  });
});

describe("process (the magic)", () => {
  it("previews to a temporary file that is served, twice the same, and expires after ten minutes", async () => {
    const take = await takeAsset(0.5);
    const body = { source: take.id, recipe: [{ step: "reverse" }, { step: "fade", inMs: 5, outMs: 20 }], save: false };
    const one = (await (await post("/process", body)).json()) as { url: string; seconds: number };
    const two = (await (await post("/process", body)).json()) as { url: string };
    expect(one.url).toMatch(/^\/api\/samples\/preview\/preview-[0-9a-f]{16}\.wav$/);
    expect(two.url).toBe(one.url);
    expect(one.seconds).toBeCloseTo(0.5, 2);
    const got = await sampleRoutes.request(one.url.replace("/api/samples", ""));
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("audio/wav");
    const bytes = new Uint8Array(await got.arrayBuffer());
    expect(decodeWav(bytes).rate).toBe(48000);
    // Nothing was added to the library by a preview.
    const file = path.join(dataDir, "tmp", path.basename(one.url));
    expect(fs.existsSync(file)).toBe(true);
    const old = new Date(Date.now() - 11 * 60 * 1000);
    fs.utimesSync(file, old, old);
    expect((await sampleRoutes.request(one.url.replace("/api/samples", ""))).status).toBe(404);
    expect((await sampleRoutes.request("/preview/..%2F..%2Fetc%2Fpasswd")).status).toBe(404);
  });
  it("saves a new derived asset with the source as its parent and the recipe stored, and returns the pad reference", async () => {
    const take = await takeAsset(0.5, "wav", "Snare hit");
    const recipe = [{ step: "pitch", semitones: -12 }, { step: "normalize", peakDb: -3 }];
    const r = await post("/process", { source: take.id, recipe, save: true });
    expect(r.status).toBe(201);
    const { asset, ref, seconds } = (await r.json()) as { asset: A; ref: { id: string; provider: string; parentAsset: string }; seconds: number };
    expect(asset).toMatchObject({ kind: "derived", mime: "audio/wav", model: "magic", title: "Snare hit · magic", parentId: take.id });
    expect(asset.meta.recipe).toEqual(recipe);
    expect(asset.meta.parentAsset).toBe(take.id);
    expect(ref).toEqual({ id: asset.id, provider: "magic", licence: undefined, parentAsset: take.id });
    expect(seconds).toBeCloseTo(1, 1);
    const p = 20 * Math.log10(wavOf(asset).channels[0]!.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
    expect(p).toBeCloseTo(-3, 1);
  });
  it("grabs a chunk: a recipe ending in a trim and a short fade is cut to the window, titled and recorded with the window, parent = the take (the Forge)", async () => {
    const take = await takeAsset(2, "wav", "Glassy take");
    // A 1/16 at 145 BPM is 15000 / 145 = 103.4 ms; at 2.340 s of a 2 s take would be outside, so cut 1.0 s in.
    const windowS = 15 / 145, startS = 1;
    const recipe = [{ step: "reverse" }, { step: "trim", start: startS / 2, end: (startS + windowS) / 2 }, { step: "fade", inMs: 2, outMs: 2 }];
    const title = "Glassy take · 1/16 @ 1.000 s";
    const meta = { chunk: { start: startS, length: windowS, division: "1/16", bpm: 145 } };
    const r = await post("/process", { source: take.id, recipe, save: true, title, meta });
    expect(r.status).toBe(201);
    const { asset, ref, seconds } = (await r.json()) as { asset: A; ref: { id: string; parentAsset: string }; seconds: number };
    expect(asset).toMatchObject({ title, parentId: take.id, model: "magic" });
    expect(asset.meta.chunk).toEqual(meta.chunk);
    expect(asset.meta.recipe).toEqual(recipe);
    expect(ref.parentAsset).toBe(take.id);
    expect(seconds).toBeCloseTo(windowS, 2);
    expect(wavOf(asset).channels[0]!.length / 48000).toBeCloseTo(windowS, 2);
    // A title that is empty is refused; leaving it out keeps the old name.
    expect((await post("/process", { source: take.id, recipe: [], save: true, title: "  " })).status).toBe(422);
  });
  it("works from a built-in kit sound, and applying again starts from the original", async () => {
    const r = await post("/process", { source: "kit:psy-starter/snare", recipe: [{ step: "reverse" }], save: true });
    expect(r.status).toBe(201);
    const { asset, ref } = (await r.json()) as { asset: A; ref: { parentAsset: string; licence: string } };
    expect(asset.parentId).toBeNull();
    expect(asset.meta.parentAsset).toBe("kit:psy-starter/snare");
    expect(ref).toMatchObject({ parentAsset: "kit:psy-starter/snare", licence: "LicenseRef-Creation-Studio-Original" });
    // A second recipe on the SAME original is a fresh asset made from the original file, not from the first result.
    const again = (await (await post("/process", { source: "kit:psy-starter/snare", recipe: [{ step: "pitch", semitones: 12 }], save: true })).json()) as { asset: A };
    expect(again.asset.id).not.toBe(asset.id);
    expect(again.asset.meta.parentAsset).toBe("kit:psy-starter/snare");
  });
  it("refuses a bad recipe (422), an unknown source (404) and a path that is not an id", async () => {
    const take = await takeAsset(0.2);
    expect((await post("/process", { source: take.id, recipe: [{ step: "pitch", semitones: 40 }] })).status).toBe(422);
    expect((await post("/process", { source: "20200101-nothere", recipe: [] })).status).toBe(404);
    expect((await post("/process", { source: "../../etc/passwd", recipe: [] })).status).toBe(404);
    expect((await post("/process", { source: "kit:psy-starter/../../x", recipe: [] })).status).toBe(404);
  });
});
