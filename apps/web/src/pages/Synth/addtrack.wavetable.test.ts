import { describe, expect, it } from "vitest";
import { applyCommands, compileSong, wavetableData } from "@creation-studio/synth";
import { installedModules } from "@creation-studio/synth/node";
import { addTrackCommands, TRACK_MODULES, TRACK_DB } from "./addtrack.ts";
import { psyTemplate } from "./template.ts";

describe("Add Wavetable track", () => {
  it("adds the native instrument with explicit factory tables and a sixteenth starter line in one envelope", () => {
    const base = psyTemplate(), commands = addTrackCommands(base, "wavetable")!;
    const { song } = applyCommands(base, commands);
    const channel = song.channels.at(-1)!;
    expect(TRACK_MODULES.find((m) => m.id === "wavetable")?.label).toBe("Wavetable");
    expect(channel.volDb).toBe(TRACK_DB.wavetable);
    expect(channel.instrument!.nodes[0]).toMatchObject({ module: { id: "wavetable", version: "0.1.0" }, state: { data: wavetableData() } });
    const pattern = song.patterns.at(-1)!;
    expect(pattern.kind).toBe("midi");
    if (pattern.kind === "midi") { expect(pattern.notes[channel.id]).toHaveLength(16); expect(pattern.notes[channel.id].every((n) => n.duration === 0.25)).toBe(true); }
    const c = compileSong(song, installedModules());
    expect(c.program.units.some((u) => u.kind === "wavetable" && u.key === `${channel.id}/inst`)).toBe(true);
  });
});
