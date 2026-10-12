// Sounds on the page: presets. A Sound is an instrument with its parameters and data (a Drum Kit's pads, a Sample Synth's sample) and,
// where it carries them, the track's effects, sends, duck and CABLES (packages/synth schema/sound.ts). Factory Sounds ship with the app; the
// user's live in the data folder and show in every song (apps/server/src/sounds.ts). Pure here, except the small store that fetches them.
//
// CABLES. The macro and note cables of the track (a note cable reads the notes played on the track: accent, accent build) (rows of `song.connections` from one of its macros to something on the same track: its instrument, its other
// macros, its inserts) travel in `Sound.connections` as whole rows. Load adds them back with fresh ids, pointed at the track the Sound is loaded on, IN THE
// SAME ENVELOPE as `apply_sound`, and removes the cables the old sound had, so one undo restores both. A cable to a strip (volume, pan, a send) or from a
// control belongs to the song, not the Sound. Sounds saved before the field existed carry the same cables in `Sound.macros[].targets` (node "inst",
// "macro", or an insert's node id): Load still reads that form; a Sound with both uses `connections` only.
//
// THE CHIP. Nothing records which Sound is loaded (it would go stale at the first knob turn, an undo or a reload): the chip asks whether the track's
// instrument IS one of the module's Sounds (same parameters, with defaults filled in, and the same data), and says Custom when it is not.
import type { Command, Connection, ConnectionTarget, Macro, Song, Sound } from "@creation-studio/synth";
import { create } from "zustand";
import { headNode, insertsOf } from "./params.ts";
import { moduleFacts, paramDefault, type ModuleFacts } from "./modules.ts";
import { macrosOf } from "./macros.ts";

// ---------- the list ----------

type SoundsState = { list: Sound[]; status: "idle" | "loading" | "ready" | "error"; error: string | undefined };
export const useSounds = create<SoundsState>()(() => ({ list: [], status: "idle", error: undefined }));

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
const real: Fetcher = (u, i) => fetch(u, i);
const problemOf = async (res: Response) => ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`;

/** Fetch every Sound (factory and the user's) once; `force` asks again (after a save or a delete). Never throws: a failure is kept in `error`. */
export async function loadSounds(force = false, fetcher: Fetcher = real): Promise<void> {
  const s = useSounds.getState();
  if (!force && (s.status === "ready" || s.status === "loading")) return;
  useSounds.setState({ status: "loading", error: undefined });
  try {
    const res = await fetcher("/api/sounds");
    if (!res.ok) throw new Error(await problemOf(res));
    useSounds.setState({ list: ((await res.json()) as { sounds: Sound[] }).sounds, status: "ready" });
  } catch (e) {
    useSounds.setState({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

/** Save a Sound as the user's. Returns the saved Sound, or the sentence for why not. */
export async function saveUserSound(body: SoundDraft, fetcher: Fetcher = real): Promise<{ sound: Sound } | { problem: string }> {
  try {
    const res = await fetcher("/api/sounds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return { problem: await problemOf(res) };
    const { sound } = (await res.json()) as { sound: Sound };
    useSounds.setState((s) => ({ list: [...s.list.filter((x) => x.id !== sound.id), sound] }));
    return { sound };
  } catch (e) {
    return { problem: `The studio server could not be reached (${e instanceof Error ? e.message : String(e)}).` };
  }
}

export async function deleteUserSound(id: string, fetcher: Fetcher = real): Promise<string | undefined> {
  try {
    const res = await fetcher(`/api/sounds/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) return await problemOf(res);
    useSounds.setState((s) => ({ list: s.list.filter((x) => x.id !== id) }));
    return undefined;
  } catch (e) {
    return `The studio server could not be reached (${e instanceof Error ? e.message : String(e)}).`;
  }
}

