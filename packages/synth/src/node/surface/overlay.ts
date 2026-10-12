import { contentHash, declare, stableJson, type Edge, type Graph, type Node } from "@creation-studio/glassbox";
import { addressKey, allNodes, ownerKey, type OwnerRef } from "../../schema/address.ts";
import type { Song } from "../../schema/song.ts";
import type { ConnectionSource, ConnectionTarget } from "../../schema/bay.ts";
import { surfaceSchema } from "./schema.ts";

// Tiny SAG mint copied from plugin-ui/src/kit/sag.ts, re-exported by desk/sag/ids.ts.
// Keep host code out of synth; surface-overlay.test.ts pins these to SAG's fixtures.
export const overlayIds = {
  parameter: (address: string, param: string) => `p:${address}#${param}`,
  window: (type: string, ref?: string) => `w:${type}${ref ? `:${ref}` : ""}`,
};
export const trackId = (owner: OwnerRef) => `track::${ownerKey(owner)}`;
// Song-owned control/modulation nodes are structural identities, not module contracts.
export const songNodeId = (ref: ConnectionSource | Extract<ConnectionTarget, { kind: "control" | "macro" }>) =>
  `module::${overlayIds.window(ref.kind, ["channel" in ref ? ref.channel : "", ref.ref, "layer" in ref ? ref.layer : "", ref.kind === "control" ? ("axis" in ref ? ref.axis ?? "x" : "x") : "axis" in ref ? ref.axis ?? "y" : ""].filter(Boolean).join("/"))}`;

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
  const songNode = (ref: Parameters<typeof songNodeId>[0], name: string) => {
    const id = songNodeId(ref);
    if (!nodes.some((n) => n.id === id)) nodes.push(make("module", id.slice("module::".length), name, name, { songNode: true, instance: true, ref }));
  };
  for (const c of song.surface.controls) {
    songNode({ kind: "control", ref: c.id }, c.name);
    if (c.type === "xy") songNode({ kind: "control", ref: c.id, axis: "y" }, `${c.name} Y`);
  }
  for (const s of song.shapes) for (const l of s.layers) {
    songNode({ kind: "shape", ref: s.id, layer: l.id, axis: "y" }, `${s.name} ${l.name}`);
    if (l.z) songNode({ kind: "shape", ref: s.id, layer: l.id, axis: "z" }, `${s.name} ${l.name} Z`);
  }
  for (const c of song.channels) {
    for (const m of c.instrument?.macros ?? []) songNode({ kind: "macro", channel: c.id, ref: m.id }, m.name);
    for (const ref of ["velocity", "pitch", "accent", "accent_build"] as const) songNode({ kind: "note", channel: c.id, ref }, `${c.name} ${ref}`);
    for (const ref of ["level", "reduction"] as const) songNode({ kind: "meter", channel: c.id, ref }, `${c.name} ${ref}`);
  }
  for (const ref of ["section", "bar", "beat"] as const) songNode({ kind: "song", ref }, `Song ${ref}`);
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
