// The new-song defaults (B19, the headroom rule): the STRUCTURE is held, never the levels. The starter song's faders are the constants, every way of making a track gives it
// its constant, and the levels were chosen by apps/web/scripts/headroom.ts (an offline render, not a test).
import { applyCommands } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import rollingRaw from "../../../public/sounds/psybass/bass-rolling-link.json?raw";
import { TRACK_DB, TRACK_MODULES, addTrackCommands } from "./addtrack.ts";
import { AUDIO_TRACK_DB, audioTrackCommands } from "./designer.ts";
import { DRUMS_DB, drumsChannel } from "./drumkit.ts";
import { FORGE_TRACK_DB, newTrackCommands, type Chunk } from "./forge.ts";
import { addDrumsCommands } from "./fx.ts";
import { BASS_DB, KICK_DB, PSY_BASS_PARAMS, psyTemplate } from "./template.ts";

const level = (song: ReturnType<typeof psyTemplate>, id: string) => song.channels.find((c) => c.id === id)!.volDb;

describe("the starter song", () => {
  it("has the bass of the factory Sound Rolling (link): one set, a constant and a file", () => {
    const sound = JSON.parse(rollingRaw) as { params: Record<string, number> };
    expect(PSY_BASS_PARAMS).toEqual(sound.params);
    expect(psyTemplate().channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params).toEqual(PSY_BASS_PARAMS);
  });
  it("starts its kick, bass and drums at the constants (the drums channel is the same one Add drums makes)", () => {
    const t = psyTemplate();
    expect(level(t, "kick")).toBe(KICK_DB);
    expect(level(t, "bass")).toBe(BASS_DB);
    expect(level(t, "drums")).toBe(DRUMS_DB);
    expect(drumsChannel().volDb).toBe(DRUMS_DB);
    const without = { ...t, channels: t.channels.filter((c) => c.id !== "drums") };
    const added = applyCommands(without, addDrumsCommands(without)).song;
    expect(level(added, "drums")).toBe(DRUMS_DB);
  });
  it("keeps the balance the audit liked: the drums sit below the bass, which sits below the kick", () => {
    expect(DRUMS_DB).toBeLessThan(BASS_DB);
    expect(BASS_DB).toBeLessThan(KICK_DB);
  });
});

describe("every way of making a track gives it a fader under 0 dB", () => {
  const song = psyTemplate();
  it("Add track: each module gets its constant", () => {
    for (const m of TRACK_MODULES) {
      const cmds = addTrackCommands(song, m.id, m.id === "samplesynth" ? { sample: { id: "kitwav-zap" } } : {});
      const made = applyCommands(song, cmds!).song;
      const id = made.channels.at(-1)!.id;
      expect(level(made, id), m.id).toBe(TRACK_DB[m.id]);
      expect(TRACK_DB[m.id], m.id).toBeLessThan(0);
    }
  });
  it("the Forge's new Sample Synth track", () => {
    const chunk = { n: 1, name: "Chunk", asset: { id: "kitwav-zap", title: "zap" }, parent: "kitwav-zap", start: 0, length: 0.25, division: "1/16", recipe: [], root: { midi: 60, confidence: 1, pitched: true } } as unknown as Chunk;
    const made = applyCommands(song, newTrackCommands(song, chunk)).song;
    expect(level(made, made.channels.at(-1)!.id)).toBe(FORGE_TRACK_DB);
    expect(FORGE_TRACK_DB).toBeLessThan(0);
  });
  it("\"Use as audio track\"", () => {
    const made = applyCommands(song, audioTrackCommands(song, { id: "take1", title: "Take", model: "lyria", duration: 4 })).song;
    expect(level(made, made.channels.at(-1)!.id)).toBe(AUDIO_TRACK_DB);
    expect(AUDIO_TRACK_DB).toBeLessThan(0);
  });
});
