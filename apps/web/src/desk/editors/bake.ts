import { bpmAt, type AssetRef, type Song } from "@creation-studio/synth";
import { synthStore } from "../../pages/Synth/store.ts";
import { usePlaylist } from "../../pages/Synth/playlistui.ts";
import { getSelection } from "../selection.ts";
import type { VerbTarget } from "../verbs.ts";
import type { EditorVerb } from "./verbs.ts";

type AudioClip = { lane: string; block: { id: string; pattern: string; start: number } };

function subject(song: Song, target: VerbTarget | undefined): { clip: AudioClip; pattern: Extract<Song["patterns"][number], { kind: "audio" }> } | undefined {
  const selection = getSelection(), selected = usePlaylist.getState().selected[0];
  const blockId = target?.block ?? (!target?.pattern ? selected : undefined);
  const clip = song.lanes.flatMap((lane) => lane.blocks.map((block) => ({ lane: lane.id, block }))).find(({ lane, block }) =>
    blockId !== undefined ? block.id === blockId : block.pattern === (target?.pattern ?? selection.pattern) && (!selection.lane || lane === selection.lane),
  );
  const pattern = song.patterns.find((item) => item.id === (target?.pattern ?? clip?.block.pattern ?? selection.pattern));
  return clip === undefined || pattern?.kind !== "audio" ? undefined : { clip, pattern };
}

type BakeResponse = { asset: AssetRef; lengthBeats: number; sourceBpm: number };

/** Offline render the selected measured loop, then replace its source and remove live stretch in one undo step. */
export const bakeTempo: EditorVerb = async (target) => {
  const before = synthStore.getState().song, selected = subject(before, target);
  if (selected === undefined) { synthStore.getState().setNotice("Bake to tempo is available for an audio clip."); return; }
  if (selected.pattern.stretch?.sourceBpm === undefined) { synthStore.getState().setNotice("Bake to tempo needs a clip with a measured tempo."); return; }
  // The bake renders the whole file: a trimmed clip would come back as the wrong part of it.
  if ((selected.pattern.srcIn ?? 0) > 0 || selected.pattern.srcOut !== undefined) { synthStore.getState().setNotice("Bake to tempo works on an untrimmed clip for now."); return; }
  const songBpm = bpmAt(before.tempo, selected.clip.block.start);
  const response = await fetch("/api/conform", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ asset: selected.pattern.asset.id, bpm: songBpm, lengthBeats: selected.pattern.lengthBeats, loop: selected.pattern.loop }),
  });
  const body = await response.json() as BakeResponse & { error?: string };
  if (!response.ok) { synthStore.getState().setNotice(body.error ?? "The clip could not be baked to tempo."); return; }
  const after = synthStore.getState().song;
  if (after.id !== before.id || bpmAt(after.tempo, selected.clip.block.start) !== songBpm) { synthStore.getState().setNotice("The song or its tempo changed while the clip baked. Bake it again."); return; }
  // An update patch cannot remove a field (the envelope travels as JSON, which drops `undefined`), so the pattern is
  // replaced in place: removed and added back at the same index without its live stretch. Still one undo step.
  const current = synthStore.getState().song, index = current.patterns.findIndex((p) => p.id === selected.pattern.id);
  const latest = current.patterns[index];
  if (latest?.kind !== "audio") { synthStore.getState().setNotice("The clip changed while it baked. Bake it again."); return; }
  const { stretch: _live, ...rest } = latest;
  const saved = synthStore.getState().edit("Bake clip to tempo", [
    { op: "remove", coll: "patterns", id: latest.id },
    { op: "add", coll: "patterns", item: { ...rest, asset: body.asset }, index },
  ]);
  if (!saved) synthStore.getState().setNotice(synthStore.getState().error ?? "The baked clip could not be saved.");
};
