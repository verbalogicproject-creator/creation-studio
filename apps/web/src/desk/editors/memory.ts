import { create } from "zustand";
import type { Song, WindowState } from "@creation-studio/synth";
import { defaultChannel } from "../../pages/Synth/roll.ts";
import { clipChannel } from "../../pages/Synth/playlist.ts";
import { getSelection } from "../selection.ts";
import { ROLL_DEFAULTS, type RollMemory } from "../../pages/Synth/rollui.ts";
import { DROLL_DEFAULTS, type DrollMemory } from "../../pages/Synth/drollui.ts";

export function editorSubject(song: Song, ref: WindowState["ref"]) {
  const selection = getSelection();
  const channel = ref.kind === "channel" ? ref.id : selection.channel;
  const requested = ref.kind === "pattern" ? ref.id : selection.pattern;
  const pattern = requested && song.patterns.some((p) => p.id === requested && (ref.kind !== "channel" || p.kind === "midi" && p.notes[ref.id] !== undefined)) ? requested
    : channel ? song.patterns.find((p) => p.kind === "midi" && p.notes[channel] !== undefined)?.id : undefined;
  const p = song.patterns.find((p) => p.id === pattern);
  return { pattern, channel: ref.kind === "pattern" && p ? clipChannel(song, p, selection.lane) ?? channel ?? defaultChannel(song, pattern) : channel };
}
export function createEditorMemory(song: Song, ref: WindowState["ref"]) {
  return {
    roll: create<RollMemory>()(() => ({ ...structuredClone(ROLL_DEFAULTS), ...editorSubject(song, ref) })),
    tool: create<{ special: "slice" | "mute" | undefined }>()(() => ({ special: undefined })),
    steps: create<DrollMemory>()(() => ({ ...DROLL_DEFAULTS })),
  };
}
const memories = new Map<string, ReturnType<typeof createEditorMemory>>();
/** UI memory only, scoped to the song and window instance, never a copy of song data. */
export function memoryFor(song: Song, win: Pick<WindowState, "id" | "ref">) {
  const key = `${song.id}:${win.id}`;
  let memory = memories.get(key);
  if (!memory) { memory = createEditorMemory(song, win.ref); memories.set(key, memory); }
  return memory;
}
