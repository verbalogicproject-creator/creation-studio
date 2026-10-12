import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listen, spectrogram, toText, type ListenReport } from "../src/listen.ts";

const run = promisify(execFile);
let dir: string, file: string, rep: ListenReport;

// 4 s quiet sine, 4 s silence, 4 s loud sine; at 120 bpm (4/4) a bar is 2 s, so 6 bars.
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "listen-test-"));
  file = join(dir, "steps.wav");
  await run("ffmpeg", ["-v", "error", "-y", "-filter_complex",
    "sine=f=440:d=4,volume=0.05[a];anullsrc=r=44100:cl=mono,atrim=duration=4[b];sine=f=440:d=4,volume=0.5[c];[a][b][c]concat=n=3:v=0:a=1,aformat=sample_rates=44100:channel_layouts=mono[o]",
    "-map", "[o]", "-c:a", "pcm_f32le", file]);
  rep = await listen({ file }, { bpm: 120 });
}, 60_000);
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe("listen", () => {
  it("has one timeline row per bar", () => {
    const rows = rep.measured.timeline!;
    expect(rows).toHaveLength(6);
    expect(rows.map((b) => b.bar)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows[1]!.startSeconds).toBeGreaterThan(rows[0]!.startSeconds);
  });

  it("orders the levels: quiet sine, silence, loud sine", () => {
    const m = rep.measured.timeline!.map((b) => b.lufsM);
    expect(m[0]).not.toBeNull();
    expect(m[3]! < m[0]!).toBe(true);
    expect(m[5]! > m[0]!).toBe(true);
  });

  it("turns the level jump into events", () => {
    const events = rep.measured.timeline!.flatMap((b) => b.events);
    expect(events.some((e) => e.kind === "silence")).toBe(true);
    expect(events.some((e) => e.kind === "drop" && e.text.includes("LU"))).toBe(true);
  });

  it("carries units and provenance, with measured apart", () => {
    expect(rep.schema).toBe("listen.report/v1");
    expect(rep.units.lufsI).toBe("LUFS");
    expect(rep.units.centroidHz).toBe("Hz");
    expect(Object.keys(rep.measured.timeline![0]!)).toEqual(expect.arrayContaining(["lufsS", "centroidHz", "rolloffHz"]));
    const tools = rep.provenance.map((p) => p.tool).join("\n");
    expect(tools).toContain("ebur128");
    expect(tools).toContain("aspectralstats");
    expect(tools).toContain("analyze");
    for (const p of rep.provenance) expect(p.licence.length).toBeGreaterThan(0);
    expect(rep.measured.summary.durationSeconds).toBeGreaterThan(11);
  });

  it("writes the text form with one line per bar", () => {
    const lines = toText(rep).split("\n");
    expect(lines).toHaveLength(1 + 1 + 1 + 6); // the header, the legend of the AL1 columns, the column names, one line a bar
    expect(lines[0]).toContain("listen.report/v1");
  });

  it("gives only the summary when asked", async () => {
    const s = await listen({ file }, { detail: "summary" });
    expect(s.measured.timeline).toBeUndefined();
    expect(toText(s).split("\n")).toHaveLength(1);
  });

  it("writes both spectrogram kinds as PNG files", async () => {
    for (const kind of ["spectrum", "cqt"] as const) {
      const out = join(dir, `${kind}.png`);
      await spectrogram(file, out, kind);
      expect(existsSync(out)).toBe(true);
      expect(readFileSync(out).subarray(1, 4).toString()).toBe("PNG");
    }
  }, 60_000);

  it("rejects a missing input", async () => {
    await expect(listen({ asset: "no-such-take" })).rejects.toThrow(/No take/);
  });
});
