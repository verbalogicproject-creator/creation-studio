// Chain Canvas (the user, 2026-10-13; docs/synth/plans/oracle-2026-10-13.md "Chain Canvas track"): a container effect
// whose `state.data` holds its own graph of effects. The compiler inlines that graph into the owner's graph (inner node
// `x` of canvas `cc1` runs as `cc1:x`), so latency compensation, feedback rings, live parameters, taps and cables work as
// for any insert. One level only: a canvas holds no canvas. A module preset carries the whole chain in `data`.
import { z } from "zod";
import { Curve, Id } from "./common.ts";
import { PatchEdge, PatchNode } from "./patch.ts";

export const CHAIN_CANVAS = "chaincanvas";
/** Joins a canvas id and an inner node id (`cc1:eq`): reserved, so no node id may contain it. */
export const CANVAS_SEP = ":";
export const CANVAS_MACROS = 8;
/** A feedback (delayed) wire inside a canvas stays below unity, so a loop can't grow without end. */
export const CANVAS_FEEDBACK_MAX_GAIN = 0.95;

/** One macro target: the macro (0..1) moves an inner node's parameter between `min` and `max` along `curve`. */
export const CanvasMacroTarget = z.object({ node: Id, param: z.string().min(1), min: z.number(), max: z.number(), curve: Curve.default("linear"), invert: z.boolean().default(false) });
export type CanvasMacroTarget = z.infer<typeof CanvasMacroTarget>;
/** Macro `slot` (1..8) is the canvas's own parameter `macro<slot>`, so a cable, LFO or the Copilot can drive it. */
export const CanvasMacro = z.object({ slot: z.number().int().min(1).max(CANVAS_MACROS), name: z.string().max(40).default(""), targets: z.array(CanvasMacroTarget).max(32).default([]) });
export type CanvasMacro = z.infer<typeof CanvasMacro>;

export const ChainCanvasData = z.object({
  /** The inner graph: nodes and edges as in any patch, with the implicit `in` and `out` ends. */
  graph: z.object({ nodes: z.array(PatchNode).default([]), edges: z.array(PatchEdge).default([]) }).default({}),
  macros: z.array(CanvasMacro).max(CANVAS_MACROS).default([]),
  /** Per inner node dry/wet (1 = fully wet, the default when absent). */
  mix: z.record(Id, z.number().min(0).max(1)).default({}),
  /** An inner node whose output alone feeds the canvas output (listening to one point of the chain). */
  solo: Id.optional(),
}).passthrough();
export type ChainCanvasData = z.infer<typeof ChainCanvasData>;

/** The flattened id of an inner node (`cc1:eq`), as the engine, addresses and cables name it. */
export const canvasNodeId = (canvas: string, inner: string) => `${canvas}${CANVAS_SEP}${inner}`;
/** Split a flattened id back; undefined when it names no inner node. */
export function splitCanvasId(id: string): { canvas: string; node: string } | undefined {
  const i = id.indexOf(CANVAS_SEP);
  return i <= 0 || i === id.length - 1 ? undefined : { canvas: id.slice(0, i), node: id.slice(i + 1) };
}
