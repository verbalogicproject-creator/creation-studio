// INV-011 adapter. Channel.frozen belongs to the coordinator's schema lane; until that
// lands, read a local fixture carrying it without changing the song's live patch or notes.
import { z } from "zod";
import { AssetRef } from "./schema/common.ts";
import { Channel as ChannelSchema, type Channel, type Song } from "./schema/song.ts";
import type { Primitive } from "./commands.ts";
import { unroll } from "./unroll.ts";
import { sha256 } from "./hash.ts";

export const FrozenState = z.object({
  asset: AssetRef,
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  endBeat: z.number().finite().positive(),
  seconds: z.number().finite().positive(),
});
export type FrozenState = z.infer<typeof FrozenState>;
export type FreezeChannel = Channel & { frozen?: FrozenState | null };

export function frozenState(channel: Channel | undefined): FrozenState | undefined {
  const parsed = FrozenState.safeParse((channel as FreezeChannel | undefined)?.frozen);
  return parsed.success ? parsed.data : undefined;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/** Audio/key and cable inputs needed to evaluate the channel. */
export function channelFreezeDependencies(song: Song, id: string): Set<string> {
  const deps = new Set([id]);
  for (const sh of song.shapes) if (sh.clock.kind === "note") deps.add(sh.clock.channel);
  for (const dep of deps) {
    const c = song.channels.find((c) => c.id === dep);
    if (!c) throw new Error(`There is no channel ${dep}.`);
    if (c.source) deps.add(c.source.channel);
    if (dep !== id && c.duckFrom?.on !== false && c.duckFrom) deps.add(c.duckFrom.channel);
    for (const n of [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]) {
      if (n.key?.from.kind === "channel") deps.add(n.key.from.id);
      if (n.key?.from.kind === "bus") song.channels.forEach((c) => deps.add(c.id));
      if (typeof n.state.data.source_channel === "string" && n.state.data.source_channel) deps.add(n.state.data.source_channel);
    }
    for (const k of song.connections) {
      const t = k.target;
      if (!k.on || !(t.kind === "instrument" && t.channel === dep || t.kind === "insert" && t.owner === dep || t.kind === "control" || t.kind === "macro")) continue;
      if ("channel" in k.source) deps.add(k.source.channel);
    }
  }
  return deps;
}

const hashes = new WeakMap<Song, Map<string, string>>();
/** Patch, notes, placement, clocks and upstream inputs. Own mix controls stay live. */
export function channelFreezeHash(song: Song, id: string): string {
  const hit = hashes.get(song)?.get(id);
  if (hit) return hit;
  const deps = channelFreezeDependencies(song, id);
  const patterns = song.patterns.flatMap<Song["patterns"][number]>((p) => p.kind === "midi"
    ? Object.keys(p.notes).some((ch) => deps.has(ch)) ? [{ ...p, notes: Object.fromEntries(Object.entries(p.notes).filter(([ch]) => deps.has(ch))) }] : []
    : p.kind === "automation" || p.kind === "audio" && deps.has(p.channel) ? [p] : []);
  const used = new Set(patterns.map((p) => p.id));
  const connections = song.connections.filter((k) => k.target.kind !== "strip" || deps.has(k.target.owner) && k.target.owner !== id);
  // G01 (LABS §118): a MIDI control cabled in renders offline at its saved value, so the value belongs to the identity. Only the
  // value: a new device, channel or CC for the same control changes nothing heard. Absent when no cable reads one, so older freezes keep their hash.
  const midiRefs = new Set(connections.flatMap((k) => k.on && k.source.kind === "midi" ? [k.source.ref] : []));
  const midi = song.midi.controls.filter((m) => midiRefs.has(m.id)).map((m) => ({ id: m.id, value: m.value }));
  const hash = sha256(canonical({
    version: 1, seed: song.seed, tempo: song.tempo, meter: song.meter, tuningHz: song.tuningHz,
    swing: song.swing, swingSubdivision: song.swingSubdivision, endBeat: unroll(song).endBeat,
    sections: song.sections, channels: song.channels.filter((c) => deps.has(c.id)).map((c) => ({
      id: c.id, kind: c.kind, instrument: c.instrument, inserts: c.inserts, source: c.source,
      ...(c.id === id ? {} : { volDb: c.volDb, pan: c.pan, mute: c.mute, solo: c.solo, duckFrom: c.duckFrom, sends: c.sends, output: c.output }),
    })), patterns, lanes: song.lanes.map((l) => ({ muted: l.muted, blocks: l.blocks.filter((b) => used.has(b.pattern)) })),
    connections, shapes: song.shapes, surface: song.surface, macros: song.macros, ...(midi.length ? { midi } : {}),
    padRouting: song.channels.filter((c) => c.source && deps.has(c.source.channel)).map((c) => ({ id: c.id, source: c.source })),
    ...(deps.size > 1 ? { buses: song.buses } : {}),
    ...(deps.size > 1 ? { solo: song.channels.map((c) => [c.id, c.solo]) } : {}),
  }));
  const cache = hashes.get(song) ?? new Map<string, string>(); cache.set(id, hash); hashes.set(song, cache);
  return hash;
}

export function freezeStatus(song: Song, id: string): "live" | "frozen" | "stale" {
  const c = song.channels.find((c) => c.id === id);
  if (!(c as FreezeChannel | undefined)?.frozen) return "live";
  const state = frozenState(c);
  return state && state.hash === channelFreezeHash(song, id) ? "frozen" : "stale";
}

export function freezeProblem(song: Song, id: string): string | undefined {
  const c = song.channels.find((c) => c.id === id);
  if (!c) return "There is no such track.";
  if (c.kind === "audio") return "This track already plays audio.";
  if (song.channels.some((c) => c.source?.channel === id)) return "Return this kit's pad strips to the kit before freezing it.";
  if (song.connections.some((k) => k.on && "channel" in k.source && k.source.channel === id &&
    (k.source.kind === "note" || k.source.kind === "modulator") &&
    !(k.target.kind === "instrument" && k.target.channel === id || k.target.kind === "insert" && k.target.owner === id))) return "This track drives another port from its notes or modulators. Disconnect that cable before freezing.";
  return undefined;
}

/** One ordinary update envelope: its inverse restores the complete frozen state. Null survives JSON undo/replay. */
export const setFreezeCommand = (id: string, state: FrozenState | null): Primitive => ({ op: "update", coll: "channels", id, patch: { frozen: state } });

/** Refuse a schema that would silently discard the new field. No alternative write path. */
export const freezeSchemaReady = (): boolean => "frozen" in ChannelSchema.shape;
