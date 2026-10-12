// A Sound: a preset that carries everything a track needs to sound the same again: the instrument
// (module, parameters, and its data such as a sample reference), and optionally the track's
// inserts, sends, duck and macros. Factory Sounds ship with the app; the user's Sounds live in the
// data folder and appear in every song. Applying one is a single command (`apply_sound`).
import { z } from "zod";
import { AssetRef, Id } from "./common.ts";
import { Connection } from "./bay.ts";
import { Macro, Patch } from "./patch.ts";

export const SOUND_SCHEMA_VERSION = 1 as const;

export const Sound = z.object({
  schemaVersion: z.literal(SOUND_SCHEMA_VERSION).default(SOUND_SCHEMA_VERSION),
  id: Id,
  name: z.string().min(1).max(80),
  /** The instrument module this Sound is for (a Sound never changes the module kind of a panel by surprise: the UI lists Sounds per module). */
  module: z.object({ id: Id, version: z.string() }),
  params: z.record(z.number()).default({}),
  /** The instrument node's data (a Drum Kit's pads, a Sample Synth's sample and root). */
  data: z.record(z.unknown()).optional(),
  inserts: Patch.optional(),
  sends: z.array(z.object({ bus: Id, levelDb: z.number().min(-96).max(12), pre: z.boolean().default(false), on: z.boolean().default(true) })).optional(),
  duckFrom: z.object({ channel: Id, depthDb: z.number().min(0).max(24), attackMs: z.number().min(0), releaseMs: z.number().min(1), on: z.boolean().default(true) }).optional(),
  macros: z.array(Macro).optional(),
  /**
   * The track's own modulators (LFO, Random, Envelope follower), in the instrument patch beside the instrument. When present
   * they replace the track's modulators; absent, the track keeps its own. Their ids are the cable sources' `ref`.
   */
  modulators: z.array(z.object({ id: Id, module: z.object({ id: z.enum(["lfo", "random", "envfollow"]), version: z.string() }), params: z.record(z.number()).default({}), data: z.record(z.unknown()).optional() })).optional(),
  /** Cables inside the track (macro, note and the Sound's own modulator sources to the track's own targets), added with fresh ids on load. */
  connections: z.array(Connection).optional(),
  tags: z.array(z.string()).default([]),
  /** The licence of the sample inside, when there is one, and where it came from. */
  licence: z.string().optional(),
  parentAsset: AssetRef.optional(),
  origin: z.enum(["factory", "user"]).default("user"),
  created: z.string(),
  description: z.string().max(400).optional(),
});
export type Sound = z.infer<typeof Sound>;
