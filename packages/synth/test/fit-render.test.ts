// INV-036 offline: the song's kick and bass rendered for one bar and measured; the numbers repeat.
import { describe, expect, it } from "vitest";
import { Song, fitBar, fitChannels, psyPattern } from "../src/index.ts";
import { renderFit } from "../src/node/index.ts";

const inst = (type: string) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" } }] });
const song = (nudge = 0) => {
  const p = psyPattern({ idPrefix: "p", bars: 1, firstNudge: nudge });
  return Song.parse({
    schemaVersion: 1, id: "f", title: "Fit", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick") }, { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass") }, { id: "pad", name: "Pad", kind: "instrument", instrument: inst("psybass") }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
  });
};

describe("the song's fit, offline", () => {
  it("finds the kick and the bass and a bar where they play together", () => {
    const s = song();
    expect(fitChannels(s)).toEqual({ kick: "kick", bass: "bass" });
    expect(fitBar(s, "kick", "bass")).toBe(0);
  });
  it("renders one bar and gives a verdict with numbers, identically twice", () => {
    const a = renderFit(song()), b = renderFit(song());
    expect("error" in a).toBe(false);
    if ("error" in a) return;
    expect(["clean", "tight", "muddy"]).toContain(a.fit.verdict);
    expect(a.fit.tailMs).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });
  it("a later first bass note starts later against the same kick", () => {
    const a = renderFit(song(0)), b = renderFit(song(0.2));
    if ("error" in a || "error" in b) throw new Error("no fit");
    expect(b.fit.bassStartMs!).toBeGreaterThan(a.fit.bassStartMs!);
    expect(b.fit.tailMs).toBeCloseTo(a.fit.tailMs, 0);
  });
  it("says in words when the song has no kick or bass pair", () => {
    const s = Song.parse({ ...song(), channels: [{ id: "lead", name: "Lead", kind: "instrument", instrument: inst("psybass") }], patterns: [], lanes: [] });
    expect(renderFit(s)).toEqual({ error: "The song needs a kick track and a bass track to check how they fit." });
  });
});