export async function editUserSound(id: string, patch: { name?: string; tags?: string[] }, fetcher: Fetcher = real): Promise<string | undefined> {
  try {
    const res = await fetcher(`/api/sounds/${encodeURIComponent(id)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
    if (!res.ok) return await problemOf(res);
    const { sound } = (await res.json()) as { sound: Sound };
    useSounds.setState((s) => ({ list: s.list.map((x) => (x.id === id ? sound : x)) }));
    return undefined;
  } catch (e) {
    return `The studio server could not be reached (${e instanceof Error ? e.message : String(e)}).`;
  }
}

// ---------- the settings ----------

const PREF_KEY = "creation-studio.synth.open-on-presets";
const readPref = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(PREF_KEY) !== "0";
  } catch {
    return true;
  }
};
/** "Open panels on presets" (default on), and the channels whose panel already opened this session. */
export const usePresetPrefs = create<{ openOnPresets: boolean; opened: string[] }>()(() => ({ openOnPresets: readPref(), opened: [] }));
export function setOpenOnPresets(on: boolean) {
  usePresetPrefs.setState({ openOnPresets: on });
  try {
    globalThis.localStorage?.setItem(PREF_KEY, on ? "1" : "0");
  } catch {
    /* the setting holds for this page only */
  }
}
export const markOpened = (channelId: string) => usePresetPrefs.setState((s) => (s.opened.includes(channelId) ? s : { opened: [...s.opened, channelId] }));

/** Should this panel open on its Sound sheet: the setting is on, it is the first time this session, and the track is not any Sound yet. */
export const shouldOpenOnPresets = (prefs: { openOnPresets: boolean; opened: readonly string[] }, channelId: string, matched: boolean): boolean => prefs.openOnPresets && !prefs.opened.includes(channelId) && !matched;

// ---------- which Sound is this? ----------

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x !== null && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** Does the track's instrument equal this Sound: every parameter the same (a missing one is the module's default), and the Sound's data the same? */
export function isSound(song: Song, channelId: string, sound: Sound, facts?: ModuleFacts): boolean {
  const channel = song.channels.find((c) => c.id === channelId);
  const node = channel === undefined ? undefined : headNode(channel);
  if (node === undefined || node.module.id !== sound.module.id) return false;
  const defaultOf = (name: string) => facts?.parameters.find((p) => p.name === name)?.default ?? paramDefault(sound.module.id, name);
  for (const name of new Set([...Object.keys(node.state.params), ...Object.keys(sound.params)])) {
    const a = node.state.params[name] ?? defaultOf(name), b = sound.params[name] ?? defaultOf(name);
    if (a === undefined || b === undefined ? a !== b : Math.abs(a - b) > 1e-9) return false;
  }
  for (const [k, v] of Object.entries(sound.data ?? {})) if (stable(node.state.data[k]) !== stable(v)) return false;
  return true;
}

/** The module's Sound the track is, or undefined. */
export const matchSound = (song: Song, channelId: string, sounds: readonly Sound[], facts?: ModuleFacts): Sound | undefined => sounds.find((s) => isSound(song, channelId, s, facts));

/** The chip's words: the Sound's name, or Custom. */
export const chipLabel = (matched: Sound | undefined): string => (matched === undefined ? "Custom" : matched.name);

/** Sounds of one module that match a search (name, tags, description) and have every chosen tag. */
export function filterSounds(list: readonly Sound[], moduleId: string, query: string, tags: readonly string[]): Sound[] {
  const q = query.trim().toLowerCase();
  return list
    .filter((s) => s.module.id === moduleId)
    .filter((s) => tags.every((t) => s.tags.includes(t)))
    .filter((s) => q === "" || [s.name, s.description ?? "", ...s.tags].some((x) => x.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.origin === "factory") - Number(a.origin === "factory"));
}

/** Every tag the module's Sounds have, most used first. */
export function tagsOf(list: readonly Sound[], moduleId: string): string[] {
  const n = new Map<string, number>();
  for (const s of list) if (s.module.id === moduleId) for (const t of s.tags) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([t]) => t);
}

/** The note "play a note" plays on each module (a kick's, a bass's, the drum kit's first pad, the sampler's root). */
export const previewNote = (moduleId: string): number => (moduleId === "samplesynth" ? 60 : moduleId === "drumkit" ? 36 : 36);

// ---------- cables in a Sound ----------

const INST = "inst";
const MACRO = "macro";

/** The cables of a track's macros that stay on the track: to its instrument, its other macros, and (when the effects travel) its inserts. */
export function trackCables(song: Song, channelId: string, withEffects: boolean): Connection[] {
  const insertIds = new Set((insertsOf(song, channelId)?.nodes ?? []).map((n) => n.id));
  return song.connections.filter((c) => {
    if (!c.on || (c.source.kind !== "macro" && c.source.kind !== "note") || c.source.channel !== channelId) return false;
    const t = c.target;
    return (t.kind === "instrument" && t.channel === channelId) || (t.kind === "macro" && t.channel === channelId) || (withEffects && t.kind === "insert" && t.owner === channelId && insertIds.has(t.node));
  });
}


export type SoundDraft = Omit<Sound, "id" | "origin" | "created" | "schemaVersion"> & { schemaVersion?: 1 };

/**
 * What saving the track's sound as a Sound makes: the instrument (module, parameters, data), and with effects also its inserts, sends and duck.
 * The macros, with their cables, go with it whenever the track has macros or cables. A sample's licence travels as the Sound's.
 */
export function soundFromChannel(song: Song, channelId: string, o: { name: string; tags?: string[]; withEffects: boolean; description?: string }): SoundDraft | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  const node = channel === undefined ? undefined : headNode(channel);
  if (channel === undefined || node === undefined) return undefined;
  const { colour: _c, connectionExtras: _e, ...data } = structuredClone(node.state.data) as Record<string, unknown>;
  const cables = trackCables(song, channelId, o.withEffects);
  const macros: Macro[] | undefined = cables.some((c) => c.source.kind === "macro") || (channel.instrument?.macros.length ?? 0) > 0 ? macrosOf(song, channelId).map((m) => ({ id: m.id, name: m.name, value: m.value, targets: [] })) : undefined;
  const licence = ((data.sample as { licence?: string } | undefined)?.licence ?? (data.pads as { asset?: { licence?: string } }[] | undefined)?.find((p) => p?.asset?.licence !== undefined)?.asset?.licence);
  return {
    name: o.name.trim().slice(0, 80),
    module: { id: node.module.id, version: node.module.version },
    params: { ...node.state.params },
    ...(Object.keys(data).length > 0 ? { data } : {}),
    ...(o.withEffects && channel.inserts.nodes.length > 0 ? { inserts: structuredClone(channel.inserts) } : {}),
    ...(o.withEffects && channel.sends.length > 0 ? { sends: structuredClone(channel.sends) } : {}),
    ...(o.withEffects && channel.duckFrom !== undefined ? { duckFrom: structuredClone(channel.duckFrom) } : {}),
    ...(macros === undefined ? {} : { macros }),
    ...(cables.length === 0 ? {} : { connections: cables.map((c) => structuredClone(c)) }),
    tags: (o.tags ?? []).map((t) => t.trim()).filter((t) => t !== "").slice(0, 12),
    ...(licence === undefined ? {} : { licence }),
    ...(o.description === undefined || o.description.trim() === "" ? {} : { description: o.description.trim().slice(0, 400) }),
  };
}

/**
 * Load a Sound on a track: `apply_sound` (ONE command: the instrument, and the inserts, sends, duck and macros the Sound carries) and, in the same
 * envelope, the cables: the old sound's macro cables that stay on the track are removed, the Sound's are added as fresh rows. Cables that would point at
 * an insert or a macro the new sound does not have are dropped too (the validator would refuse them). undefined for a channel with no instrument.
 */
export function loadSoundCommands(song: Song, channelId: string, sound: Sound): Command[] | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel?.instrument === undefined || channel.kind !== "instrument") return undefined;
  const carried = sound.macros;
  const rows = cablesOfSound(sound, channelId);
  const apply: Command = { op: "apply_sound", channel: channelId, sound: { ...sound, ...(carried === undefined ? {} : { macros: carried.map((m) => ({ ...m, targets: [] })) }), connections: undefined } };
  const insertIds = new Set((sound.inserts ?? channel.inserts).nodes.map((n) => n.id));
  const macroIds = new Set((carried ?? (channel.instrument.macros.length > 0 ? channel.instrument.macros : macrosOf(song, channelId))).map((m) => m.id));
  // The Sound speaks for the track's cables when it carries macros or cables: the old sound's go.
  const speaks = carried !== undefined || sound.connections !== undefined;
  const drop = new Set<string>();
  for (const c of song.connections) {
    const s = c.source, t = c.target;
    // A Sound that brings modulators replaces the track's, so cables from the old ones go too.
    if (sound.modulators !== undefined && s.kind === "modulator" && s.channel === channelId) drop.add(c.id);
    const inOld = (s.kind === "macro" || s.kind === "note") && s.channel === channelId && ((t.kind === "instrument" && t.channel === channelId) || (t.kind === "macro" && t.channel === channelId) || (t.kind === "insert" && t.owner === channelId));
    if (speaks && inOld) drop.add(c.id);
    if (t.kind === "insert" && t.owner === channelId && !insertIds.has(t.node)) drop.add(c.id);
    if (s.kind === "macro" && s.channel === channelId && !macroIds.has(s.ref)) drop.add(c.id);
    if (t.kind === "macro" && t.channel === channelId && !macroIds.has(t.ref)) drop.add(c.id);
  }
  const commands: Command[] = [...[...drop].map((id): Command => ({ op: "remove", coll: "connections", id })), apply];
  const taken = new Set(song.connections.map((c) => c.id));
  let n = song.connections.length;
  const fresh = () => {
    let id: string;
    do id = `cable${++n}`; while (taken.has(id));
    taken.add(id);
    return id;
  };
  for (const row of rows) {
    // A cable to a macro or an insert the new sound does not have could not be valid: leave it out.
    const t = row.target;
    if (t.kind === "macro" && !macroIds.has(t.ref)) continue;
    if (t.kind === "insert" && !insertIds.has(t.node)) continue;
    if (row.source.kind === "macro" && !macroIds.has(row.source.ref)) continue;
    commands.push({ op: "add", coll: "connections", item: { ...row, id: fresh() } });
  }
  return commands;
}

/**
 * The cables a Sound carries, as rows for THIS track: `Sound.connections` (whatever track they were saved on is replaced by this one), or, for a Sound saved before the field
 * existed, the targets of its macros turned into rows (node "inst" is the instrument, "macro" another macro, any other node an insert).
 */
export function cablesOfSound(sound: Sound, channelId: string): Connection[] {
  const here = (c: Connection): Connection => {
    const source = c.source.kind === "macro" || c.source.kind === "note" || c.source.kind === "modulator" ? { ...c.source, channel: channelId } : c.source;
    const t = c.target;
    const target: ConnectionTarget = t.kind === "instrument" ? { ...t, channel: channelId } : t.kind === "macro" ? { ...t, channel: channelId } : t.kind === "insert" ? { ...t, owner: channelId } : t;
    return { ...c, source, target };
  };
  // A Sound's cables come from its macros, the notes, or its own modulators (only those it carries: a cable from a modulator
  // the Sound does not bring would name nothing on the new track).
  const own = new Set((sound.modulators ?? []).map((m) => m.id));
  if (sound.connections !== undefined) return sound.connections.filter((c) => c.source.kind === "macro" || c.source.kind === "note" || (c.source.kind === "modulator" && own.has(c.source.ref))).map(here);
  const out: Connection[] = [];
  for (const m of sound.macros ?? []) {
    for (const t of m.targets) {
      const target: ConnectionTarget = t.target.node === MACRO ? { kind: "macro", channel: channelId, ref: t.target.param } : t.target.node === INST ? { kind: "instrument", channel: channelId, param: t.target.param } : { kind: "insert", owner: channelId, node: t.target.node, param: t.target.param };
      out.push({ id: "old", source: { kind: "macro", channel: channelId, ref: m.id }, target, min: t.min, max: t.max, curve: t.curve, mode: t.mode, depth: t.depth, invert: t.invert, smoothMs: 0, on: true });
    }
  }
  return out;
}

// ---------- the sample's root ----------

export type RootFound = { midi: number; confidence: number; pitched: boolean };
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** 60 is C4. */
export const midiName = (n: number): string => `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;

/** Write a detected root (and how sure it is) into the Sample Synth's data: ONE command. undefined when the track has no sample. */
export function rootCommand(song: Song, channelId: string, found: RootFound): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  const node = channel === undefined ? undefined : headNode(channel);
  if (channel?.instrument === undefined || node === undefined || node.state.data.sample === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  // Write onto the instrument root found above (a modulator may sit at nodes[0]).
  const target = instrument.nodes.find((n) => n.id === node.id)!;
  target.state = { ...target.state, data: { ...target.state.data, root: Math.max(0, Math.min(127, Math.round(found.midi))), rootConfidence: found.confidence, pitched: found.pitched } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

/** The facts of a module, for callers that only have an id. */
export const factsOf = (moduleId: string) => moduleFacts(moduleId);
