import { applyCommands } from "@creation-studio/synth";
import { expect, it } from "vitest";
import { addTrackCommands } from "../../pages/Synth/addtrack.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { sampleDropPlan } from "../editors/drops.ts";
import { toolChannel, toolChannels } from "./model.ts";

it("lists a Sample Synth in Samples and writes its one sample in one edit", () => {
  const initial = psyTemplate();
  const added = addTrackCommands(initial, "samplesynth");
  if (added === undefined) throw new Error("Sample Synth could not be added to the fixture.");
  const song = applyCommands(initial, added).song;
  const sampleSynth = song.channels.find((channel) => channel.instrument?.nodes[0]?.module.id === "samplesynth");
  if (sampleSynth === undefined) throw new Error("Sample Synth missing from fixture.");
  expect(toolChannels(song, "samples").map((channel) => channel.id)).toContain(sampleSynth.id);
  expect(toolChannel(song, sampleSynth.id, "samples")?.id).toBe(sampleSynth.id);

  const plan = sampleDropPlan(song, { channel: sampleSynth.id }, { kind: "sample", asset: "my-wav" }, { asset: { id: "my-wav", provider: "upload", licence: "yours" }, name: "My WAV" });
  if ("problem" in plan) throw new Error(plan.problem);
  expect(plan.commands).toHaveLength(1);
  const after = applyCommands(song, plan.commands).song;
  expect(after.channels.find((channel) => channel.id === sampleSynth.id)?.instrument?.nodes[0]?.state.data.sample).toMatchObject({ id: "my-wav", provider: "upload", licence: "yours", sensitive: false, retention: "keep" });
});
