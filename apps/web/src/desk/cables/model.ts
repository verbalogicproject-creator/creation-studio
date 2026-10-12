import type { Connection, Song } from "@creation-studio/synth";
import { entryFor, sourceName, targetCatalog, targetKey, setCable, removeCable } from "../../pages/Synth/bay.ts";
import type { SynthStore } from "../../pages/Synth/store.ts";
export function targetName(song: Song, c: Connection): string {
  const e = entryFor(targetCatalog(song), c.target);
  return e ? `${e.group} · ${e.label}` : targetKey(c.target);
}
/** Exactly the phone sheet's command model; one store edit for each completed field or Delete. */
export function editCable(store: SynthStore, id: string, patch: Parameters<typeof setCable>[2] | "delete"): boolean {
  const state = store.getState();
  if (!state.song.connections.some((c) => c.id === id)) return false;
  const result = patch === "delete" ? { commands: [removeCable(id)] } : setCable(state.song, id, patch);
  if (!result.commands) { state.setNotice(result.problem); return false; }
  const ok = state.edit(patch === "delete" ? "Delete cable" : "Edit cable", result.commands);
  if (!ok) state.setNotice(store.getState().error);
  return ok;
}
export const cableWords = (song: Song, c: Connection) => `${sourceName(song, c.source)} → ${targetName(song, c)}`;
