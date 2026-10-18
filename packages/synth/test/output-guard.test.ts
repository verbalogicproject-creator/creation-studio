import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Song, decodeWav, encodeWav } from "../src/index.ts";
import { compileSong } from "../src/engine/compile.ts";
import { OUTPUT_CEILING_DB, OUTPUT_LIMITER_KEY } from "../src/engine/output.ts";
import { installedModules, renderSongToFile } from "../src/node/index.ts";
import { reconstructedPeak } from "../../synth-dsp/test/truepeak-reference.ts";

const SR = 48_000;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "output-guard-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function hotSong() {
  return Song.parse({
    schemaVersion: 2, id: "guard", title: "Guard", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "take", name: "Take", kind: "audio" }],
    // There is deliberately no master limiter insert. Export itself owns this final guard.
    master: { inserts: { nodes: [] } },
    patterns: [{ id: "audio", kind: "audio", name: "Audio", lengthBeats: 2, asset: { id: "hot", provider: "test" }, channel: "take" }],
    lanes: [{ id: "L1", blocks: [{ id: "b", pattern: "audio", start: 0, length: 2 }] }],
  });
}

describe("the final export guard", () => {
  it("adds a true-peak limiter to a mix with no master limiter and keeps the declared 96-frame latency", () => {
    const compiled = compileSong(hotSong(), installedModules(), { outputGuard: true });
    const effect = compiled.program.units.find((u) => u.kind === "effect" && u.key === OUTPUT_LIMITER_KEY);
    expect(effect).toMatchObject({ type: "limiter" });
    expect(compiled.program.params[OUTPUT_LIMITER_KEY]).toEqual({ ceiling: OUTPUT_CEILING_DB, true_peak: 1 });
    expect(compiled.latency).toBe(96);
    expect(compiled.masterLatency).toBe(96);
    expect(compiled.stripLatencies?.["master/strip"]).toBe(96);
  });

  it("bounds an inter-sample hot signal and returns its guard engagement for the export report", () => {
    const source = Float32Array.from({ length: SR }, (_, n) => Math.max(-1, Math.min(1, 4 * Math.sin(2 * Math.PI * 0.21 * n + 0.3))));
    const wav = encodeWav([source], SR, { format: "f32" });
    const result = renderSongToFile(hotSong(), path.join(tmp, "guard.wav"), { tailSeconds: 0, format: "f32", resolveSample: (id) => id === "hot" ? wav : undefined });
    const rendered = decodeWav(fs.readFileSync(result.file));
    expect(reconstructedPeak(rendered.channels)).toBeLessThanOrEqual(10 ** (OUTPUT_CEILING_DB / 20) * 1.0001);
    expect(result.guard.peaks).toBeGreaterThan(0);
    expect(result.guard.maxDb).toBeGreaterThan(0);
    expect(result.latencySamples).toBe(96);
  });
});
