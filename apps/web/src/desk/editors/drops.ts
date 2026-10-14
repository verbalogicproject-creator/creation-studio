import { applyCommands, type Command, type Song, type Sound } from "@creation-studio/synth";
import { addOracleTrackCommands, addTrackCommands, TRACK_MODULES, type TrackModule } from "../../pages/Synth/addtrack.ts";
import { loadSoundCommands } from "../../pages/Synth/sounds.ts";
import { diffBlocks, paintBlocks, placedOf } from "../../pages/Synth/playlist.ts";
import { beatsPerBar } from "../../pages/Synth/roll.ts";
import { setPadsCommand } from "../../pages/Synth/chopkit.ts";
import { PAD_COUNT, type PadSample } from "../../pages/Synth/drumkit.ts";
import { headNode } from "../../pages/Synth/params.ts";
import type { DragPayload } from "../registry.ts";

export type DropPlan = { commands: Command[]; label: string } | { problem: string };
export type SampleTarget = { channel: string; pad?: number };
export function rackDropReason(payload: DragPayload | undefined): string | undefined {
  if (payload?.kind === "sound") return undefined;
  if (payload?.kind !== "module" || payload.category !== "instrument") return "Drop an instrument or a Sound on the channel rack.";
  if (payload.module !== "oracle" && !TRACK_MODULES.some((module) => module.id === payload.module)) return "This instrument cannot start a track yet.";
  return undefined;
}
export function rackDropPlan(song: Song, payload: DragPayload | undefined, sound?: Sound): DropPlan {
  const problem = rackDropReason(payload);
  if (problem) return { problem };
  if (payload?.kind === "module") {
    const commands = payload.module === "oracle" ? addOracleTrackCommands(song) : addTrackCommands(song, payload.module as TrackModule["id"]);
    return commands ? { commands, label: `Add ${payload.module} track` } : { problem: "This instrument could not be added." };
  }
  if (payload?.kind !== "sound" || !sound || sound.id !== payload.sound || sound.module.id !== payload.module) return { problem: "This Sound was not found. Refresh the Sounds list." };
  const sample = sound.data?.sample as { id: string; provider?: string; licence?: string } | undefined;
  const commands = addTrackCommands(song, sound.module.id as TrackModule["id"], { name: sound.name, sample });
  if (!commands) return { problem: "This Sound needs a supported instrument and, for Sample Synth, a sample." };
  const added = applyCommands(song, commands).song;
  const channel = added.channels.find((c) => !song.channels.some((old) => old.id === c.id));
  const load = channel && loadSoundCommands(added, channel.id, sound);
  return load ? { commands: [...commands, ...load], label: `Add ${sound.name} track` } : { problem: "This Sound could not be loaded." };
}
export function sampleDropReason(song: Song, target: SampleTarget, payload: DragPayload | undefined): string | undefined {
  if (payload?.kind !== "sample" && payload?.kind !== "pack-file") return "Drop a sample or an audio pack file here.";
  if (payload.kind === "pack-file" && payload.midi) return "A MIDI pack file is a pattern, not a sample.";
  const channel = song.channels.find((c) => c.id === target.channel), module = channel && headNode(channel)?.module.id;
  if (module === "samplesynth" && target.pad === undefined) return undefined;
  if (module === "drumkit" && target.pad !== undefined && Number.isInteger(target.pad) && target.pad >= 1 && target.pad <= PAD_COUNT) return undefined;
  return module === "drumkit" ? "Choose a Drum Kit pad for this sample." : "Only a Sample Synth row or a Drum Kit pad can load a sample.";
}
/** Same whole-instrument update as the phone's sample picker, preserving other data and pad settings. */
export function sampleDropPlan(song: Song, target: SampleTarget, payload: DragPayload | undefined, sample: PadSample): DropPlan {
  const problem = sampleDropReason(song, target, payload);
  if (problem) return { problem };
  if (target.pad !== undefined) {
    const command = setPadsCommand(song, target.channel, [{ pad: target.pad, sample }]);
    return command ? { commands: [command], label: `Pad ${target.pad} sample` } : { problem: "This Drum Kit pad no longer exists." };
  }
  const channel = song.channels.find((c) => c.id === target.channel);
  if (!channel?.instrument) return { problem: "This Sample Synth no longer exists." };
  const instrument = structuredClone(channel.instrument), node = instrument.nodes[0]!;
  node.state.data = { ...node.state.data, sample: { ...sample.asset, sensitive: false, retention: "keep" } };
  return { commands: [{ op: "update", coll: "channels", id: target.channel, patch: { instrument } }], label: `Load ${sample.name}` };
}
export function playlistDropPlan(song: Song, payload: DragPayload | undefined, beat: number, lane: string | undefined, sound?: Sound): DropPlan {
  if (!Number.isFinite(beat) || !song.lanes.some((l) => l.id === lane)) return { problem: "Drop inside a playlist lane." };
  if (payload?.kind === "module" && payload.module === "samplesynth") return { problem: "Sample Synth needs a sample: drag it onto the Channel rack and choose one." };
  if (payload?.kind === "module" || payload?.kind === "sound") {
    const plan = rackDropPlan(song, payload, sound);
    if ("problem" in plan) return plan;
    const added = applyCommands(song, plan.commands).song;
    const channel = added.channels.find((c) => !song.channels.some((old) => old.id === c.id));
    if (!channel) return { problem: "This drop did not create an instrument track." };
    const home = added.lanes.find((l) => l.channel === channel.id);
    if (!home) return plan; // Oracle is a performance grid, without a notes lane.
    const target = song.lanes.find((l) => l.id === lane)!;
    const useTarget = target.blocks.length === 0;
    const start = Math.max(0, Math.floor(beat / beatsPerBar(song)) * beatsPerBar(song));
    const commands = plan.commands.filter((c) => !(useTarget && c.op === "add" && c.coll === "lanes" && c.item.id === home.id)).map((c): Command => {
      if (c.op === "add" && c.coll === `lanes/${home.id}/blocks`) return { ...c, coll: `lanes/${useTarget ? target.id : home.id}/blocks`, item: { ...c.item, start } };
      if (!useTarget && c.op === "add" && c.coll === "lanes" && c.item.id === home.id) return { ...c, index: song.lanes.findIndex((l) => l.id === target.id) + 1 };
      return c;
    });
    if (useTarget) commands.push({ op: "set_lane_channel", lane: target.id, channel: channel.id });
    return { commands, label: plan.label };
  }
  if (payload?.kind !== "pattern") return { problem: "Drop a pattern on a playlist lane." };
  const pattern = song.patterns.find((p) => p.id === payload.pattern);
  if (!pattern) return { problem: "This pattern is not in the open song." };
  if (!Number.isFinite(beat) || !song.lanes.some((l) => l.id === lane)) return { problem: "Drop the pattern inside a playlist lane." };
  const step = beatsPerBar(song), at = Math.max(0, Math.floor(beat / step) * step);
  const blocks = paintBlocks(song, lane!, { id: pattern.id, length: pattern.lengthBeats }, at, at, step);
  if (blocks.length === 0) return { problem: "This bar is occupied. Choose a free span or another lane." };
  const before = placedOf(song);
  return { commands: diffBlocks(before, [...before, ...blocks]), label: `Place ${pattern.name || pattern.id}` };
}
