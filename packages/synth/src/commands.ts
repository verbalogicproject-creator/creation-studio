// Commands are the only way to change a song. The UI, undo, the CLI, MCP and AI proposals all
// send the same envelope: {baseRevision, idempotencyKey, commands}. Domain commands (split a
// note, quantise, commit a take) compile to four primitives (set, add, remove, update), and
// every primitive records its inverse, so undo is just another command batch.
import { z } from "zod";
import { AssetRef, Beats, Duration, Id, snapBeat } from "./schema/common.ts";
import { ClipFade, Note, type Block, type Pattern, type Song } from "./schema/song.ts";
import { Sound } from "./schema/sound.ts";
import { validateSong, type Problem } from "./validate.ts";
import { expandRouting, RoutingCommand, RoutingError } from "./routing.ts";
import { chainPatch } from "./schema/upgrade.ts";
import { bpmAt } from "./time.ts";

// ---------- primitives ----------

/** Song fields a `set` may replace. */
const SETTABLE = ["title", "tempo", "meter", "key", "tuningHz", "swing", "swingSubdivision", "loop", "lengthBeats", "seed", "master", "surface"] as const;

/**
 * Collections: top level ("patterns"), inside an item ("lanes/L1/blocks", "oracle/lead/cells"), or a pattern's notes
 * for one channel ("patterns/P1/notes/bass").
 */
const COLLECTION = /^(sections|patterns|lanes|channels|buses|takes|analyses|macros|connections|shapes|surface\/controls|midi\/controls|midi\/links|oracle)(\/[A-Za-z0-9._:-]+\/(blocks|cells|rows|scenes))?$|^patterns\/[A-Za-z0-9._:-]+\/notes\/[A-Za-z0-9._:-]+$/;
const Coll = z.string().regex(COLLECTION, "unknown collection path");
const Item = z.record(z.unknown()).and(z.object({ id: Id }));

export const Primitive = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set"), field: z.enum(SETTABLE), value: z.unknown() }),
  z.object({ op: z.literal("add"), coll: Coll, item: Item, index: z.number().int().min(0).optional() }),
  z.object({ op: z.literal("remove"), coll: Coll, id: Id }),
  z.object({ op: z.literal("update"), coll: Coll, id: Id, patch: z.record(z.unknown()) }),
]);
export type Primitive = z.infer<typeof Primitive>;

// ---------- domain commands ----------

const NoteRef = { pattern: Id, channel: Id };
/** Stems a separator returns, in track order (Demucs htdemucs: four stems, or vocals and the rest). */
export const STEM_ROLES = ["drums", "bass", "other", "vocals", "no_vocals"] as const;
const STEM_NAMES: Record<(typeof STEM_ROLES)[number], string> = { drums: "Drums", bass: "Bass", other: "Other", vocals: "Vocals", no_vocals: "No vocals" };
export const DomainCommand = z.discriminatedUnion("op", [
  z.object({ op: z.literal("transpose_pattern"), ...NoteRef, semitones: z.number().int().min(-48).max(48), ids: z.array(Id).optional() }),
  z.object({ op: z.literal("quantize_notes"), ...NoteRef, grid: z.number().positive(), strength: z.number().min(0).max(1).default(1), lengths: z.boolean().default(false), ids: z.array(Id).optional() }),
  z.object({ op: z.literal("split_note"), ...NoteRef, id: Id, at: z.number(), newId: Id }),
  z.object({ op: z.literal("merge_notes"), ...NoteRef, ids: z.array(Id).min(2) }),
  z.object({ op: z.literal("update_notes"), ...NoteRef, notes: z.array(z.object({ id: Id }).passthrough()) }),
  z.object({
    op: z.literal("commit_take_as_pattern"),
    take: Id.optional(),
    analysis: Id.optional(),
    pattern: z.object({ id: Id, name: z.string(), lengthBeats: z.number().positive() }),
    channel: Id,
    notes: z.array(Note),
    placement: z.object({ lane: Id, block: Id, start: z.number().min(0) }).optional(),
  }),
  /**
   * Copy a block's pattern so it can be edited on its own. On an automation clip the curve is copied too (shape
   * `<newPattern>-shape`) with every cable it drives (`<newPattern>-c<n>`), so editing the copy never changes the others. One undo step.
   */
  z.object({ op: z.literal("make_unique"), lane: Id, block: Id, newPattern: Id }),
  /** Split a clip longer than its pattern into one clip per repeat (the first keeps its id and fade-in, the last its fade-out, all the gain; a fade longer than its piece is shortened, as Slice does). Otherwise what plays is unchanged. One undo step. */
  z.object({ op: z.literal("split_into_repeats"), lane: Id, block: Id, idPrefix: Id }),
  /** Split every clip longer than its pattern, on every lane (or only `lanes`), into one clip per repeat, as split_into_repeats does for one. One undo step. */
  z.object({ op: z.literal("split_all_into_repeats"), lanes: z.array(Id).optional(), idPrefix: Id }),
  /** Mute or unmute notes: a muted note stays in the pattern and the editors but never plays or exports. One undo step. */
  z.object({ op: z.literal("set_notes_muted"), ...NoteRef, ids: z.array(Id).min(1).max(4096), muted: z.boolean() }),
  /**
   * DAW Wave 1 (2026-10-14): a new, empty notes clip for one track at `start` on `lane` (made, with the track as its home, if
   * missing). The pattern is named after the track ("Kick 2") and is one bar long unless `lengthBeats` says otherwise. An
   * existing empty lane with no home takes the track as its home. One undo step.
   */
  z.object({ op: z.literal("new_clip"), channel: Id, lane: Id, start: Beats, pattern: Id, block: Id, lengthBeats: z.number().positive().max(4096).optional() }),
  /** Set or clear a lane's home track (a hint for the desk: header, open-instrument button, the track new clips are made for). Playback is unchanged. */
  z.object({ op: z.literal("set_lane_channel"), lane: Id, channel: Id.nullable() }),
  /** Set an audio clip's gain (dB) and fades (beats and curve); null removes one. The two fades never overlap: together they fit the clip. One undo step. */
  z.object({ op: z.literal("set_clip_fades"), lane: Id, block: Id, gainDb: z.number().min(-60).max(12).nullable().optional(), fadeIn: ClipFade.nullable().optional(), fadeOut: ClipFade.nullable().optional() }),
  /**
   * One clip per track from a block whose pattern plays several tracks: each track's notes become their own pattern
   * ("<pattern> · <track>", id `<idPrefix>-<n>`) placed with the block's start, length and offset on that track's home lane,
   * or on a new lane after the source when the home lane is missing or busy there, as one clip per repeat of the pattern.
   * The source block goes; the source pattern stays for other blocks. What plays is unchanged. One undo step.
   */
  z.object({ op: z.literal("split_pattern_by_channel"), lane: Id, block: Id, idPrefix: Id }),
  /** Load a Sound (preset) onto a channel: the instrument, and the inserts, sends, duck and macros the Sound carries. One undo step. */
  z.object({ op: z.literal("apply_sound"), channel: Id, sound: Sound }),
  /**
   * Oracle C1 "Split stems": put stems of an audio block on their own tracks, under the source lane. Each stem gets an
   * audio channel, a copy of the source pattern playing the stem asset (same trim, loop and stretch) and a lane with a
   * copy of the block (same start, length, offset). Ids are `<idPrefix>-<stem>` (channel), `-p` (pattern), `-l` (lane),
   * `-b` (block). `muteOriginal` mutes the source block, so the stems replace it. One undo step.
   */
  /**
   * Oracle C2: a recorded take of the grid. Each launch (a cell playing from `start` for `length` beats, `offset` beats into
   * its loop, transposed by `semitones` in the keys mode) becomes an audio block on the row's audio track ("<oracle>-<row>",
   * made on first use), on a lane of that track where it fits, or a new lane. The recorder splits launches at the loop end
   * itself. Patterns are reused when the same audio already has one. Ids are `<idPrefix>-p<n>`, `-l<n>`, `-b<n>`. One undo step.
   */
  z.object({ op: z.literal("commit_oracle_take"), oracle: Id, idPrefix: Id, launches: z.array(z.object({ cell: Id, start: Beats, length: Duration, offset: Beats.default(0), semitones: z.number().int().min(-24).max(24).default(0) })).min(1).max(512) }),
  z.object({ op: z.literal("place_stems"), lane: Id, block: Id, stems: z.record(z.enum(STEM_ROLES), AssetRef).refine((s) => Object.keys(s).length > 0, "no stems"), idPrefix: Id, muteOriginal: z.boolean().default(true) }),
  /** Cut every clip that crosses the start or end of a time range (all lanes, or `lanes`; only `blocks` when given), so the range holds whole clips. Notes that start inside a piece play as before; a note that crosses a cut ends there, as in FL (the user's choice, 2026-10-16), unless `carryTails`: then the right piece gets its own copy of the pattern holding each cut note's tail (when the piece does not repeat the pattern). One undo step. */
  z.object({ op: z.literal("slice_range"), start: Beats, end: Beats, lanes: z.array(Id).optional(), blocks: z.array(Id).optional(), carryTails: z.boolean().optional(), idPrefix: Id }),
  /** Remove what plays in a time range (all lanes, or `lanes`); with `channel`, only that track's clips and notes (a shared pattern gets its own copy, never an in-place edit). One undo step. */
  z.object({ op: z.literal("clear_range"), start: Beats, end: Beats, lanes: z.array(Id).optional(), channel: Id.optional(), idPrefix: Id }),
  /** Copy a time range (all lanes, or `lanes`) to just after it, or to `to`, over what was there. One undo step. */
  z.object({ op: z.literal("duplicate_range"), start: Beats, end: Beats, to: Beats.optional(), lanes: z.array(Id).optional(), idPrefix: Id }),
  /** Insert empty time at a beat: clips, sections and the song end after it move later; a clip across it is cut. One undo step. */
  z.object({ op: z.literal("insert_time"), at: Beats, beats: Duration, idPrefix: Id }),
  /** Delete a time range: what plays in it goes; clips, sections and the song end after it move earlier. One undo step. */
  z.object({ op: z.literal("delete_time"), start: Beats, end: Beats, idPrefix: Id }),
  /**
   * An audio file on the playlist (DAW Wave 2, FL-style): a clip at `start` on its own audio track (`channel`, else the track
   * already playing this asset, else a new one), on `lane` when the span is free there, else on a new lane below it. An empty
   * lane with no home takes the track as its home. `stretch` follows the song tempo from the measured BPM. One undo step.
   */
  z.object({
    op: z.literal("place_audio"), asset: AssetRef, lane: Id, start: Beats, lengthBeats: Duration, srcIn: z.number().min(0).default(0), srcOut: z.number().positive().optional(),
    loop: z.boolean().default(false), stretch: z.object({ sourceBpm: z.number().positive(), semitones: z.number().min(-24).max(24).default(0), mode: z.enum(["tape", "stretch"]).default("stretch") }).optional(),
    name: z.string().max(80).optional(), channel: Id.optional(), idPrefix: Id,
  }),
]);
export type DomainCommand = z.infer<typeof DomainCommand>;

