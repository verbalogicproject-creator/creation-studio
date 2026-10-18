// The song: one JSON document for a whole Synth-tab project. Time is in beats (1/960 grid);
// the tempo map turns beats into seconds. Edits go through commands (commands.ts), never by
// writing this document directly, so undo, the CLI, MCP and AI features all agree.
import { z } from "zod";
import { AssetRef, Beats, Curve, Duration, Id } from "./common.ts";
import { Connection, Shape, SongMidi, Surface } from "./bay.ts";
import { Macro, Patch } from "./patch.ts";
import { Oracle } from "./oracle.ts";
import { upgradeSong } from "./upgrade.ts";

/**
 * 2 (2026-10-11, DK1c): patches are graphs with explicit audio edges between the implicit ends `in` and `out`; buses have sends;
 * the master has mute and pan; a sidechain key belongs to a node (`PatchNode.key`), not a channel. A v1 document is upgraded
 * as it is parsed (`upgrade.ts`), to exactly what the old engine played.
 */
export const SONG_SCHEMA_VERSION = 2;

export const TempoPoint = z.object({ beat: Beats, bpm: z.number().min(20).max(400) });
export const MeterPoint = z.object({ beat: Beats, numerator: z.number().int().min(1).max(32), denominator: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16), z.literal(32)]) });

/** Named parts of the song (intro, build, drop…), for arranging, AI features and RealTime. */
export const Section = z.object({
  id: Id,
  name: z.string(),
  role: z.enum(["intro", "verse", "build", "drop", "break", "chorus", "bridge", "outro", "other"]).default("other"),
  start: Beats,
  length: Duration,
  /** Regions an AI proposal must not change. */
  locked: z.boolean().default(false),
});

export const Note = z.object({
  id: Id,
  pitch: z.number().int().min(0).max(127),
  start: Beats,
  duration: Duration,
  velocity: z.number().min(0).max(1).default(0.8),
  /** Glide into this note from the previous one (acid / psy bass slides). */
  slide: z.boolean().default(false),
  /** An emphasised note: it plays at full velocity and is a mark the roll shows; cables may read it. */
  accent: z.boolean().default(false),
  /** For notes from a take: the span of the recording they came from (seconds). */
  sourceSpan: z.object({ take: Id, from: z.number().min(0), to: z.number().min(0) }).optional(),
  /** Expression kept beside the note (pitch curve, scoop), stored as an asset. */
  expressionRef: Id.optional(),
  /** A muted note stays in the pattern and in the editors but never plays or exports (DAW Wave 2b). Optional, never defaulted: a default would change every frozen track's identity. */
  muted: z.boolean().optional(),
});
export type Note = z.infer<typeof Note>;

/** A pattern made by a transform (take → notes, "bass −12", "chords under it"). Its notes stay editable. */
export const DerivedFrom = z.object({
  source: z.union([z.object({ pattern: Id, revision: z.number().int().optional() }), z.object({ take: Id, analysis: Id.optional() }), z.object({ asset: Id })]),
  transform: z.string(),
  settings: z.record(z.unknown()).default({}),
  seed: z.number().int().optional(),
});

export const MidiPattern = z.object({
  id: Id,
  kind: z.literal("midi"),
  name: z.string(),
  lengthBeats: Duration,
  /** Notes per channel, as in FL Studio: one pattern can play several instruments. */
  notes: z.record(Id, z.array(Note)).default({}),
  derivedFrom: DerivedFrom.optional(),
});

export const AudioPattern = z.object({
  id: Id,
  kind: z.literal("audio"),
  name: z.string(),
  lengthBeats: Duration,
  asset: AssetRef,
  srcIn: z.number().min(0).default(0),
  srcOut: z.number().positive().optional(),
  loop: z.boolean().default(false),
  /** Conform to the song tempo (a cached, stretched derived asset). */
  /** INV-008: `tape` changes speed and pitch together (as before); `stretch` follows the tempo and keeps the pitch (Signalsmith Stretch). */
  stretch: z.object({ sourceBpm: z.number().positive(), semitones: z.number().min(-24).max(24).default(0), mode: z.enum(["tape", "stretch"]).default("tape") }).optional(),
  /** The channel the audio plays on. */
  channel: Id,
  derivedFrom: DerivedFrom.optional(),
});

/**
 * A modulation block's pattern (the plan "how it all fits", phase 4, 2026-10-02). The curve lives in a painted shape whose clock is
 * `{ kind: "blocks" }`; this pattern only says which shape, and how long one pass is. Blocks on lanes place it, any number of times,
 * repeating like any pattern; outside every block that places it the shape lets go (its cables leave their targets at their base).
 * Where it goes is decided by cables from the shape (the patch bay), so a recorded ride can drive a control and everything cabled to it.
 */
