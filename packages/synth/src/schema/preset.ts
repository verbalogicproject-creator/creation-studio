// A module preset (`docs/reviews/how-it-works-2026-10-11.md` §7.11): one module's settings, for every
// effect, plugin, modulator and utility. An instrument's presets are its Sounds (sound.ts), which may also
// carry the track's inserts and sends. Factory presets ship in `apps/web/public/presets/<module>/`; the
// user's live in the data folder. Applying one is one command (`apply_preset`), one undo step.
import { z } from "zod";
import { Id } from "./common.ts";

export const PRESET_SCHEMA_VERSION = 1 as const;

export const PresetTag = z.enum([
  "clean", "warm", "bright", "dark", "wide", "tight", "punchy", "subtle", "heavy",
  "kick", "bass", "lead", "acid", "pad", "drums", "fx", "vocal", "bus", "master",
  "sweep", "rhythmic", "space", "character", "utility",
]);

export const ModulePreset = z.object({
  schemaVersion: z.literal(PRESET_SCHEMA_VERSION).default(PRESET_SCHEMA_VERSION),
  id: Id,
  name: z.string().min(1).max(60),
  /** The module it is for; a preset never changes a node's module. */
  module: z.object({ id: Id, version: z.string() }),
  /** Every parameter the preset sets. Parameters it leaves out go back to the module's defaults when it is applied. */
  params: z.record(z.number()).default({}),
  /** The node's data, when the module keeps some (a Drum Kit's pads, a follower's source): replaced as a whole when present. */
  data: z.record(z.unknown()).optional(),
  tags: z.array(PresetTag).default([]),
  origin: z.enum(["factory", "user"]).default("user"),
  description: z.string().max(200).optional(),
  created: z.string(),
});
export type ModulePreset = z.infer<typeof ModulePreset>;