export const Command = z.union([Primitive, DomainCommand, RoutingCommand]);
export type Command = z.infer<typeof Command>;

export const COMMAND_SOURCES = ["ui", "agent", "midi", "cli", "unknown"] as const;
export type CommandSource = (typeof COMMAND_SOURCES)[number];

export const Envelope = z.object({
  baseRevision: z.number().int().min(0),
  idempotencyKey: z.string().min(8).max(120),
  commands: z.array(Command).min(1).max(500),
  /** Shown in the version history ("Quantise bass", "Undo"). */
  label: z.string().max(120).optional(),
  /** Who sent it: the app, an agent through the bridge or MCP, a MIDI controller, or the CLI. */
  source: z.enum(COMMAND_SOURCES).default("unknown"),
});
export type Envelope = z.infer<typeof Envelope>;
/** What callers pass: `source` and other defaults may be left out. */
export type EnvelopeInput = z.input<typeof Envelope>;

export type Change = { op: Primitive["op"]; path: string; id?: string };
export type ApplyResult = { song: Song; revision: number; changes: Change[]; inverse: Primitive[]; problems: Problem[]; source: CommandSource; replayed?: boolean };

export class StaleRevisionError extends Error {
  constructor(readonly current: number, readonly base: number) {
    super(`The song changed since revision ${base} (it is at ${current} now). Reload and try again.`);
  }
}
export class InvalidCommandError extends Error {
  constructor(message: string, readonly problems: Problem[] = []) {
    super(message);
  }
}

// ---------- applying ----------

/* eslint-disable @typescript-eslint/no-explicit-any */
function collection(song: any, coll: string, create: boolean): any[] {
  const parts = coll.split("/");
  // surface/controls: the Macros tab's controls live inside the `surface` object.
  if (parts[0] === "surface") return (song.surface ??= { controls: [], pages: 1 }).controls ??= [];
  // midi/controls, midi/links: the MIDI controllers live inside the `midi` object (2026-10-13).
  if (parts[0] === "midi") return ((song.midi ??= { controls: [], links: [] })[parts[1] as "controls" | "links"] ??= []);
  const top: any[] = song[parts[0]!];
  if (parts.length === 1) return top;
  const owner = top.find((x) => x.id === parts[1]);
  if (!owner) throw new InvalidCommandError(`${parts[0]} has no ${parts[1]}.`);
  // Blocks belong to lanes; cells, rows and scenes to an Oracle grid (C2): nothing else has them.
  if (parts[2] === "blocks") { if (parts[0] !== "lanes") throw new InvalidCommandError(`${parts[0]} have no blocks.`); return (owner.blocks ??= []); }
  if (parts[2] === "cells" || parts[2] === "rows" || parts[2] === "scenes") { if (parts[0] !== "oracle") throw new InvalidCommandError(`${parts[0]} have no ${parts[2]}.`); return (owner[parts[2]] ??= []); }
  // patterns/<id>/notes/<channel>
  if (owner.kind !== "midi") throw new InvalidCommandError(`Pattern ${parts[1]} is not a MIDI pattern.`);
  owner.notes ??= {};
  if (!owner.notes[parts[3]!]) {
    if (!create) throw new InvalidCommandError(`Pattern ${parts[1]} has no notes for ${parts[3]}.`);
    owner.notes[parts[3]!] = [];
  }
  return owner.notes[parts[3]!];
}

/** Fields whose value may be `null` on purpose (a frozen render cleared, a lane with no home track, an Oracle grid's keys mode, a cell's unknown bpm or key): `null` there is kept, not removed. */
const NULLABLE_FIELDS = new Set(["frozen", "channel", "keys", "bpm", "key"]);

function applyPrimitive(song: any, p: Primitive): Primitive {
  if (p.op === "set") {
    const before = song[p.field];
    song[p.field] = structuredClone(p.value);
    return { op: "set", field: p.field, value: before };
  }
  const list = collection(song, p.coll, p.op === "add");
  const at = p.op === "add" ? -1 : list.findIndex((x) => x.id === p.id);
  if (p.op !== "add" && at < 0) throw new InvalidCommandError(`${p.coll} has no ${p.id}.`);
  if (p.op === "add") {
    if (list.some((x) => x.id === p.item.id)) throw new InvalidCommandError(`${p.coll} already has ${p.item.id}.`);
    const index = Math.min(p.index ?? list.length, list.length);
    list.splice(index, 0, structuredClone(p.item));
    return { op: "remove", coll: p.coll, id: p.item.id };
  }
  if (p.op === "remove") {
    const [item] = list.splice(at, 1);
    return { op: "add", coll: p.coll, item, index: at };
  }
  if ("id" in p.patch && p.patch.id !== p.id) throw new InvalidCommandError("An update can't change an id.");
  // A key the item did not have is undone with `null` (JSON keeps it; `undefined` would be dropped on the way to the server),
  // and `null` removes a field, except the few fields whose meaning includes null (LABS §127).
  const before = Object.fromEntries(Object.keys(p.patch).map((k) => [k, k in list[at] ? list[at][k] : null]));
  list[at] = { ...list[at], ...structuredClone(p.patch) };
  for (const [k, v] of Object.entries(list[at])) if (v === undefined || (v === null && k in p.patch && !NULLABLE_FIELDS.has(k))) delete list[at][k];
  return { op: "update", coll: p.coll, id: p.id, patch: before };
}

