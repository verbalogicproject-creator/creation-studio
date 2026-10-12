// Pure HQ insert edits. Each result belongs to one command envelope and one undo step.
import type { Command, OwnerRef, Patch, Song } from "@creation-studio/synth";
import { MASTER, type Owner } from "./fx.ts";

export const HQ_FX: readonly string[] = ["proeq", "profilter", "procomp"];
export const hqFxLabel = (module: string) => module === "proeq" ? "Pro EQ" : module === "profilter" ? "Pro Filter" : module === "procomp" ? "Pro Compressor" : module;
export function hqOwners(song: Song): { owner: Owner; name: string }[] {
  return [...song.channels.map((c) => ({ owner: { kind: "channel", id: c.id } as Owner, name: c.name })),
    ...song.buses.filter((b) => b.kind === "return").map((b) => ({ owner: { kind: "bus", id: b.id } as Owner, name: `${b.name} · Return` })),
    { owner: MASTER, name: "Master" }];
}
export function hqPatch(song: Song, owner: Owner): Patch | undefined {
  return owner.kind === "master" ? song.master.inserts : owner.kind === "channel"
    ? song.channels.find((c) => c.id === owner.id)?.inserts : song.buses.find((b) => b.id === owner.id)?.inserts;
}
export const hqNodes = (song: Song, owner: Owner) => hqPatch(song, owner)?.nodes.filter((n) => HQ_FX.includes(n.module.id)) ?? [];
/** The page's owner as the song's owner reference (the master has no id). */
export const ownerRefOf = (o: Owner): OwnerRef => (o.kind === "master" ? { kind: "master" } : { kind: o.kind, id: o.id });
export function addHqFx(song: Song, owner: Owner, module: string, version = "0.1.0"): { node: string; commands: Command[] } | undefined {
  const patch = hqPatch(song, owner);
  if (!patch || !HQ_FX.includes(module)) return undefined;
  let id = module;
  for (let i = 2; patch.nodes.some((n) => n.id === id); i++) id = `${module}${i}`;
  return { node: id, commands: [{ op: "add_insert", owner: ownerRefOf(owner), patch: "inserts", node: { id, module: { id: module, version }, params: {} } }] };
}
export function removeHqFx(song: Song, owner: Owner, node: string): Command[] {
  const patch = hqPatch(song, owner);
  if (!patch?.nodes.some((n) => n.id === node && HQ_FX.includes(n.module.id))) return [];
  // remove_insert heals the wire and removes the node's cables (routing.ts).
  return [{ op: "remove_insert", address: { owner: ownerRefOf(owner), patch: "inserts", node } }];
}
/** The chain's nodes in signal order: from `in` along the wires to `out` (format 2). Nodes off the path are left out. */
export function chainOrder(patch: Patch): string[] {
  const order: string[] = [];
  for (let at = "in", guard = 0; guard <= patch.nodes.length; guard++) {
    const e = patch.edges.find((x) => x.kind === "audio" && x.from.node === at);
    if (!e || e.to.node === "out") break;
    order.push(e.to.node);
    at = e.to.node;
  }
  return order;
}
/**
 * Move an HQ effect past its neighbouring HQ effect in signal order (Lite effects between them keep their order): one
 * `move_insert` onto the wire just after the neighbour (moving later) or just before it (moving earlier).
 */
export function moveHqFx(song: Song, owner: Owner, node: string, direction: -1 | 1): Command[] {
  const patch = hqPatch(song, owner);
  if (!patch) return [];
  const byId = new Map(patch.nodes.map((n) => [n.id, n]));
  const slots = chainOrder(patch).filter((id) => HQ_FX.includes(byId.get(id)?.module.id ?? ""));
  const at = slots.indexOf(node);
  const other = slots[at + direction];
  if (at < 0 || other === undefined) return [];
  const wire = patch.edges.find((e) => e.kind === "audio" && (direction === 1 ? e.from.node === other : e.to.node === other));
  if (!wire) return [];
  return [{ op: "move_insert", address: { owner: ownerRefOf(owner), patch: "inserts", node }, onEdge: wire.id }];
}
