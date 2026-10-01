// The chop route and the kit routes through the sub-apps' .request(), on the throwaway data folder vitest sets, with a generated file of tone bursts.
// No network, no spending.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { addAsset, assetPath, getAsset } from "@creation-studio/core";
import { describe, expect, it } from "vitest";
import { decodeWav } from "../../../packages/synth/src/engine/sampler.ts";
import { kitRoutes } from "../src/kits.ts";
import { sampleRoutes } from "../src/samples.ts";

const RATE = 48000;
const run = promisify(execFile);

/** A 16-bit mono WAV of `total` seconds with a decaying tone burst at each `[at, len, hz]`. */
function burstsWav(total: number, bursts: [number, number, number][]): Buffer {
  const data = Buffer.alloc(Math.round(total * RATE) * 2);
  for (const [at, len, hz] of bursts) for (let i = 0; i < Math.round(len * RATE); i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / RATE) * Math.exp(-i / RATE / (len / 2)) * 20000), (Math.round(at * RATE) + i) * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const BURSTS: [number, number, number][] = [[0.4, 0.2, 80], [1.2, 0.3, 900], [2.1, 0.15, 3000], [3.0, 0.4, 600], [4.1, 0.25, 1500]];

const kitFile = (title: string, extra: Record<string, unknown> = {}) => addAsset({ model: "upload", kind: "derived", title, prompt: "test", audio: burstsWav(5.2, BURSTS), ext: "wav", mime: "audio/wav", meta: extra });
const post = (app: { request: (p: string, i?: RequestInit) => Response | Promise<Response> }, p: string, body: unknown) => app.request(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
type A = { id: string; kind: string; mime: string; model: string; title: string; duration: number; sampleRate: number; parentId: string | null; meta: Record<string, any> };
type Chopped = { assets: A[]; refs: { id: string; provider: string; licence?: string; parentAsset?: string }[]; guesses: { type: string; confidence: number }[]; reused: boolean };

describe("POST /api/samples/:id/chop", () => {
  it("cuts the file into hit assets with their windows, a type guess, the parent and a licence, and returns assets, refs and guesses", async () => {
    const take = await kitFile("Test Kit.mp3");
    const res = await post(sampleRoutes, `/${take.id}/chop`, {});
    expect(res.status).toBe(201);
    const out = (await res.json()) as Chopped;
    expect(out.reused).toBe(false);
    expect(out.assets).toHaveLength(5);
    expect(out.refs).toHaveLength(5);
    expect(out.guesses).toHaveLength(5);
    out.assets.forEach((a, i) => {
      expect(a).toMatchObject({ kind: "derived", mime: "audio/wav", model: "chop", parentId: take.id, sampleRate: 48000 });
      expect(a.title).toMatch(new RegExp(`^Test Kit · hit ${i + 1} \\([a-z-]+\\?\\)$`));
      expect(a.meta.chop).toMatchObject({ index: i, guess: out.guesses[i]!.type, confidence: out.guesses[i]!.confidence, options: { thresholdDb: -40, minGapMs: 80, max: 128 } });
      expect(a.meta.chop.start).toBeGreaterThan(BURSTS[i]![0] - 0.02);
      expect(a.meta.chop.start).toBeLessThan(BURSTS[i]![0] + 0.01);
      expect(a.meta.chop.confidence).toBeLessThanOrEqual(0.9);
      expect(a.meta.licence).toBe("unknown");
      expect(out.refs[i]).toMatchObject({ id: a.id, provider: "chop", parentAsset: take.id });
      const d = decodeWav(new Uint8Array(fs.readFileSync(assetPath(getAsset(a.id)!))));
      expect(d.rate).toBe(48000);
      expect(Math.abs(d.channels[0]![0]!)).toBeLessThan(0.01); // the 2 ms fade
    });
    expect(out.assets[1]!.duration).toBeGreaterThan(0.25);
  });
  it("chops an mp3 (the real case: a free kit as one mp3), finding the same five hits", async () => {
    const wav = path.join(os.tmpdir(), `chop-mp3-${process.pid}.wav`);
    const mp3 = path.join(os.tmpdir(), `chop-mp3-${process.pid}.mp3`);
    fs.writeFileSync(wav, burstsWav(5.2, BURSTS));
    await run("ffmpeg", ["-v", "error", "-y", "-i", wav, "-b:a", "128k", mp3]);
    const take = await addAsset({ model: "upload", kind: "derived", title: "Kit.mp3", prompt: "test", audio: fs.readFileSync(mp3), ext: "mp3", mime: "audio/mpeg" });
    const out = (await (await post(sampleRoutes, `/${take.id}/chop`, {})).json()) as Chopped;
    expect(out.assets).toHaveLength(5);
    out.assets.forEach((a, i) => expect(Math.abs(a.meta.chop.start - BURSTS[i]![0])).toBeLessThan(0.05));
    fs.rmSync(wav, { force: true });
    fs.rmSync(mp3, { force: true });
  });
  it("carries the parent's licence", async () => {
    const take = await kitFile("Licensed Kit.wav", { licence: "CC0-1.0" });
    const out = (await (await post(sampleRoutes, `/${take.id}/chop`, {})).json()) as Chopped;
    expect(out.assets.every((a) => a.meta.licence === "CC0-1.0")).toBe(true);
    expect(out.refs[0]!.licence).toBe("CC0-1.0");
  });
  it("chopping again with the same options returns the same hits, not duplicates; other options make others", async () => {
    const take = await kitFile("Twice Kit.wav");
    const first = (await (await post(sampleRoutes, `/${take.id}/chop`, { thresholdDb: -40 })).json()) as Chopped;
    const res = await post(sampleRoutes, `/${take.id}/chop`, { minGapMs: 80 });
    expect(res.status).toBe(200);
    const again = (await res.json()) as Chopped;
    expect(again.reused).toBe(true);
    expect(again.assets.map((a) => a.id)).toEqual(first.assets.map((a) => a.id));
    const other = (await (await post(sampleRoutes, `/${take.id}/chop`, { max: 2 })).json()) as Chopped;
    expect(other.reused).toBe(false);
    expect(other.assets).toHaveLength(2);
    expect(other.assets.some((a) => first.assets.map((x) => x.id).includes(a.id))).toBe(false);
  });
  it("a hit the user corrected keeps the correction when the file is chopped again", async () => {
    const take = await kitFile("Corrected Kit.wav");
    const first = (await (await post(sampleRoutes, `/${take.id}/chop`, {})).json()) as Chopped;
    const { updateAsset } = await import("@creation-studio/core");
    updateAsset(first.assets[0]!.id, { title: "Corrected Kit · hit 1 (snare)", meta: { hitType: "snare" } });
    const again = (await (await post(sampleRoutes, `/${take.id}/chop`, {})).json()) as Chopped & { guesses: { chosen?: string }[] };
    expect(again.guesses[0]!.chosen).toBe("snare");
    expect(again.assets[0]!.meta.chop.guess).toBe(first.guesses[0]!.type); // the guess itself is not rewritten
  });
  it("says so in plain words for an unknown asset, a file with no hits, and bad options", async () => {
    expect((await post(sampleRoutes, "/nope/chop", {})).status).toBe(404);
    const quiet = await addAsset({ model: "upload", kind: "derived", title: "Silence", prompt: "x", audio: burstsWav(1, []), ext: "wav", mime: "audio/wav" });
    const res = await post(sampleRoutes, `/${quiet.id}/chop`, {});
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toContain("No hits found");
    expect((await post(sampleRoutes, `/${quiet.id}/chop`, { thresholdDb: 5 })).status).toBe(422);
  });
  it("is a POST: a GET answers nothing that chops", async () => {
    const take = await kitFile("Get Kit.wav");
    const res = await sampleRoutes.request(`/${take.id}/chop`);
    expect(res.status).toBe(404);
  });
});

describe("the kit routes", () => {
  const list = async () => ((await (await kitRoutes.request("/")).json()) as { kits: { id: string; name: string; builtIn: boolean; licence: string; pads: { pad: number; name: string; asset: { id: string }; params?: Record<string, number> }[] }[] }).kits;
  it("lists the built-in starter kit with its eight pads and the hats' choke", async () => {
    const starter = (await list()).find((k) => k.id === "psy-starter")!;
    expect(starter.builtIn).toBe(true);
    expect(starter.pads).toHaveLength(8);
    expect(starter.pads[2]!.params).toEqual({ choke: 1 });
    expect(starter.pads[0]!.asset.id).toBe("kit:psy-starter/snare");
  });
  it("saves a user kit that references library assets by id, lists it after the built-in ones, and keeps it in the data folder", async () => {
    const hit = await kitFile("Hit Source.wav");
    const res = await post(kitRoutes, "/", { name: "My Boom Bap", pads: [{ pad: 1, name: "Snare 3", asset: { id: hit.id, provider: "chop", licence: "CC0-1.0" }, params: { tune: -2, choke: 0 } }, { pad: 3, name: "Hat", asset: { id: "kit:psy-starter/hat-closed", provider: "kit" }, params: { choke: 1 } }] });
    expect(res.status).toBe(201);
    const kits = await list();
    expect(kits[0]!.builtIn).toBe(true);
    const mine = kits.find((k) => k.id === "my-boom-bap")!;
    expect(mine).toMatchObject({ name: "My Boom Bap", builtIn: false });
    expect(mine.pads.map((p) => p.pad)).toEqual([1, 3]);
    expect(mine.pads[0]!.params).toEqual({ tune: -2, choke: 0 });
    expect(mine.pads[0]!.asset.id).toBe(hit.id);
  });
  it("refuses a name that exists unless replace is set, a built-in's name, a pad twice, a sample the library lacks, and a bad setting", async () => {
    const hit = await kitFile("Hit Source 2.wav");
    const body = (over: Record<string, unknown> = {}) => ({ name: "Twice", pads: [{ pad: 1, name: "A", asset: { id: hit.id } }], ...over });
    expect((await post(kitRoutes, "/", body())).status).toBe(201);
    const again = await post(kitRoutes, "/", body());
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toContain("already exists");
    expect((await post(kitRoutes, "/", body({ replace: true, pads: [{ pad: 2, name: "B", asset: { id: hit.id } }] }))).status).toBe(201);
    expect((await list()).find((k) => k.id === "twice")!.pads[0]!.pad).toBe(2);
    expect((await post(kitRoutes, "/", body({ name: "Psy Starter" }))).status).toBe(409);
    expect((await post(kitRoutes, "/", body({ name: "Dupes", pads: [{ pad: 1, name: "A", asset: { id: hit.id } }, { pad: 1, name: "B", asset: { id: hit.id } }] }))).status).toBe(422);
    expect((await post(kitRoutes, "/", body({ name: "Ghost", pads: [{ pad: 1, name: "A", asset: { id: "no-such-asset" } }] }))).status).toBe(422);
    expect((await post(kitRoutes, "/", body({ name: "Bad", pads: [{ pad: 1, name: "A", asset: { id: hit.id }, params: { volume: 3 } }] }))).status).toBe(422);
    expect((await post(kitRoutes, "/", body({ name: "Pad9", pads: [{ pad: 9, name: "A", asset: { id: hit.id } }] }))).status).toBe(422);
  });
  it("deletes a user kit and never a built-in one; an id with a path in it is refused", async () => {
    const hit = await kitFile("Hit Source 3.wav");
    await post(kitRoutes, "/", { name: "Gone Soon", pads: [{ pad: 1, name: "A", asset: { id: hit.id } }] });
    expect((await kitRoutes.request("/gone-soon", { method: "DELETE" })).status).toBe(200);
    expect((await list()).some((k) => k.id === "gone-soon")).toBe(false);
    expect((await kitRoutes.request("/psy-starter", { method: "DELETE" })).status).toBe(404);
    expect((await kitRoutes.request("/..%2F..", { method: "DELETE" })).status).toBeGreaterThanOrEqual(400);
  });
});