const notesOf = (song: Song, pattern: string, channel: string): Note[] => {
  const p = song.patterns.find((x) => x.id === pattern);
  if (!p || p.kind !== "midi") throw new InvalidCommandError(`No MIDI pattern ${pattern}.`);
  return p.notes[channel] ?? [];
};
const pick = (notes: Note[], ids?: string[]) => (ids ? notes.filter((n) => ids.includes(n.id)) : notes);

/** A domain command as primitives, computed against the current song. */
export function expand(song: Song, c: Command): Primitive[] {
  switch (c.op) {
    case "set":
    case "add":
    case "remove":
    case "update":
      return [c];
    case "transpose_pattern": {
      const coll = `patterns/${c.pattern}/notes/${c.channel}`;
      return pick(notesOf(song, c.pattern, c.channel), c.ids).map((n) => {
        const pitch = n.pitch + c.semitones;
        if (pitch < 0 || pitch > 127) throw new InvalidCommandError(`Transposing note ${n.id} by ${c.semitones} leaves the MIDI range.`);
        return { op: "update" as const, coll, id: n.id, patch: { pitch } };
      });
    }
    case "quantize_notes": {
      // start + strength × (grid − start): strength 1 snaps, 0 keeps the performance.
      const coll = `patterns/${c.pattern}/notes/${c.channel}`;
      const q = (b: number) => b + c.strength * (Math.round(b / c.grid) * c.grid - b);
      return pick(notesOf(song, c.pattern, c.channel), c.ids).map((n) => {
        const start = snapBeat(Math.max(0, q(n.start)));
        const duration = c.lengths ? Math.max(c.grid * c.strength || n.duration, snapBeat(q(n.start + n.duration) - start)) : n.duration;
        return { op: "update" as const, coll, id: n.id, patch: { start, duration: Math.max(1 / 960, duration) } };
      });
    }
    case "split_note": {
      const coll = `patterns/${c.pattern}/notes/${c.channel}`;
      const n = notesOf(song, c.pattern, c.channel).find((x) => x.id === c.id);
      if (!n) throw new InvalidCommandError(`No note ${c.id}.`);
      const at = snapBeat(c.at);
      if (!(at > n.start && at < n.start + n.duration)) throw new InvalidCommandError(`Split point ${c.at} is outside note ${c.id}.`);
      return [
        { op: "update", coll, id: n.id, patch: { duration: at - n.start } },
        { op: "add", coll, item: { ...n, id: c.newId, start: at, duration: snapBeat(n.start + n.duration - at) } },
      ];
    }
    case "merge_notes": {
      const coll = `patterns/${c.pattern}/notes/${c.channel}`;
      const notes = pick(notesOf(song, c.pattern, c.channel), c.ids).sort((a, b) => a.start - b.start);
      if (notes.length !== c.ids.length) throw new InvalidCommandError("Some notes to merge don't exist.");
      const first = notes[0]!, end = Math.max(...notes.map((n) => n.start + n.duration));
      return [
        { op: "update", coll, id: first.id, patch: { duration: snapBeat(end - first.start) } },
        ...notes.slice(1).map((n) => ({ op: "remove" as const, coll, id: n.id })),
      ];
    }
    case "update_notes": {
      const coll = `patterns/${c.pattern}/notes/${c.channel}`;
      return c.notes.map(({ id, ...patch }) => ({ op: "update" as const, coll, id, patch }));
    }
    case "commit_take_as_pattern": {
      const prims: Primitive[] = [{
        op: "add", coll: "patterns",
        item: { id: c.pattern.id, kind: "midi", name: c.pattern.name, lengthBeats: c.pattern.lengthBeats, notes: { [c.channel]: c.notes },
          ...(c.take ? { derivedFrom: { source: { take: c.take, ...(c.analysis ? { analysis: c.analysis } : {}) }, transform: "take-to-notes", settings: {} } } : {}) },
      }];
      if (c.placement) {
        if (!song.lanes.some((l) => l.id === c.placement!.lane)) prims.push({ op: "add", coll: "lanes", item: { id: c.placement.lane, name: "", blocks: [] } });
        prims.push({ op: "add", coll: `lanes/${c.placement.lane}/blocks`, item: { id: c.placement.block, pattern: c.pattern.id, start: c.placement.start, length: c.pattern.lengthBeats, offset: 0, muted: false } });
      }
      return prims;
    }
    case "apply_sound": {
      const ch = song.channels.find((x) => x.id === c.channel);
      if (!ch) throw new InvalidCommandError(`No channel ${c.channel}.`);
      if (ch.kind !== "instrument") throw new InvalidCommandError(`Channel ${c.channel} is not an instrument channel.`);
      const s = c.sound;
      // The head is the first node that is not a modulator (an LFO listed first must not become the instrument).
      const MODULATORS = new Set(["lfo", "envfollow", "random"]);
      const headId = ch.instrument?.nodes.find((n) => !MODULATORS.has(n.module.id))?.id ?? "inst";
      // The Sound's own modulators replace the track's; a Sound without any keeps the track's (they may be cabled elsewhere).
      const keep = s.modulators
        ? s.modulators.filter((m) => m.id !== headId).map((m) => ({ id: m.id, module: { ...m.module }, state: { params: { ...m.params }, data: structuredClone(m.data ?? {}) }, bypass: false }))
        : (ch.instrument?.nodes ?? []).filter((n) => MODULATORS.has(n.module.id)).map((n) => structuredClone(n));
      // Format 2: the instrument plays straight to the patch's output; the Sound's inserts (stored v1-shaped) become a chain,
      // and a Sound never carries keys to another song's tracks.
      const instrument = {
        nodes: [{ id: headId, module: { ...s.module }, state: { params: { ...s.params }, data: structuredClone(s.data ?? {}) }, bypass: false }, ...keep],
        edges: [{ id: `e-${headId}-out`, kind: "audio" as const, from: { node: headId, port: "out" }, to: { node: "out", port: "in" }, delaySamples: 0 }],
        macros: s.macros ? structuredClone(s.macros) : (ch.instrument?.macros ?? []),
      };
      const patch: Record<string, unknown> = { instrument };
      const prims: Primitive[] = [];
      if (s.inserts) {
        const given = structuredClone(s.inserts);
        const inserts = given.edges.some((e) => e.kind === "audio") ? given : chainPatch(given, false);
        patch.inserts = { ...inserts, nodes: inserts.nodes.map(({ key: _k, ...n }) => n) };
        // Cables into the old inserts that the Sound does not have would name nothing.
        const kept = new Set(inserts.nodes.map((n) => n.id));
        for (const k of song.connections) if (k.target.kind === "insert" && k.target.owner === ch.id && !kept.has(k.target.node)) prims.push({ op: "remove", coll: "connections", id: k.id });
      }
      if (s.sends) patch.sends = structuredClone(s.sends);
      if (s.duckFrom) patch.duckFrom = structuredClone(s.duckFrom);
      return [{ op: "update", coll: "channels", id: ch.id, patch }, ...prims];
    }
    case "add_insert": case "remove_insert": case "move_insert": case "add_branch": case "connect_audio": case "disconnect_audio": case "set_edge":
    case "set_params": case "set_bypass": case "set_key": case "add_bus": case "remove_bus": case "set_output": case "add_send": case "remove_send":
    case "set_send": case "remove_track": case "apply_preset": case "set_pad_output": case "set_canvas_compiled":
      try { return expandRouting(song, c); } catch (e) { if (e instanceof RoutingError) throw new InvalidCommandError(e.message); throw e; }
    case "place_stems": {
      const laneIndex = song.lanes.findIndex((l) => l.id === c.lane);
      const block = song.lanes[laneIndex]?.blocks.find((b) => b.id === c.block);
      const source = block && song.patterns.find((p) => p.id === block.pattern);
      if (!block || !source) throw new InvalidCommandError(`No block ${c.block} on lane ${c.lane}.`);
      if (source.kind !== "audio") throw new InvalidCommandError("Only an audio block can be split into stems.");
      const from = song.channels.find((ch) => ch.id === source.channel);
      const out: Primitive[] = [];
      let index = laneIndex + 1;
      for (const role of STEM_ROLES) {
        const asset = c.stems[role];
        if (!asset) continue;
        const id = `${c.idPrefix}-${role}`, name = `${source.name} · ${STEM_NAMES[role]}`;
        out.push({ op: "add", coll: "channels", item: { id, name: `${from?.name ?? source.name} · ${STEM_NAMES[role]}`, kind: "audio", ...(from?.output ? { output: from.output } : {}), ...(from?.colour ? { colour: from.colour } : {}) } });
        out.push({ op: "add", coll: "patterns", item: { ...structuredClone(source), id: `${id}-p`, name, channel: id, asset, derivedFrom: { source: { asset: source.asset.id }, transform: "stems", settings: { stem: role } } } });
        out.push({ op: "add", coll: "lanes", index: index++, item: { id: `${id}-l`, name, blocks: [{ ...structuredClone(block), id: `${id}-b`, pattern: `${id}-p`, muted: false }] } });
      }
      if (c.muteOriginal) out.push({ op: "update", coll: `lanes/${c.lane}/blocks`, id: c.block, patch: { muted: true } });
      return out;
    }
    case "commit_oracle_take": return oracleTake(song, c);
    case "slice_range": case "clear_range": case "duplicate_range": case "insert_time": case "delete_time": return rangeOp(song, c);
    case "place_audio": return placeAudio(song, c);
    case "new_clip": return newClip(song, c);
    case "set_clip_fades": {
      const block = song.lanes.find((l) => l.id === c.lane)?.blocks.find((b) => b.id === c.block);
      if (!block) throw new InvalidCommandError(`No block ${c.block} on lane ${c.lane}.`);
      if (song.patterns.find((p) => p.id === block.pattern)?.kind !== "audio") throw new InvalidCommandError("Gain and fades are for audio clips.");
      const patch: Record<string, unknown> = {};
      if (c.gainDb !== undefined) patch.gainDb = c.gainDb === null || c.gainDb === 0 ? null : c.gainDb;
      // The fades fit the clip together: a fade asked longer than what the other leaves is shortened.
      const fadeIn = c.fadeIn === undefined ? block.fadeIn : c.fadeIn ?? undefined, fadeOut = block.fadeOut;
      const room = (other: { beats: number } | undefined) => Math.max(0, block.length - (other?.beats ?? 0));
      // A fade with no room left is removed rather than stored as a stub (Grok, pre-G06 review).
      const fit = (f: ClipFade, other: { beats: number } | undefined) => { const beats = Math.min(f.beats, room(other)); return beats > 1e-9 ? { ...f, beats } : null; };
      // Set together, the fade-in keeps its length and the fade-out fits what is left; set alone, each fits beside the other.
      if (c.fadeIn !== undefined) patch.fadeIn = c.fadeIn === null ? null : fit(c.fadeIn, c.fadeOut === undefined ? fadeOut : undefined);
      if (c.fadeOut !== undefined) patch.fadeOut = c.fadeOut === null ? null : fit(c.fadeOut, c.fadeIn === undefined ? fadeIn : (patch.fadeIn as ClipFade | null) ?? undefined);
      return Object.keys(patch).length ? [{ op: "update", coll: `lanes/${c.lane}/blocks`, id: c.block, patch }] : [];
    }
    case "set_lane_channel": {
      if (!song.lanes.some((l) => l.id === c.lane)) throw new InvalidCommandError(`No lane ${c.lane}.`);
      if (c.channel !== null && !song.channels.some((x) => x.id === c.channel)) throw new InvalidCommandError(`No track ${c.channel}.`);
      return [{ op: "update", coll: "lanes", id: c.lane, patch: { channel: c.channel } }];
    }
    case "split_pattern_by_channel": return splitByChannel(song, c);
    case "split_into_repeats": return splitIntoRepeats(song, c);
    case "split_all_into_repeats": return splitAllIntoRepeats(song, c);
    case "make_unique": {
      const lane = song.lanes.find((l) => l.id === c.lane);
      const block = lane?.blocks.find((b) => b.id === c.block);
      const source = block && song.patterns.find((p) => p.id === block.pattern);
      if (!block || !source) throw new InvalidCommandError(`No block ${c.block} on lane ${c.lane}.`);
      const copy = { ...structuredClone(source), id: c.newPattern, name: `${source.name} (unique)`, derivedFrom: { source: { pattern: source.id }, transform: "make-unique", settings: {} } };
      if (source.kind !== "automation") return [{ op: "add", coll: "patterns", item: copy }, { op: "update", coll: `lanes/${c.lane}/blocks`, id: c.block, patch: { pattern: c.newPattern } }];
      // An automation clip's curve is a shape shared by every pattern naming it: copy the shape and the cables it drives.
      const shape = song.shapes.find((s) => s.id === source.shape);
      if (!shape) throw new InvalidCommandError(`No shape ${source.shape}.`);
      const shapeId = `${c.newPattern}-shape`;
      const cables = song.connections.filter((x) => x.source.kind === "shape" && x.source.ref === shape.id);
      return [
        { op: "add", coll: "shapes", item: { ...structuredClone(shape), id: shapeId, name: `${shape.name ?? "Curve"} (unique)` } },
        ...cables.map((x, i) => ({ op: "add" as const, coll: "connections", item: { ...structuredClone(x), id: `${c.newPattern}-c${i + 1}`, source: { ...x.source, ref: shapeId } } })),
        { op: "add", coll: "patterns", item: { ...copy, shape: shapeId } },
        { op: "update", coll: `lanes/${c.lane}/blocks`, id: c.block, patch: { pattern: c.newPattern } },
      ];
    }
    case "set_notes_muted": {
      const coll = `patterns/${c.pattern}/notes/${c.channel}`;
      const list = notesOf(song, c.pattern, c.channel), out: Primitive[] = [];
      for (const id of c.ids) {
        const at = list.findIndex((n) => n.id === id);
        if (at < 0) throw new InvalidCommandError(`No note ${id}.`);
        const n = list[at]!;
        if (Boolean(n.muted) === c.muted) continue;
        // The note is replaced in place both ways, never patched: undoing a patch that adds the field would have to set
        // it to `undefined`, which the envelope (JSON) drops. Remove and add invert exactly.
        const { muted: _m, ...plain } = n;
        out.push({ op: "remove", coll, id }, { op: "add", coll, item: c.muted ? { ...plain, muted: true } : plain, index: at });
      }
      return out;
    }
  }
}

