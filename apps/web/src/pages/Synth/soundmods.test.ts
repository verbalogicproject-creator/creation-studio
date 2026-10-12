// A Sound can carry its own modulators (LFO, Random, follower) and their cables: they land in the track's instrument patch,
// replace the track's old modulators and cables, and the song stays valid.
import { describe, expect, it } from "vitest";
import { applyEnvelope, Sound } from "@creation-studio/synth";
import { psyTemplate } from "./template.ts";
import { loadSoundCommands } from "./sounds.ts";

const wobble = Sound.parse({
  id: "wobble-test", name: "Wobble test", module: { id: "psybass", version: "0.3.0" }, params: { cutoff: 300 }, created: "2026-10-12",
  modulators: [{ id: "wob", module: { id: "lfo", version: "0.1.0" }, params: { rate: 4 } }],
  connections: [
    { id: "c", source: { kind: "modulator", channel: "anywhere", ref: "wob" }, target: { kind: "instrument", channel: "anywhere", param: "cutoff" }, min: 200, max: 2200 },
    { id: "d", source: { kind: "modulator", channel: "anywhere", ref: "not-carried" }, target: { kind: "instrument", channel: "anywhere", param: "reso" }, min: 0, max: 0.8 },
  ],
});

describe("Sounds with modulators", () => {
  it("land the modulator and its cable on the track, and drop a cable from a modulator the Sound does not bring", () => {
    const song = psyTemplate();
    const commands = loadSoundCommands(song, "bass", wobble);
    expect(commands).toBeDefined();
    const next = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "sound-mods-1", commands: commands! }).song;
    const bass = next.channels.find((c) => c.id === "bass")!;
    expect(bass.instrument!.nodes.map((n) => n.module.id)).toEqual(["psybass", "lfo"]);
    const cables = next.connections.filter((c) => c.source.kind === "modulator" && c.source.channel === "bass");
    expect(cables).toHaveLength(1);
    expect(cables[0]!.target).toEqual({ kind: "instrument", channel: "bass", param: "cutoff" });
  });
  it("replaces the old modulators and their cables when applied again", () => {
    const song = psyTemplate();
    const once = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "sound-mods-2", commands: loadSoundCommands(song, "bass", wobble)! }).song;
    const twice = applyEnvelope(once, { baseRevision: once.revision, idempotencyKey: "sound-mods-3", commands: loadSoundCommands(once, "bass", wobble)! }).song;
    expect(twice.channels.find((c) => c.id === "bass")!.instrument!.nodes.filter((n) => n.module.id === "lfo")).toHaveLength(1);
    expect(twice.connections.filter((c) => c.source.kind === "modulator" && c.source.channel === "bass")).toHaveLength(1);
  });
});