export const AutomationPattern = z.object({
  id: Id,
  kind: z.literal("automation"),
  name: z.string(),
  lengthBeats: Duration,
  shape: Id,
});

export const Pattern = z.discriminatedUnion("kind", [MidiPattern, AudioPattern, AutomationPattern]);
export type Pattern = z.infer<typeof Pattern>;

/**
 * One placement of a pattern on a lane. Half-open: it sounds in [start, start + length).
 * `offset` is where inside the pattern playback begins; when `length` runs past the pattern's
 * end the pattern repeats. A note crossing the block's end gets its note-off at the end.
 */
/** A clip fade (pre-G06 wave, G07): its length in beats (it follows the tempo) and the curve's shape (linear, equal power, exponential). */
export const ClipFade = z.object({ beats: z.number().positive().max(4096), curve: z.enum(["lin", "eq", "exp"]).optional() });
export type ClipFade = z.infer<typeof ClipFade>;
/**
 * `gainDb`, `fadeIn` and `fadeOut` are an audio clip's own level and fades (per placement; a MIDI clip ignores them). They are
 * optional and never defaulted, so the freeze and export identity of songs without them is unchanged.
 */
export const Block = z.object({ id: Id, pattern: Id, start: Beats, length: Duration, offset: Beats.default(0), muted: z.boolean().default(false), gainDb: z.number().min(-60).max(12).optional(), fadeIn: ClipFade.optional(), fadeOut: ClipFade.optional() });
export type Block = z.infer<typeof Block>;

export const Lane = z.object({
  id: Id, name: z.string().default(""), blocks: z.array(Block).default([]),
  /** A muted lane plays none of its blocks (notes, audio or modulation). */
  muted: z.boolean().default(false),
  /**
   * The lane's home channel (DAW Wave 1, 2026-10-14): a soft hint for the desk (header icon and colour, the open-instrument
   * button, the channel a new clip is made for). The playlist stays universal: any clip may sit on any lane, and the engine
   * ignores this field. Null, not absent, so an undo that clears it survives JSON.
   */
  channel: Id.nullable().default(null),
});

/** `on: false` silences the send and keeps its level, so switching it on again restores it. */
export const Send = z.object({ bus: Id, levelDb: z.number().min(-96).max(12).default(-12), pre: z.boolean().default(false), on: z.boolean().default(true) });

export const Channel = z.object({
  id: Id,
  name: z.string(),
  /** Instrument channels play a patch; audio channels play audio patterns. */
  kind: z.enum(["instrument", "audio"]),
  instrument: Patch.optional(),
  inserts: Patch.default({}),
  volDb: z.number().min(-96).max(12).default(0),
  pan: z.number().min(-1).max(1).default(0),
  mute: z.boolean().default(false),
  solo: z.boolean().default(false),
  sends: z.array(Send).default([]),
  /** A group bus, or the master when omitted. */
  output: Id.optional(),
  /** The track's colour, a name from the design's palette ("red", "amber", …). */
  colour: z.string().max(24).optional(),
  /** Duck this channel from another channel's notes (the deterministic psy sidechain). */
  duckFrom: z.object({ channel: Id, depthDb: z.number().min(0).max(24).default(3), attackMs: z.number().min(0).default(1), releaseMs: z.number().min(1).default(60), /** `on: false` keeps the settings and ducks nothing. */ on: z.boolean().default(true) }).optional(),
  /**
   * Format 2 (DK2 C): this track plays one pad of another track's Drum Kit (a pad output), and that kit stops playing
   * the pad on its own output. The track's own instrument, if any, is not played. Notes still go to the kit's track.
   */
  source: z.object({ channel: Id, pad: z.number().int().min(1).max(8) }).optional(),
  /**
   * INV-011: the channel is frozen. Its rendered audio (`asset`) plays through the strip in place of its instrument and
   * inserts. `hash` is the channel's patch and notes when it was rendered; a different hash makes the freeze stale.
   * Null (not absent) so the first freeze's undo inverse survives JSON replay.
   */
  frozen: z.object({
    asset: AssetRef,
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    endBeat: z.number().finite().positive(),
    seconds: z.number().finite().positive(),
  }).nullable().default(null),
  /** @deprecated Format 1 only: read when a v1 song is upgraded, which moves it to the compressor's `key` and removes it. */
  sidechainFrom: Id.optional(),
});
export type Channel = z.infer<typeof Channel>;

