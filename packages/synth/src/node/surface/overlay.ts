import { instanceName, plainWords } from "./words.ts";
import { contentHash, declare, stableJson, type Edge, type Graph, type Node } from "@creation-studio/glassbox";
import { addressKey, allNodes, ownerKey, type OwnerRef } from "../../schema/address.ts";
import type { Song } from "../../schema/song.ts";
import type { ConnectionSource, ConnectionTarget } from "../../schema/bay.ts";
import { surfaceSchema } from "./schema.ts";
import { STRIP_MODULE } from "./strip.ts";

/** A saved preset's identity only (never its parameters or data): enough to name and cite it. */
export type PresetRef = { id: string; name: string; module: string };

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
export function overlay(graph: Graph, song: Song, presets: readonly PresetRef[] = []): Graph {
  const nodes: Node[] = [], edges: Edge[] = [];
  const staticNodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const make = (type: string, qualname: string, name: string, summary: string, extra: Record<string, unknown>): Node => {
    name = plainWords(name);
    return {
      id: `${type}::${qualname}`, type, qualname, name, summary, extra, tags: ["song"],
      file_path: "song", lines: [1, 1], source_hash: contentHash(stableJson({ name, summary, extra })), admission: "admitted",
    };
  };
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
  // Every track has a strip: volume and pan, and one send level per send. Instances join the static strip parameters.
  const stripModule = staticNodes.get(`module::${STRIP_MODULE}`);
  if (stripModule) for (const t of tracks) {
    const key = ownerKey(t.owner), track = trackId(t.owner);
    const o = t.owner, sends = o.kind === "channel" ? song.channels.find((c) => c.id === o.id)?.sends ?? [] : o.kind === "bus" ? song.buses.find((x) => x.id === o.id)?.sends ?? [] : [];
    const instance = make("module", overlayIds.window("strip", key), `${t.name} strip`, `${t.name} mixer strip.`, { module: STRIP_MODULE, instance: true, track, strip: true });
    nodes.push(instance); edge("has_node", track, instance.id); edge("instance_of", instance.id, stripModule.id);
    const own: { param: Node; bus?: string }[] = graph.nodes.filter((n) => n.type === "param" && n.extra.module === STRIP_MODULE && n.extra.name !== "sendLevel").map((param) => ({ param }));
    const send = graph.nodes.find((n) => n.id === `param::${STRIP_MODULE}#sendLevel`);
    if (send) for (const s of sends) own.push({ param: send, bus: s.bus });
    for (const { param, bus } of own) {
      const label = bus ? `${param.name} to ${song.buses.find((b) => b.id === bus)?.name ?? bus}` : param.name;
      const p = make("param", overlayIds.parameter(`strip:${key}`, bus ? `sendLevel/${bus}` : String(param.extra.name)), `${t.name} ${label}`, param.summary, { ...param.extra, instance: true, track, ...(bus ? { bus } : {}) });
      nodes.push(p); edge("has_param", instance.id, p.id); edge("instance_of", p.id, param.id);
    }
  }
  const known = new Set(graph.nodes.map((n) => n.id));
  for (const preset of presets) {
    const id = `preset::${preset.module}/${preset.id}`;
    if (known.has(id) || nodes.some((n) => n.id === id) || !staticNodes.has(`module::${preset.module}`)) continue;
    nodes.push(make("preset", `${preset.module}/${preset.id}`, preset.name, preset.name, { id: preset.id, saved: true }));
    edge("preset_for", id, `module::${preset.module}`);
  }
  for (const { address, node } of allNodes(song)) {
    const module = staticNodes.get(`module::${node.module.id}`);
    if (!module) throw new Error(`Song module does not resolve: ${node.module.id}`);
    const key = addressKey(address), track = trackId(address.owner), name = tracks.find((t) => trackId(t.owner) === track)!.name;
    const instance = make("module", overlayIds.window("plugin", key), instanceName(name, module.name), `${instanceName(name, module.name)} (${node.id}).`, { address, module: node.module.id, instance: true, track, sagId: overlayIds.window("plugin", key) });
    nodes.push(instance); edge("has_node", track, instance.id); edge("instance_of", instance.id, module.id);
    for (const param of graph.nodes.filter((n) => n.type === "param" && n.extra.module === node.module.id)) {
      const p = make("param", overlayIds.parameter(key, String(param.extra.name)), instanceName(name, module.name, param.name), param.summary,
        { ...param.extra, address, instance: true, track });
      nodes.push(p); edge("has_param", instance.id, p.id); edge("instance_of", p.id, param.id);
    }
  }
  return declare(surfaceSchema, [...graph.nodes, ...nodes], [...graph.edges, ...edges]);
}
