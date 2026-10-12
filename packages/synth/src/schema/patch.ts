// A patch: module instances (nodes) and typed cables (edges), plus macros. The Rack, Mixer and
// Patch views are all views of this one graph. validatePatch() enforces the graph rules.
import { z } from "zod";
import { AssetRef, Curve, Id, ParamAddress } from "./common.ts";
import type { ModuleDescriptor } from "./module.ts";

export const PatchNode = z.object({
  id: Id,
  module: z.object({ id: Id, version: z.string() }),
  /** Parameter values by name, plus opaque module data (sample refs, step patterns). Unknown keys are kept. */
  state: z.object({ params: z.record(z.number()).default({}), data: z.record(z.unknown()).default({}) }).passthrough().default({}),
  /** Position on the Patch canvas (optional; the Rack ignores it). */
  pos: z.object({ x: z.number(), y: z.number() }).optional(),
  bypass: z.boolean().default(false),
  /**
   * Song format v2: where this node's sidechain key comes from: another channel's or bus's signal, tapped before its fader
   * (`pre`: after its inserts) or after it (`post`: after fader and pan, before its sends). Only a module with a key port
   * uses it; with no key, a module listens to its own input.
   */
  key: z.object({ from: z.discriminatedUnion("kind", [z.object({ kind: z.literal("channel"), id: Id }), z.object({ kind: z.literal("bus"), id: Id })]), tap: z.enum(["pre", "post"]).default("pre") }).optional(),
});
export type PatchNode = z.infer<typeof PatchNode>;

/**
 * One pad of a Drum Kit node, kept in `state.data.pads` (8 entries, index 0..7, null = empty). The
 * compiler reads `asset.id`; `recipe` is the processing (in order) that made this sample from
 * `asset.parentAsset`, kept so it can be edited and applied again. Extra keys are kept.
 */
export const DrumPad = z.object({
  asset: AssetRef,
  name: z.string().optional(),
  recipe: z.array(z.object({ step: z.string() }).passthrough()).optional(),
}).passthrough();
export type DrumPad = z.infer<typeof DrumPad>;
export const DrumPads = z.array(DrumPad.nullable()).max(8);

/**
 * The data of a Sample Synth node (`state.data`): one sample played across the keyboard from its
 * root note. `pitched` false means the root is a guess on an unpitched sound (noise, a hit); it still
 * plays. `source` remembers where a forged chunk was cut from, so it can be grabbed again.
 */
export const SampleSynthData = z.object({
  sample: AssetRef,
  root: z.number().int().min(0).max(127).default(60),
  rootConfidence: z.number().min(0).max(1).optional(),
  pitched: z.boolean().optional(),
  loop: z.enum(["off", "forward"]).default("off"),
  recipe: z.array(z.object({ step: z.string() }).passthrough()).optional(),
  source: z.object({ asset: AssetRef, start: z.number().min(0), length: z.number().positive() }).optional(),
}).passthrough();
export type SampleSynthData = z.infer<typeof SampleSynthData>;

export const PatchEdge = z.object({
  id: Id,
  kind: z.enum(["audio", "event", "mod"]),
  from: z.object({ node: Id, port: z.string() }),
  /** An audio/event cable goes to a port; a mod cable goes to a parameter. */
  to: z.union([z.object({ node: Id, port: z.string() }), z.object({ node: Id, param: z.string() })]),
  /** Mod cables: signed depth (-1..1 of the parameter's range) and curve. */
  depth: z.number().min(-1).max(1).optional(),
  curve: Curve.optional(),
  /** An explicit delay (samples) makes a feedback loop legal. */
  delaySamples: z.number().int().min(0).default(0),
  /** Song format v2: an audio edge's level (linear). A feedback edge's gain is capped below 1 when it runs. */
  gain: z.number().min(0).max(4).optional(),
});
export type PatchEdge = z.infer<typeof PatchEdge>;

/**
 * One cable of the patch bay (insight T14): a source (the macro) moves `target` between `min` and
 * `max` (in the target's own units) along `curve`. `add` (the default) modulates around the knob's
 * own value by `depth`; `set` replaces it. `invert` runs the source backwards. A target whose node is
 * "macro" is another macro of the same patch (chaining; cycles are refused by the page).
 */
export const MacroTarget = z.object({
  target: ParamAddress,
  min: z.number(),
  max: z.number(),
  curve: Curve.default("linear"),
  mode: z.enum(["add", "set"]).default("add"),
  depth: z.number().min(0).max(1).default(1),
  invert: z.boolean().default(false),
});
export type MacroTarget = z.infer<typeof MacroTarget>;

/** One knob (or a note press) driving many parameters, each within its own range and curve. */
export const Macro = z.object({
  id: Id,
  name: z.string(),
  value: z.number().min(0).max(1).default(0),
  targets: z.array(MacroTarget).default([]),
});
export type Macro = z.infer<typeof Macro>;

export const Patch = z.object({
  nodes: z.array(PatchNode).default([]),
  edges: z.array(PatchEdge).default([]),
  macros: z.array(Macro).default([]),
});
export type Patch = z.infer<typeof Patch>;

/**
 * The implicit ends of a patch graph (song format v2): `in` is the patch's input (its owner's signal; an instrument
 * patch has none, its root makes the sound), `out` its output. Edges may start at `in` and end at `out`; no node uses these ids.
 */
export const PATCH_IN = "in";
export const PATCH_OUT = "out";
const isEnd = (id: string) => id === PATCH_IN || id === PATCH_OUT;

