import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyCommands, psyPattern, Song } from "../src/index.ts";
import { renderIdentity, renderSongToFile } from "../src/node/index.ts";

const inst = (type: string) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" } }] });
const song = () => {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  return Song.parse({
    schemaVersion: 1, id: "r", title: "Render", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") }, { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass") }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    loop: { enabled: true, start: 0, end: 4 },
  });
};
const tmp = (name: string) => path.join(os.tmpdir(), `render-${process.pid}-${name}`);

describe("continuous export", () => {
  it("streams a WAV of the song plus its tail, identical run to run", () => {
    const a = renderSongToFile(song(), tmp("a.wav"), { tailSeconds: 1 });
    const b = renderSongToFile(song(), tmp("b.wav"), { tailSeconds: 1 });
    expect(a.seconds).toBeCloseTo(8 * 60 / 145 + 1, 2); // 8 beats, loop ignored for export
    expect(fs.readFileSync(a.file).equals(fs.readFileSync(b.file))).toBe(true);
    expect(a.peakDb).toBeGreaterThan(-20);
    const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels", "-of", "default=nw=1", a.file], { encoding: "utf8" });
    expect(probe).toContain("codec_name=pcm_f32le");
    expect(probe).toContain("channels=2");
  });
  it("writes 24-bit with seeded dither, reproducibly", () => {
    const a = renderSongToFile(song(), tmp("c.wav"), { format: "s24", tailSeconds: 0.5 });
    const b = renderSongToFile(song(), tmp("d.wav"), { format: "s24", tailSeconds: 0.5 });
    expect(fs.readFileSync(a.file).equals(fs.readFileSync(b.file))).toBe(true);
    expect(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name", "-of", "default=nw=1", a.file], { encoding: "utf8" })).toContain("pcm_s24le");
  });
  it("a muted lane renders silence and an unmuted one does not (P3.1)", () => {
    const open = song(), muted = Song.parse({ ...open, lanes: open.lanes.map((l) => ({ ...l, muted: true })) });
    const quiet = renderSongToFile(muted, tmp("m.wav"), { to: 8, tailSeconds: 0.2 });
    const loud = renderSongToFile(open, tmp("n.wav"), { tailSeconds: 0.2 });
    expect(quiet.peakDb).toBe(-Infinity);
    expect(loud.peakDb).toBeGreaterThan(-60);
  });
  it("gives the same identity for the same music and a new one when a note changes", () => {
    const s = song();
    const renamed = { ...s, title: "Other", revision: 9 };
    expect(renderIdentity(renamed)).toBe(renderIdentity(s));
    const changed = applyCommands(s, [{ op: "transpose_pattern", pattern: "roll", channel: "bass", semitones: 2 }]).song;
    expect(renderIdentity(changed)).not.toBe(renderIdentity(s));
    expect(renderIdentity(s, { format: "s16" })).not.toBe(renderIdentity(s));
  });
});
