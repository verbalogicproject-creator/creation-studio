// W4 host hand-off: the Wavetable's bar-anchored LFOs get the song beat, the bar length and the meter origin at each window start,
// tempo point and meter point (6/8 is 3 quarter-note beats per bar), beside its bpm.
import { describe, expect, it } from "vitest";
import { Song } from "../src/index.ts";
import { compileSong } from "../src/engine/compile.ts";
import { songEvents } from "../src/engine/events.ts";
import { installedModules } from "../src/node/index.ts";

describe("the Wavetable's host clock", () => {
  it("writes beat, beats_per_bar and bar_origin at the window start and at a meter change", () => {
    const song = Song.parse({ schemaVersion: 2, id: "w", title: "w", created: "x", updated: "x",
      tempo: [{ beat: 0, bpm: 140 }], meter: [{ beat: 0, numerator: 4, denominator: 4 }, { beat: 8, numerator: 6, denominator: 8 }],
      channels: [{ id: "wt", name: "WT", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.4.0" } }] } }] });
    const compiled = compileSong(song, installedModules());
    const writes = songEvents(song, compiled, 4, 12, 48000).filter((e) => e.key === "wt/inst" && ["beat", "beats_per_bar", "bar_origin"].includes(e.param ?? ""));
    const at = (beat: number, param: string) => writes.find((e) => e.param === param && Math.abs(e.frame - Math.round(beat * 60 / 140 * 48000)) <= 1)?.value;
    expect(at(4, "beats_per_bar")).toBe(4);
    expect(at(4, "bar_origin")).toBe(0);
    expect(at(4, "beat")).toBe(4);
    expect(at(8, "beats_per_bar")).toBe(3);
    expect(at(8, "bar_origin")).toBe(8);
  });
});
