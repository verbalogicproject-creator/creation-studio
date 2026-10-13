// Owner/node cable resolution shared by the compiler, reference walker and views.
// Legacy cable addresses omit the patch slot: an ambiguous modulator id must be refused.
import { allNodes, canvasGraph, type NodeAddress } from "../schema/address.ts";
import type { PatchNode } from "../schema/patch.ts";
import type { Song } from "../schema/song.ts";
import type { ConnectionTarget } from "../schema/bay.ts";
import { isModType } from "./modulators.ts";
import { nodeValues, sourceKey, targetKey } from "./nodes.ts";
import { sortConnections } from "./convert.ts";

export const modulationOwner = (a: NodeAddress): string => a.owner.kind === "master" ? "master" : a.owner.id;
export const modulatorNodes = (song: Song) => [...allNodes(song)].filter(({ node }) => isModType(node.module.id));

export function modulationNode(song: Song, owner: string, id: string): { address: NodeAddress; node: PatchNode } | undefined {
  const matches = [...allNodes(song)].filter(({ address, node }) => modulationOwner(address) === owner && node.id === id);
  return matches.length === 1 && isModType(matches[0]!.node.module.id) ? matches[0] : undefined;
}

/** Inserts, plus native modulator parameters in an instrument patch (the existing insert target carries a node id). */
export function cableNode(song: Song, owner: string, id: string): PatchNode | undefined {
  const separator = id.indexOf(":");
  if (separator > 0) {
    const canvas = cableNode(song, owner, id.slice(0, separator));
    // The song parser already validates the nested PatchNodes; avoid returning
    // an outer proxy, which would break descriptor/asset reference callers.
    return canvas ? canvasGraph(canvas)?.nodes.find((n) => n.id === id.slice(separator + 1)) : undefined;
  }
  return (owner === "master" ? song.master.inserts : song.channels.find((c) => c.id === owner)?.inserts ?? song.buses.find((b) => b.id === owner)?.inserts)?.nodes.find((n) => n.id === id)
    ?? modulationNode(song, owner, id)?.node;
}

export function modulationTargetKey(song: Song, t: ConnectionTarget): string {
  if (t.kind === "insert" && modulationNode(song, t.owner, t.node)) return `modulator:${t.owner}/${t.node}`;
  return targetKey(t);
}

/** Includes disabled cables: turning one on must never create a cycle. */
export function modulationOrder(song: Song): { order: string[]; cycle?: string[] } {
  const ids = [...nodeValues(song).keys(), ...modulatorNodes(song).map(({ address, node }) => `modulator:${modulationOwner(address)}/${node.id}`)];
  const have = new Set(ids);
  const edges = song.connections.map((c) => ({ from: sourceKey(c.source), to: modulationTargetKey(song, c.target) })).filter((e) => have.has(e.from) && have.has(e.to));
  const sorted = sortConnections(ids, edges);
  return "cycle" in sorted ? { order: ids, cycle: sorted.cycle } : sorted;
}