export const Bus = z.object({
  id: Id,
  name: z.string(),
  kind: z.enum(["return", "group"]),
  inserts: Patch.default({}),
  volDb: z.number().min(-96).max(12).default(0),
  pan: z.number().min(-1).max(1).default(0),
  mute: z.boolean().default(false),
  output: Id.optional(),
  /** Format 2: a return or group can send on to another return (delay into reverb). Routing loops are refused (`engine/deps.ts`). */
  sends: z.array(Send).default([]),
});

/** A recording (Sing an idea, keys, MIDI in) and the clock facts needed to place it on the grid. */
export const Take = z.object({
  id: Id,
  kind: z.enum(["voice", "keys", "midi", "audio"]),
  asset: AssetRef.optional(),
  sampleRate: z.number().int().optional(),
  frames: z.number().int().min(0).optional(),
  /** Song beat at capture frame 0, the transport epoch it belongs to, and the measured I/O latency. */
  clockOrigin: z.object({ beat: z.number(), epoch: z.number().int().min(0), calibrationMs: z.number().default(0) }),
  region: z.object({ start: Beats, length: Duration }).optional(),
  interruptions: z.array(z.object({ from: z.number(), to: z.number() })).default([]),
  created: z.string(),
});

/** What an analysis (pitch tracking, Basic Pitch) suggested for a take. Re-analysis adds a new one. */
export const AnalysisResult = z.object({
  id: Id,
  take: Id,
  sourceHash: z.string(),
  algorithm: z.string(),
  settings: z.record(z.unknown()).default({}),
  suggestedNotes: z.array(Note).default([]),
  diagnostics: z.record(z.unknown()).default({}),
  created: z.string(),
});

export const SongObject = z.object({
  /** 1 is accepted and upgraded on parse; documents are always written as 2. */
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  id: Id,
  title: z.string(),
  /** Increases with every applied command batch; the base for revisions and drafts. */
  revision: z.number().int().min(0).default(0),
  created: z.string(),
  updated: z.string(),
  tempo: z.array(TempoPoint).min(1).default([{ beat: 0, bpm: 145 }]),
  meter: z.array(MeterPoint).min(1).default([{ beat: 0, numerator: 4, denominator: 4 }]),
  key: z.object({ tonic: z.string(), mode: z.enum(["major", "minor"]), origin: z.enum(["user", "dsp", "take"]).default("user"), uncertainty: z.number().min(0).max(1).default(0) }).optional(),
  tuningHz: z.number().min(400).max(480).default(440),
  swing: z.number().min(0).max(1).default(0),
  swingSubdivision: z.enum(["8n", "16n"]).default("16n"),
  loop: z.object({ enabled: z.boolean(), start: Beats, end: Beats }).default({ enabled: false, start: 0, end: 16 }),
  /** The song's end, set by the user's end handle. Absent: the end follows the last block. */
  lengthBeats: Beats.optional(),
  seed: z.number().int().default(1),
  sections: z.array(Section).default([]),
  patterns: z.array(Pattern).default([]),
  lanes: z.array(Lane).default([]),
  channels: z.array(Channel).default([]),
  buses: z.array(Bus).default([]),
  master: z.object({ inserts: Patch.default({}), volDb: z.number().min(-96).max(12).default(0), pan: z.number().min(-1).max(1).default(0), mute: z.boolean().default(false) }).default({}),
  macros: z.array(Macro).default([]),
  /** The patch bay: every cable in the song (bay.ts). */
  connections: z.array(Connection).default([]),
  /** Painted shapes: curves in layers, cabled through `connections` as looping modulators, automation or per-note envelopes. */
  shapes: z.array(Shape).default([]),
  /** The Macros tab: the controls you play, cabled through `connections`. */
  surface: Surface.default({}),
  /** MIDI controllers: hardware controls and their "move" links (2026-10-13). "Modulate" links are ordinary connections with a `midi` source. */
  midi: SongMidi.default({}),
  /** Oracle grids (C2, 2026-10-14): one per Oracle channel, cells as their own items so background arrivals never ride a node edit's undo. */
  oracle: z.array(Oracle).default([]),
  /** Retired 2026-10-02 (nothing ever played it): automation is a shape placed by blocks. Accepted and dropped so old songs still open. */
  automation: z.unknown().optional().transform(() => undefined),
  takes: z.array(Take).default([]),
  analyses: z.array(AnalysisResult).default([]),
});
/** The song: a v2 document, or a v1 document upgraded on the way in. */
export const Song = SongObject.transform(upgradeSong);
export type Song = z.output<typeof SongObject>;
export type SongInput = z.input<typeof SongObject>;
