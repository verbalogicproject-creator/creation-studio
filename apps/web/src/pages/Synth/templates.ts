// Song templates: what File, New from template offers. Each template builds a whole Song; a new song takes it onto an empty server
// song with one envelope (like the first-run template in sync.ts), so it is a normal new song with one revision.
//   Psy          today's starter: kick, bass, drums, two returns, Lite effects (template.ts)
//   Empty        no tracks, 145 BPM
//   Psy starter  Kick and Psy Bass, each with a home lane and a starter clip, Sync on
//   user ones    "From this song": its tracks, Sounds and sections without notes or audio, kept in the data folder (/api/templates)
import { Song, applyEnvelope, type Command } from "@creation-studio/synth";
import { createSongApi, type SongApi } from "./songApi.ts";
import { defaultUid } from "./store.ts";
import { addTrackCommands, TRACK_MODULES } from "./addtrack.ts";
import { PSY_BASS_PARAMS, psySong, psyTemplate, templateCommands } from "./template.ts";

export type Template = {
  id: string;
  label: string;
  blurb: string;
  /** A user's own template (saved from a song). */
  user?: boolean;
  build(): Song;
};

const blank = (title: string, now: string): Song => Song.parse({ schemaVersion: 2, id: "sketch", title, created: now, updated: now, tempo: [{ beat: 0, bpm: 145 }] });

/** Kick and Psy Bass at 145 BPM: a home lane and a starter clip each (addTrackCommands), the bass with its tempo Sync on. */
export function psyStarter(now: () => string = () => new Date().toISOString()): Song {
  let song = blank("Psy starter", now());
  const bass = TRACK_MODULES.find((m) => m.id === "psybass")!;
  const track = (id: "kick" | "psybass") => {
    const made = addTrackCommands(song, id);
    if (made === undefined) throw new Error(`The ${id} module is not in the track list.`);
    song = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `starter-${id}`, commands: made, source: "ui" }).song;
  };
  track("kick");
  track("psybass");
  const channel = song.channels.find((c) => c.instrument?.nodes[0]?.module.id === "psybass");
  if (channel === undefined) throw new Error("The starter song lost its bass track.");
  song = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "starter-sync", source: "ui", commands: [
    { op: "update", coll: "channels", id: channel.id, patch: { instrument: { nodes: [{ id: "inst", module: { id: bass.id, version: bass.version }, state: { params: { ...PSY_BASS_PARAMS }, data: {} } }], macros: [] } } },
    { op: "set", field: "loop", value: { enabled: true, start: 0, end: 16 } },
  ] }).song;
  return song;
}

export const BUILT_IN_TEMPLATES: readonly Template[] = [
  { id: "psy", label: "Psy", blurb: "Kick, rolling bass and drums with reverb and delay returns, 145 BPM.", build: () => psySong() },
  { id: "empty", label: "Empty", blurb: "No tracks. 145 BPM.", build: () => blank("Untitled", new Date().toISOString()) },
  { id: "psy-starter", label: "Psy starter", blurb: "Kick and Psy Bass, each with its lane and a starter clip, tempo Sync on, 145 BPM.", build: () => psyStarter() },
];

// ---- From this song -------------------------------------------------------------------------------------------------------

/** An asset reference as the song stores it (schema/common.ts AssetRef): an object with an id and a provider. */
const isAssetRef = (v: unknown): boolean => typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as Record<string, unknown>).id === "string" && typeof (v as Record<string, unknown>).provider === "string";
/** The value with every asset reference removed (a sample on a pad, a frozen render): a template keeps no audio. */
export function withoutAssets<T>(value: T): T {
  if (Array.isArray(value)) return value.filter((v) => !isAssetRef(v)).map((v) => withoutAssets(v)) as T;
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).filter(([, v]) => !isAssetRef(v)).map(([k, v]) => [k, withoutAssets(v)])) as T;
  return value;
}

/**
 * The song kept as a template: tempo, meter, key and loop, the master, the returns and groups, every instrument track with its Sound
 * (instrument, inserts, sends, fader), the lanes with their home tracks, empty clips and the sections. No notes, no audio, no assets,
 * no recordings, no cables, macros or shapes (they point into the notes and nodes of this song).
 */
