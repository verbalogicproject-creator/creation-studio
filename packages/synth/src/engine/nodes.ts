// The control and macro NODES of the patch bay (task A16), pure, shared by the page and the engine.
//
// A node is a value in unit space (0..1) that a person plays or that cables move: a control of the Macros tab (a slider, a knob, a pad; an
// XY pad has two nodes, x and y) or one of a channel's four instrument macros. Cables can run into a node (a control into a control, a
// control into a macro, a macro into a macro, and since A16 a shape, a modulator or a note into a control), and cables run out of a node into
// parameters. The value a node gives on is
//
//   resolve(MACRO_SPEC, resting value, the cables into it)            (convert.ts, the one converter)
//
// with the cables into it evaluated first (`evaluateNodes` orders them: a source is resolved before what it drives). A parameter target then
// resolves its own cables in unit space around its own knob: `paramValue`.
//
// This is the page's `nodeValues` / `evaluateBay` / `paramValue` (apps/web/src/pages/Synth/bay.ts) moved here with the same behaviour, so
// the page and the engine cannot disagree: the page keeps what is its own (the descriptors' facts, the caps on the master, the names).
// The engine's version of the same chain, run at block edges, is `BayRuntime` (bay.ts), fed by `compileSong`'s plan.
import type { Connection, ConnectionSource, ConnectionTarget } from "../schema/bay.ts";
import type { Song } from "../schema/song.ts";
import { MACRO_SPEC, fromUnit, resolve, sortConnections, toUnit, type Converter, type ConnSpec } from "./convert.ts";

export const MACRO_COUNT = 4;
export const macroId = (n: number) => `m${n}`;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** One string per source: what the evaluation and the rows compare. An XY pad's y axis is its own source. */
export function sourceKey(s: ConnectionSource): string {
  switch (s.kind) {
    case "control": return `control:${s.ref}${s.axis === "y" ? "/y" : ""}`;
    case "macro": return `macro:${s.channel}/${s.ref}`;
    case "song": return `song:${s.ref}`;
    case "shape": return `shape:${s.ref}/${s.layer}/${s.axis}`;
    case "midi": return `midi:${s.ref}`;
    default: return `${s.kind}:${s.channel}/${s.ref}`;
  }
}

/** One string per target. A control or macro target has the same key as the source of that node. */
export function targetKey(t: ConnectionTarget): string {
  switch (t.kind) {
    case "instrument": return `instrument:${t.channel}/${t.param}`;
    case "insert": return `insert:${t.owner}/${t.node}/${t.param}`;
    case "strip": return `strip:${t.owner}/${t.param}${t.bus === undefined ? "" : `/${t.bus}`}`;
    case "macro": return `macro:${t.channel}/${t.ref}`;
    case "control": return `control:${t.ref}`;
  }
}

/** The page evaluates (and, before A16, applied) the cables from its own sources: a control or a macro. */
export const isNodeSource = (s: ConnectionSource): boolean => s.kind === "control" || s.kind === "macro";
/** A cable that ends in a control or a macro (a node). */
export const isNodeTarget = (t: ConnectionTarget): boolean => t.kind === "control" || t.kind === "macro";

/** A cable's converter: its reach, curve, mode, depth and direction. */
export const converterOf = (c: Pick<Connection, "min" | "max" | "curve" | "mode" | "depth" | "invert">): Converter => ({ min: c.min, max: c.max, curve: c.curve, mode: c.mode, depth: c.depth, invert: c.invert });

export type MacroValue = { id: string; name: string; value: number };

/** The four macros of a channel, made up (value 0) where the song has none yet (the page's `macrosOf`). */
export function macrosOf(song: Pick<Song, "channels">, channelId: string): MacroValue[] {
  const have = song.channels.find((c) => c.id === channelId)?.instrument?.macros ?? [];
  return Array.from({ length: MACRO_COUNT }, (_, i) => {
    const m = have.find((x) => x.id === macroId(i + 1)) ?? have[i];
    return m === undefined ? { id: macroId(i + 1), name: `Macro ${i + 1}`, value: 0 } : { id: m.id, name: m.name, value: m.value };
  });
}

/** The resting value of every control and macro (by source key): what the song stores. An XY pad adds its y axis. */
export function nodeValues(song: Pick<Song, "surface" | "channels">): Map<string, number> {
  const nodes = new Map<string, number>();
  for (const c of song.surface.controls) {
    nodes.set(`control:${c.id}`, c.value);
    if (c.type === "xy") nodes.set(`control:${c.id}/y`, c.value2 ?? 0);
  }
  for (const ch of song.channels) if (ch.instrument !== undefined) for (const m of macrosOf(song, ch.id)) nodes.set(`macro:${ch.id}/${m.id}`, m.value);
  return nodes;
}

