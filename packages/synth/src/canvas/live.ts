import { allNodes, addressKey, nodeAt, type NodeAddress } from "../schema/address.ts";
import { CHAIN_CANVAS } from "../schema/chaincanvas.ts";
import type { Song } from "../schema/song.ts";

import { canvasLoops, loopHash, loopManifest, loopStructureKey } from "./loops.ts";

/** Only sample-rate components enter the compiler queue. */
export const canvasStructureKey = loopStructureKey;

/** Preserve matching cached loops across presets/value edits. A changed loop
 * runs in the block graph until its new program loads; unrelated nodes always
 * follow the newest song immediately. */
export function retainCanvasPrograms(previous: Song, next: Song): Song {
  const old = new Map([...allNodes(previous)].filter(({ node }) => node.module.id === CHAIN_CANVAS).map((entry) => [addressKey(entry.address), entry.node]));
  let result = next;
  for (const { address, node } of allNodes(next)) {
    if (node.module.id !== CHAIN_CANVAS) continue;
    const before = old.get(addressKey(address));
    if (!before) continue;
    const ready = loopManifest(node.state.data)?.loops ?? {}, retained = { ...ready };
    for (const loop of canvasLoops(node.state.data)) {
      const hash = loopHash(before.state.data, loop);
      if (!retained[loop.key] && hash) retained[loop.key] = hash;
    }
    if (Object.keys(retained).length === Object.keys(ready).length) continue;
    if (result === next) result = structuredClone(next);
    nodeAt(result, address)!.state.data.compiled = { loops: retained };
  }
  return result;
}