export function songAsTemplate(song: Song, title: string, now: () => string = () => new Date().toISOString()): Song {
  const channels = song.channels.filter((c) => c.kind === "instrument" && c.instrument?.nodes[0]?.module.id !== "oracle");
  const ids = new Set(channels.map((c) => c.id));
  const patterns = song.patterns.filter((p) => p.kind === "midi").map((p) => ({ ...p, notes: {} }));
  const kept = new Set(patterns.map((p) => p.id));
  const stamp = now();
  return Song.parse(withoutAssets({
    schemaVersion: 2, id: "sketch", title, created: stamp, updated: stamp,
    tempo: song.tempo, meter: song.meter, key: song.key, tuningHz: song.tuningHz, swing: song.swing, swingSubdivision: song.swingSubdivision, loop: song.loop, lengthBeats: song.lengthBeats,
    seed: song.seed, sections: song.sections, master: song.master, buses: song.buses,
    channels: channels.map((c) => {
      const { source, duckFrom, frozen: _frozen, ...rest } = c;
      return { ...rest, frozen: null, ...(source && ids.has(source.channel) ? { source } : {}), ...(duckFrom && ids.has(duckFrom.channel) ? { duckFrom } : {}) };
    }),
    patterns,
    lanes: song.lanes.map((l) => ({ ...l, channel: l.channel !== null && ids.has(l.channel) ? l.channel : null, blocks: l.blocks.filter((b) => kept.has(b.pattern)) })),
  }));
}

/** The commands that put a template on an empty song: its settings, sections, returns, tracks, clips and lanes, in one envelope. */
export function templateEnvelopeCommands(song: Song): Command[] {
  return [
    ...templateCommands(song),
    { op: "set", field: "meter", value: song.meter },
    { op: "set", field: "tuningHz", value: song.tuningHz },
    { op: "set", field: "swing", value: song.swing },
    { op: "set", field: "swingSubdivision", value: song.swingSubdivision },
    ...(song.key ? [{ op: "set", field: "key", value: song.key } satisfies Command] : []),
    ...song.sections.map((item): Command => ({ op: "add", coll: "sections", item })),
  ];
}

/** A new song from a template: created empty on the server, the template put on with one envelope. Resolves to the new song's id; open it with the session. */
export async function createFromTemplate(template: Template, opts: { title?: string; api?: SongApi; uid?: () => string } = {}): Promise<string> {
  const api = opts.api ?? createSongApi(), uid = opts.uid ?? defaultUid;
  const song = template.build();
  const title = opts.title ?? song.title;
  const made = await api.create({ title, bpm: song.tempo[0]!.bpm, template: "empty" });
  await api.apply(made.id, { baseRevision: made.revision, idempotencyKey: uid(), commands: templateEnvelopeCommands({ ...song, title }), label: `${template.label} template`, source: "ui" });
  return made.id;
}

// ---- The user's templates (the data folder, /api/templates) -----------------------------------------------------------------

export type SavedTemplate = { id: string; name: string; created: string; song: unknown };
type Fetcher = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
const browserFetch: Fetcher = (input, init) => globalThis.fetch(input, init);
const failure = async (res: Awaited<ReturnType<Fetcher>>): Promise<Error> => {
  const body = await res.json().catch(() => ({})) as { error?: string };
  return new Error(body.error ?? `The studio server answered ${res.status}. Try again.`);
};

export async function userTemplates(fetcher: Fetcher = browserFetch): Promise<Template[]> {
  const res = await fetcher("/api/templates");
  if (!res.ok) throw await failure(res);
  const body = await res.json() as { templates: SavedTemplate[] };
  return body.templates.map((t) => ({ id: t.id, label: t.name, blurb: "Saved from one of your songs: its tracks, Sounds and sections, without notes.", user: true, build: () => Song.parse(t.song) }));
}
/** Keep this song's tracks, Sounds and sections as a template of your own. */
export async function saveSongAsTemplate(song: Song, name: string, fetcher: Fetcher = browserFetch): Promise<SavedTemplate> {
  const title = name.trim();
  if (!title) throw new Error("Give the template a name.");
  const res = await fetcher("/api/templates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: title, song: songAsTemplate(song, title) }) });
  if (!res.ok) throw await failure(res);
  return (await res.json() as { template: SavedTemplate }).template;
}
export async function deleteUserTemplate(id: string, fetcher: Fetcher = browserFetch): Promise<void> {
  const res = await fetcher(`/api/templates/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw await failure(res);
}
