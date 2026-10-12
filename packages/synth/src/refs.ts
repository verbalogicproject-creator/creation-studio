// The reference walker (DK1a, `docs/reviews/how-it-works-2026-10-11.md` §7.5): every place in a
// song where one thing names another by id. Deleting a track or a bus, duplicating, importing a
// `.csp` with new ids and applying a Sound all need the same answer to "what refers to this?",
// so they all ask here. A new id-holding field in the schema must be added here too; the test
// `refs.test.ts` holds a song with one of every reference kind.
import { addressKey, instrumentRoot, type NodeAddress, type OwnerRef } from "./schema/address.ts";
import { modulationNode } from "./engine/modulation.ts";
import { PATCH_IN, PATCH_OUT, type Patch } from "./schema/patch.ts";
import type { Song } from "./schema/song.ts";

/** Something a song can refer to. */
export type Entity =
  | { kind: "channel"; id: string }
  | { kind: "bus"; id: string }
  | { kind: "master" }
  | { kind: "node"; address: NodeAddress }
  | { kind: "shape"; id: string }
  | { kind: "control"; id: string }
  | { kind: "macro"; channel: string; id: string }
  | { kind: "pattern"; id: string };

/** Every kind of reference the schema has. */
export const REF_KINDS = [
  "pattern.notes", "pattern.audioChannel", "pattern.automationShape", "block.pattern",
  "channel.output", "channel.send", "channel.duckFrom", "channel.source", "node.key", "bus.output", "bus.send",
  "connection.source", "connection.target", "connection.targetBus",
  "shape.noteClock", "surface.shapeTile", "node.sourceChannel", "patch.edge", "patch.macroTarget",
] as const;
export type RefKind = (typeof REF_KINDS)[number];

/** One reference: where it sits (`path` into the song, by ids where there are ids) and what it names. */
export type Ref = { kind: RefKind; path: (string | number)[]; to: Entity };

export const entityKey = (e: Entity): string => {
  switch (e.kind) {
    case "master": return "master";
    case "node": return `node:${addressKey(e.address)}`;
    case "macro": return `macro:${e.channel}/${e.id}`;
    default: return `${e.kind}:${e.id}`;
  }
};

/**
 * A cable or insert target names its owner by id only ("master", a channel or a bus). Channels are
 * looked up first, then buses; a channel and a bus sharing an id is refused by `validate.ts` from
 * song format v2.
 */
function ownerOf(song: Song, id: string): OwnerRef {
  if (id === "master") return { kind: "master" };
  if (song.channels.some((c) => c.id === id)) return { kind: "channel", id };
  if (song.buses.some((b) => b.id === id)) return { kind: "bus", id };
  return { kind: "channel", id };
}
const ownerEntity = (o: OwnerRef): Entity => (o.kind === "master" ? { kind: "master" } : { kind: o.kind, id: o.id });

function patchRefs(song: Song, out: Ref[], owner: OwnerRef, slot: "instrument" | "inserts", patch: Patch | undefined, base: (string | number)[]) {
  if (patch === undefined) return;
  const node = (id: string): Entity => ({ kind: "node", address: { owner, patch: slot, node: id } });
  // An edge's ends `in` and `out` are the patch's own, not nodes.
  for (const e of patch.edges) {
    if (e.from.node !== PATCH_IN && e.from.node !== PATCH_OUT) out.push({ kind: "patch.edge", path: [...base, "edges", e.id, "from"], to: node(e.from.node) });
    if (e.to.node !== PATCH_IN && e.to.node !== PATCH_OUT) out.push({ kind: "patch.edge", path: [...base, "edges", e.id, "to"], to: node(e.to.node) });
  }
  for (const m of patch.macros) m.targets.forEach((t, i) => out.push({ kind: "patch.macroTarget", path: [...base, "macros", m.id, "targets", i], to: node(t.target.node) }));
  for (const n of patch.nodes) {
    if (n.key) out.push({ kind: "node.key", path: [...base, "nodes", n.id, "key"], to: n.key.from.kind === "channel" ? { kind: "channel", id: n.key.from.id } : { kind: "bus", id: n.key.from.id } });
    const src = n.state.data?.source_channel;
    if (typeof src === "string" && src !== "") out.push({ kind: "node.sourceChannel", path: [...base, "nodes", n.id, "state", "data", "source_channel"], to: ownerEntity(ownerOf(song, src)) });
  }
}

