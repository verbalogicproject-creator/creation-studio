// Split into stems, the song side (Oracle C1): the ONE `place_stems` envelope that puts the stems on tracks under the block and mutes the original. Pure: no DOM.
import type { Command, Song } from "@creation-studio/synth";
import { patternOf } from "./playlist.ts";
import type { StemMap } from "./stemsApi.ts";

export const STEMS_LABEL = "Split into stems";

/** The audio take under a block, or undefined when the block is not an audio block. */
export function stemSource(song: Song, laneId: string, blockId: string): { asset: string } | undefined {
  const block = song.lanes.find((l) => l.id === laneId)?.blocks.find((b) => b.id === blockId);
  const pattern = block === undefined ? undefined : patternOf(song, block.pattern);
  return pattern?.kind === "audio" ? { asset: pattern.asset.id } : undefined;
}

/** A prefix no channel, pattern, lane or block uses, so the ids `place_stems` makes ("<prefix>-drums", "-p", "-l", "-b") are new. */
export function stemsPrefix(song: Song): string {
  const taken = [...song.channels.map((c) => c.id), ...song.patterns.map((p) => p.id), ...song.lanes.map((l) => l.id), ...song.lanes.flatMap((l) => l.blocks.map((b) => b.id))];
  let n = 1;
  while (taken.some((id) => id.startsWith(`stems${n}-`))) n++;
  return `stems${n}`;
}

export function placeStemsCommand(song: Song, lane: string, block: string, stems: StemMap): Command {
  return { op: "place_stems", lane, block, stems, idPrefix: stemsPrefix(song), muteOriginal: true } as Command;
}
