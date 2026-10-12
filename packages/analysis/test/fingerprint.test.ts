import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addAsset, assetPath, assetReferences, database, getAsset } from "@creation-studio/core";
import { Song } from "@creation-studio/synth";
import { renderSongToFile } from "@creation-studio/synth/node";
import { chromaHash, chromaprint, chromaSimilarity, fingerprintAll, fingerprintAsset, fingerprintReference, identifyAudio, LANDMARK_FRAME_SECONDS, landmarkFingerprint, landmarksOf } from "../src/fingerprint/index.ts";
import { listen, toText } from "../src/listen.ts";

const run = promisify(execFile);
let dir: string, original: string, mp3: string, trimmed: string, excerpt: string, filtered: string, unrelated: string, sourceId: string;
const offset = 5.137;

function render(file: string, seed: number) {
  let state = seed;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
  const notes = Array.from({ length: 96 }, (_, i) => ({ id: `n${i}`, pitch: 48 + Math.floor(random() * 36), start: i * 0.5 + 0.04, duration: 0.25 + random() * 0.2, velocity: 0.55 + random() * 0.4 }));
  const song = Song.parse({ schemaVersion: 1, id: "fingerprint-fixture", title: "Own FM fixture", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "lead", name: "FM", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "fm", version: "0.1.0" }, state: { params: { m1_index: 3, m2_to_c: 0.5, unison: 1 } } }] }, volDb: -8 }],
    patterns: [{ id: "p", kind: "midi", name: "Known sequence", lengthBeats: 48, notes: { lead: notes } }],
    lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: 48 }] }],
  });
  renderSongToFile(song, file, { tailSeconds: 0 });
}