/** Every reference in the song, in a stable order. */
export function walkRefs(song: Song): Ref[] {
  const out: Ref[] = [];
  for (const p of song.patterns) {
    if (p.kind === "midi") for (const ch of Object.keys(p.notes)) out.push({ kind: "pattern.notes", path: ["patterns", p.id, "notes", ch], to: { kind: "channel", id: ch } });
    else if (p.kind === "audio") out.push({ kind: "pattern.audioChannel", path: ["patterns", p.id, "channel"], to: { kind: "channel", id: p.channel } });
    else out.push({ kind: "pattern.automationShape", path: ["patterns", p.id, "shape"], to: { kind: "shape", id: p.shape } });
  }
  for (const l of song.lanes) for (const b of l.blocks) out.push({ kind: "block.pattern", path: ["lanes", l.id, "blocks", b.id, "pattern"], to: { kind: "pattern", id: b.pattern } });
  for (const c of song.channels) {
    const owner: OwnerRef = { kind: "channel", id: c.id };
    if (c.output !== undefined) out.push({ kind: "channel.output", path: ["channels", c.id, "output"], to: { kind: "bus", id: c.output } });
    c.sends.forEach((s, i) => out.push({ kind: "channel.send", path: ["channels", c.id, "sends", i], to: { kind: "bus", id: s.bus } }));
    if (c.duckFrom !== undefined) out.push({ kind: "channel.duckFrom", path: ["channels", c.id, "duckFrom"], to: { kind: "channel", id: c.duckFrom.channel } });
    if (c.source !== undefined) out.push({ kind: "channel.source", path: ["channels", c.id, "source"], to: { kind: "channel", id: c.source.channel } });
    patchRefs(song, out, owner, "instrument", c.instrument, ["channels", c.id, "instrument"]);
    patchRefs(song, out, owner, "inserts", c.inserts, ["channels", c.id, "inserts"]);
  }
  for (const b of song.buses) {
    if (b.output !== undefined) out.push({ kind: "bus.output", path: ["buses", b.id, "output"], to: { kind: "bus", id: b.output } });
    b.sends.forEach((s, i) => out.push({ kind: "bus.send", path: ["buses", b.id, "sends", i], to: { kind: "bus", id: s.bus } }));
    patchRefs(song, out, { kind: "bus", id: b.id }, "inserts", b.inserts, ["buses", b.id, "inserts"]);
  }
  patchRefs(song, out, { kind: "master" }, "inserts", song.master.inserts, ["master", "inserts"]);

  for (const k of song.connections) {
    const at = (end: "source" | "target") => ["connections", k.id, end];
    const s = k.source;
    switch (s.kind) {
      case "control": out.push({ kind: "connection.source", path: at("source"), to: { kind: "control", id: s.ref } }); break;
      case "macro":
        out.push({ kind: "connection.source", path: at("source"), to: { kind: "channel", id: s.channel } });
        out.push({ kind: "connection.source", path: at("source"), to: { kind: "macro", channel: s.channel, id: s.ref } });
        break;
      case "note": case "meter": out.push({ kind: "connection.source", path: at("source"), to: { kind: "channel", id: s.channel } }); break;
      case "modulator": {
        const mod = modulationNode(song, s.channel, s.ref);
        const owner = mod?.address.owner;
        if (owner) out.push({ kind: "connection.source", path: at("source"), to: owner.kind === "master" ? { kind: "master" } : { kind: owner.kind, id: owner.id } });
        if (mod) out.push({ kind: "connection.source", path: at("source"), to: { kind: "node", address: mod.address } });
        break;
      }
      case "shape": out.push({ kind: "connection.source", path: at("source"), to: { kind: "shape", id: s.ref } }); break;
      case "song": break;
    }
    const t = k.target;
    switch (t.kind) {
      case "instrument": {
        out.push({ kind: "connection.target", path: at("target"), to: { kind: "channel", id: t.channel } });
        const root = instrumentRoot(song.channels.find((c) => c.id === t.channel)?.instrument);
        if (root !== undefined) out.push({ kind: "connection.target", path: at("target"), to: { kind: "node", address: { owner: { kind: "channel", id: t.channel }, patch: "instrument", node: root.id } } });
        break;
      }
      case "insert": {
        const owner = ownerOf(song, t.owner);
        out.push({ kind: "connection.target", path: at("target"), to: ownerEntity(owner) });
        out.push({ kind: "connection.target", path: at("target"), to: { kind: "node", address: modulationNode(song, t.owner, t.node)?.address ?? { owner, patch: "inserts", node: t.node } } });
        break;
      }
      case "strip":
        out.push({ kind: "connection.target", path: at("target"), to: ownerEntity(ownerOf(song, t.owner)) });
        if (t.bus !== undefined) out.push({ kind: "connection.targetBus", path: at("target"), to: { kind: "bus", id: t.bus } });
        break;
      case "macro":
        out.push({ kind: "connection.target", path: at("target"), to: { kind: "channel", id: t.channel } });
        out.push({ kind: "connection.target", path: at("target"), to: { kind: "macro", channel: t.channel, id: t.ref } });
        break;
      case "control": out.push({ kind: "connection.target", path: at("target"), to: { kind: "control", id: t.ref } }); break;
    }
  }
  for (const s of song.shapes) if (s.clock.kind === "note") out.push({ kind: "shape.noteClock", path: ["shapes", s.id, "clock"], to: { kind: "channel", id: s.clock.channel } });
  for (const c of song.surface.controls) if (c.shape !== undefined) out.push({ kind: "surface.shapeTile", path: ["surface", "controls", c.id, "shape"], to: { kind: "shape", id: c.shape } });
  return out;
}

