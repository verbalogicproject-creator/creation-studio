// Node addresses (DK1a, `docs/reviews/how-it-works-2026-10-11.md` §7.3): one unambiguous name for
// every module instance in a song. A node id is unique only inside its patch, and a channel and a
// bus may share an id, so an address carries the owner's kind, the owner's id, which patch, and the
// node. `addressKey` is its string form, used by engine keys, face bridges, port anchors and the
// workspace; it never collides.
import { z } from "zod";
import { Id } from "./common.ts";
import type { Patch, PatchNode } from "./patch.ts";
import { CHAIN_CANVAS, ChainCanvasData, canvasNodeId, splitCanvasId } from "./chaincanvas.ts";
import type { Song } from "./song.ts";

export const OwnerKind = z.enum(["channel", "bus", "master"]);
export type OwnerKind = z.infer<typeof OwnerKind>;

/** Whose patch: a channel's instrument patch or its inserts, a bus's inserts, or the master's inserts. */
export const OwnerRef = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("channel"), id: Id }),
  z.object({ kind: z.literal("bus"), id: Id }),
  z.object({ kind: z.literal("master") }),
]);
export type OwnerRef = z.infer<typeof OwnerRef>;

export const PatchSlot = z.enum(["instrument", "inserts"]);
export type PatchSlot = z.infer<typeof PatchSlot>;

/**
 * `canvas` (Chain Canvas, 2026-10-13): the node lives inside that Chain Canvas node of the patch, in its own graph
 * (`state.data.graph`); `node` is then the inner id. One level only.
 */
export const NodeAddress = z.object({ owner: OwnerRef, patch: PatchSlot, canvas: Id.optional(), node: Id }).refine(
  (a) => a.patch === "inserts" || a.owner.kind === "channel",
  "Only a channel has an instrument patch.",
);
export type NodeAddress = z.infer<typeof NodeAddress>;

/**
 * Ids a patch node may not use: `in` and `out` are the implicit ends of every patch graph (song
 * format v2). Ids a channel or bus may not use: `master` names the master in addresses and cables.
 */
export const RESERVED_NODE_IDS: readonly string[] = ["in", "out"];
export const RESERVED_OWNER_IDS: readonly string[] = ["master"];

export const ownerKey = (o: OwnerRef): string => (o.kind === "master" ? "master" : `${o.kind}:${o.id}`);

/** The string form: `channel:acid/inserts/pf1`, `bus:verb/inserts/room`, `master/inserts/lim`; inside a Chain Canvas `channel:lead/inserts/cc1:eq`. */
export const addressKey = (a: NodeAddress): string => `${ownerKey(a.owner)}/${a.patch}/${a.canvas === undefined ? a.node : canvasNodeId(a.canvas, a.node)}`;

/** Parse `addressKey` output back; undefined when the string is not one. */
export function parseAddressKey(key: string): NodeAddress | undefined {
  const m = /^(?:(channel|bus):([A-Za-z0-9._:-]+?)|master)\/(instrument|inserts)\/([A-Za-z0-9._:-]+)$/.exec(key);
  if (m === null) return undefined;
  const owner: OwnerRef = m[1] === undefined ? { kind: "master" } : { kind: m[1] as "channel" | "bus", id: m[2]! };
  const inner = splitCanvasId(m[4]!);
  const parsed = NodeAddress.safeParse({ owner, patch: m[3], ...(inner === undefined ? { node: m[4] } : inner) });
  return parsed.success ? parsed.data : undefined;
}

/** The patch an address's owner and slot name, or undefined when the owner is gone. */
export function patchAt(song: Song, owner: OwnerRef, patch: PatchSlot): Patch | undefined {
  if (owner.kind === "master") return patch === "inserts" ? song.master.inserts : undefined;
  if (owner.kind === "bus") return patch === "inserts" ? song.buses.find((b) => b.id === owner.id)?.inserts : undefined;
  const ch = song.channels.find((c) => c.id === owner.id);
  return patch === "instrument" ? ch?.instrument : ch?.inserts;
}

/** The node an address names (inside its Chain Canvas when it has one), or undefined. */
export function nodeAt(song: Song, a: NodeAddress): PatchNode | undefined {
  const outer = patchAt(song, a.owner, a.patch)?.nodes.find((n) => n.id === (a.canvas ?? a.node));
  if (a.canvas === undefined || outer === undefined) return outer;
  return canvasGraph(outer)?.nodes.find((n) => n.id === a.node);
}

/** A Chain Canvas node's inner graph, or undefined when the node is not a canvas or its data doesn't parse. */
export function canvasGraph(node: PatchNode): ChainCanvasData["graph"] | undefined {
  if (node.module.id !== CHAIN_CANVAS) return undefined;
  const parsed = ChainCanvasData.safeParse(node.state.data);
  return parsed.success ? parsed.data.graph : undefined;
}

/** Every node of the song with its address, in song order: channels (instrument, then inserts), buses, master. */
export function* allNodes(song: Song): Generator<{ address: NodeAddress; node: PatchNode }> {
  for (const c of song.channels) {
    for (const n of c.instrument?.nodes ?? []) yield { address: { owner: { kind: "channel", id: c.id }, patch: "instrument", node: n.id }, node: n };
    for (const n of c.inserts.nodes) yield { address: { owner: { kind: "channel", id: c.id }, patch: "inserts", node: n.id }, node: n };
  }
  for (const b of song.buses) for (const n of b.inserts.nodes) yield { address: { owner: { kind: "bus", id: b.id }, patch: "inserts", node: n.id }, node: n };
  for (const n of song.master.inserts.nodes) yield { address: { owner: { kind: "master" }, patch: "inserts", node: n.id }, node: n };
}

/** Modulator module ids (native units that make no audio). Kept here so the address layer needs no engine import. */
export const MODULATOR_MODULES: readonly string[] = ["lfo", "envfollow", "random"];

/**
 * The instrument node of a channel's instrument patch: the first node, in patch order, that is not
 * a modulator. The page and the engine must agree on this one rule (the review's R2: the page used
 * `nodes[0]`, the compiler the first non-modulator in execution order; with no audio edges these
 * are the same order).
 */
export const instrumentRoot = (patch: Patch | undefined): PatchNode | undefined =>
  patch?.nodes.find((n) => !MODULATOR_MODULES.includes(n.module.id));

/** Where a song breaks the reserved-id rules (song format v2 refuses these; the v1→v2 migration renames them). */
export function reservedCollisions(song: Song): string[] {
  const out: string[] = [];
  for (const c of song.channels) if (RESERVED_OWNER_IDS.includes(c.id)) out.push(`Channel ${c.id} uses a reserved id.`);
  for (const b of song.buses) if (RESERVED_OWNER_IDS.includes(b.id)) out.push(`Bus ${b.id} uses a reserved id.`);
  for (const { address, node } of allNodes(song)) if (RESERVED_NODE_IDS.includes(node.id)) out.push(`Node ${addressKey(address)} uses a reserved id.`);
  return out;
}
