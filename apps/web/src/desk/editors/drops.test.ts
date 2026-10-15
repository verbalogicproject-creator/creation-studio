import { expect, it } from "vitest";
import { applyCommands, Sound, type Command } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { playlistDropPlan, type DropPlan, type DroppedSample } from "./drops.ts";
function commands(plan: DropPlan): Command[] { if ("problem" in plan) throw new Error(plan.problem); return plan.commands; }
const loop: DroppedSample = { asset: { id: "loop-140", provider: "test" }, name: "Measured loop", duration: 4, tempo: { bpm: 120, confidence: 0.9 } };
it("places a dragged pattern chip at the bar on any lane", () => {
  const song = psyTemplate();
  const plan = playlistDropPlan(song, { kind: "pattern", pattern: "roll" }, 69.5, "L1");
  const after = applyCommands(song, commands(plan)).song;
  expect(after.lanes[0]!.blocks.at(-1)).toMatchObject({ pattern: "roll", start: 68 });
  expect(after.channels).toEqual(song.channels);
  expect(playlistDropPlan(song, { kind: "pattern", pattern: "gone" }, 68, "L1")).toHaveProperty("problem");
});
it("drops an instrument onto an empty lane or a new lane beside an occupied one in one envelope, including Sounds", () => {
  for (const empty of [true, false]) {
    const song = psyTemplate();
    if (empty) song.lanes[0]!.blocks = [];
    const sound = Sound.parse({ id: "fm-test", name: "Bell", module: { id: "fm", version: "0.1.0" }, params: { feedback: 0.25 }, tags: [], origin: "factory", created: "2026-10-14T12:00:00Z" });
    for (const payload of [{ kind: "module" as const, module: "fm", version: "0.1.0", category: "instrument" as const }, { kind: "sound" as const, sound: sound.id, module: "fm" }]) {
      const { song: after, inverse } = applyCommands(song, commands(playlistDropPlan(song, payload, 9.9, "L1", sound)));
      const channel = after.channels.at(-1)!;
      const home = after.lanes.find((l) => l.channel === channel.id)!;
      expect(home.id === "L1").toBe(empty);
      expect(home.blocks[0]!.start).toBe(8);
      const clip = after.patterns.find((p) => p.id === home.blocks[0]!.pattern)!;
      if (clip.kind !== "midi") throw new Error("Expected MIDI clip");
      expect(clip.notes[channel.id]).toBeDefined();
      if (payload.kind === "sound") expect(channel.instrument!.nodes[0]!.state.params.feedback).toBe(0.25);
      expect(applyCommands(after, inverse).song).toEqual(song);
    }
  }
});
it("drops a measured sample onto an empty lane as a pitch-keeping audio loop in one envelope", () => {
  const song = psyTemplate();
  song.lanes[0]!.blocks = [];
  const plan = playlistDropPlan(song, { kind: "sample", asset: loop.asset.id }, 9.9, "L1", undefined, loop);
  const edits = commands(plan), after = applyCommands(song, edits).song;
  expect(edits).toHaveLength(1);
  expect(edits[0]).toMatchObject({ op: "place_audio", lane: "L1", start: 8, idPrefix: expect.stringMatching(/^drop-/), stretch: { sourceBpm: 120, mode: "stretch" }, loop: true, lengthBeats: 8 });
  const track = after.channels.find((channel) => channel.kind === "audio")!;
  expect(after.lanes.find((lane) => lane.id === "L1")).toMatchObject({ channel: track.id, blocks: [{ start: 8, length: 8 }] });
});
it("puts a sample on a lane below a busy span and reuses its audio track when it is dropped again", () => {
  const song = psyTemplate();
  const first = applyCommands(song, commands(playlistDropPlan(song, { kind: "sample", asset: loop.asset.id }, 0, "L1", undefined, loop))).song;
  const firstTrack = first.channels.find((channel) => channel.kind === "audio")!, home = first.lanes.find((lane) => lane.channel === firstTrack.id)!;
  const second = applyCommands(first, commands(playlistDropPlan(first, { kind: "sample", asset: loop.asset.id }, 0, home.id, undefined, loop))).song;
  const tracks = second.channels.filter((channel) => channel.kind === "audio");
  expect(tracks).toHaveLength(1);
  const secondHome = second.lanes.find((lane) => lane.id === home.id)!, inserted = second.lanes[second.lanes.indexOf(secondHome) + 1]!;
  expect(secondHome.blocks).toHaveLength(1);
  expect(inserted.channel).toBe(tracks[0]!.id);
  expect(inserted.blocks).toHaveLength(1);
});
it("leaves a one-shot without a confident tempo unstretched at the song tempo", () => {
  const song = psyTemplate();
  song.lanes[0]!.blocks = [];
  const oneShot: DroppedSample = { asset: { id: "hit", provider: "test" }, name: "Hit", duration: 2 };
  const after = applyCommands(song, commands(playlistDropPlan(song, { kind: "sample", asset: "hit" }, 0, "L1", undefined, oneShot))).song;
  const pattern = after.patterns.find((item) => item.kind === "audio");
  expect(pattern).toMatchObject({ loop: false });
  if (pattern?.kind !== "audio") throw new Error("Expected audio pattern");
  expect(pattern.stretch).toBeUndefined();
  expect(pattern.lengthBeats).toBeCloseTo((oneShot.duration! * song.tempo[0]!.bpm) / 60, 6);
});