beforeAll(async () => {
  // Vitest provides throwaway STUDIO_DATA. Never run these fixtures against a real library.
  expect(process.env.STUDIO_DATA).toContain("studio-test-");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "al2-fixtures-"));
  original = path.join(dir, "render.wav"); unrelated = path.join(dir, "unrelated.wav");
  mp3 = path.join(dir, "render.mp3"); trimmed = path.join(dir, "trimmed.wav");
  excerpt = path.join(dir, "excerpt.wav"); filtered = path.join(dir, "filtered.wav");
  render(original, 1729); render(unrelated, 23423);
  for (const [out, args] of [
    [mp3, ["-b:a", "96k"]], [trimmed, ["-af", "atrim=start=0.009,asetpts=PTS-STARTPTS"]],
    [excerpt, ["-af", `atrim=start=${offset}:duration=6,asetpts=PTS-STARTPTS,volume=0.5011872336`]],
    [filtered, ["-af", `atrim=start=${offset}:duration=6,asetpts=PTS-STARTPTS,volume=0.5011872336,lowpass=f=4000`]],
  ] as [string, string[]][]) await run("ffmpeg", ["-v", "error", "-nostdin", "-y", "-i", original, ...args, out]);
  const a = await addAsset({ source: "render", kind: "render", model: "synth", title: "AL2 source", prompt: "own FM", audio: fs.readFileSync(original), ext: "wav", mime: "audio/wav", licence: "project fixture" });
  sourceId = a.id;
}, 120_000);
afterAll(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

describe("Chromaprint raw words and alignment", () => {
  it("computes bit-error rate over the best alignment, without claiming empty identity", () => {
    const a = Array.from({ length: 40 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0);
    const b = [123, 456, ...a.map((v) => (v ^ 1) >>> 0)];
    const s = chromaSimilarity(a, b);
    expect(s.offsetFrames).toBe(2);
    expect(s.bitErrorRate).toBe(1 / 32); // arithmetic fixture, not a measured audio level
    expect(s.comparedFrames).toBe(40);
    expect(chromaHash(a)).toBe(chromaHash([...a]));
    expect(chromaSimilarity([], []).similarity).toBe(0);
  });
  it("reads raw fingerprint words, with a compact digest and tool/licence provenance", async () => {
    const f = await chromaprint(original);
    expect(f.raw.length).toBeGreaterThan(16);
    expect(f.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(f.raw.every((v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff)).toBe(true);
    expect(f.provenance.some((p) => p.tool.includes("Chromaprint"))).toBe(true);
    for (const p of f.provenance) expect(p.licence).not.toBe("");
  });
  it("finds the render, its MP3 re-encode and a few-ms trim as exact matches", async () => {
    for (const file of [original, mp3, trimmed]) {
      const report = await identifyAudio(file);
      expect(report.matches).toEqual(expect.arrayContaining([expect.objectContaining({ id: sourceId, method: "chromaprint" })]));
    }
  });
});

describe("landmark excerpt index", () => {
  it("finds a six-second, -6 dB excerpt and mild low-pass at the known offset within one frame", async () => {
    for (const file of [excerpt, filtered]) {
      const report = await identifyAudio(file, { excerpt: true });
      const match = report.matches.find((m) => m.id === sourceId)!;
      expect(match, file).toBeDefined();
      expect(match.method).toBe("landmarks");
      expect(Math.abs(match.offsetSeconds - offset)).toBeLessThanOrEqual(LANDMARK_FRAME_SECONDS);
      expect(match.confidence).toBeGreaterThan(0);
      expect(report.provenance.some((p) => p.tool.includes("peak-pair"))).toBe(true);
    }
  });
  it("never matches the unrelated render or silence", async () => {
    const report = await identifyAudio(unrelated, { excerpt: true });
    expect(report.matches).toEqual([]);
    expect(report.copyCheck.flagged).toBe(false);
    expect(landmarksOf(new Float32Array(11025 * 6))).toEqual([]);
  });
  it("extracts the entire file without the analysis tier's duration cap", async () => {
    const f = await landmarkFingerprint(original);
    expect(f.durationSeconds).toBeCloseTo(24, 2); // fixture duration
    expect(f.hashes.length).toBeGreaterThan(20);
    expect(f.hashes.some((h) => h.frame * LANDMARK_FRAME_SECONDS > 20)).toBe(true);
  });
  it("ingest indexes renders, content aliases are idempotent, and queries do not enter the library", async () => {
    expect(getAsset(sourceId)!.meta.fingerprint).toMatchObject({ status: "indexed" });
    const before = database().prepare("SELECT COUNT(*) AS n FROM fingerprint_landmarks").get();
    expect((await fingerprintAsset(sourceId)).status).toBe("skipped");
    const alias = await addAsset({ source: "upload", model: "upload", kind: "derived", title: "Same bytes", prompt: "", audio: fs.readFileSync(original), ext: "wav", mime: "audio/wav" });
    expect(database().prepare("SELECT COUNT(*) AS n FROM fingerprint_landmarks").get()).toEqual(before);
    const ids = (await identifyAudio(original)).matches.map((m) => m.id);
    expect(ids).toContain(alias.id);
    const count = database().prepare("SELECT COUNT(*) AS n FROM assets").get();
    await identifyAudio(filtered, { excerpt: true });
    expect(database().prepare("SELECT COUNT(*) AS n FROM assets").get()).toEqual(count);
    expect((await identifyAudio(sourceId)).matches.some((m) => m.id === sourceId)).toBe(false);
  });
  it("backfill resumes after interruption, retries a failure, and skips completed content", async () => {
    database().prepare("DELETE FROM fingerprint_sources WHERE source_id=?").run(sourceId);
    const controller = new AbortController();
    const first: string[] = [];
    await fingerprintAll((p) => { first.push(p.id); controller.abort(); }, { signal: controller.signal });
    expect(first).toHaveLength(1);
    const progress: { id: string; status: string }[] = [];
    await fingerprintAll((p) => progress.push(p));
    expect(progress.some((p) => p.status === "skipped")).toBe(true);
    const saved = assetPath(getAsset(sourceId)!);
    fs.renameSync(saved, `${saved}.hold`);
    try {
      const failed = await fingerprintAll();
      expect(failed.failed).toBeGreaterThan(0);
      expect(getAsset(sourceId)!.meta.fingerprint).toMatchObject({ status: "failed" });
    } finally { fs.renameSync(`${saved}.hold`, saved); }
    expect((await fingerprintAll()).failed).toBe(0);
    expect(getAsset(sourceId)!.meta.fingerprint).toMatchObject({ status: "indexed" });
  });
  it("indexes references in place and flags a generated copy in its listen report", async () => {
    const ref = await fingerprintReference(mp3, "user supplied reference");
    expect(ref.id).toContain("reference:");
    const generated = await addAsset({ source: "lyria", model: "lyria-fixture", kind: "clip", title: "Local stand-in for a Lyria take", prompt: "test only, no API call", audio: fs.readFileSync(trimmed), ext: "wav", mime: "audio/wav" });
    expect(generated.meta.fingerprint).toMatchObject({ copyCheck: { flagged: true } });
    expect(assetReferences(sourceId).some((r) => r.id === generated.id)).toBe(false);
    const report = await listen({ asset: generated.id }, { detail: "summary" });
    expect(report.identify?.source).toEqual({ kind: "asset", ref: generated.id });
    expect(report.identify?.copyCheck.flagged).toBe(true);
    expect(report.identify?.matches.some((m) => m.id === ref.id && m.kind === "reference")).toBe(true);
    expect(report.identify?.matches.some((m) => m.id === generated.id)).toBe(false);
    expect(toText(report)).toContain("copy-check=FLAGGED");
    expect(report.provenance.some((p) => p.block.startsWith("identify:"))).toBe(true);
    expect((await listen({ file: original }, { detail: "summary", identify: false })).identify).toBeUndefined();
  });
});