/** The length of the bar that holds `beat`, in beats (4 in 4/4, 3.5 in 7/8). */
function barLength(song: Song, beat: number): number {
  const m = [...song.meter].sort((a, b) => a.beat - b.beat).filter((x) => x.beat <= beat).pop() ?? song.meter[0]!;
  return (m.numerator * 4) / m.denominator;
}
/** The first free "<base> N" name among the song's patterns. */
function nextName(song: Song, base: string): string {
  const names = new Set(song.patterns.map((p) => p.name));
  let n = 1;
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
const busy = (blocks: { start: number; length: number }[], start: number, length: number) => blocks.some((b) => b.start < start + length && start < b.start + b.length);

function newClip(song: Song, c: Extract<DomainCommand, { op: "new_clip" }>): Primitive[] {
  const ch = song.channels.find((x) => x.id === c.channel);
  if (!ch) throw new InvalidCommandError(`No track ${c.channel}.`);
  if (ch.kind !== "instrument") throw new InvalidCommandError(`${ch.name || ch.id} is an audio track; notes clips are for instrument tracks.`);
  const length = c.lengthBeats ?? barLength(song, c.start);
  const out: Primitive[] = [{ op: "add", coll: "patterns", item: { id: c.pattern, kind: "midi", name: nextName(song, ch.name || ch.id), lengthBeats: length, notes: { [ch.id]: [] } } }];
  const lane = song.lanes.find((l) => l.id === c.lane);
  if (!lane) out.push({ op: "add", coll: "lanes", item: { id: c.lane, name: ch.name, blocks: [], muted: false, channel: ch.id } });
  else if (lane.channel === null && lane.blocks.length === 0) out.push({ op: "update", coll: "lanes", id: lane.id, patch: { channel: ch.id } });
  out.push({ op: "add", coll: `lanes/${c.lane}/blocks`, item: { id: c.block, pattern: c.pattern, start: c.start, length, offset: 0, muted: false } });
  return out;
}

function splitByChannel(song: Song, c: Extract<DomainCommand, { op: "split_pattern_by_channel" }>): Primitive[] {
  const laneIndex = song.lanes.findIndex((l) => l.id === c.lane);
  const block = song.lanes[laneIndex]?.blocks.find((b) => b.id === c.block);
  const source = block && song.patterns.find((p) => p.id === block.pattern);
  if (!block || !source) throw new InvalidCommandError(`No block ${c.block} on lane ${c.lane}.`);
  if (source.kind !== "midi") throw new InvalidCommandError("Only a notes clip can be split by track.");
  // Tracks in the song's order; a channel key with no notes plays nothing and is dropped.
  const tracks = song.channels.filter((ch) => (source.notes[ch.id]?.length ?? 0) > 0);
  if (tracks.length < 2) throw new InvalidCommandError("This clip plays only one track; there is nothing to split.");
  const out: Primitive[] = [{ op: "remove", coll: `lanes/${c.lane}/blocks`, id: c.block }];
  // Lanes as they will be after the source block goes, so a home lane can take its own track's part back.
  const blocksOf = new Map(song.lanes.map((l) => [l.id, l.blocks.filter((b) => !(l.id === c.lane && b.id === c.block)).map((b) => ({ start: b.start, length: b.length }))]));
  let insertAt = laneIndex + 1;
  tracks.forEach((ch, i) => {
    const id = `${c.idPrefix}-${i + 1}`;
    out.push({ op: "add", coll: "patterns", item: { id: `${id}-p`, kind: "midi", name: `${source.name} · ${ch.name || ch.id}`, lengthBeats: source.lengthBeats, notes: { [ch.id]: structuredClone(source.notes[ch.id]) }, derivedFrom: { source: { pattern: source.id }, transform: "split-by-channel", settings: { channel: ch.id } } } });
    let home = song.lanes.find((l) => l.channel === ch.id && !busy(blocksOf.get(l.id)!, block.start, block.length))?.id;
    if (!home) {
      home = `${id}-l`;
      out.push({ op: "add", coll: "lanes", index: insertAt++, item: { id: home, name: ch.name, blocks: [], muted: false, channel: ch.id } });
      blocksOf.set(home, []);
    }
    blocksOf.get(home)!.push({ start: block.start, length: block.length });
    // One clip per repeat of the pattern (the user, Wave 3: "4x1 bar, not 1x4 bars", as painted in FL).
    const placed = { ...structuredClone(block), id: `${id}-b`, pattern: `${id}-p` };
    for (const item of repeatPieces(placed, source, `${id}-b`) ?? [placed]) out.push({ op: "add", coll: `lanes/${home}/blocks`, item });
  });
  // The source lane, now empty and with no home track, goes too (Wave 3: the user saw an empty "Lane 1" left behind).
  const sourceLane = song.lanes[laneIndex]!;
  if (blocksOf.get(c.lane)!.length === 0 && !sourceLane.channel) out.push({ op: "remove", coll: "lanes", id: c.lane });
  return out;
}

/**
 * One long clip becomes one clip per repeat of its pattern (Wave 3, FL's look): the first piece keeps the block's id, start
 * and fade-in and runs to the pattern's end; the others are one pattern long (the last may be shorter) with offset 0 and ids
 * `<idPrefix>-r<k>`; the last keeps the fade-out; every piece keeps the gain. What plays is unchanged, except that a fade
 * longer than its outer piece is shortened to it, as Slice does.
 */
/** The pieces of a block, one per repeat of its pattern (offsets continue, fades fitted). `undefined` when it does not cross a seam. */
function repeatPieces(block: Block, pattern: Pattern, idPrefix: string): Block[] | undefined {
  if (pattern.kind === "audio" && !pattern.loop) return undefined;
  const len = pattern.lengthBeats, first = Math.min(block.length, len - (block.offset % len));
  if (first >= block.length - EPS) return undefined;
  // As Slice does (sliceAt): a fade longer than its outer piece is shortened to that piece (Grok, Wave 3 review).
  const fit = (f: ClipFade | undefined, room: number) => (f && f.beats > room ? { ...f, beats: room } : f);
  const { fadeIn, fadeOut, ...rest } = structuredClone(block), firstIn = fit(fadeIn, first);
  const pieces: Block[] = [{ ...rest, length: first, ...(firstIn ? { fadeIn: firstIn } : {}) }];
  let at = block.start + first, k = 1;
  while (at < block.start + block.length - EPS) {
    const length = Math.min(len, block.start + block.length - at), last = at + length >= block.start + block.length - EPS, outFade = last ? fit(fadeOut, length) : undefined;
    pieces.push({ ...rest, id: `${idPrefix}-r${k++}`, start: at, length, offset: 0, ...(outFade ? { fadeOut: outFade } : {}) });
    at += length;
  }
  return pieces;
}
/** split_into_repeats as primitives: the first piece updates the block in place, the others are added. */
function repeatPrimitives(lane: string, block: Block, pieces: Block[]): Primitive[] {
  const coll = `lanes/${lane}/blocks`, head = pieces[0]!;
  return [
    { op: "update", coll, id: block.id, patch: { length: head.length, ...(block.fadeOut ? { fadeOut: null } : {}), ...(block.fadeIn && head.fadeIn?.beats !== block.fadeIn.beats ? { fadeIn: head.fadeIn ?? null } : {}) } },
    ...pieces.slice(1).map((item): Primitive => ({ op: "add", coll, item })),
  ];
}
function splitIntoRepeats(song: Song, c: Extract<DomainCommand, { op: "split_into_repeats" }>): Primitive[] {
  const block = song.lanes.find((l) => l.id === c.lane)?.blocks.find((b) => b.id === c.block);
  const pattern = block && song.patterns.find((p) => p.id === block.pattern);
  if (!block || !pattern) throw new InvalidCommandError(`No block ${c.block} on lane ${c.lane}.`);
  if (pattern.kind === "audio" && !pattern.loop) throw new InvalidCommandError("A one-shot audio clip does not repeat.");
  const pieces = repeatPieces(block, pattern, c.idPrefix);
  if (!pieces) throw new InvalidCommandError("This clip is not longer than its pattern; there is nothing to split.");
  return repeatPrimitives(c.lane, block, pieces);
}
/** Every clip that crosses a seam of its pattern, on every lane (or `lanes`), becomes one clip per repeat. One undo step. */
function splitAllIntoRepeats(song: Song, c: Extract<DomainCommand, { op: "split_all_into_repeats" }>): Primitive[] {
  const out: Primitive[] = [];
  for (const lane of song.lanes) {
    if (c.lanes && !c.lanes.includes(lane.id)) continue;
    for (const block of lane.blocks) {
      const pattern = song.patterns.find((p) => p.id === block.pattern), pieces = pattern && repeatPieces(block, pattern, `${c.idPrefix}-${block.id}`);
      if (pieces) out.push(...repeatPrimitives(lane.id, block, pieces));
    }
  }
  if (!out.length) throw new InvalidCommandError("No clip is longer than its pattern; there is nothing to split.");
  return out;
}

/** Apply commands to a copy of the song. Throws InvalidCommandError if the result doesn't validate. */
export function applyCommands(song: Song, commands: Command[]): { song: Song; changes: Change[]; inverse: Primitive[]; problems: Problem[] } {
  const draft = structuredClone(song);
  const inverse: Primitive[] = [];
  const changes: Change[] = [];
  for (const raw of commands) {
    const c = Command.parse(raw);
    // Expand against the song as it is at this point in the batch, so later commands see earlier ones.
    for (const p of expand(draft, c)) {
      inverse.unshift(applyPrimitive(draft, p));
      changes.push(p.op === "set" ? { op: "set", path: p.field } : { op: p.op, path: p.coll, id: p.op === "add" ? p.item.id : p.id });
    }
  }
  // The batch is checked as a whole, so it may add a pattern before the channel it plays on.
  const checked = validateSong(draft);
  if (!checked.song) throw new InvalidCommandError(`That change would break the song: ${checked.problems.filter((x) => x.severity === "error").map((x) => x.message).slice(0, 3).join(" ")}`, checked.problems);
  return { song: checked.song, changes, inverse, problems: checked.problems };
}

/**
 * The envelope rule: a batch applies only to the revision it was made against. `recent` holds
 * results by idempotency key, so a retried request returns the first result instead of
 * applying twice.
 */
export function applyEnvelope(song: Song, input: EnvelopeInput, recent?: Map<string, ApplyResult>): ApplyResult {
  const env = Envelope.parse(input);
  const seen = recent?.get(env.idempotencyKey);
  if (seen) return { ...seen, replayed: true };
  if (env.baseRevision !== song.revision) throw new StaleRevisionError(song.revision, env.baseRevision);
  const r = applyCommands(song, env.commands);
  const next = { ...r.song, revision: song.revision + 1, updated: new Date().toISOString() };
  const result: ApplyResult = { song: next, revision: next.revision, changes: r.changes, inverse: r.inverse, problems: r.problems, source: env.source };
  recent?.set(env.idempotencyKey, result);
  return result;
}

/** `commit_oracle_take`: launches → audio blocks on per-row tracks (see the command's doc). */
function oracleTake(song: Song, c: Extract<DomainCommand, { op: "commit_oracle_take" }>): Primitive[] {
  const o = song.oracle.find((x) => x.id === c.oracle);
  const ch = song.channels.find((x) => x.id === c.oracle);
  if (!o || !ch) throw new InvalidCommandError(`No Oracle on track ${c.oracle}.`);
  const out: Primitive[] = [];
  const channels = new Set(song.channels.map((x) => x.id));
  const patterns = song.patterns.filter((p): p is Extract<Song["patterns"][number], { kind: "audio" }> => p.kind === "audio").map((p) => ({ ...p }));
  // Lanes as they will be after this take: [id, blocks as [start, end)], for the fit test.
  const lanes = new Map(song.lanes.map((l) => [l.id, l.blocks.map((b) => [b.start, b.start + b.length] as const)]));
  const laneTrack = new Map<string, string>(); // a lane made or found for a row's track
  const rowTrack = new Map<string, string>(), made = new Set<string>();
  let np = 0, nl = 0, nb = 0;
  for (const l of c.launches) {
    const cell = o.cells.find((x) => x.id === l.cell);
    if (!cell) throw new InvalidCommandError(`The Oracle on ${ch.name} has no cell ${l.cell}.`);
    const asset = cell.view === "full" ? cell.asset : cell.stems?.[cell.view];
    if (cell.status !== "ready" || !asset || !cell.lengthBeats) throw new InvalidCommandError(`Cell ${l.cell} has no audio to record yet.`);
    const row = o.rows.find((r) => r.id === cell.row)!;
    // The row's audio track: "<oracle>-<row>" (shortened to fit an id), reused only when it is an audio track this take or an earlier one
    // made; an id held by anything else gets a numbered sibling, so a take is never routed to a track that can't play audio (Grok, 2026-10-14).
    const base = `${o.id}-${row.id}`.slice(0, 72);
    const isRowTrack = (id: string) => made.has(id) || song.channels.some((x) => x.id === id && x.kind === "audio" && song.patterns.some((p) => p.kind === "audio" && p.channel === id && p.derivedFrom?.transform === "oracle"));
    let track = rowTrack.get(row.id) ?? base;
    for (let n = 2; channels.has(track) && !isRowTrack(track); n++) track = `${base}-${n}`;
    rowTrack.set(row.id, track);
    if (!channels.has(track)) {
      channels.add(track); made.add(track);
      out.push({ op: "add", coll: "channels", item: { id: track, name: `${ch.name} · ${row.name}`, kind: "audio", ...(ch.output ? { output: ch.output } : {}), ...(ch.colour ? { colour: ch.colour } : {}) } });
    }
    const srcOut = cell.srcOut;
    // A cell plays at tape rate in the song it was conformed to: when the song's tempo has moved since, or the keys transpose it,
    // the block keeps the pitch and follows the tempo through the stretcher. Reuse needs the same length and the same stretch (Grok, 2026-10-14).
    const conformedBpm = cell.gate?.conformedAt?.bpm, songBpm = bpmAt(song.tempo, l.start);
    const stretch = l.semitones || (conformedBpm !== undefined && Math.abs(conformedBpm - songBpm) > 1e-6) ? { sourceBpm: conformedBpm ?? songBpm, semitones: l.semitones, mode: "stretch" as const } : undefined;
    const sameStretch = (x: { sourceBpm: number; semitones: number; mode: string } | undefined) => (x === undefined) === (stretch === undefined) && (!x || (x.sourceBpm === stretch!.sourceBpm && x.semitones === stretch!.semitones && x.mode === stretch!.mode));
    let pattern = patterns.find((p) => p.channel === track && p.asset.id === asset.id && p.srcIn === cell.srcIn && p.srcOut === srcOut && p.loop === !cell.oneShot && p.lengthBeats === cell.lengthBeats && sameStretch(p.stretch));
    if (!pattern) {
      const id = `${c.idPrefix}-p${++np}`;
      const item = {
        id, kind: "audio" as const, name: `${row.name} ${cell.col + 1}`, lengthBeats: cell.lengthBeats, asset: structuredClone(asset), srcIn: cell.srcIn, ...(srcOut !== undefined ? { srcOut } : {}),
        loop: !cell.oneShot, channel: track,
        ...(stretch ? { stretch } : {}),
        derivedFrom: { source: { asset: (cell.asset ?? asset).id }, transform: "oracle", settings: { oracle: o.id, cell: cell.id, view: cell.view } },
      };
      out.push({ op: "add", coll: "patterns", item });
      pattern = item as never;
      patterns.push(pattern!);
    }
    const end = l.start + l.length;
    const fits = (id: string) => (lanes.get(id) ?? []).every(([s, e]) => e <= l.start || s >= end);
    // The first lane (song order, then lanes this take made) holding only this track's blocks where the launch fits, else a new lane.
    // A muted lane plays nothing, so a take never lands on one (Grok, 2026-10-14).
    const ownLanes = song.lanes.filter((ln) => !ln.muted && ln.blocks.length > 0 && ln.blocks.every((b) => patterns.find((p) => p.id === b.pattern)?.channel === track)).map((ln) => ln.id)
      .concat([...laneTrack.entries()].filter(([id, t]) => t === track && !song.lanes.some((ln) => ln.id === id)).map(([id]) => id));
    let lane = ownLanes.find(fits);
    if (!lane) {
      lane = `${c.idPrefix}-l${++nl}`;
      out.push({ op: "add", coll: "lanes", item: { id: lane, name: `${ch.name} · ${row.name}`, blocks: [] } });
      lanes.set(lane, []);
    }
    laneTrack.set(lane, track);
    out.push({ op: "add", coll: `lanes/${lane}/blocks`, item: { id: `${c.idPrefix}-b${++nb}`, pattern: pattern!.id, start: l.start, length: l.length, offset: l.offset } });
    lanes.get(lane)!.push([l.start, end]);
  }
  return out;
}

// ---------- DAW Wave 2: time ranges and audio on the playlist ----------

const EPS = 1e-9;
type RangeCommand = Extract<DomainCommand, { op: "slice_range" | "clear_range" | "duplicate_range" | "insert_time" | "delete_time" }>;
type AnyBlock = Song["lanes"][number]["blocks"][number];

/** Primitives built against a working copy, so each step sees the ones before it (a slice, then a remove of the sliced part). */
class Draft {
  song: Song; out: Primitive[] = [];
  /** carry-tail copies made in this command, per `<pattern>@<offset>` */
  tails = new Map<string, string>();
  private used: Set<string>; private n = 0;
  constructor(song: Song, private prefix: string) {
    this.song = structuredClone(song);
    this.used = new Set([...song.lanes.flatMap((l) => [l.id, ...l.blocks.map((b) => b.id)]), ...song.patterns.map((p) => p.id), ...song.channels.map((c) => c.id)]);
  }
  push(p: Primitive) { applyPrimitive(this.song, p); this.out.push(p); }
  /** A fresh id `<prefix>-<tag><n>`: deterministic for the same song and command, never one in use. */
  id(tag: string): string {
    let id: string;
    do id = `${this.prefix}-${tag}${++this.n}`; while (this.used.has(id));
    this.used.add(id);
    return id;
  }
  lanes(only?: string[]) {
    if (only) for (const id of only) if (!this.song.lanes.some((l) => l.id === id)) throw new InvalidCommandError(`No lane ${id}.`);
    return this.song.lanes.filter((l) => !only || only.includes(l.id));
  }
}
const patternLength = (song: Song, id: string, fallback: number) => song.patterns.find((p) => p.id === id)?.lengthBeats ?? fallback;
const inside = (b: AnyBlock, start: number, end: number) => b.start >= start - EPS && b.start + b.length <= end + EPS;

/** Cut each clip crossing `at` into two: the left keeps its id, the right continues the pattern where the left stopped. */
function sliceAt(d: Draft, at: number, only?: string[], opts: { blocks?: string[]; carryTails?: boolean } = {}) {
  for (const lane of d.lanes(only)) for (const b of [...lane.blocks]) {
    if (!(b.start < at - EPS && b.start + b.length > at + EPS)) continue;
    if (opts.blocks && !opts.blocks.includes(b.id)) continue;
    const left = at - b.start, len = patternLength(d.song, b.pattern, b.length);
    // A pattern repeats (MIDI, looping audio), so the right piece's offset wraps. A one-shot does not: a right piece that
    // starts past its end would be silence, so it is not made (a wrapped offset would play the sample a second time).
    const p = d.song.patterns.find((x) => x.id === b.pattern), once = p?.kind === "audio" && !p.loop;
    // Fades belong to the clip's outer edges: the left piece keeps its fade-in and loses its fade-out at the cut, the right
    // piece the opposite; both keep the gain, and a fade longer than its piece is shortened (null removes, LABS §127).
    const fit = (f: ClipFade | undefined, room: number) => (f && f.beats > room ? { ...f, beats: room } : f);
    d.push({ op: "update", coll: `lanes/${lane.id}/blocks`, id: b.id, patch: { length: left, ...(b.fadeOut ? { fadeOut: null } : {}), ...(b.fadeIn && b.fadeIn.beats > left ? { fadeIn: fit(b.fadeIn, left) } : {}) } });
    if (once && b.offset + left >= len - EPS) continue;
    const offset = (b.offset + left) % len;
    const pattern = opts.carryTails && p?.kind === "midi" && offset + (b.length - left) <= len + EPS ? carryTail(d, p, offset) : b.pattern;
    const { fadeIn: _in, fadeOut, ...rest } = structuredClone(b), rightFade = fit(fadeOut, b.length - left);
    d.push({ op: "add", coll: `lanes/${lane.id}/blocks`, item: { ...rest, ...(rightFade ? { fadeOut: rightFade } : {}), id: d.id("s"), start: at, length: b.length - left, offset, pattern } });
  }
}
/**
 * The right piece of a cut, with the tails of notes that cross it: a copy of the pattern (memoised per pattern and offset)
 * adding, for each note sounding across `offset`, a note from `offset` to its end. The original is never edited.
 */
function carryTail(d: Draft, p: Extract<Song["patterns"][number], { kind: "midi" }>, offset: number): string {
  const key = `${p.id}@${offset}`, made = d.tails.get(key);
  if (made) return made;
  const tails: Record<string, Note[]> = {};
  for (const [ch, list] of Object.entries(p.notes)) {
    // A tail's id is the next free `<id>-t<k>` in this channel: a carried pattern sliced again already holds `-t1`.
    const taken = new Set(list.map((n) => n.id));
    const free = (id: string) => { let k = 1; while (taken.has(`${id}-t${k}`)) k++; taken.add(`${id}-t${k}`); return `${id}-t${k}`; };
    // Every note sounding across the cut carries, but one per pitch and end: in a pattern that already holds a tail, the
    // note and its tail both cross a later cut with the same end, and carrying both would sound that tail twice.
    const crossing = new Map<string, Note>();
    for (const n of list) {
      const end = Math.min(n.start + n.duration, p.lengthBeats), k = `${n.pitch}@${Math.round(end / EPS)}`;
      if (n.start < offset - EPS && end > offset + EPS && !n.muted && (crossing.get(k)?.start ?? -Infinity) < n.start) crossing.set(k, n);
    }
    for (const n of crossing.values()) (tails[ch] ??= []).push({ ...structuredClone(n), id: free(n.id), start: offset, duration: Math.min(n.start + n.duration, p.lengthBeats) - offset });
  }
  if (!Object.keys(tails).length) { d.tails.set(key, p.id); return p.id; }
  const id = d.id("t");
  const notes = Object.fromEntries(Object.entries(p.notes).map(([ch, list]) => [ch, [...structuredClone(list), ...(tails[ch] ?? [])]]));
  for (const ch of Object.keys(tails)) if (!(ch in notes)) notes[ch] = tails[ch]!;
  d.push({ op: "add", coll: "patterns", item: { ...structuredClone(p), id, notes, derivedFrom: { source: { pattern: p.id }, transform: "carry-tail", settings: { at: offset } } } });
  d.tails.set(key, id);
  return id;
}
function removeInside(d: Draft, start: number, end: number, only?: string[]) {
  for (const lane of d.lanes(only)) for (const b of [...lane.blocks]) if (inside(b, start, end)) d.push({ op: "remove", coll: `lanes/${lane.id}/blocks`, id: b.id });
}
/** Move every clip starting at or after `from` by `by` beats; sections and the song end follow. */
function shiftAfter(d: Draft, from: number, by: number) {
  for (const lane of d.song.lanes) for (const b of [...lane.blocks]) if (b.start >= from - EPS) d.push({ op: "update", coll: `lanes/${lane.id}/blocks`, id: b.id, patch: { start: Math.max(0, b.start + by) } });
}

function rangeOp(song: Song, c: RangeCommand): Primitive[] {
  const d = new Draft(song, c.idPrefix);
  if (c.op === "insert_time") {
    sliceAt(d, c.at);
    shiftAfter(d, c.at, c.beats);
    for (const sec of [...d.song.sections]) {
      if (sec.start >= c.at - EPS) d.push({ op: "update", coll: "sections", id: sec.id, patch: { start: sec.start + c.beats } });
      else if (sec.start + sec.length > c.at + EPS) d.push({ op: "update", coll: "sections", id: sec.id, patch: { length: sec.length + c.beats } });
    }
    if (d.song.lengthBeats !== undefined && d.song.lengthBeats >= c.at - EPS) d.push({ op: "set", field: "lengthBeats", value: d.song.lengthBeats + c.beats });
    // The loop moves like a section: later, or longer when it spans the insert point.
    const loop = d.song.loop;
    if (loop.start >= c.at - EPS) d.push({ op: "set", field: "loop", value: { ...loop, start: loop.start + c.beats, end: loop.end + c.beats } });
    else if (loop.end > c.at + EPS) d.push({ op: "set", field: "loop", value: { ...loop, end: loop.end + c.beats } });
    return d.out;
  }
  if (!(c.end > c.start + EPS)) throw new InvalidCommandError("A range needs an end after its start.");
  const lanes = "lanes" in c ? c.lanes : undefined;
  const opts = c.op === "slice_range" ? { ...(c.blocks ? { blocks: c.blocks } : {}), ...(c.carryTails ? { carryTails: true } : {}) } : {};
  sliceAt(d, c.start, lanes, opts);
  sliceAt(d, c.end, lanes, opts);
  if (c.op === "slice_range") return d.out;
  if (c.op === "delete_time") {
    const len = c.end - c.start;
    removeInside(d, c.start, c.end);
    shiftAfter(d, c.end, -len);
    for (const sec of [...d.song.sections]) {
      const s0 = sec.start, s1 = sec.start + sec.length;
      if (s0 >= c.start - EPS && s1 <= c.end + EPS) d.push({ op: "remove", coll: "sections", id: sec.id });
      else if (s0 >= c.end - EPS) d.push({ op: "update", coll: "sections", id: sec.id, patch: { start: s0 - len } });
      else if (s1 > c.start + EPS) {
        const kept = Math.max(0, Math.min(s1, c.start) - s0) + Math.max(0, s1 - Math.max(s0, c.end));
        d.push({ op: "update", coll: "sections", id: sec.id, patch: { start: Math.min(s0, c.start), length: kept } });
      }
    }
    if (d.song.lengthBeats !== undefined && d.song.lengthBeats > c.start) d.push({ op: "set", field: "lengthBeats", value: Math.max(c.start, d.song.lengthBeats - Math.min(len, d.song.lengthBeats - c.start)) });
    // The loop shrinks like a section; a loop wholly inside the deleted span collapses to its start.
    const loop = d.song.loop, cut = (x: number) => (x <= c.start ? x : x >= c.end ? x - len : c.start);
    const l0 = cut(loop.start), l1 = cut(loop.end);
    if (l0 !== loop.start || l1 !== loop.end) d.push({ op: "set", field: "loop", value: { ...loop, start: l0, end: l1 > l0 + EPS ? l1 : l0 + Math.min(4, loop.end - loop.start) } });
    return d.out;
  }
  if (c.op === "clear_range") {
    if (!c.channel) { removeInside(d, c.start, c.end, lanes); return d.out; }
    if (!song.channels.some((x) => x.id === c.channel)) throw new InvalidCommandError(`No track ${c.channel}.`);
    const copies = new Map<string, string>(); // source pattern → its copy without the track
    for (const lane of d.lanes(lanes)) for (const b of [...lane.blocks]) {
      if (!inside(b, c.start, c.end)) continue;
      const p = d.song.patterns.find((x) => x.id === b.pattern);
      if (!p) continue;
      if (p.kind === "audio") { if (p.channel === c.channel) d.push({ op: "remove", coll: `lanes/${lane.id}/blocks`, id: b.id }); continue; }
      if (p.kind !== "midi" || !(c.channel in p.notes)) continue;
      const others = Object.keys(p.notes).filter((k) => k !== c.channel && (p.notes[k]?.length ?? 0) > 0);
      if (!others.length) { d.push({ op: "remove", coll: `lanes/${lane.id}/blocks`, id: b.id }); continue; }
      let copy = copies.get(p.id);
      if (!copy) {
        copy = d.id("u");
        const notes = Object.fromEntries(Object.entries(p.notes).filter(([k]) => k !== c.channel));
        d.push({ op: "add", coll: "patterns", item: { ...structuredClone(p), id: copy, name: `${p.name} (no ${song.channels.find((x) => x.id === c.channel)!.name || c.channel})`, notes, derivedFrom: { source: { pattern: p.id }, transform: "clear-track", settings: { channel: c.channel } } } });
        copies.set(p.id, copy);
      }
      d.push({ op: "update", coll: `lanes/${lane.id}/blocks`, id: b.id, patch: { pattern: copy } });
    }
    return d.out;
  }
  // duplicate_range: the copy lands at `to` (default: right after the range), over whatever was there.
  const len = c.end - c.start, to = c.to ?? c.end;
  if (to < c.end - EPS && to + len > c.start + EPS) throw new InvalidCommandError("The copy would overlap the range it copies. Put it after the range or before it.");
  const source = d.lanes(lanes).flatMap((l) => l.blocks.filter((b) => inside(b, c.start, c.end)).map((b) => ({ lane: l.id, block: structuredClone(b) })));
  sliceAt(d, to, lanes);
  sliceAt(d, to + len, lanes);
  removeInside(d, to, to + len, lanes);
  for (const { lane, block } of source) d.push({ op: "add", coll: `lanes/${lane}/blocks`, item: { ...block, id: d.id("d"), start: block.start - c.start + to } });
  // A copy past a set song end extends the song, so export and freeze include it.
  const copiedEnd = Math.max(0, ...source.map(({ block }) => block.start - c.start + to + block.length));
  if (d.song.lengthBeats !== undefined && copiedEnd > d.song.lengthBeats + EPS) d.push({ op: "set", field: "lengthBeats", value: copiedEnd });
  return d.out;
}

function placeAudio(song: Song, c: Extract<DomainCommand, { op: "place_audio" }>): Primitive[] {
  const d = new Draft(song, c.idPrefix);
  const laneIndex = song.lanes.findIndex((l) => l.id === c.lane);
  if (laneIndex < 0) throw new InvalidCommandError(`No lane ${c.lane}.`);
  // The track: the one asked for (it must be an audio track), else the track already playing this file, else a new one.
  let track = c.channel;
  if (track !== undefined) {
    if (!song.channels.some((x) => x.id === track && x.kind === "audio")) throw new InvalidCommandError(`${track} is not an audio track.`);
  } else track = song.patterns.filter((p): p is Extract<Song["patterns"][number], { kind: "audio" }> => p.kind === "audio")
    .find((p) => p.asset.id === c.asset.id && song.channels.some((x) => x.id === p.channel && x.kind === "audio"))?.channel;
  const name = (c.name ?? c.asset.id).slice(0, 80);
  if (track === undefined) {
    track = d.id("t");
    d.push({ op: "add", coll: "channels", item: { id: track, name, kind: "audio" } });
  }
  const sameStretch = (x?: { sourceBpm: number; semitones: number; mode: string }) => (x === undefined) === (c.stretch === undefined) && (!x || (x.sourceBpm === c.stretch!.sourceBpm && x.semitones === c.stretch!.semitones && x.mode === c.stretch!.mode));
  let pattern = song.patterns.find((p) => p.kind === "audio" && p.channel === track && p.asset.id === c.asset.id && p.srcIn === c.srcIn && p.srcOut === c.srcOut && p.loop === c.loop && p.lengthBeats === c.lengthBeats && sameStretch(p.stretch))?.id;
  if (!pattern) {
    pattern = d.id("p");
    d.push({ op: "add", coll: "patterns", item: { id: pattern, kind: "audio", name, lengthBeats: c.lengthBeats, asset: structuredClone(c.asset), srcIn: c.srcIn, ...(c.srcOut !== undefined ? { srcOut: c.srcOut } : {}), loop: c.loop, channel: track, ...(c.stretch ? { stretch: c.stretch } : {}) } });
  }
  const target = song.lanes[laneIndex]!;
  let lane = target.id;
  if (busy(target.blocks, c.start, c.lengthBeats)) {
    lane = d.id("l");
    d.push({ op: "add", coll: "lanes", index: laneIndex + 1, item: { id: lane, name, blocks: [], muted: false, channel: track } });
  } else if (target.channel === null && target.blocks.length === 0) d.push({ op: "update", coll: "lanes", id: lane, patch: { channel: track } });
  d.push({ op: "add", coll: `lanes/${lane}/blocks`, item: { id: d.id("b"), pattern, start: c.start, length: c.lengthBeats, offset: 0, muted: false } });
  return d.out;
}

