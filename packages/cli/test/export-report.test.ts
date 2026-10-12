import { describe, expect, it, vi } from "vitest";
import { exportLines, exportWithReport, releaseLines } from "../src/export-report.ts";

const summary = { integratedLufs: -13.2, truePeakDb: -1.4, loudnessRange: 6.04, targets: { lufs: -14, truePeakDb: -1 } as const, lufsOverTarget: 0.8, truePeakOk: true };
const result = { dir: "/tmp/r", files: [{ kind: "wav" as const, file: "/tmp/r/a.wav", detail: "24 bit" }], from: 0, to: 16, seconds: 8, peakDb: -1, truePeakDb: -1.4, mp3TruePeakDb: null, report: summary, warnings: ["careful"], identity: {} } as never;

describe("studio song export and the release report", () => {
  it("passes the analysis package's releaseReport to the export, and the result carries the report", async () => {
    const measure = vi.fn(async () => ({ integratedLufs: -13.2, loudnessRange: 6, truePeakDb: -1.4, samplePeakDb: -2 }));
    const node = { getSong: vi.fn(() => ({ id: "s" }) as never), exportSong: vi.fn(async (_s: never, o: { releaseReport?: (f: string) => Promise<unknown> }) => { await o.releaseReport!("/tmp/r/a.wav"); return result; }) };
    const r = await exportWithReport(node as never, "s", { wav: true }, measure as never);
    expect(measure).toHaveBeenCalledWith("/tmp/r/a.wav");
    expect(node.exportSong).toHaveBeenCalledWith({ id: "s" }, expect.objectContaining({ wav: true, releaseReport: measure }));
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
});
