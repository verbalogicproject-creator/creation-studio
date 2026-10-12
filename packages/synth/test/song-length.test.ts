// The song's end (lengthBeats): optional, set by one command, undone by its inverse; absent keeps today's behaviour.
import { describe, expect, it } from "vitest";
import { applyCommands, Song } from "../src/index.ts";

const base = () => Song.parse({ schemaVersion: 1, id: "len", title: "Length", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }] });

describe("the song's end", () => {
  it("is absent by default, so the end still follows the last block", () => {
    expect(base().lengthBeats).toBeUndefined();
  });
  it("is set by one command, snapped like any beat, and its inverse restores the absent value", () => {
    const r = applyCommands(base(), [{ op: "set", field: "lengthBeats", value: 256 }]);
    expect(r.problems).toEqual([]);
    expect(Song.parse(r.song).lengthBeats).toBe(256);
    const back = applyCommands(r.song, r.inverse as never);
    expect(Song.parse(back.song).lengthBeats).toBeUndefined();
  });
});
