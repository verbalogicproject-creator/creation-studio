// The wavetable routes through the sub-app's .request(), on the throwaway data folder vitest sets. No network, no spending.
import fs from "node:fs";
import { addAsset, assetPath, getAsset } from "@creation-studio/core";
import { describe, expect, it } from "vitest";
import { decodeWav } from "../../../packages/synth/src/engine/sampler.ts";
import { assetFrames } from "../../../packages/synth/src/engine/wavetable.ts";
import { wavetableRoutes } from "../src/wavetables.ts";

function wav(samples: Float32Array, rate = 44100, extra?: Buffer): Buffer {
  const data = Buffer.alloc(samples.length * 2); samples.forEach((v, i) => data.writeInt16LE(Math.round(v * 30000), i * 2));
  const fmt = Buffer.alloc(16); fmt.writeUInt16LE(1, 0); fmt.writeUInt16LE(1, 2); fmt.writeUInt32LE(rate, 4); fmt.writeUInt32LE(rate * 2, 8); fmt.writeUInt16LE(2, 12); fmt.writeUInt16LE(16, 14);
  const chunk = (id: string, b: Buffer) => { const h = Buffer.alloc(8); h.write(id); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b, b.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
  const body = Buffer.concat([Buffer.from("WAVE"), chunk("fmt ", fmt), ...(extra ? [chunk("clm ", extra)] : []), chunk("data", data)]);
  const head = Buffer.alloc(8); head.write("RIFF"); head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
const sine = (n: number, cycles: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * cycles * i / n));
const importWav = (b: Buffer, name = "table.wav") => wavetableRoutes.request("/import", { method: "POST", headers: { "content-type": "audio/wav", "x-filename": encodeURIComponent(name) }, body: b });
type Made = { asset: { id: string; meta: Record<string, unknown>; model: string; parentId: string | null }; frames: number; ref: { kind: string; id: string } };
const tableOf = (a: { id: string }) => assetFrames(decodeWav(new Uint8Array(fs.readFileSync(assetPath(getAsset(a.id)!)))));

describe("POST /import", () => {
  it("reads a plain WAV as 2048-sample frames and stores a normalised mono table marked as a user import", async () => {
    const samples = new Float32Array(2048 * 4); for (let k = 0; k < 4; k++) samples.set(sine(2048, k + 1), k * 2048);
    const res = await importWav(wav(samples), "four.wav");
    expect(res.status).toBe(201);
    const made = (await res.json()) as Made;
    expect(made.frames).toBe(4);
    expect(made.ref).toEqual({ kind: "asset", id: made.asset.id });
    expect(made.asset.meta).toMatchObject({ kind: "wavetable", licence: "user import", wavetable: { frames: 4, size: 2048, origin: "import", serum: false } });
    const frames = tableOf(made.asset)!;
    expect(frames).toHaveLength(4);
    expect(Math.max(...frames.flatMap((f) => [...f].map(Math.abs)))).toBeGreaterThan(0.95);
  });
  it("reads Serum's clm chunk for the frame size and resamples to 2048", async () => {
    const samples = new Float32Array(1024 * 3); for (let k = 0; k < 3; k++) samples.set(sine(1024, k + 1), k * 1024);
    const clm = Buffer.from("<!>1024 10000000 wavetable (www.xferrecords.com)\0", "latin1");
    const made = (await (await importWav(wav(samples, 44100, clm), "serum.wav")).json()) as Made;
    expect(made.frames).toBe(3);
    expect(made.asset.meta).toMatchObject({ wavetable: { serum: true, frameSize: 1024 } });
    // frame 2 is two cycles of a sine at 2048 points
    expect(tableOf(made.asset)![1]![512]!).toBeCloseTo(0, 1);
    expect(tableOf(made.asset)![1]![256]!).toBeGreaterThan(0.9);
  });
  it("lists imported tables and refuses what is not a WAV in plain words", async () => {
    const list = (await (await wavetableRoutes.request("/")).json()) as { tables: { asset: { id: string }; frames: number }[] };
    expect(list.tables.length).toBeGreaterThanOrEqual(2);
    const bad = await importWav(Buffer.from("not audio at all, just words, long enough to be looked at"), "x.wav");
    expect(bad.status).toBe(415);
    expect(((await bad.json()) as { error: string }).error).toMatch(/not a WAV/);
    expect((await importWav(Buffer.alloc(0))).status).toBe(400);
  });
});

describe("POST /from-asset", () => {
  const post = (body: unknown) => wavetableRoutes.request("/from-asset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  it("makes a table from library audio, aligned to rising zero crossings, with the source as its parent", async () => {
    const x = Float32Array.from({ length: 48000 }, (_, i) => Math.sin(2 * Math.PI * 220 * i / 48000 + 1.3));
    const take = await addAsset({ model: "lyria-test", kind: "clip", title: "Take", prompt: "a test take", audio: wav(x, 48000), ext: "wav", mime: "audio/wav", licence: "test-licence" });
    const res = await post({ id: take.id, frames: 8, mode: "cycle" });
    expect(res.status).toBe(201);
    const made = (await res.json()) as Made;
    expect(made.frames).toBe(8);
    expect(made.asset.parentId).toBe(take.id);
    expect(made.asset.meta).toMatchObject({ kind: "wavetable", licence: "test-licence" });
    for (const f of tableOf(made.asset)!) { expect(Math.abs(f[0]!)).toBeLessThan(0.05); expect(f[64]!).toBeGreaterThan(0.1); }
    expect((await post({ id: take.id, frames: 500 })).status).toBe(400);
    expect((await post({ id: "nope-nope" })).status).toBe(404);
  });
});
