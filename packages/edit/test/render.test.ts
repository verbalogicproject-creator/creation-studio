import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { addAsset, type Asset } from "@creation-studio/core";
import { newProject, getProject, saveProject, undo, redo, render, Project } from "@creation-studio/edit";

// A 440 Hz tone and a 220 Hz tone, 6 s each, as library takes.
let toneA: Asset, toneB: Asset;
const tone = (hz: number, secs: number) => {
  const f = path.join(os.tmpdir(), `tone-${hz}-${process.pid}.wav`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${hz}:sample_rate=44100:duration=${secs}`, "-ac", "2", f]);
  return fs.readFileSync(f);
};
const pcm = (file: string) => {
  const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { maxBuffer: 1 << 26 });
  return Int16Array.from({ length: b.length / 2 }, (_, i) => b.readInt16LE(i * 2));
};
const rms = (x: Int16Array, from: number, to: number) => {
  const s = x.subarray(Math.round(from * 8000), Math.round(to * 8000));
  return Math.sqrt(s.reduce((a, v) => a + v * v, 0) / Math.max(1, s.length)) / 32768;
};
const dur = (file: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString());

beforeAll(async () => {
  toneA = await addAsset({ model: "test", kind: "derived", title: "A", prompt: "tone", audio: tone(440, 6), ext: "wav", mime: "audio/wav" });
  toneB = await addAsset({ model: "test", kind: "derived", title: "B", prompt: "tone", audio: tone(220, 6), ext: "wav", mime: "audio/wav" });
});

const project = (tracks: Project["tracks"], extra: Partial<Project> = {}): Project => Project.parse({ id: `t-${Math.random().toString(36).slice(2)}`, title: "test", bpm: 120, tracks, master: { lufs: null }, ...extra });

describe("render", () => {
  it("places clips on the timeline (length = last clip end)", async () => {
    const r = await render(project([{ id: "t1", name: "a", clips: [
      { id: "c1", sourceId: toneA.id, srcIn: 0, srcOut: 4, start: 0 },
      { id: "c2", sourceId: toneB.id, srcIn: 1, srcOut: 4, start: 5 },
    ] }]));
    expect(dur(r.file)).toBeCloseTo(8, 1);
    const x = pcm(r.file);
    // The test tones play at 1/8 of full scale (RMS ≈ 0.06): compare relative to the tone.
    const level = rms(x, 1, 2);
    expect(level).toBeGreaterThan(0.03);
    expect(rms(x, 4.3, 4.7)).toBeLessThan(level * 0.02); // the gap is silent
    expect(rms(x, 5.5, 6.5)).toBeGreaterThan(level * 0.8); // the second clip plays
  });

  it("fades in", async () => {
    const r = await render(project([{ id: "t1", name: "a", clips: [{ id: "c", sourceId: toneA.id, srcIn: 0, srcOut: 3, start: 0, fadeIn: 1 }] }]));
    const x = pcm(r.file);
    expect(rms(x, 0, 0.1)).toBeLessThan(rms(x, 1.5, 2) * 0.2);
  });

  it("trance-gate chops on the beat grid (120 BPM, 1/4 notes, 50% duty)", async () => {
    const r = await render(project([{ id: "t1", name: "a", clips: [{ id: "c", sourceId: toneA.id, srcIn: 0, srcOut: 4, start: 0, effects: [{ type: "trancegate", division: 4, duty: 0.5, depth: 1 }] }] }]));
    const x = pcm(r.file);
    // Period 0.5 s: open 0–0.25, closed 0.25–0.5, open 0.5–0.75 …
    const open1 = rms(x, 0.55, 0.7), closed1 = rms(x, 0.3, 0.45), open2 = rms(x, 1.05, 1.2), closed2 = rms(x, 1.3, 1.45);
    expect(open1).toBeGreaterThan(0.03);
    expect(open2).toBeGreaterThan(0.03);
    expect(closed1).toBeLessThan(open1 * 0.05);
    expect(closed2).toBeLessThan(open2 * 0.05);
  });

  it("time-stretch (Rubber Band) halves a clip at tempo 2", async () => {
    const r = await render(project([{ id: "t1", name: "a", clips: [{ id: "c", sourceId: toneA.id, srcIn: 0, srcOut: 4, start: 0, stretch: { tempo: 2, semitones: 0 } }] }]));
    expect(dur(r.file)).toBeCloseTo(2, 1);
  });

  it("renders every effect type without errors", async () => {
    const effects: Project["tracks"][number]["clips"][number]["effects"] = [
      { type: "gate", thresholdDb: -40 }, { type: "sweep", mode: "lowpass", from: 200, to: 8000 }, { type: "delay", beats: 0.5, feedback: 0.3, mix: 0.3 },
      { type: "compressor", thresholdDb: -18, ratio: 3 }, { type: "bitcrush", bits: 6, mix: 0.5 }, { type: "reverb", size: "hall", mix: 0.3 },
    ];
    const r = await render(project([{ id: "t1", name: "a", clips: [{ id: "c", sourceId: toneB.id, srcIn: 0, srcOut: 3, start: 0, effects }] }]));
    expect(dur(r.file)).toBeCloseTo(3, 1);
  });

  it("hits the master loudness target", async () => {
    const r = await render(project([{ id: "t1", name: "a", clips: [{ id: "c", sourceId: toneA.id, srcIn: 0, srcOut: 5, start: 0 }] }], { master: { gainDb: 0, effects: [], lufs: -16 } }));
    const out = execFileSync("sh", ["-c", `ffmpeg -hide_banner -nostats -i "${r.file}" -af ebur128 -f null - 2>&1`]).toString();
    const lufs = Number(/Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+) LUFS/.exec(out)?.[1]);
    expect(lufs).toBeGreaterThan(-17.5);
    expect(lufs).toBeLessThan(-14.5);
  });

  it("caches identical renders", async () => {
    const p = project([{ id: "t1", name: "a", clips: [{ id: "c", sourceId: toneA.id, srcIn: 0, srcOut: 1, start: 0 }] }]);
    const first = await render(p);
    const second = await render(p);
    expect(second.cached).toBe(true);
    expect(second.file).toBe(first.file);
  });
});

describe("edit store", () => {
  it("undo and redo round-trip", () => {
    const p = newProject("undo test", 100);
    const v2 = saveProject({ ...p, bpm: 110 });
    saveProject({ ...v2, bpm: 120 });
    expect(undo(p.id).bpm).toBe(110);
    expect(undo(p.id).bpm).toBe(100);
    expect(redo(p.id).bpm).toBe(110);
    expect(getProject(p.id).bpm).toBe(110);
  });
});
