// The page's side of pitch-keeping stretch (INV-008): how an audio take follows the tempo, and the command that changes it.
// "Tape" plays faster or slower with the pitch moving; "Stretch" follows the tempo and keeps the pitch (the engine's
// Signalsmith Stretch). The mode and the pitch shift belong to the audio pattern (its `stretch` object), so every block of the
// take plays alike. The song format has no `mode` field yet (a coordinator request, INV-008): until it does the schema drops it,
// the command still applies, and the take stays tape.
import { bpmAt, stretchModeOf, type Command, type Song, type StretchMode } from "@creation-studio/synth";

export type AudioPatternOf = Extract<Song["patterns"][number], { kind: "audio" }>;

export const MODE_LABEL: Record<StretchMode, string> = { tape: "Tape", stretch: "Stretch" };
export const MODE_HINT: Record<StretchMode, string> = {
  tape: "Faster or slower with the tempo, the pitch moves with it",
  stretch: "Follows the tempo, the pitch stays",
};
export const PITCH_RANGE = 24;

export const modeOf = (p: AudioPatternOf): StretchMode => stretchModeOf(p);
export const pitchOf = (p: AudioPatternOf): number => p.stretch?.semitones ?? 0;
/** The pitch shown in the menu: "+3 st". */
export const pitchText = (semitones: number): string => `${semitones > 0 ? "+" : ""}${semitones} st`;

/**
 * The command that sets a take's mode and pitch shift. A take that was not conformed to the tempo has no `stretch` yet: it is made
 * at the song's tempo then (a ratio of 1, so the only change is the mode and the shift).
 */
export function setStretchCommand(song: Song, p: AudioPatternOf, change: { mode?: StretchMode; semitones?: number }): Command {
  const sourceBpm = p.stretch?.sourceBpm ?? bpmAt(song.tempo, 0);
  const semitones = Math.max(-PITCH_RANGE, Math.min(PITCH_RANGE, Math.round(change.semitones ?? pitchOf(p))));
  const mode = change.mode ?? modeOf(p);
  return { op: "update", coll: "patterns", id: p.id, patch: { stretch: { sourceBpm, semitones, mode } } } as Command;
}
