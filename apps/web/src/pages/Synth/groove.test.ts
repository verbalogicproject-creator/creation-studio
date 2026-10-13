import { describe, expect, it } from "vitest";
import { applyCommands, type Command, type Song } from "@creation-studio/synth";
import { bassPatternNotes, captureGrooveCommands, drumPatternNotes, drumRole, grooveNotes, padFor, targetChannel } from "./groove.ts";
import { psyTemplate } from "./template.ts";

const withTake = (): Song => {
  const base = psyTemplate();
  const cmds: Command[] = [
    { op: "add", coll: "channels", item: { id: "a1", name: "Take", kind: "audio" } },
    { op: "add", coll: "patterns", item: { id: "ap", kind: "audio", name: "Take", lengthBeats: 8, asset: { id: "take1" }, channel: "a1" } },
    { op: "add", coll: "lanes", item: { id: "LA", name: "Take", blocks: [] } },
    { op: "add", coll: "lanes/LA/blocks", item: { id: "ab", pattern: "ap", start: 16, length: 8, offset: 0, muted: false } },
  ];
  return applyCommands(base, cmds).song;
};

describe("groove capture", () => {
  it("names the drum roles by General MIDI pitch", () => {
    expect([36, 38, 42, 49].map(drumRole)).toEqual(["kick", "snare", "hat", undefined]);
  });
  it("maps roles to pads by name, then by the GM pad order", () => {
    const song = withTake();
    const kit = targetChannel(song, "drums")!;
    expect(padFor(song, kit, "snare")).toBe(1); // the starter kit's pad 1 is named Snare
    expect(padFor(song, kit, "hat")).toBe(3); // Closed hat
    expect(padFor(song, kit, "kick")).toBe(1); // no kick pad: the GM order
  });
  it("keeps the louder of two hits on one pad at one time and drops what is outside the span", () => {
    const song = withTake();
    const kit = targetChannel(song, "drums")!;
    const notes = drumPatternNotes(song, kit, [{ pitch: 42, beats: 0, velocity: 0.4 }, { pitch: 44, beats: 0, velocity: 0.9 }, { pitch: 38, beats: 9, velocity: 1 }, { pitch: 49, beats: 1, velocity: 1 }], 8);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ pitch: 38, velocity: 0.9 }); // pad 3 = note 38
  });
  it("cuts bass durations at the span", () => {
    const n = bassPatternNotes([{ pitch: 30, beats: 7.5, velocity: 0.8, duration: 2 }, { pitch: 30, beats: 9, velocity: 0.8 }], 8);
    expect(n).toHaveLength(1);
    expect(n[0]!.duration).toBeCloseTo(0.5);
  });
  it("drums: ONE envelope with a pattern of the block's length at its start, on the existing kit", () => {
    const song = withTake();
    const plan = captureGrooveCommands(song, "LA", "ab", "drums", [{ pitch: 38, beats: 1, velocity: 0.8 }, { pitch: 42, beats: 0.5, velocity: 0.6 }])!;
    expect(plan.addedTrack).toBe(false);
    const after = applyCommands(song, plan.commands).song;
    const pat = after.patterns.at(-1)!;
    expect(pat).toMatchObject({ kind: "midi", lengthBeats: 8 });
    const block = after.lanes.at(-1)!.blocks[0]!;
    expect(block).toMatchObject({ start: 16, length: 8 });
    if (pat.kind === "midi") expect(pat.notes[plan.channel]).toHaveLength(2);
  });
  it("bass: adds a Psy Bass track when the song has none, in the same envelope", () => {
    const base = withTake();
    const gone = targetChannel(base, "bass")!;
    const song = structuredClone(base);
    song.channels = song.channels.filter((c) => c.id !== gone);
    for (const p of song.patterns) if (p.kind === "midi") delete p.notes[gone];
    expect(targetChannel(song, "bass")).toBeUndefined();
    const plan = captureGrooveCommands(song, "LA", "ab", "bass", [{ pitch: 31, beats: 0, velocity: 0.8, duration: 1 }])!;
    expect(plan.addedTrack).toBe(true);
    const after = applyCommands(song, plan.commands).song;
    expect(after.channels.find((c) => c.id === plan.channel)?.instrument?.nodes[0]?.module.id).toBe("psybass");
  });
  it("answers nothing for a non-audio block or no usable notes", () => {
    const song = withTake();
    expect(captureGrooveCommands(song, "LA", "ab", "drums", [{ pitch: 49, beats: 0, velocity: 1 }])).toBeUndefined();
    expect(captureGrooveCommands(song, "L1", "nope", "bass", [{ pitch: 30, beats: 0, velocity: 1 }])).toBeUndefined();
  });
  it("reads the server's notes and refuses a bad answer in plain words", async () => {
    const ok = async () => ({ ok: true, status: 200, json: async () => ({ notes: [{ pitch: 36, beats: 0, velocity: 2 }, { pitch: "x" }] }) });
    expect(await grooveNotes("a", "drums", 145, 0, ok)).toEqual([{ pitch: 36, beats: 0, velocity: 1 }]);
    const bad = async () => ({ ok: false, status: 500, json: async () => ({ error: "No GPU." }) });
    await expect(grooveNotes("a", "bass", 145, 0, bad)).rejects.toThrow("No GPU.");
  });
});
