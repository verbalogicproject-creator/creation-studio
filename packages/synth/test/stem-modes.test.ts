import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { Song, decodeWav } from "../src/index.ts";
import { exportSong, routingManifest, guardLine } from "../src/node/export.ts";
import * as renderNode from "../src/node/render.ts";
import { renderSongToFile } from "../src/node/render.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stem-modes-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const node = (id: string, module: string, params: Record<string, number> = {}, key?: unknown) => ({ id, module: { id: module, version: "0.1.0" }, state: { params }, ...(key ? { key } : {}) });
function fixture() {
  return Song.parse({ schemaVersion: 1, id: "stems", title: "Stem modes", revision: 7, created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] }, output: "drums", volDb: -8,
        sends: [{ bus: "delay", levelDb: -12, pre: true }, { bus: "verb", levelDb: -20, on: false }] },
      { id: "lead", name: "Lead", kind: "instrument", instrument: { nodes: [node("inst", "litesynth")] }, volDb: -12,
        inserts: { nodes: [node("comp", "comp", {}, { from: { kind: "channel", id: "kick" }, tap: "pre" })] } },
    ],
    buses: [
      { id: "drums", name: "Drums", kind: "group", volDb: -2, pan: 0.1, inserts: { nodes: [node("comp", "comp", { threshold: -24, ratio: 4 }), node("lookahead", "limiter")] } },
      { id: "delay", name: "Delay", kind: "return", inserts: { nodes: [node("fx", "delay", { wet: 1 })] }, output: "verb" },
      { id: "verb", name: "Reverb", kind: "return", inserts: { nodes: [node("fx", "zita", { wet: 1 })] } },
    ], master: { inserts: { nodes: [] } },
    patterns: [{ id: "p", name: "Phrase", kind: "midi", lengthBeats: 2, notes: { kick: [{ id: "k", pitch: 48, start: 0, duration: 0.2, velocity: 0.8 }], lead: [{ id: "l", pitch: 60, start: 0, duration: 1, velocity: 0.6 }] } }],
    lanes: [{ id: "lane", blocks: [{ id: "b", pattern: "p", start: 0, length: 2 }] }],
  });
}
const read = (file: string) => decodeWav(new Uint8Array(fs.readFileSync(file))).channels;

it("groups print processed master inputs in one pass, excluding intermediate returns, and sum to the master input", async () => {
  const s = fixture();
  const r = await exportSong(s, { outDir: path.join(tmp, "groups"), stems: true, wav: true, stemMode: "groups", format: "f32", tailSeconds: 0.5 });
  expect(r.stems.map((x) => x.id).sort()).toEqual(["drums", "lead", "verb"]);
  expect(r.stemSum!.residualPeak).toBeLessThan(10 ** (-90 / 20));
  // The decoded files equal the final mix only while the output guard is idle (no master inserts here); the guard-engaged
  // case below checks the files against the master input instead.
  expect(r.guard?.peaks ?? 0).toBe(0);
  const mix = read(r.files.find((f) => f.kind === "wav")!.file), stems = r.stems.map((x) => read(x.file));
  for (const stem of stems) expect(stem[0]!.some((x) => Math.abs(x) > 1e-6)).toBe(true);
  let residual = 0;
  for (let c = 0; c < 2; c++) for (let i = 0; i < mix[c]!.length; i++) residual = Math.max(residual, Math.abs(stems.reduce((sum, x) => sum + x[c]![i]!, 0) - mix[c]![i]!));
  expect(residual).toBeLessThan(10 ** (-90 / 20));
  process.stdout.write(`Stem sum residual: pass ${r.stemSum!.residualPeakDb} dBFS, decoded files ${20 * Math.log10(residual)} dBFS\n`);
  const side = JSON.parse(fs.readFileSync(r.files.find((f) => f.kind === "sidecar")!.file, "utf8"));
  expect(side.stemSum.residualPeak).toBe(r.stemSum!.residualPeak);
});

it("groups stay master inputs while the output guard reduces: they sum to the master input, not to the guarded mix", async () => {
  const s = fixture(); s.buses[0]!.volDb = 18; s.channels[1]!.volDb = 12;
  const r = await exportSong(s, { outDir: path.join(tmp, "groups-hot"), stems: true, wav: true, stemMode: "groups", format: "f32", tailSeconds: 0.5 });
  expect(r.guard!.peaks).toBeGreaterThan(0);
  expect(r.stemSum!.residualPeak).toBeLessThan(10 ** (-90 / 20));
  const mix = read(r.files.find((f) => f.kind === "wav")!.file), stems = r.stems.map((x) => read(x.file));
  let overMix = 0, stemPeak = 0;
  for (let c = 0; c < 2; c++) for (let i = 0; i < mix[c]!.length; i++) {
    const sum = stems.reduce((acc, x) => acc + x[c]![i]!, 0);
    overMix = Math.max(overMix, Math.abs(sum - mix[c]![i]!)); stemPeak = Math.max(stemPeak, Math.abs(sum));
  }
  expect(stemPeak).toBeGreaterThan(1); // the master input runs hot; only the final mix is guarded
  expect(overMix).toBeGreaterThan(10 ** (-40 / 20));
});

