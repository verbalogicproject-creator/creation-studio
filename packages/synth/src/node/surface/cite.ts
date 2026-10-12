// Command-derived grounding, never model citations (glassbox/NOTICE).
import type { Graph } from "@creation-studio/glassbox";
import { applyCommands, type Command } from "../../commands.ts";
import { addressKey, instrumentRoot, nodeAt, patchAt, type NodeAddress, type OwnerRef } from "../../schema/address.ts";
import { Connection } from "../../schema/bay.ts";
import type { Song } from "../../schema/song.ts";
import { overlayIds, songNodeId, trackId } from "./overlay.ts";

export type CommandCites = Record<number, string[]>;
export const instanceId = (a: NodeAddress) => `module::${overlayIds.window("plugin", addressKey(a))}`;

/** Snapshots retain removed nodes and nodes/buses created earlier in the same envelope. */
export function deriveCites(song: Song, commands: readonly Command[], graph: Graph): { cites: CommandCites; snapshots: Song[] } {
  const cites: CommandCites = {}, snapshots = [song];
  let draft = song;
  for (const [index, c] of commands.entries()) {
    const ids = new Set<string>([`op::${c.op}`]);
    const owner = (o: OwnerRef) => ids.add(trackId(o));
    const resolveOwner = (id: string): OwnerRef => id === "master" ? { kind: "master" } : draft.channels.some((ch) => ch.id === id) ? { kind: "channel", id } : { kind: "bus", id };
    const module = (id: string) => ids.add(`module::${id}`);
    const params = (id: string, values: Record<string, number>) => {
      for (const name of Object.keys(values)) ids.add(`param::${id}#${name}`);
    };
    const address = (a: NodeAddress) => {
      owner(a.owner); ids.add(instanceId(a));
      const id = nodeAt(draft, a)?.module.id;
      if (id) module(id);
      return id ?? `missing-node:${addressKey(a)}`;
    };
    const role = (id: string, role: string, direction: string) => {
      const ports = graph.nodes.filter((n) => n.type === "port" && n.extra.module === id && n.extra.role === role && n.extra.direction === direction);
      // An absent role stays unresolved, rather than silently omitting evidence.
      for (const port of ports.length ? ports : [{ id: `port::${id}/${role}` }]) ids.add(port.id);
    };
    const edge = (o: OwnerRef, slot: "instrument" | "inserts", id: string) => {
      const e = patchAt(draft, o, slot)?.edges.find((e) => e.id === id);
      owner(o);
      if (!e) { ids.add(`port::missing-edge:${addressKey({ owner: o, patch: slot, node: id })}`); return; }
      for (const endpoint of [e.from, e.to]) {
        if (endpoint.node === "in" || endpoint.node === "out") continue;
        const id = address({ owner: o, patch: slot, node: endpoint.node });
        if ("port" in endpoint) ids.add(`port::${id}/${endpoint.port}`);
        else ids.add(`param::${id}#${endpoint.param}`);
      }
    };
    switch (c.op) {
      case "add_insert": case "add_branch": {
        owner(c.owner); module(c.node.module.id); params(c.node.module.id, c.node.params);
        ids.add(instanceId({ owner: c.owner, patch: c.patch, node: c.node.id }));
        if (c.op === "add_branch") {
          module("blend"); ids.add(instanceId({ owner: c.owner, patch: c.patch, node: c.blend.id })); edge(c.owner, c.patch, c.edge);
        } else if (c.onEdge) edge(c.owner, c.patch, c.onEdge);
        break;
      }
      case "set_params": params(address(c.address), c.params); break;
      case "apply_preset": {
        address(c.address); module(c.preset.module.id); params(c.preset.module.id, c.preset.params);
        ids.add(`preset::${c.preset.module.id}/${c.preset.id}`); break;
      }
      case "set_key": {
        const id = address(c.address);
        if (c.from) { owner(c.from); role(id, "key", "in"); }
        break;
      }
      case "remove_insert": case "set_bypass": address(c.address); break;
      case "move_insert": address(c.address); edge(c.address.owner, c.address.patch, c.onEdge); break;
      case "add_bus": owner({ kind: "bus", id: c.bus.id }); break;
      case "add_send": case "set_send": owner(c.owner); owner({ kind: "bus", id: c.bus }); break;
      case "set_output": owner(c.owner); owner(c.to === null ? { kind: "master" } : { kind: "bus", id: c.to }); break;
      case "set_pad_output": {
        owner({ kind: "channel", id: c.channel });
        if (c.source) {
          const channel = draft.channels.find((ch) => ch.id === c.source!.channel);
          const root = instrumentRoot(channel?.instrument);
          owner({ kind: "channel", id: c.source.channel });
          const id = address({ owner: { kind: "channel", id: c.source.channel }, patch: "instrument", node: root?.id ?? "missing" });
          ids.add(`port::${id}/pad${c.source.pad}`);
        }
        break;
      }
      case "add": {
        const { source: s, target: t } = Connection.parse(c.item);
        if ("channel" in s) owner({ kind: "channel", id: s.channel });
        if (s.kind === "modulator") role(address({ owner: { kind: "channel", id: s.channel }, patch: "instrument", node: s.ref }), "main", "out");
        else ids.add(songNodeId(s));
        if (t.kind === "instrument" || t.kind === "insert") {
          const o = t.kind === "instrument" ? { kind: "channel" as const, id: t.channel } : resolveOwner(t.owner);
          const root = t.kind === "instrument" ? instrumentRoot(draft.channels.find((ch) => ch.id === t.channel)?.instrument) : undefined;
          const id = address({ owner: o, patch: t.kind === "instrument" ? "instrument" : "inserts", node: t.kind === "insert" ? t.node : root?.id ?? "missing" });
          ids.add(`param::${id}#${t.param}`);
        } else if (t.kind === "strip") {
          owner(resolveOwner(t.owner)); ids.add(`param::strip#${t.param}`);
          if (t.bus) owner({ kind: "bus", id: t.bus });
        } else ids.add(songNodeId(t));
        break;
      }
    }
    cites[index] = [...ids].sort();
    // Diagnostics also run on invalid proposals. Failed application cannot create known ids.
    try { draft = applyCommands(draft, [c]).song; snapshots.push(draft); } catch { /* validation reports the cause */ }
  }
  return { cites, snapshots };
}

/** Plain words plus the exact identity for a deterministic repair message. */
export function citationWords(id: string): string {
  const [type, name] = id.split("::");
  if (type === "param") { const [module, param] = name.split("#"); return `parameter ${param} on ${module} (${id})`; }
  if (type === "port") return `port ${name} (${id})`;
  if (type === "track") return `track ${name} (${id})`;
  return `${type} ${name} (${id})`;
}
