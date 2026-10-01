// "Play a note" on a Sound's row: hear the ROW's Sound, not the track's current one, without changing the song and without touching the track. The engine plays one
// note of a temporary instrument (`transport.audition`: any module, its parameters and data, samples fetched by the engine itself), so a Sound with its own
// sample, a Drum Kit's pads, or a Sound for another module all play at once: nothing is set on the track, nothing is restored, nothing is committed.
import type { Sound } from "@creation-studio/synth";
import { visibleParams } from "./layouts.ts";
import type { ModuleFacts } from "./modules.ts";
import { previewNote } from "./sounds.ts";

/** How long the audition note is held (the engine lets the tail ring on its own). */
export const AUDITION_HOLD_MS = 400;

/** The shape `transport.audition` takes. */
export type AuditionCall = { module: string; params: Record<string, number>; data?: Record<string, unknown>; note: number; velocity: number; ms: number };

/**
 * The call that plays a row's Sound: its module, every parameter (the Sound's own values over the module's defaults, as `apply_sound` would set), its data (the
 * Drum Kit's pads, the Sample Synth's sample), the note its module previews with, and a length. Pure.
 */
export function auditionCall(sound: Sound, facts: ModuleFacts | undefined, note: number = previewNote(sound.module.id)): AuditionCall {
  const params: Record<string, number> = {};
  for (const p of facts === undefined ? [] : visibleParams(facts)) params[p.name] = sound.params[p.name] ?? p.default;
  for (const [k, v] of Object.entries(sound.params)) params[k] = v;
  return { module: sound.module.id, params, ...(sound.data !== undefined && Object.keys(sound.data).length > 0 ? { data: structuredClone(sound.data) as Record<string, unknown> } : {}), note, velocity: 100, ms: AUDITION_HOLD_MS };
}
