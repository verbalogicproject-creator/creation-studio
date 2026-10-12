import { contentHash, declare, stableJson, type Edge, type Graph, type Node } from "@creation-studio/glassbox";
import { addressKey, allNodes, ownerKey, type OwnerRef } from "../../schema/address.ts";
import type { Song } from "../../schema/song.ts";
import { surfaceSchema } from "./schema.ts";

// Tiny SAG mint copied from plugin-ui/src/kit/sag.ts, re-exported by desk/sag/ids.ts.
// Keep host code out of synth; surface-overlay.test.ts pins these to SAG's fixtures.
export const overlayIds = {
  parameter: (address: string, param: string) => `p:${address}#${param}`,
  window: (type: string, ref?: string) => `w:${type}${ref ? `:${ref}` : ""}`,
};
export const trackId = (owner: OwnerRef) => `track::${ownerKey(owner)}`;

/** Ephemeral song facts. Neither the supplied graph nor the song is modified. */
export function overlay(graph: Graph, song: Song): Graph {
  const nodes: Node[] = [], edges: Edge[] = [];
  const staticNodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const make = (type: string, qualname: string, name: string, summary: string, extra: Record<string, unknown>): Node => ({
    id: `${type}::${qualname}`, type, qualname, name, summary, extra, tags: ["song"],
    file_path: "song", lines: [1, 1], source_hash: contentHash(stableJson({ name, summary, extra })), admission: "admitted",
  });
  const edge = (type: string, src: string, tgt: string) => edges.push({ type, src, tgt, confidence: 1, origin: "declared", admission: "admitted", extra: {} });
  const tracks = [
    ...song.channels.map((c) => ({ owner: { kind: "channel" as const, id: c.id }, name: c.name })),
    ...song.buses.map((b) => ({ owner: { kind: "bus" as const, id: b.id }, name: b.name })),
    { owner: { kind: "master" as const }, name: "Master" },
  ];
  for (const t of tracks) nodes.push(make("track", ownerKey(t.owner), t.name, `${t.name} ${t.owner.kind}.`, { owner: t.owner, songId: song.id }));
  for (const { address, node } of allNodes(song)) {
    const module = staticNodes.get(`module::${node.module.id}`);
    if (!module) throw new Error(`Song module does not resolve: ${node.module.id}`);
    const key = addressKey(address), track = trackId(address.owner), name = tracks.find((t) => trackId(t.owner) === track)!.name;
    const instance = make("module", overlayIds.window("plugin", key), `${name} ${module.name}`, `${name} ${module.name} (${node.id}).`, { address, module: node.module.id, instance: true, track });
    nodes.push(instance); edge("has_node", track, instance.id); edge("instance_of", instance.id, module.id);
    for (const param of graph.nodes.filter((n) => n.type === "param" && n.extra.module === node.module.id)) {
      const p = make("param", overlayIds.parameter(key, String(param.extra.name)), `${name} ${module.name} ${param.name}`, param.summary,
        { ...param.extra, address, instance: true, track });
      nodes.push(p); edge("has_param", instance.id, p.id); edge("instance_of", p.id, param.id);
    }
  }
  return declare(surfaceSchema, [...graph.nodes, ...nodes], [...graph.edges, ...edges]);
}
