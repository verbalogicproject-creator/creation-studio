import { allNodes, addressKey, nodeAt, type NodeAddress } from "../schema/address.ts";
import { CHAIN_CANVAS, ChainCanvasData } from "../schema/chaincanvas.ts";
import type { Song } from "../schema/song.ts";
import { canvasHash } from "./faust.ts";

/** This is the page's compile-request fingerprint too. Values and geometry do
 * not recompile; node/wire order does (solo/tap indices are stored-order). */
export function canvasStructureKey(raw: unknown): string {
  const { graph } = ChainCanvasData.parse(raw);
  return JSON.stringify({ nodes: graph.nodes.map((n) => ({ id: n.id, module: n.module, key: n.key })),
    edges: graph.edges.map((e) => ({ id: e.id, kind: e.kind, from: e.from, to: e.to, delaySamples: e.delaySamples })) });
}

/** Keep playing the last graph while the view edits/replaces a canvas. A preset
 * may remove its saved hash altogether; only a ready new hash releases the old
 * program. Parent mix/output/macros and ordinary value-only edits remain live. */
export function retainCanvasPrograms(previous: Song, next: Song): Song {
  const old = new Map([...allNodes(previous)].filter(({ node }) => node.module.id === CHAIN_CANVAS).map((entry) => [addressKey(entry.address), entry.node]));
  const overrides: { address: NodeAddress; data: Record<string, unknown> }[] = [];
  for (const { address, node } of allNodes(next)) {
    const before = old.get(addressKey(address));
    if (node.module.id !== CHAIN_CANVAS || !before) continue;
    const last = canvasHash(before.state.data), ready = canvasHash(node.state.data);
    if (!last || (ready !== undefined && ready !== last)) continue;
    if (canvasStructureKey(before.state.data) !== canvasStructureKey(node.state.data)) overrides.push({ address, data: before.state.data });
    else if (ready === undefined) overrides.push({ address, data: { ...node.state.data, compiled: { hash: last } } });
  }
  if (!overrides.length) return next;
  const result = structuredClone(next);
  for (const { address, data } of overrides) nodeAt(result, address)!.state.data = structuredClone(data);
  return result;
}
