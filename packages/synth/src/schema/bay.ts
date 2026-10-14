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
  /** A note's velocity, pitch or accent mark, on the channel that plays it (per voice), or `accent_build`: the build-up of consecutive accents (the TB-303's accent circuit, per instrument). */
  z.object({ kind: z.literal("note"), channel: Id, ref: z.enum(["velocity", "pitch", "accent", "accent_build"]) }),
  /** A strip's meter: its post-fader level, or the gain reduction of a compressor or limiter on it. */
  z.object({ kind: z.literal("meter"), channel: Id, ref: z.enum(["level", "reduction"]) }),
  /** A modulator (LFO, envelope, random) of a channel's instrument, by its node id (arrives with the modulators). */
  z.object({ kind: z.literal("modulator"), channel: Id, ref: Id }),
  /** A painted shape: one layer's height (`y`) or its optional second value (`z`, drawn as shade and thickness). */
  z.object({ kind: z.literal("shape"), ref: Id, layer: Id, axis: z.enum(["y", "z"]).default("y") }),
  /** The song's own motion: progress through the current section, the bar within a count, the beat within a bar. */
  z.object({ kind: z.literal("song"), ref: z.enum(["section", "bar", "beat"]), every: z.number().int().min(1).max(64).optional() }),
  /** A hardware MIDI control of the song (`song.midi.controls`, by id): a "modulate" link, a dial played like a hand-held LFO (2026-10-13). */
  z.object({ kind: z.literal("midi"), ref: Id }),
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
  type: z.enum(["slider", "knob", "xy", "pad", "toggle", "shape"]),
  /** For a `shape` tile: the shape it shows and opens. */
  shape: Id.optional(),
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

/** One point of a painted curve: where (beats from the shape's start), how high (unit space), and how the line leaves it. */
export const ShapePoint = z.object({
  beat: z.number().min(0),
  value: z.number().min(0).max(1),
  curve: Curve.default("linear"),
  /** Bend of the segment that starts here: -1 bows down, 0 straight, 1 bows up. */
  tension: z.number().min(-1).max(1).default(0),
});
export type ShapePoint = z.infer<typeof ShapePoint>;

/**
 * One layer of a shape: a line in its own hue. `points` is its height over time (y); `z`, when present, is
 * a second value on the same line, drawn as shade and thickness (light and thick = high). A step lane is a
 * layer whose points use the `hold` curve. Each layer gives the patch bay up to two sources: y and z.
 */
export const ShapeLayer = z.object({
  id: Id,
  name: z.string().max(40).default(""),
  colour: z.string().max(24).default("amber"),
  points: z.array(ShapePoint).default([]),
  z: z.array(ShapePoint).optional(),
  muted: z.boolean().default(false),
});
export type ShapeLayer = z.infer<typeof ShapeLayer>;

/**
 * A painted shape: layers of curves over a length in beats, and the clock that says where in the drawing
 * we are. `song`: the playhead; `loop` repeats it from `start` (a custom LFO, tempo-synced by construction),
 * `once` runs it one time from `start` and holds its last value (automation). `note`: every note of
 * `channel` starts it from the beginning (an envelope you drew), held at its end.
 */
export const Shape = z.object({
  id: Id,
  name: z.string().max(60).default(""),
  lengthBeats: z.number().positive().max(1024).default(4),
  layers: z.array(ShapeLayer).default([]),
  clock: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("song"), mode: z.enum(["loop", "once"]).default("loop"), start: z.number().min(0).default(0) }),
    z.object({ kind: z.literal("note"), channel: Id }),
    /** Placed by blocks: active only inside blocks of automation patterns that name this shape (song.ts `AutomationPattern`). */
    z.object({ kind: z.literal("blocks") }),
  ]).default({ kind: "song", mode: "loop", start: 0 }),
  /** Snap for the editor, in beats (0.25 = a 1/16). */
  grid: z.number().positive().default(0.25),
});
export type Shape = z.infer<typeof Shape>;

export const Surface = z.object({
  controls: z.array(SurfaceControl).default([]),
  /** Pages of the surface (each control belongs to one page by `y` bands of 16 cells; simplest: page = floor(y / 16)). */
  pages: z.number().int().min(1).max(8).default(1),
});
export type Surface = z.infer<typeof Surface>;

/**
 * MIDI controllers (the user, 2026-10-13: FL Studio's "link to controller", several controllers). A control is one hardware
 * knob, fader or encoder: which device (its name as the browser reports it, or "*" for any device), channel and CC. `value` is
 * the last value it sent (unit space), saved so an offline render hears what the song last heard. Pitch bend and channel
 * pressure are controls too (`kind`).
 */
export const MidiControl = z.object({
  id: Id,
  name: z.string().max(60).default(""),
  device: z.string().min(1).max(120).default("*"),
  channel: z.number().int().min(0).max(15),
  kind: z.enum(["cc", "bend", "pressure"]).default("cc"),
  cc: z.number().int().min(0).max(127).default(0),
  /** How the hardware sends: absolute 0..127, or a relative encoder (two's complement, binary offset, sign bit). */
  encoder: z.enum(["absolute", "relative-twos", "relative-offset", "relative-sign"]).default("absolute"),
  value: z.number().min(0).max(1).default(0),
});
export type MidiControl = z.infer<typeof MidiControl>;

/**
 * A "move" link: the control sets a parameter's own value, as a hand on the knob would (the knob turns; the move is saved and
 * can be recorded as automation). `pickup`: the knob doesn't follow until the hardware passes its current value, so it never
 * jumps. The target is a node parameter by address (inside a Chain Canvas too), or a macro or surface control.
 */
export const MidiLink = z.object({
  id: Id,
  control: Id,
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("param"), owner: z.discriminatedUnion("kind", [z.object({ kind: z.literal("channel"), id: Id }), z.object({ kind: z.literal("bus"), id: Id }), z.object({ kind: z.literal("master") })]), patch: z.enum(["instrument", "inserts"]), canvas: Id.optional(), node: Id, param: z.string().min(1) }),
    z.object({ kind: z.literal("macro"), channel: Id, ref: Id }),
    z.object({ kind: z.literal("control"), ref: Id }),
    /** A mixer fader, pan or send level of a channel, a bus or the master (`owner`: its id, or "master"), as cables target strips. */
    z.object({ kind: z.literal("strip"), owner: Id, param: z.enum(["volDb", "pan", "sendLevel"]), bus: Id.optional() }),
  ]),
  min: z.number().min(0).max(1).default(0),
  max: z.number().min(0).max(1).default(1),
  curve: Curve.default("linear"),
  invert: z.boolean().default(false),
  pickup: z.boolean().default(true),
});
export type MidiLink = z.infer<typeof MidiLink>;

export const SongMidi = z.object({ controls: z.array(MidiControl).max(256).default([]), links: z.array(MidiLink).max(512).default([]) });
export type SongMidi = z.infer<typeof SongMidi>;
