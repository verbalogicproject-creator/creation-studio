import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addAsset } from "@creation-studio/core";
import { Song } from "@creation-studio/synth";
import { renderSongToFile } from "@creation-studio/synth/node";
import { fingerprintAsset } from "../../../packages/analysis/src/fingerprint/index.ts";
import { fingerprintExcerpt } from "../../web/src/desk/ears/fingerprint.ts";
import { createEarsRoutes } from "../src/ears.ts";

const run = promisify(execFile);
let dir: string, source: string, other: string, sourceId: string;

function render(file: string, seed: number) {
  let state = seed;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
  const notes = Array.from({ length: 96 }, (_, i) => ({ id: `n${i}`, pitch: 48 + Math.floor(random() * 36), start: i * 0.5 + 0.04, duration: 0.25 + random() * 0.2, velocity: 0.55 + random() * 0.4 }));
  const song = Song.parse({ schemaVersion: 1, id: "ears-fixture", title: "Own FM fixture", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "lead", name: "FM", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "fm", version: "0.1.0" }, state: { params: { m1_index: 3, m2_to_c: 0.5, unison: 1 } } }] }, volDb: -8 }],
    patterns: [{ id: "p", kind: "midi", name: "Known sequence", lengthBeats: 48, notes: { lead: notes } }],
    lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: 48 }] }],
  });
  renderSongToFile(song, file, { tailSeconds: 0 });
}
/** An 8 s excerpt as a page would hold it: mono f32 PCM at 44.1 kHz. */
async function excerptOf(file: string, start: number) {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-nostdin", "-ss", String(start), "-t", "8", "-i", file, "-ac", "1", "-ar", "44100", "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 64e6 });
  const b = Buffer.from(stdout);
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
}
const identify = async (pcm: Float32Array) => {
  const landmarks = fingerprintExcerpt(pcm, 44100);
  const r = await createEarsRoutes().fetch(new Request("http://localhost/identify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ landmarks }) }));
  expect(r.status).toBe(200);
  return (await r.json()) as { matches: { takeId: string; offsetSeconds: number; confidence: number }[] };
};

beforeAll(async () => {
  expect(process.env.STUDIO_DATA).toContain("studio-test-");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ears-fixtures-"));
  source = path.join(dir, "render.wav"); other = path.join(dir, "other.wav");
  render(source, 1729); render(other, 23423);
  const a = await addAsset({ source: "render", kind: "render", model: "synth", title: "Ears source", prompt: "own FM", audio: fs.readFileSync(source), ext: "wav", mime: "audio/wav", licence: "project fixture" });
  sourceId = a.id;
  await fingerprintAsset(sourceId);
}, 120_000);
afterAll(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

it("names the indexed take and where the excerpt starts, from landmarks alone", async () => {
  const result = await identify(await excerptOf(source, 12.5));
  expect(result.matches[0]?.takeId).toBe(sourceId);
  expect(Math.abs(result.matches[0]!.offsetSeconds - 12.5)).toBeLessThan(0.25);
  expect(result.matches[0]!.confidence).toBeGreaterThan(0.12);
});
it("answers no match for an unrelated excerpt", async () => {
  expect((await identify(await excerptOf(other, 12.5))).matches).toEqual([]);
});
