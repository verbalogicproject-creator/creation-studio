// AL1: A/B and region listening, on renders of songs we wrote.
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getSong, renderSongToFile } from "@creation-studio/synth/node";
import { diffToText, listenDiff, listenDiffOf } from "../src/listen/diff.ts";
import { listenRegion, regionToText } from "../src/listen/region.ts";
import { listen, type ListenReport } from "../src/listen.ts";
import { chordNotes, MAJOR, MINOR, storedSong } from "./fixtures.ts";

const run = promisify(execFile);
const PROG = [{ root: 60, shape: MAJOR }, { root: 67, shape: MAJOR }, { root: 69, shape: MINOR }, { root: 65, shape: MAJOR }];
let dir: string, a: string, b: string, ra: ListenReport, rb: ListenReport;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "listen-diff-"));
  storedSong("song-al1-diff", 120, 8, [{ id: "keys", module: "litesynth", notes: chordNotes([...PROG, ...PROG]) }]);
  a = join(dir, "a.wav"); b = join(dir, "b.wav");
  renderSongToFile(getSong("song-al1-diff"), a, { tailSeconds: 0 });
  // The same render with bar 5 (8 s to 10 s at 120 bpm) 6 dB louder.
  await run("ffmpeg", ["-v", "error", "-y", "-i", a, "-af", "volume=6dB:enable='between(t,8,10)'", "-c:a", "pcm_f32le", b]);
  ra = await listen({ file: a }, { bpm: 120 });
  rb = await listen({ file: b }, { bpm: 120 });
}, 120_000);
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe("listenDiff", () => {
  it("ranks a 6 dB level change on one bar first, and says how big it was", () => {
    const d = listenDiff(ra, rb);
    expect(d.schema).toBe("listen.diff/v1");
    expect(d.biggest[0]!.bar).toBe(5);
    expect(d.biggest[0]!.metric).toBe("lufsM");
    expect(Math.abs(d.biggest[0]!.delta! - 6)).toBeLessThan(1.5);
    expect(d.biggest.length).toBeLessThanOrEqual(10);
    expect(d.bars.find((x) => x.bar === 5)).toBeTruthy();
    expect(d.alignment.compared).toBe(ra.measured.timeline!.length);
    expect(Math.abs(Number(d.summaryDelta.lufsI))).toBeGreaterThan(0.1);
    expect(diffToText(d)).toContain("bar 5");
  });

  it("finds nothing worth a look between a render and itself", () => {
    const d = listenDiff(ra, ra);
    expect(d.biggest.filter((c) => c.score > 0)).toEqual([]);
    expect(d.bars).toEqual([]);
    expect((d.summaryDelta.key as { changed: boolean }).changed).toBe(false);
  });

  it("reports a changed chord and aligns reports of different lengths by bar number", async () => {
    storedSong("song-al1-diff2", 120, 8, [{ id: "keys", module: "litesynth", notes: chordNotes([...PROG, ...PROG.map((c, i) => (i === 2 ? { root: 64, shape: MINOR } : c))]) }]);
    const { diff } = await listenDiffOf({ song: "song-al1-diff" }, { song: "song-al1-diff2" });
    expect(diff.biggest.some((c) => c.metric === "chord" && c.bar === 7 && c.b === "Em")).toBe(true);
    const short = { ...rb, measured: { ...rb.measured, timeline: rb.measured.timeline!.slice(0, 6) } };
    expect(listenDiff(ra, short).alignment).toMatchObject({ compared: 6, onlyInA: [7, 8] });
  });
});

describe("listenRegion", () => {
  it("renders just those bars and sets what was written beside what sounds", async () => {
    const r = await listenRegion("song-al1-diff", 5, 8);
    expect(r.schema).toBe("listen.region/v1");
    expect(r.measured.measured.timeline!.map((x) => x.bar)).toEqual([5, 6, 7, 8]);
    expect(r.intended.bars.map((x) => x.bar)).toEqual([5, 6, 7, 8]);
    const written = r.intended.bars.map((x) => x.channels["keys"]?.chord);
    expect(written).toEqual(["C", "G", "Am", "F"]);
    expect(r.measured.measured.timeline!.map((x) => x.chord?.name)).toEqual(written);
    expect(r.intended.notesPerChannel["keys"]).toBe(12);
    expect(r.intended.bars[0]!.channels["keys"]!.pitches).toEqual(["C4", "E4", "G4"]);
    expect(r.fromBeat).toBe(16);
    expect(r.toBeat).toBe(32);
    const text = regionToText(r);
    expect(text).toContain("intended");
    expect(text).toContain("spells Am");
    await expect(listenRegion("song-al1-diff", 4, 3)).rejects.toThrow(/toBar/);
  });
});
