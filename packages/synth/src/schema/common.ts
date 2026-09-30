// Shared building blocks of the song and patch schemas.
import { z } from "zod";

export const Id = z.string().min(1).max(80).regex(/^[A-Za-z0-9._:-]+$/, "ids use letters, digits and . _ : -");

/** Beats on a 1/960 grid (MIDI export uses PPQ 960, so every position survives exactly). */
export const TICKS_PER_BEAT = 960;
export const snapBeat = (beat: number) => Math.round(beat * TICKS_PER_BEAT) / TICKS_PER_BEAT;
export const Beats = z.number().min(0).max(100_000).transform(snapBeat);
export const Duration = z.number().positive().max(100_000).transform((b) => Math.max(1 / TICKS_PER_BEAT, snapBeat(b)));

/** A parameter, addressed by the node's stable id and the parameter's name, never by array index. */
export const ParamAddress = z.object({ node: Id, param: z.string().min(1) });
export type ParamAddress = z.infer<typeof ParamAddress>;

/** `gain` is linear in amplitude (a dB target reaches silence); `equal-power` is the sin/cos crossfade half (invert gives the other). */
export const Curve = z.enum(["linear", "exponential", "logarithmic", "hold", "gain", "equal-power"]);

/**
 * A reference to a library asset (audio block source, sample, take recording, freeze).
 * Provenance travels with the song: an exported project must say where every sound came from.
 */
export const AssetRef = z.object({
  id: Id,
  /** Content hash (sha256 hex) when known; part of the render identity. */
  hash: z.string().optional(),
  /** Who made it: "lyria", "local-synth", "user-recording", "freesound", "elevenlabs"… */
  provider: z.string().default("unknown"),
  model: z.string().optional(),
  licence: z.string().optional(),
  credit: z.string().optional(),
  /** For stems, slices and derived audio: the asset it came from. */
  parentAsset: Id.optional(),
  /** Family media or the user's own voice: blocks cloud calls, cloud backup and export unless chosen per use. */
  sensitive: z.boolean().default(false),
  retention: z.enum(["keep", "notes-only", "temporary"]).default("keep"),
});
export type AssetRef = z.infer<typeof AssetRef>;
