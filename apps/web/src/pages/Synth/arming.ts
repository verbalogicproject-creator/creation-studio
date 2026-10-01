// The live path's rules, with no engine and no DOM, so they are tested on their own.
//
// ARMING. The engine runs ONE channel's instrument on the audio thread (`transport.arm`): the notes played by hand on it sound within one audio block, dry
// (no sends, no master limiter, mute and solo ignored). Which channel is the one that is being played? The view that plays it says so while it is on screen:
//   the Roll        its track (and the track picker changes it)
//   the Drums tab   the Drum Kit's channel
//   an instrument panel   its channel
// and it lets go when it leaves the screen. Leaving for the Rack list, the Mixer or the Macros therefore DISARMS (it does not keep the last one): the live engine
// is a second synth on a phone with little to spare, held notes are cut by every structural edit of the armed channel, and nothing on those views plays notes by
// hand. Only one channel is armed at a time, so a view that arms takes the place of the one before, and a view that lets go only disarms if it is still the one.
export type ArmEvent = { kind: "want"; channel: string } | { kind: "release"; channel: string } | { kind: "clear" };

/** The channel that should be armed after an event. */
export function armNext(wanted: string | null, ev: ArmEvent): string | null {
  if (ev.kind === "want") return ev.channel;
  if (ev.kind === "release") return wanted === ev.channel ? null : wanted;
  return null;
}

export const LIVE_NOTICE = "The phone could not keep up; live playing is off. Tap to try again.";
export const LIVE_NO_INSTRUMENT = "That track has no instrument to play live, so notes sound about 0.2 s late.";
export const liveFailed = (message: string): string => `Live playing could not start (${message}). Notes still sound, about 0.2 s late.`;

/** A note held for auditioning is let go after its own length, but never held longer than this. */
export const AUDITION_CAP_MS = 500;
export const holdFor = (ms: number): number => Math.min(AUDITION_CAP_MS, Math.max(0, ms));

/** What the page plays notes through: the transport's note-on and note-off. */
export type NoteSink = { noteOn: (channel: string, note: number, velocity?: number, accent?: boolean) => boolean; noteOff: (channel: string, note: number) => unknown };
export type Scheduler = (fn: () => void, ms: number) => unknown;

/**
 * Play a note: a note-on now (an accented note at full velocity, with the accent flag), and, when a length is given, the matching note-off after it (capped at
 * AUDITION_CAP_MS). Returns whether the engine took the note-on. Every note-on with a length has exactly one note-off.
 */
export function playNote(sink: NoteSink, channel: string, note: number, velocity: number, opts: { accent?: boolean; holdMs?: number; schedule?: Scheduler } = {}): boolean {
  const v = opts.accent === true ? 127 : Math.max(1, Math.min(127, Math.round(velocity)));
  const ok = sink.noteOn(channel, note, v, opts.accent === true);
  if (ok && opts.holdMs !== undefined) (opts.schedule ?? ((fn, ms) => setTimeout(fn, ms)))(() => void sink.noteOff(channel, note), holdFor(opts.holdMs));
  return ok;
}
