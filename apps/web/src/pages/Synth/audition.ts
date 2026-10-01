// "Play a note" on a Sound's row: hear the ROW's Sound, not the track's current one, without changing the song. The Sound's instrument parameters (the values
// `apply_sound` would set, with the module's defaults for the ones it does not name) are sent to the engine as live parameters, the note plays, and a moment later
// the track's own values are put back. Nothing is committed: no command, no undo step, the song is untouched.
//
// A Sound that carries a SAMPLE (a Drum Kit's pads, a Sample Synth's sample) or is for another module cannot be heard that way: the engine only has the samples
// the song uses, and a sample change is a rebuild. Its key says "Load to hear" and loads it (one undoable envelope), then plays a note.
import type { Song, Sound } from "@creation-studio/synth";
import { visibleParams } from "./layouts.ts";
import type { ModuleFacts } from "./modules.ts";
import { headNode } from "./params.ts";

export const AUDITION_HOLD_MS = 200;

export type AuditionPlan =
  | { mode: "live"; /** The value of every parameter of the module under the Sound. */ values: Record<string, number>; holdMs: number; /** When to put the track's values back, ms after the note starts. */ restoreMs: number }
  | { mode: "load"; reason: string };

const stable = (v: unknown) => JSON.stringify(v, (_k, x) => (x !== null && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** How a row's note is played: live under the track, or by loading first. */
export function auditionPlan(song: Song, channelId: string, sound: Sound, facts: ModuleFacts | undefined): AuditionPlan {
  const channel = song.channels.find((c) => c.id === channelId);
  const node = channel === undefined ? undefined : headNode(channel);
  if (node === undefined) return { mode: "load", reason: "The track has no instrument to hear it on." };
  if (node.module.id !== sound.module.id) return { mode: "load", reason: "This Sound is for another instrument." };
  for (const [k, v] of Object.entries(sound.data ?? {})) {
    if (stable(node.state.data[k]) !== stable(v)) return { mode: "load", reason: "This Sound brings its own sample, which the engine only has once it is loaded." };
  }
  const values: Record<string, number> = {};
  for (const p of facts === undefined ? [] : visibleParams(facts)) values[p.name] = sound.params[p.name] ?? p.default;
  for (const [k, v] of Object.entries(sound.params)) values[k] = v;
  // The release is read when the note ends: keep the Sound's until its tail has gone.
  const release = values.release ?? 0.25;
  return { mode: "live", values, holdMs: AUDITION_HOLD_MS, restoreMs: AUDITION_HOLD_MS + Math.round(Math.min(2000, Math.max(100, release * 1000))) + 150 };
}

/** The words on the row's key. */
export const auditionLabel = (plan: AuditionPlan): string => (plan.mode === "live" ? "Play a note" : "Load to hear");
