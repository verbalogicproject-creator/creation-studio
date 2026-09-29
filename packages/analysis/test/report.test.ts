import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releaseReport } from "../src/report.ts";

const run = promisify(execFile);
let dir: string;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "release-report-test-")); });
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

async function fixture(name: string, expression: string) {
  const file = join(dir, `${name}.wav`);
  await run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `aevalsrc=${expression.replaceAll(",", "\\,")}:s=48000:d=3`, "-c:a", "pcm_f32le", file]);
  return file;
}

describe("releaseReport", () => {
  it("matches ebur128 integrated loudness for a -20 dBFS sine", async () => {
    const file = await fixture("sine", "0.1*sin(2*PI*440*t)|0.1*sin(2*PI*440*t)");
    const report = await releaseReport(file);
    const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"]);
    const reference = Number(/Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+) LUFS/.exec(stderr)?.[1]);
    expect(Math.abs(report.integratedLufs - reference)).toBeLessThan(1);
    expect(report.shortTermMaxLufs).toBeGreaterThan(-30);
    expect(report.durationSeconds).toBeCloseTo(3, 2);
  });
  it("counts clipped samples per channel", async () => {
    const report = await releaseReport(await fixture("square", "if(gte(sin(2*PI*440*t),0),1,-1)|if(gte(sin(2*PI*440*t),0),1,-1)"));
    expect(report.clippedSamples[0]).toBeGreaterThan(1000);
    expect(report.clippedSamples[1]).toBeGreaterThan(1000);
    expect(report.samplePeakDb).toBeCloseTo(0, 1);
  });
  it("measures DC offset and balance", async () => {
    const dc = await releaseReport(await fixture("dc", "0.1+0.2*sin(2*PI*440*t)|0.1+0.2*sin(2*PI*440*t)"));
    expect(dc.dcOffset[0]).toBeCloseTo(0.1, 2);
    const pan = await releaseReport(await fixture("pan", "0.2*sin(2*PI*440*t)|0.001*sin(2*PI*440*t)"));
    expect(pan.balanceDb).toBeGreaterThan(30);
  });
  it("detects low-band phase and mono compatibility", async () => {
    const opposite = await releaseReport(await fixture("opposite", "0.2*sin(2*PI*80*t)|-0.2*sin(2*PI*80*t)"));
    const mono = await releaseReport(await fixture("mono", "0.2*sin(2*PI*80*t)|0.2*sin(2*PI*80*t)"));
    expect(opposite.lowBandCorrelation).toBeLessThan(-0.98);
    expect(mono.lowBandCorrelation).toBeGreaterThan(0.98);
  });
  it("ignores DC when measuring low-band phase", async () => {
    const file = await fixture("offset-opposite", "0.2+0.1*sin(2*PI*80*t)|0.2-0.1*sin(2*PI*80*t)");
    expect((await releaseReport(file)).lowBandCorrelation).toBeLessThan(-0.98);
  });
  it("measures a trailing second below -60 dBFS", async () => {
    const report = await releaseReport(await fixture("tail", "if(lt(t,2),0.2*sin(2*PI*440*t),0)|if(lt(t,2),0.2*sin(2*PI*440*t),0)"));
    expect(report.tailSeconds).toBeCloseTo(1, 1);
  });
});
