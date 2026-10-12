import { describe, expect, it } from "vitest";
import { applyCommands, compileSong } from "@creation-studio/synth";
import { installedModules } from "../../../../../packages/synth/src/node/faust.ts";
import { addTrackCommands, TRACK_MODULES } from "./addtrack.ts";
import { psyTemplate } from "./template.ts";
describe("Add Hats and Perc", () => {
  it("adds one playable four-voice instrument and a velocity-shaped 1/16 line in one command envelope", () => {
    const base = psyTemplate();
    const song = applyCommands(base, addTrackCommands(base, "perc")!).song;
    const channel = song.channels.at(-1)!;
    expect(TRACK_MODULES.find((m) => m.id === "perc")?.label).toBe("Hats and Perc");
    expect(channel.instrument!.nodes[0]!.module).toEqual({ id: "perc", version: "0.1.0" });
    const pattern = song.patterns.at(-1)!;
    if (pattern.kind !== "midi") throw new Error("Expected MIDI");
    const notes = pattern.notes[channel.id]!;
    expect(notes).toHaveLength(16);
    expect(notes.every((n, i) => n.pitch === 42 && n.start === i * 0.25)).toBe(true);
    expect(new Set(notes.map((n) => n.velocity)).size).toBeGreaterThan(1);
    const compiled = compileSong(song, installedModules());
    expect(compiled.program.units.find((u) => u.kind === "instrument" && u.key === `${channel.id}/inst`)).toMatchObject({ type: "perc", voices: 4 });
  });
});