export type Override = { source: ConnectionSource; value: number };
export type NodeEval = {
  /** The effective value (0..1) of every control, macro (and XY y axis), by source key. */
  nodes: Map<string, number>;
  /** Set when controls and macros drive each other in a circle: their cables are paused until it is fixed (the validator refuses to save such a song). */
  cycle?: string[];
};

/**
 * The effective value of every node. Only cables that are `on` and whose source is a control or a macro run into nodes here (the page's
 * rule; the engine also lets a shape, a modulator or a note drive a control, see bay.ts). `overrides` replace a node's own resting value
 * (a drag in progress).
 */
export function evaluateNodes(song: Pick<Song, "surface" | "channels" | "connections">, overrides: readonly Override[] = []): NodeEval {
  const bases = nodeValues(song);
  for (const o of overrides) bases.set(sourceKey(o.source), clamp01(o.value));
  const out: NodeEval = { nodes: new Map() };
  const chain = song.connections.filter((c) => c.on && isNodeSource(c.source) && isNodeTarget(c.target));
  const ids = [...bases.keys()];
  const edges = chain.map((c) => ({ from: sourceKey(c.source), to: targetKey(c.target) })).filter((e) => bases.has(e.from) && bases.has(e.to));
  const sorted = sortConnections(ids, edges);
  if ("cycle" in sorted) out.cycle = sorted.cycle;
  const order = "order" in sorted ? sorted.order : ids;
  for (const id of order) {
    const base = bases.get(id) ?? 0;
    const inputs = "cycle" in sorted ? [] : chain.filter((c) => targetKey(c.target) === id && bases.has(sourceKey(c.source))).map((c) => ({ c: converterOf(c), source: out.nodes.get(sourceKey(c.source)) ?? 0 }));
    out.nodes.set(id, resolve(MACRO_SPEC, base, inputs));
  }
  return out;
}

/** A parameter target's value: its own knob (`base`) with the cables on it, each reading the node it comes from (0 for an unknown node). */
export function paramValue(spec: ConnSpec, base: number, rows: readonly Pick<Connection, "source" | "min" | "max" | "curve" | "mode" | "depth" | "invert">[], nodes: ReadonlyMap<string, number>): number {
  return resolve(spec, base, rows.map((c) => ({ c: converterOf(c), source: nodes.get(sourceKey(c.source)) ?? 0 })));
}

/** Returns and the master are capped so a slider cannot blow up the whole mix: ±6 dB on levels, 20 % of the range otherwise (unit space). */
export const MASTER_CAP_DB = 6;
export const MASTER_CAP_SHARE = 0.2;

/** True when the target is on a return bus or the master (the page's `isReturnOrMaster`). */
export function isReturnOrMaster(song: Pick<Song, "buses">, t: ConnectionTarget): boolean {
  if (t.kind !== "insert" && t.kind !== "strip") return false;
  return t.owner === "master" || song.buses.some((b) => b.id === t.owner);
}

/** The widest reach, in unit space, a cable may have on a capped target of this spec. */
export const reachCapOf = (spec: ConnSpec): number => (spec.db === true && spec.max > spec.min ? MASTER_CAP_DB / (spec.max - spec.min) : MASTER_CAP_SHARE);

/** The converter with its reach clamped to the cap (the max end moves; the min stays): the page's `capRow`. */
export function capConverter(spec: ConnSpec, c: Converter): Converter {
  const cap = reachCapOf(spec);
  const a = toUnit(spec, c.min), b = toUnit(spec, c.max);
  if (Math.abs(b - a) <= cap + 1e-9) return c;
  return { ...c, max: fromUnit(spec, a + Math.sign(b - a) * cap) };
}

/**
 * The topological order of the nodes for the engine: every node key of `song`, a node that drives another before it, from ALL the cables between
 * nodes (on or off: the order is structure, `on` is a value). `cycle` names a loop (the engine then pauses the cables between nodes, as the page does).
 */
export function nodeOrder(song: Pick<Song, "surface" | "channels" | "connections">): { order: string[]; cycle?: string[] } {
  const ids = [...nodeValues(song).keys()], have = new Set(ids);
  const edges = song.connections.filter((c) => isNodeSource(c.source) && isNodeTarget(c.target)).map((c) => ({ from: sourceKey(c.source), to: targetKey(c.target) })).filter((e) => have.has(e.from) && have.has(e.to));
  const sorted = sortConnections(ids, edges);
  return "cycle" in sorted ? { order: ids, cycle: sorted.cycle } : { order: sorted.order };
}
