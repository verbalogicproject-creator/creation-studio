// Pure HQ insert edits. Each result belongs to one command envelope and one undo step.
import type { Command, Patch, Song } from "@creation-studio/synth";
import { MASTER, ownerKey, type Owner } from "./fx.ts";

export const HQ_FX: readonly string[] = ["proeq", "profilter"];
export const hqFxLabel = (module: string) => module === "proeq" ? "Pro EQ" : module === "profilter" ? "Pro Filter" : module;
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
function writePatch(song: Song, owner: Owner, inserts: Patch): Command {
  return owner.kind === "master" ? { op: "set", field: "master", value: { ...song.master, inserts } }
    : { op: "update", coll: owner.kind === "channel" ? "channels" : "buses", id: owner.id, patch: { inserts } };
}
export function addHqFx(song: Song, owner: Owner, module: string, version = "0.1.0"): { node: string; commands: Command[] } | undefined {
  const patch = hqPatch(song, owner);
  if (!patch || !HQ_FX.includes(module)) return undefined;
  let id = module;
  for (let i = 2; patch.nodes.some((n) => n.id === id); i++) id = `${module}${i}`;
  const inserts = structuredClone(patch);
  inserts.nodes.push({ id, module: { id: module, version }, state: { params: {}, data: {} }, bypass: false });
  return { node: id, commands: [writePatch(song, owner, inserts)] };
}
export function removeHqFx(song: Song, owner: Owner, node: string): Command[] {
  const patch = hqPatch(song, owner);
  if (!patch?.nodes.some((n) => n.id === node && HQ_FX.includes(n.module.id))) return [];
  const inserts = structuredClone(patch);
  inserts.nodes = inserts.nodes.filter((n) => n.id !== node);
  inserts.edges = inserts.edges.filter((e) => e.from.node !== node && e.to.node !== node);
  inserts.macros = inserts.macros.map((m) => ({ ...m, targets: m.targets.filter((t) => t.target.node !== node) }));
  const commands: Command[] = song.connections.filter((c) => c.target.kind === "insert" && c.target.owner === ownerKey(owner) && c.target.node === node)
    .map((c) => ({ op: "remove", coll: "connections", id: c.id }));
  commands.push(writePatch(song, owner, inserts));
  return commands;
}
/** Swap neighboring HQ slots; intervening Lite effects keep their original positions. */
export function moveHqFx(song: Song, owner: Owner, node: string, direction: -1 | 1): Command[] {
  const patch = hqPatch(song, owner);
  if (!patch) return [];
  const slots = patch.nodes.flatMap((n, i) => HQ_FX.includes(n.module.id) ? [i] : []);
  const at = slots.findIndex((i) => patch.nodes[i]!.id === node);
  const other = slots[at + direction];
  if (at < 0 || other === undefined) return [];
  const inserts = structuredClone(patch);
  const mine = slots[at]!;
  [inserts.nodes[mine], inserts.nodes[other]] = [inserts.nodes[other]!, inserts.nodes[mine]!];
  return [writePatch(song, owner, inserts)];
}
