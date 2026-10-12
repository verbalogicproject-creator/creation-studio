// The song's routing dependency graph (DK1b spike, `docs/reviews/how-it-works-2026-10-11.md` §7.4): one
// graph for every way audio moves between owners: a channel or bus OUTPUT into a bus, a SEND (on or
// off: switching a send on must never create a loop, so an off send still counts), a sidechain KEY
// read from another owner, and a pad-output SOURCE channel reading its parent kit. Checking these
// separately misses mixed loops (bus A sends to B while B outputs to A; a track keyed from its own
// group). The compiler runs owners in this graph's order; `validate.ts` (v2) refuses its loops.
// Duck is not here: it follows notes, not audio, and only orders channels (a duck source runs first).
import type { Song } from "../schema/song.ts";

export type RouteKind = "output" | "send" | "key" | "source";
/** An owner: `ch:<id>`, `bus:<id>` or `master`. */
export type RouteNode = string;
/** Audio flows `from` → `to`: `to` cannot be computed before `from`. */
export type RouteEdge = { kind: RouteKind; from: RouteNode; to: RouteNode };

export const chNode = (id: string): RouteNode => `ch:${id}`;
export const busNode = (id: string): RouteNode => `bus:${id}`;
export const MASTER: RouteNode = "master";

/**
 * The routing edges a v1 song has: outputs, channel sends and the legacy `sidechainFrom`. Song
 * format v2 adds bus sends, per-node keys and pad sources; callers pass those as `extra` until then.
 */
export function routeEdges(song: Song, extra: readonly RouteEdge[] = []): RouteEdge[] {
  const out: RouteEdge[] = [];
  for (const c of song.channels) {
    out.push({ kind: "output", from: chNode(c.id), to: c.output === undefined ? MASTER : busNode(c.output) });
    for (const s of c.sends) out.push({ kind: "send", from: chNode(c.id), to: busNode(s.bus) });
    if (c.sidechainFrom !== undefined) out.push({ kind: "key", from: chNode(c.sidechainFrom), to: chNode(c.id) });
  }
  for (const b of song.buses) out.push({ kind: "output", from: busNode(b.id), to: b.output === undefined ? MASTER : busNode(b.output) });
  return [...out, ...extra];
}

export type RouteOrder = { order: RouteNode[]; problems: string[] };

/** Owners in the order they must run (sources first, the master last), or the loops that forbid one. */
export function routeOrder(nodes: readonly RouteNode[], edges: readonly RouteEdge[]): RouteOrder {
  const problems: string[] = [];
  const all = [...new Set([...nodes, MASTER])];
  for (const e of edges) {
    if (e.from === e.to) problems.push(`${e.from} ${e.kind === "key" ? "keys from" : "feeds"} itself.`);
    for (const n of [e.from, e.to]) if (!all.includes(n)) problems.push(`A ${e.kind} names ${n}, which isn't in the song.`);
  }
  const live = edges.filter((e) => e.from !== e.to && all.includes(e.from) && all.includes(e.to));
  const indeg = new Map(all.map((n) => [n, 0]));
  for (const e of live) indeg.set(e.to, indeg.get(e.to)! + 1);
  const ready = all.filter((n) => indeg.get(n) === 0), order: RouteNode[] = [];
  while (ready.length) {
    const n = ready.shift()!;
    order.push(n);
    for (const e of live) if (e.from === n) { indeg.set(e.to, indeg.get(e.to)! - 1); if (indeg.get(e.to) === 0) ready.push(e.to); }
  }
  if (order.length !== all.length) {
    const stuck = all.filter((n) => !order.includes(n));
    const kinds = [...new Set(live.filter((e) => stuck.includes(e.from) && stuck.includes(e.to)).map((e) => e.kind))].sort();
    problems.push(`Routing loop through ${stuck.join(", ")} (${kinds.join(" and ")}). Audio can't feed back between tracks and buses.`);
  }
  return { order, problems };
}

/** The song's owners in run order, with any loop reported. */
export function songRouteOrder(song: Song, extra: readonly RouteEdge[] = []): RouteOrder {
  const nodes = [...song.channels.map((c) => chNode(c.id)), ...song.buses.map((b) => busNode(b.id))];
  return routeOrder(nodes, routeEdges(song, extra));
}
