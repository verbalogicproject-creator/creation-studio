// The edit list: one JSON document describes an arrangement non-destructively. The browser
// previews it and the server renders it with ffmpeg; both read this schema (zod), so the
// description is the single source of truth. Times are seconds; the project BPM gives the grid.
import { z } from "zod";

export const Effect = z.discriminatedUnion("type", [
  /** Rhythmic volume chopping on the beat grid (trance-gate). Identical in preview and render. */
  z.object({ type: z.literal("trancegate"), division: z.number().int().min(1).max(32).default(8), duty: z.number().min(0.05).max(0.95).default(0.5), depth: z.number().min(0).max(1).default(1) }),
  /** Noise gate: silences quiet passages. */
  z.object({ type: z.literal("gate"), thresholdDb: z.number().min(-80).max(0).default(-40) }),
  /** Filter sweep across the clip (lowpass or highpass, from → to Hz). */
  z.object({ type: z.literal("sweep"), mode: z.enum(["lowpass", "highpass"]).default("lowpass"), from: z.number().min(20).max(20000), to: z.number().min(20).max(20000) }),
  /** Echo / delay. `time` in beats when the project has a BPM. */
  z.object({ type: z.literal("delay"), beats: z.number().min(0.0625).max(4).default(0.75), feedback: z.number().min(0).max(0.9).default(0.35), mix: z.number().min(0).max(1).default(0.3) }),
  z.object({ type: z.literal("compressor"), thresholdDb: z.number().min(-60).max(0).default(-18), ratio: z.number().min(1).max(20).default(3) }),
  z.object({ type: z.literal("bitcrush"), bits: z.number().min(1).max(16).default(8), mix: z.number().min(0).max(1).default(0.6) }),
  /** A small room/hall made of early reflections (no impulse file needed). */
  z.object({ type: z.literal("reverb"), size: z.enum(["room", "hall"]).default("room"), mix: z.number().min(0).max(1).default(0.25) }),
]);
export type Effect = z.infer<typeof Effect>;

export const Clip = z.object({
  id: z.string(),
  /** A library asset id (music, voice, sfx, render). */
  sourceId: z.string(),
  label: z.string().optional(),
  srcIn: z.number().min(0).default(0),
  srcOut: z.number().positive(),
  /** Where the clip starts on the timeline. */
  start: z.number().min(0).default(0),
  gainDb: z.number().min(-60).max(24).default(0),
  fadeIn: z.number().min(0).default(0),
  fadeOut: z.number().min(0).default(0),
  /** Time-stretch and pitch shift (rendered with Rubber Band). */
  stretch: z.object({ tempo: z.number().min(0.25).max(4).default(1), semitones: z.number().min(-24).max(24).default(0) }).optional(),
  effects: z.array(Effect).default([]),
});
export type Clip = z.infer<typeof Clip>;

export const Track = z.object({
  id: z.string(),
  name: z.string(),
  gainDb: z.number().min(-60).max(24).default(0),
  mute: z.boolean().default(false),
  clips: z.array(Clip).default([]),
  effects: z.array(Effect).default([]),
});
export type Track = z.infer<typeof Track>;

export const Project = z.object({
  id: z.string(),
  title: z.string(),
  bpm: z.number().min(40).max(240).default(90),
  sampleRate: z.number().int().default(44100),
  tracks: z.array(Track).default([]),
  master: z.object({ gainDb: z.number().default(0), effects: z.array(Effect).default([]), lufs: z.number().nullable().default(-16) }).default({}),
  updated: z.string().optional(),
});
export type Project = z.infer<typeof Project>;

/** Where a clip ends on the timeline. */
export function clipEnd(c: Clip): number {
  return c.start + (c.srcOut - c.srcIn) / (c.stretch?.tempo ?? 1);
}

export function projectLength(p: Project): number {
  return Math.max(0, ...p.tracks.flatMap((t) => t.clips.map(clipEnd)));
}
