import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { probe } from "@creation-studio/core";
import { Song } from "@creation-studio/synth";
import type { ExportResult } from "@creation-studio/synth/node";
import { exportSong } from "@creation-studio/synth/node";
import { exportFormatOptions, exportTargetOption, exportLines, exportWithReport, releaseLines } from "../src/export-report.ts";

const summary = { integratedLufs: -13.2, truePeakDb: -1.4, loudnessRange: 6.04, targets: { lufs: -14, truePeakDb: -1 } as const, lufsOverTarget: 0.8, truePeakOk: true };
const result = { dir: "/tmp/r", files: [{ kind: "wav" as const, file: "/tmp/r/a.wav", detail: "24 bit" }], from: 0, to: 16, seconds: 8, peakDb: -1, truePeakDb: -1.4, mp3TruePeakDb: null, report: summary, warnings: ["careful"], identity: {} } as never;

describe("studio song export and the release report", () => {
  it("passes the analysis package's releaseReport to the export, and the result carries the report", async () => {
    const measure = vi.fn(async () => ({ integratedLufs: -13.2, loudnessRange: 6, truePeakDb: -1.4, samplePeakDb: -2 }));
    const node = { getSong: vi.fn(() => Song.parse({ schemaVersion: 2, id: "s", title: "s", created: "x", updated: "x" })), exportSong: vi.fn(async (_s: never, o: { releaseReport?: (f: string) => Promise<unknown> }) => { await o.releaseReport!("/tmp/r/a.wav"); return result; }) };
    const r = await exportWithReport(node as never, "s", { wav: true }, measure as never);
    expect(measure).toHaveBeenCalledWith("/tmp/r/a.wav");
    expect(node.exportSong).toHaveBeenCalledWith(node.getSong.mock.results[0]!.value, expect.objectContaining({ wav: true, releaseReport: measure }));
    expect((r as { report?: unknown }).report).toEqual(summary);
  });
  it("prints the report as plain lines: LUFS, true peak and range against -14 LUFS and -1 dBTP", () => {
    const lines = releaseLines(summary);
    expect(lines.join("\n")).toContain("-13.2 LUFS (streaming target -14 LUFS, 0.8 LU louder)");
    expect(lines.join("\n")).toContain("-1.4 dBTP (limit -1 dBTP, ok)");
    expect(lines.join("\n")).toContain("6.0 LU");
    expect(releaseLines({ ...summary, truePeakDb: -0.2, truePeakOk: false }).join("\n")).toContain("over");
    expect(releaseLines({ ...summary, integratedLufs: null, truePeakDb: null, loudnessRange: null, lufsOverTarget: null, truePeakOk: null }).join("\n")).toContain("silent");
    const all = exportLines(result);
    expect(all[0]).toContain("Exported to /tmp/r");
    expect(all.indexOf("Release report")).toBeGreaterThan(0);
    expect(all[all.length - 1]).toBe("WARNING: careful");
  });
  it("names the club target and says louder or quieter, never too loud", () => {
    const club = { ...summary, profile: "club" as const, targets: { lufs: -8, truePeakDb: -0.5 }, lufsOverTarget: 1.2, integratedLufs: -6.8 };
    const text = releaseLines(club).join("\n");
    expect(text).toContain("-6.8 LUFS (club target -8 LUFS, 1.2 LU louder)");
    expect(text).not.toMatch(/too loud|too quiet/);
    expect(releaseLines(summary).join("\n")).toContain("streaming target -14 LUFS");
  });
  it("reads --target: a profile id or custom lufs,truePeak; out-of-bounds values are refused", () => {
    expect(exportTargetOption()).toEqual({});
    expect(exportTargetOption("streaming")).toEqual({ target: "streaming" });
    expect(exportTargetOption("club")).toEqual({ target: "club" });
    expect(exportTargetOption("-10,-1")).toEqual({ target: { lufs: -10, truePeakDb: -1 } });
    expect(() => exportTargetOption("loud")).toThrow(/--target must be/);
    expect(() => exportTargetOption("-2,-1")).toThrow(/between -24 and -4/);
    expect(() => exportTargetOption("-10,1")).toThrow(/true peak/);
  });
  it("reads --format and --rate with the Export sheet's validation", () => {
    expect(exportFormatOptions()).toEqual({});
    expect(exportFormatOptions("s16", "44100")).toEqual({ format: "s16", sampleRate: 44100 });
    expect(exportFormatOptions("f32", "48000")).toEqual({ format: "f32", sampleRate: 48000 });
    expect(() => exportFormatOptions("s32")).toThrow(/--format must be s16, s24 or f32/);
    expect(() => exportFormatOptions(undefined, "96000")).toThrow(/--rate must be 44100 or 48000/);
  });
  it("a short real export honours the format and rate", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-export-"));
    try {
      const song = Song.parse({ schemaVersion: 1, id: "fmt", title: "Format Test", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
        channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.1.0" }, state: { params: {} } }] }, volDb: -3 }],
        patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { kick: [0, 1, 2, 3].map((i) => ({ id: `k${i}`, pitch: 48, start: i, duration: 0.25, velocity: 0.8 })) } }],
        lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 }] }] });
      const r = await exportSong(song, { outDir: dir, wav: true, tailSeconds: 0, ...exportFormatOptions("s16", "44100") });
      const wav = r.files.find((f) => f.kind === "wav")!.file;
      const info = await probe(wav);
      expect(info.sampleRate).toBe(44100);
      expect(fs.readFileSync(wav).readUInt16LE(34)).toBe(16);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

it("prints the output guard numbers supplied by the renderer", () => {
  expect(exportLines({ ...(result as ExportResult), guard: { peaks: 3, maxDb: 1.25 } })).toContain("the guard reduced 3 peaks, max 1.25 dB");
});