/** The references that name this entity. A channel's or bus's own nodes are separate entities: ask for them too when the owner goes. */
export function refsTo(song: Song, e: Entity): Ref[] {
  const key = entityKey(e);
  return walkRefs(song).filter((r) => entityKey(r.to) === key);
}

/** References to anything the owner holds: the owner itself and every node in its patches. */
export function refsToOwner(song: Song, owner: OwnerRef): Ref[] {
  const ownerK = entityKey(ownerEntity(owner));
  const prefix = `node:${owner.kind === "master" ? "master" : `${owner.kind}:${owner.id}`}/`;
  return walkRefs(song).filter((r) => { const k = entityKey(r.to); return k === ownerK || k.startsWith(prefix); });
}

/** Whether an entity exists in the song. */
export function entityExists(song: Song, e: Entity): boolean {
  switch (e.kind) {
    case "master": return true;
    case "channel": return song.channels.some((c) => c.id === e.id);
    case "bus": return song.buses.some((b) => b.id === e.id);
    case "shape": return song.shapes.some((s) => s.id === e.id);
    case "control": return song.surface.controls.some((c) => c.id === e.id);
    case "pattern": return song.patterns.some((p) => p.id === e.id);
    case "macro": {
      const ch = song.channels.find((c) => c.id === e.channel);
      return ch?.instrument?.macros.some((m) => m.id === e.id) ?? false;
    }
    case "node": {
      const { owner, patch, node } = e.address;
      const p = owner.kind === "master" ? (patch === "inserts" ? song.master.inserts : undefined)
        : owner.kind === "bus" ? (patch === "inserts" ? song.buses.find((b) => b.id === owner.id)?.inserts : undefined)
        : patch === "instrument" ? song.channels.find((c) => c.id === owner.id)?.instrument : song.channels.find((c) => c.id === owner.id)?.inserts;
      return p?.nodes.some((n) => n.id === node) ?? false;
    }
  }
}

/** References whose target is missing: what a delete forgot to clean, or what an import broke. */
export const danglingRefs = (song: Song): Ref[] => walkRefs(song).filter((r) => !entityExists(song, r.to));
