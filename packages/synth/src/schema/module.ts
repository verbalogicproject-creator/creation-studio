// The module contract (ABI): what every instrument, effect, note generator and modulator
// declares, so the host can build, route, compensate latency and budget CPU without knowing
// the module's internals. Faust modules get theirs from the DSP build.
import { z } from "zod";
import { Curve, Id } from "./common.ts";

export const PortKind = z.enum(["audio", "event", "mod"]);

export const Port = z.object({
  name: z.string().min(1),
  kind: PortKind,
  direction: z.enum(["in", "out"]),
  /** Audio ports: channel count (1 mono, 2 stereo). Sidechain keys are ordinary audio inputs. */
  channels: z.number().int().min(1).max(8).default(2),
  optional: z.boolean().default(false),
});
export type Port = z.infer<typeof Port>;

export const ParamSpec = z.object({
  name: z.string().min(1),
  label: z.string().optional(),
  min: z.number(),
  max: z.number(),
  default: z.number(),
  unit: z.string().optional(),
  curve: Curve.default("linear"),
  integer: z.boolean().default(false),
  choices: z.array(z.number()).optional(),
  /** How the DSP smooths changes (0 = steps, for switches). */
  smoothingMs: z.number().min(0).max(1000).default(20),
  automatable: z.boolean().default(true),
});
export type ParamSpec = z.infer<typeof ParamSpec>;

export const ModuleDescriptor = z.object({
  id: Id,
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  name: z.string(),
  category: z.enum(["instrument", "effect", "note", "modulation", "utility"]),
  runtime: z.enum(["faust", "js", "host"]),
  ports: z.array(Port),
  params: z.array(ParamSpec),
  /** Polyphony for instruments (0 for effects). */
  voices: z.number().int().min(0).max(64).default(0),
  latencySamples: z.object({ eco: z.number().int().min(0).default(0), hq: z.number().int().min(0).default(0) }).default({}),
  /** How long the module keeps sounding after its input stops (reverb, delay). */
  tailSeconds: z.number().min(0).default(0),
  sampleRates: z.array(z.number().int()).default([44100, 48000]),
  quality: z.array(z.enum(["eco", "hq"])).default(["eco"]),
  /** Faust region size in the shared memory. */
  memoryBytes: z.number().int().min(0).optional(),
  /** Measured cost, % of one core, per voice (instruments) or per instance (effects). */
  cpuPercent: z.number().min(0).optional(),
});
export type ModuleDescriptor = z.infer<typeof ModuleDescriptor>;

/** Module versions follow semver: a major bump needs a state migration. */
export const moduleMajor = (version: string) => Number(version.split(".")[0]);
