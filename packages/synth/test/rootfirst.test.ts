// A channel's instrument is nodes[0] of its patch after parsing, whatever order the file had (DK5 Grok review, Major 1).
import { describe, expect, it } from "vitest";
import { Song } from "../src/index.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";

describe("instrument root first", () => {
  it("moves a modulator listed before the instrument behind it, keeping every node and edge", () => {
    const raw = psyTemplate();
    const bass = raw.channels.find((c) => c.id === "bass")!;
    const lfo = { id: "lfo1", module: { id: "lfo", version: "0.1.0" }, state: { params: {}, data: {} }, bypass: false };
    bass.instrument!.nodes = [lfo, ...bass.instrument!.nodes] as typeof bass.instrument.nodes;
    const song = Song.parse(raw);
    const nodes = song.channels.find((c) => c.id === "bass")!.instrument!.nodes;
    expect(nodes[0]!.module.id).toBe("psybass");
    expect(nodes[1]!.id).toBe("lfo1");
    expect(nodes).toHaveLength(2);
    expect(song.channels.find((c) => c.id === "bass")!.instrument!.edges).toEqual(Song.parse(psyTemplate()).channels.find((c) => c.id === "bass")!.instrument!.edges);
  });
  it("leaves a song already in order untouched", () => {
    const raw = Song.parse(psyTemplate());
    expect(Song.parse(raw)).toEqual(raw);
  });
});