it("a return feeding a return is tapped once, at the master input it reaches", async () => {
  const s = fixture();
  const r = await exportSong(s, { outDir: path.join(tmp, "groups-chain"), stems: true, wav: true, stemMode: "groups", format: "f32", tailSeconds: 0.5 });
  expect(r.stems.map((x) => x.id)).not.toContain("delay");
  expect(r.stemSum!.residualPeak).toBeLessThan(10 ** (-90 / 20));
  const solo = fixture(); solo.channels[0]!.sends = [{ bus: "delay", levelDb: -12, pre: true }]; solo.channels[1]!.volDb = -120; solo.channels[0]!.output = undefined;
  const echo = await exportSong(solo, { outDir: path.join(tmp, "groups-echo"), stems: true, wav: true, stemMode: "groups", format: "f32", tailSeconds: 0.5 });
  const verb = read(echo.stems.find((x) => x.id === "verb")!.file);
  expect(verb[0]!.some((x) => Math.abs(x) > 1e-6)).toBe(true); // the delay's output reaches the master through the reverb stem
});

it("tracks writes every send, key, group parameter and route; reports channel and return output duplication", async () => {
  const s = fixture(); s.channels[1]!.output = "verb";
  const r = await exportSong(s, { outDir: path.join(tmp, "tracks"), stems: true, stemMode: "tracks", tailSeconds: 0 });
  const manifest = JSON.parse(fs.readFileSync(r.files.find((f) => f.kind === "routing")!.file, "utf8"));
  expect(manifest).toEqual(routingManifest(s));
  expect(manifest.tracks[0].sends).toEqual(s.channels[0]!.sends);
  expect(manifest.tracks[1].keys[0]).toMatchObject({ node: "comp", source: { from: { id: "kick" }, tap: "pre" } });
  expect(manifest.buses[0]).toMatchObject({ volDb: -2, pan: 0.1, inserts: { nodes: [expect.objectContaining({ module: expect.objectContaining({ id: "comp" }), state: expect.objectContaining({ params: expect.objectContaining({ ratio: 4 }) }) }), expect.objectContaining({ module: expect.objectContaining({ id: "limiter" }) })] } });
  expect(r.warnings.join(" ")).toMatch(/Lead.*Reverb.*double-counts/);
  const readme = fs.readFileSync(r.files.find((f) => f.kind === "readme")!.file, "utf8");
  expect(readme).toMatch(/Delay.*Reverb.*same signal/);
});

it("reference writes only the approved master with revision, chain and actual output guard configuration", async () => {
  const s = fixture(); s.master = Song.parse({ ...s, schemaVersion: 1, master: { inserts: { nodes: [node("lim", "limiter")] } } }).master;
  const r = await exportSong(s, { outDir: path.join(tmp, "ref"), stems: true, stemMode: "reference", format: "f32", tailSeconds: 0 });
  expect(r.stems.map((x) => x.kind)).toEqual(["master"]);
  const side = JSON.parse(fs.readFileSync(r.files.find((f) => f.kind === "sidecar")!.file, "utf8"));
  expect(side.reference).not.toHaveProperty("approved");
  expect(side.reference).toMatchObject({ revision: 7, master: s.master, outputGuard: { enabled: true, module: "limiter", params: { ceiling: -1 } } });
  const direct = renderSongToFile(s, path.join(tmp, "direct.wav"), { format: "f32", tailSeconds: 0 });
  expect(fs.readFileSync(r.stems[0]!.file)).toEqual(fs.readFileSync(direct.file));
  expect(guardLine({ peaks: 3, maxDb: 1.25 })).toBe("the guard reduced 3 peaks, max 1.25 dB");
});

it("carries lane L2 guard numbers into the result, sidecar and release report", async () => {
  const original = renderNode.renderSongToFile;
  const spy = vi.spyOn(renderNode, "renderSongToFile").mockImplementation((song, file, options) => ({ ...original(song, file, options), guard: { peaks: 3, maxDb: 1.25 } }));
  try {
    const r = await exportSong(fixture(), { outDir: path.join(tmp, "guard"), wav: true, tailSeconds: 0, releaseReport: async () => ({ integratedLufs: -14, loudnessRange: 2, truePeakDb: -1, samplePeakDb: -1 }) });
    expect(r.guard).toEqual({ peaks: 3, maxDb: 1.25 });
    for (const kind of ["sidecar", "report"]) {
      const saved = JSON.parse(fs.readFileSync(r.files.find((f) => f.kind === kind)!.file, "utf8"));
      expect(saved.guardReport).toBe("the guard reduced 3 peaks, max 1.25 dB");
    }
  } finally { spy.mockRestore(); }
});