export type PatchProblem = { code: "unknown-node" | "unknown-port" | "unknown-param" | "duplicate-id" | "audio-cycle" | "event-cycle" | "kind-mismatch"; message: string };

/**
 * Graph rules: ids unique, every cable ends at a real node (and, when descriptors are given,
 * a real port or parameter of the right kind), no audio cycle without an explicit delay, and
 * no event cycle at all (a note that triggers itself would never end).
 */
export function validatePatch(patch: Patch, modules?: Map<string, ModuleDescriptor>): PatchProblem[] {
  const problems: PatchProblem[] = [];
  const nodes = new Map<string, PatchNode>();
  for (const n of patch.nodes) {
    if (isEnd(n.id)) problems.push({ code: "duplicate-id", message: `A node can't be called "${n.id}": that name is the patch's ${n.id === PATCH_IN ? "input" : "output"}.` });
    if (nodes.has(n.id)) problems.push({ code: "duplicate-id", message: `Two nodes are called ${n.id}.` });
    nodes.set(n.id, n);
  }
  const edgeIds = new Set<string>();
  for (const e of patch.edges) {
    if (edgeIds.has(e.id)) problems.push({ code: "duplicate-id", message: `Two cables are called ${e.id}.` });
    edgeIds.add(e.id);
    if (e.from.node === PATCH_OUT || e.to.node === PATCH_IN) problems.push({ code: "unknown-port", message: `Cable ${e.id} runs the wrong way through the patch's ends.` });
    for (const end of [e.from.node, e.to.node]) {
      if (isEnd(end)) continue;
      if (!nodes.has(end)) problems.push({ code: "unknown-node", message: `Cable ${e.id} connects to ${end}, which isn't in the patch.` });
    }
    const desc = (id: string) => (modules && nodes.has(id) ? modules.get(nodes.get(id)!.module.id) : undefined);
    const src = desc(e.from.node);
    if (src) {
      const port = src.ports.find((p) => p.name === e.from.port && p.direction === "out");
      if (!port) problems.push({ code: "unknown-port", message: `${e.from.node} has no output "${e.from.port}".` });
      else if (port.kind !== e.kind) problems.push({ code: "kind-mismatch", message: `Cable ${e.id} is ${e.kind} but ${e.from.node}.${e.from.port} is ${port.kind}.` });
    }
    const dst = desc(e.to.node);
    if (dst) {
      if ("param" in e.to) {
        const param = e.to.param;
        if (!dst.params.some((p) => p.name === param)) problems.push({ code: "unknown-param", message: `${e.to.node} has no parameter "${param}".` });
      } else {
        const name = e.to.port;
        const port = dst.ports.find((p) => p.name === name && p.direction === "in");
        if (!port) problems.push({ code: "unknown-port", message: `${e.to.node} has no input "${name}".` });
        else if (port.kind !== e.kind) problems.push({ code: "kind-mismatch", message: `Cable ${e.id} is ${e.kind} but ${e.to.node}.${name} is ${port.kind}.` });
      }
    }
  }
  const cycle = (kind: "audio" | "event", skip: (e: PatchEdge) => boolean) => {
    const next = new Map<string, string[]>();
    for (const e of patch.edges) {
      if (e.kind !== kind || skip(e) || "param" in e.to || isEnd(e.from.node) || isEnd(e.to.node)) continue;
      next.set(e.from.node, [...(next.get(e.from.node) ?? []), e.to.node]);
    }
    const state = new Map<string, 1 | 2>();
    const visit = (n: string, path: string[]): string[] | null => {
      if (state.get(n) === 1) return [...path.slice(path.indexOf(n)), n];
      if (state.get(n) === 2) return null;
      state.set(n, 1);
      for (const m of next.get(n) ?? []) {
        const found = visit(m, [...path, n]);
        if (found) return found;
      }
      state.set(n, 2);
      return null;
    };
    for (const n of next.keys()) {
      const found = visit(n, []);
      if (found) return found;
    }
    return null;
  };
  const audio = cycle("audio", (e) => e.delaySamples > 0);
  if (audio) problems.push({ code: "audio-cycle", message: `Audio loop without a delay: ${audio.join(" → ")}. Add a delay to the feedback cable.` });
  const events = cycle("event", () => false);
  if (events) problems.push({ code: "event-cycle", message: `Event loop: ${events.join(" → ")}. A note that triggers itself would never stop.` });
  return problems;
}

/** Execution order for the audio graph (feedback cables with a delay are cut). Throws on a cycle. */
export function executionOrder(patch: Patch): string[] {
  const indeg = new Map(patch.nodes.map((n) => [n.id, 0]));
  const next = new Map<string, string[]>();
  for (const e of patch.edges) {
    if (e.kind === "mod" || e.delaySamples > 0 || "param" in e.to || isEnd(e.from.node) || isEnd(e.to.node)) continue;
    next.set(e.from.node, [...(next.get(e.from.node) ?? []), e.to.node]);
    indeg.set(e.to.node, (indeg.get(e.to.node) ?? 0) + 1);
  }
  // Stable: among ready nodes, keep the patch's own order, so the same patch always runs the same way.
  const order: string[] = [];
  const ready = patch.nodes.map((n) => n.id).filter((id) => indeg.get(id) === 0);
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const m of next.get(id) ?? []) {
      indeg.set(m, indeg.get(m)! - 1);
      if (indeg.get(m) === 0) ready.push(m);
    }
  }
  if (order.length !== patch.nodes.length) throw new Error("The patch has a cycle without a delay.");
  return order;
}
