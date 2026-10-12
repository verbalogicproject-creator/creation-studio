import { create } from "zustand";
import type { Song, WindowState } from "@creation-studio/synth";
import { defaultChannel, defaultPattern } from "../../pages/Synth/roll.ts";
import { ROLL_DEFAULTS, type RollMemory } from "../../pages/Synth/rollui.ts";
import { DROLL_DEFAULTS, type DrollMemory } from "../../pages/Synth/drollui.ts";

export function editorSubject(song: Song, ref: WindowState["ref"]) {
  const channel = ref.kind === "channel" ? ref.id : undefined;
  const pattern = ref.kind === "pattern" ? ref.id : channel === undefined ? defaultPattern(song) : song.patterns.find((p) => p.kind === "midi" && p.notes[channel] !== undefined)?.id ?? defaultPattern(song);
  return { pattern, channel: channel ?? defaultChannel(song, pattern) };
}
export function createEditorMemory(song: Song, ref: WindowState["ref"]) {
  return {
    roll: create<RollMemory>()(() => ({ ...structuredClone(ROLL_DEFAULTS), ...editorSubject(song, ref) })),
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
