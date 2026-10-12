import { cableJourney } from "../../debug/reporters.ts";
import { applyCommands, type Command, type ConnectionSource, type Song, type WindowState } from "@creation-studio/synth";
import { addCable, entryFor, targetCatalog, type CableResult, type TargetEntry } from "../../pages/Synth/bay.ts";
import { marksOf, type Mark } from "../../pages/Synth/wire.ts";
import { addModulatorCommands, modulatorsOf } from "../../pages/Synth/mods.ts";
import type { SynthStore } from "../../pages/Synth/store.ts";
import { cableSourceChoices } from "../panels/model.ts";
import { sourceAnchor, targetAnchor } from "./anchors.ts";
import { useModules } from "../../pages/Synth/modules.ts";

export type PickedEnd = { kind: "source"; source: ConnectionSource } | { kind: "target"; entry: TargetEntry };
export type PortRole = "source" | "target";
export const pickedAnchor = (song: Song, end: PickedEnd) => end.kind === "source" ? sourceAnchor(end.source) : targetAnchor(song, end.entry.target);
const cache = new WeakMap<Song, { facts: unknown; sources: Map<string, ConnectionSource>; targets: Map<string, TargetEntry>; legality: Map<string, { legal: boolean; reason?: string }> }>();
function catalogue(song: Song) {
  const facts = useModules.getState().facts, hit = cache.get(song);
  if (hit?.facts === facts) return hit;
  const next = {
    facts,
    sources: new Map(cableSourceChoices(song).map((s) => [sourceAnchor(s.source), s.source])),
    targets: new Map(targetCatalog(song).flatMap((e) => { const key = targetAnchor(song, e.target); return key ? [[key, e] as const] : []; })),
    legality: new Map<string, { legal: boolean; reason?: string }>(),
  };
  cache.set(song, next); return next;
}

/** Both directions use the same catalogue and addCable validation, including self-targets and cycles. */
export function portEnd(song: Song, key: string, picked?: PickedEnd, role?: PortRole): PickedEnd | undefined {
  const entries = catalogue(song), source = entries.sources.get(key), entry = entries.targets.get(key);
  if (role === "source") return source ? { kind: "source", source } : undefined;
  if (role === "target") return entry ? { kind: "target", entry } : undefined;
  if (picked?.kind === "source") return entry ? { kind: "target", entry } : source ? { kind: "source", source } : undefined;
  return source ? { kind: "source", source } : entry ? { kind: "target", entry } : undefined;
}
export function connectionCommands(song: Song, a: PickedEnd, b: PickedEnd): CableResult {
  const source = a.kind === "source" ? a.source : b.kind === "source" ? b.source : undefined;
  const target = a.kind === "target" ? a.entry : b.kind === "target" ? b.entry : undefined;
  if (!source || !target) return { problem: source ? "Pick a parameter at the other end." : "Pick a source jack at the other end." };
  const entry = entryFor(targetCatalog(song), target.target);
  if (!entry) return { problem: "That parameter cannot take a cable or is no longer in the song." };
  return addCable(song, source, entry);
}
export function portLegality(song: Song, key: string, picked?: PickedEnd, label = "This parameter", role?: PortRole): { legal: boolean; reason?: string } {
  const end = portEnd(song, key, picked, role);
  if (!end) return { legal: false, reason: `${label} can't take a cable.` };
  if (!picked) return { legal: true };
  const cacheKey = JSON.stringify([picked.kind, pickedAnchor(song, picked), key, role]), entries = catalogue(song);
  const hit = entries.legality.get(cacheKey); if (hit) return hit;
  const result = connectionCommands(song, picked, end);
  const legality = result.commands ? { legal: true } : { legal: false, reason: result.problem };
  entries.legality.set(cacheKey, legality); return legality;
}
export function connectEnds(store: SynthStore, a: PickedEnd, b: PickedEnd): boolean {
  const state = store.getState(), result = connectionCommands(state.song, a, b);
  if (!result.commands) {
    cableJourney(a.kind === "source" ? a.source : b.kind === "source" ? b.source : "Missing source", a.kind === "target" ? a.entry.target : b.kind === "target" ? b.entry.target : "Missing target", false, result.problem);
    store.getState().setNotice(result.problem); return false;
  }
  return submit(store, result, "Connect cable");
}
export function submit(store: SynthStore, result: CableResult, label: string): boolean {
  if (!result.commands) { cableJourney(label, "Marked / picked parameter", false, result.problem); store.getState().setNotice(result.problem); return false; }
  const ok = store.getState().edit(label, result.commands);
  if (!ok) store.getState().setNotice(store.getState().error);
  else store.getState().setNotice(undefined);
  return ok;
}
/** Build against each preceding cable so IDs and prerequisites remain unique. Refuse the whole batch on any gap. */
export function marksCommands(song: Song, source: ConnectionSource, marks: readonly Mark[] = marksOf(song)): CableResult {
  if (!marks.length) return { problem: "Mark a parameter for connection first." };
  let next = song;
  const commands: Command[] = [];
  for (const target of marks) {
    const entry = entryFor(targetCatalog(next), target);
    if (!entry) return { problem: "A marked parameter is no longer available." };
    const result = addCable(next, source, entry);
    if (!result.commands) return result;
    commands.push(...result.commands);
    next = applyCommands(next, result.commands).song;
  }
  return { commands };
}
export const connectMarks = (store: SynthStore, source: ConnectionSource) => submit(store, marksCommands(store.getState().song, source), "Connect marks");

export function focusedChannel(song: Song, windows: readonly WindowState[], focused?: string): string | undefined {
  const ref = windows.find((w) => w.id === focused)?.ref;
  const id = ref?.kind === "channel" ? ref.id : ref?.kind === "node" && ref.address.owner.kind === "channel" ? ref.address.owner.id
    : ref?.kind === "shape" ? (() => { const clock = song.shapes.find((s) => s.id === ref.id)?.clock; return clock?.kind === "note" ? clock.channel : undefined; })() : undefined;
  return song.channels.find((c) => c.id === id && c.instrument)?.id;
}
/** With a picked parameter, creation and cable are submitted together. Otherwise creation alone is one edit. */
export function newModulator(song: Song, channel: string | undefined, kind: "lfo" | "random", picked?: PickedEnd): (CableResult & { source?: ConnectionSource }) {
  if (!channel) return { problem: "Focus a track's instrument or plugin window to add a modulator." };
  const commands = addModulatorCommands(song, channel, kind);
  if (!commands) return { problem: "This track has no instrument patch for a modulator." };
  const next = applyCommands(song, commands).song;
  const before = new Set(modulatorsOf(song).filter((m) => m.channel === channel).map((m) => m.node));
  const source = modulatorsOf(next).find((m) => m.channel === channel && !before.has(m.node))!.source;
  if (picked?.kind === "target") {
    const result = connectionCommands(next, { kind: "source", source }, picked);
    return result.commands ? { commands: [...commands, ...result.commands], source } : result;
  }
  return { commands, source };
}
