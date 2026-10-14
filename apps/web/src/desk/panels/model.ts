import { instrumentRoot, type ConnectionSource, type ConnectionTarget, type NodeAddress, type Song, type WindowRef } from "@creation-studio/synth";
import { sourceKey, sourceName } from "../../pages/Synth/bay.ts";
import { macrosOf } from "../../pages/Synth/macros.ts";
import { modulatorsOf } from "../../pages/Synth/mods.ts";

export type CableSourceChoice = { id: string; label: string; source: ConnectionSource; home?: string };

/** The durable reference a Shape window carries, rather than a phone-sheet callback. */
export const shapeWindowRef = (id: string): WindowRef => ({ kind: "shape", id });

/** The desk gets wider in whole control columns, never by scaling a phone grid. */
export const macroColumns = (width: number): number => Math.max(4, Math.min(8, Math.floor(Math.max(0, width - 32) / 96)));

/** The plugin that owns a cable target, when the target is a module parameter. */
export function cableTargetAddress(song: Song, target: ConnectionTarget): NodeAddress | undefined {
  if (target.kind === "instrument") {
    const channel = song.channels.find((candidate) => candidate.id === target.channel);
    const node = instrumentRoot(channel?.instrument);
    return node === undefined ? undefined : { owner: { kind: "channel", id: target.channel }, patch: "instrument", node: node.id };
  }
  if (target.kind !== "insert") return undefined;
  const mod = modulatorsOf(song).find((m) => m.channel === target.owner && m.node === target.node);
  if (mod) return mod.address;
  if (target.owner === "master") return song.master.inserts.nodes.some((node) => node.id === target.node)
    ? { owner: { kind: "master" }, patch: "inserts", node: target.node }
    : undefined;
  const channel = song.channels.find((candidate) => candidate.id === target.owner);
  if (channel?.inserts.nodes.some((node) => node.id === target.node)) return { owner: { kind: "channel", id: channel.id }, patch: "inserts", node: target.node };
  const bus = song.buses.find((candidate) => candidate.id === target.owner);
  return bus?.inserts.nodes.some((node) => node.id === target.node)
    ? { owner: { kind: "bus", id: bus.id }, patch: "inserts", node: target.node }
    : undefined;
}

/** Every source the Cables window can inspect or use to begin a new cable. */
export function cableSourceChoices(song: Song): CableSourceChoice[] {
  const choices = new Map<string, CableSourceChoice>();
  const add = (source: ConnectionSource, home?: string) => {
    const id = sourceKey(source);
    if (!choices.has(id)) choices.set(id, { id, label: sourceName(song, source), source, ...(home === undefined ? {} : { home }) });
  };
  for (const control of song.surface.controls) if (control.type !== "shape") {
    add({ kind: "control", ref: control.id });
    if (control.type === "xy") add({ kind: "control", ref: control.id, axis: "y" });
  }
  for (const control of song.midi.controls) add({ kind: "midi", ref: control.id });
  for (const channel of song.channels) {
    if (channel.instrument !== undefined) for (const macro of macrosOf(song, channel.id)) add({ kind: "macro", channel: channel.id, ref: macro.id }, channel.id);
    for (const modulator of modulatorsOf(song).filter((candidate) => candidate.channel === channel.id)) add(modulator.source, channel.id);
    for (const ref of ["velocity", "pitch", "accent", "accent_build"] as const) add({ kind: "note", channel: channel.id, ref }, channel.id);
    for (const ref of ["level", "reduction"] as const) add({ kind: "meter", channel: channel.id, ref }, channel.id);
  }
  for (const shape of song.shapes) {
    const home = shape.clock.kind === "note" ? shape.clock.channel : undefined;
    for (const layer of shape.layers) {
      add({ kind: "shape", ref: shape.id, layer: layer.id, axis: "y" }, home);
      if (layer.z !== undefined) add({ kind: "shape", ref: shape.id, layer: layer.id, axis: "z" }, home);
    }
  }
  for (const ref of ["section", "bar", "beat"] as const) add({ kind: "song", ref });
  for (const modulator of modulatorsOf(song)) add(modulator.source, modulator.channel);
  for (const cable of song.connections) add(cable.source, cable.source.kind === "macro" || cable.source.kind === "modulator" || cable.source.kind === "note" || cable.source.kind === "meter" ? cable.source.channel : undefined);
  return [...choices.values()];
}
