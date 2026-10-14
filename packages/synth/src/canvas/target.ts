import { splitCanvasId, CHAIN_CANVAS } from "../schema/chaincanvas.ts";
import { allNodes } from "../schema/address.ts";
import type { Song } from "../schema/song.ts";
import { canvasParam } from "./source.ts";
import { canvasLoops, loopHash } from "./loops.ts";

/** Cables keep cc:x + p; resolve to an installed node or a ready tight loop.
 * available lets the engine keep the block fallback while a hash loads. */
export function canvasTarget(owner: string, node: string, param: string, song?: Song, available: (type: string) => boolean = () => true): { key: string; param: string } {
  const inner = splitCanvasId(node);
  if (!inner) {
    const cc = song && [...allNodes(song)].find((e) => e.node.id === node && e.node.module.id === CHAIN_CANVAS && (e.address.owner.kind === "master" ? "master" : e.address.owner.id) === owner)?.node;

    if (cc && param.startsWith("tap:")) {
      const data = cc.state.data.graph as { edges: { id: string; from: { node: string; port: string } }[] };
      const e = data.edges[Number(param.slice(4)) - 1];
      if (!e) return { key: `${owner}/${node}`, param: "" };
      const loop = canvasLoops(cc.state.data).find((l) => l.supported && l.nodes.includes(e.from.node) && loopHash(cc.state.data, l) && available(`canvas:${loopHash(cc.state.data, l)}`));
      if (loop) return { key: `${owner}/${node}:${loop.id}/tap`, param: String(e.id === loop.exit?.id ? loop.data.graph.edges.length : loop.data.graph.edges.findIndex((w) => w.id === e.id) + 1) };
      return { key: e.from.node === "in" ? `${owner}/${node}` : `${owner}/${node}:${e.from.node}:mix${e.from.port === "out" ? "" : `:${e.from.port}`}`, param: e.from.node === "in" ? "pre" : "post" };
    }
    return { key: `${owner}/${node}`, param };
  }
  const cc = song && [...allNodes(song)].find((e) => e.node.id === inner.canvas && e.node.module.id === CHAIN_CANVAS && (e.address.owner.kind === "master" ? "master" : e.address.owner.id) === owner)?.node;
  const loop = cc && canvasLoops(cc.state.data).find((l) => l.supported && l.nodes.includes(inner.node) && loopHash(cc.state.data, l) && available(`canvas:${loopHash(cc.state.data, l)}`));
  return loop ? { key: `${owner}/${inner.canvas}:${loop.id}`, param: canvasParam(inner.node, param) } : { key: `${owner}/${node}`, param };
}
