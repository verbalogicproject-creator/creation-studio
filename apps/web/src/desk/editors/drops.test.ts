import { expect, it } from "vitest";
import { applyCommands, Sound, type Command } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { playlistDropPlan, type DropPlan } from "./drops.ts";
function commands(plan: DropPlan): Command[] { if ("problem" in plan) throw new Error(plan.problem); return plan.commands; }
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
