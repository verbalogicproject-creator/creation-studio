// The patch bay (insight T14): every cable in the song is one row here. A source yields a value in
// unit space (0..1); a converter derived from the target's spec turns it into the target's units;
// the page applies the rows it owns (surface controls, macros) and the engine applies the rest
// (meters, notes, modulators). The song owns the table; the Macros tab, the knobs' rings and the
// Sounds are views of it. Rules the table enforces (validate.ts): a target is always a parameter
// with a spec (never a sample, a module, a pattern, a routing, the tempo or the loop); a cable never
// targets its own source; chains of macros and controls have no cycles.
import { z } from "zod";
import { Curve, Id } from "./common.ts";

/** Where a value comes from. `ref` names the thing inside its kind. */
export const ConnectionSource = z.discriminatedUnion("kind", [
  /** A control on the Macros tab surface (a slider, a knob, an XY axis, a pad). */
  z.object({ kind: z.literal("control"), ref: Id, axis: z.enum(["x", "y"]).optional() }),
  /** One of a channel's instrument macros. */
  z.object({ kind: z.literal("macro"), channel: Id, ref: Id }),
  /** A note's velocity or pitch, on the channel that plays it (applied inside the instrument's voice). */
  z.object({ kind: z.literal("note"), channel: Id, ref: z.enum(["velocity", "pitch"]) }),
  /** A strip's meter: its post-fader level, or the gain reduction of a compressor or limiter on it. */
  z.object({ kind: z.literal("meter"), channel: Id, ref: z.enum(["level", "reduction"]) }),
  /** A modulator (LFO, envelope, random) of a channel's instrument, by its node id (arrives with the modulators). */
  z.object({ kind: z.literal("modulator"), channel: Id, ref: Id }),
  /** The song's own motion: progress through the current section, the bar within a count, the beat within a bar. */
  z.object({ kind: z.literal("song"), ref: z.enum(["section", "bar", "beat"]), every: z.number().int().min(1).max(64).optional() }),
]);
export type ConnectionSource = z.infer<typeof ConnectionSource>;

/** Where a value goes: a parameter with a spec on a channel's instrument, one of its inserts, a bus's inserts, the master, or a strip. */
export const ConnectionTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("instrument"), channel: Id, param: z.string().min(1) }),
  z.object({ kind: z.literal("insert"), owner: Id, node: Id, param: z.string().min(1) }),
  z.object({ kind: z.literal("strip"), owner: Id, param: z.enum(["volDb", "pan", "sendLevel"]), bus: Id.optional() }),
  z.object({ kind: z.literal("macro"), channel: Id, ref: Id }),
  z.object({ kind: z.literal("control"), ref: Id }),
]);
export type ConnectionTarget = z.infer<typeof ConnectionTarget>;

export const Connection = z.object({
  id: Id,
  source: ConnectionSource,
  target: ConnectionTarget,
  /** The reach, in the target's own units. */
  min: z.number(),
  max: z.number(),
  curve: Curve.default("linear"),
  /** `add` modulates around the target's own value by `depth`; `set` replaces it. */
  mode: z.enum(["add", "set"]).default("add"),
  depth: z.number().min(0).max(1).default(1),
  invert: z.boolean().default(false),
  /** Smoothing of the source in ms (a meter or a pad needs some; a slider none). */
  smoothMs: z.number().min(0).max(5000).default(0),
  on: z.boolean().default(true),
  name: z.string().max(60).optional(),
});
export type Connection = z.infer<typeof Connection>;

/** A control on the Macros tab: a source you play. Placed on a grid of cells (4 columns in portrait). */
export const SurfaceControl = z.object({
  id: Id,
  type: z.enum(["slider", "knob", "xy", "pad", "toggle"]),
  name: z.string().max(40).default(""),
  /** Grid cell and size in cells. */
  x: z.number().int().min(0).max(15),
  y: z.number().int().min(0).max(63),
  w: z.number().int().min(1).max(4).default(1),
  h: z.number().int().min(1).max(4).default(1),
  /** The control's current value(s) in unit space; an XY pad has two, a pad is 0 or 1 while held. */
  value: z.number().min(0).max(1).default(0),
  value2: z.number().min(0).max(1).optional(),
  /** A pad that stays on until tapped again, or springs back. */
  latch: z.boolean().default(false),
  colour: z.string().max(24).optional(),
});
export type SurfaceControl = z.infer<typeof SurfaceControl>;

export const Surface = z.object({
  controls: z.array(SurfaceControl).default([]),
  /** Pages of the surface (each control belongs to one page by `y` bands of 16 cells; simplest: page = floor(y / 16)). */
  pages: z.number().int().min(1).max(8).default(1),
});
export type Surface = z.infer<typeof Surface>;
