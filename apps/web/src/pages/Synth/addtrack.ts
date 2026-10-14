// One envelope adds the instrument, home lane and a first clip. Starter phrases use the existing instrument methods;
// Sample Synth gets a home lane and chooses its sample first. Oracle's separate command makes a performance grid.
// Pure: no DOM or editor state.
import type { Command, Song } from "@creation-studio/synth";
import { DRUMS_DB, STARTER_PARAMS, starterPads } from "./drumkit.ts";
import { DELAY_BUS, REVERB_BUS } from "./fx.ts";
import { CAPS } from "./params.ts";
import { FEEL_GATE_SHARE } from "./roll.ts";
import { BASS_DB, KICK_DB } from "./template.ts";
import { chainOf, snapBeat, ORACLE_DEFAULT_ROWS } from "@creation-studio/synth";

export type TrackModule = { id: "perc" | "litesynth" | "wavetable" | "fm" | "psyfx" | "samplesynth" | "psybass" | "acid" | "kick" | "drumkit"; label: string; blurb: string; version: string };

/** The instrument modules a track can start from (names shown from the descriptors once they are loaded). */
export const TRACK_MODULES: readonly TrackModule[] = [
  { id: "litesynth", label: "Lite Synth", blurb: "Two oscillators, a filter, an LFO and the tempo-locked envelope. Plays a sixteenth-note line at once.", version: "0.1.0" },
  { id: "wavetable", label: "Wavetable", blurb: "Two morphing table oscillators, unison and per-voice modulation. Plays a sixteenth-note line at once.", version: "0.1.0" },
  { id: "fm", label: "FM Synth", blurb: "Three-operator FM: bells, electric pianos, plucks, metallic leads and pads. Plays a sixteenth-note line at once.", version: "0.1.0" },
  { id: "psyfx", label: "Psy FX", blurb: "Risers, downlifters, zaps, impacts and moving textures. Starts with one four-bar riser note.", version: "0.1.0" },
  { id: "samplesynth", label: "Sample Synth", blurb: "One sample played across the keyboard. You choose the sample first.", version: "0.1.0" },
  { id: "psybass", label: "Psy Bass", blurb: "The rolling psy bass.", version: "0.3.0" },
  { id: "acid", label: "Acid", blurb: "An acid line synth with accent and slide, for melodies and patterns. Plays a 16-step riff at once, with reverb and delay already on.", version: "0.2.0" },
  { id: "perc", label: "Hats and Perc", blurb: "Synthesized hats, shakers, rides, bells, claps, snares and toms. Starts with a velocity-shaped sixteenth-note hat line.", version: "0.1.0" },
  { id: "kick", label: "Kick", blurb: "A synthesised kick.", version: "0.2.0" },
  { id: "drumkit", label: "Drum Kit", blurb: "Eight pads with the starter sounds.", version: "0.1.0" },
];

/** C3, where C4 is 60 (the note names the panels show). */
export const LITE_NOTE = 48;

/**
 * A new Acid track's one-bar riff, in the lead range: sixteen steps on A3 (57) with jumps up an octave to A4 (69), accents on steps 1, 7, 13 and 16, and slides
 * into steps 5, 10 and 14. A note that the next one slides into is held long enough to reach it (tied); the others have the gate of the 303 feel
 * (FEEL_GATE_SHARE of a step). Page-made, so the track is heard at once.
 */
export function acidRiff(): { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean }[] {
  const steps: [number, boolean, boolean][] = [[57, true, false], [57, false, false], [69, false, false], [57, false, false], [57, false, true], [60, false, false], [57, true, false], [69, false, false], [57, false, false], [57, false, true], [62, false, false], [57, false, false], [69, true, false], [57, false, true], [60, false, false], [57, true, false]];
  return steps.map(([pitch, accent, slide], i) => ({ id: `n${i + 1}`, pitch, start: i * 0.25, duration: steps[i + 1]?.[2] === true ? 0.3 : snapBeat(0.25 * FEEL_GATE_SHARE), velocity: 0.8, slide, accent }));
}

/** An Acid track starts with its sends ON: reverb at -14 dB and delay at -16 dB (the user asked for them). */
/** A new Acid track's fader: -10 dB. Alone at 0 dB it peaked at +1.9 dBFS with the Classic Sound (0.0 as added), the master limiter's ceiling and over; at -10 dB the Classic peak is about -8 dB (apps/web/scripts/acid-level.ts). */
export const ACID_VOL_DB = -10;

/**
 * The fader a new track starts at, by module: the headroom rule (apps/web/scripts/headroom.ts): a new track alone peaks about 8 dB under full scale (the Acid
 * with the Classic Sound; the others by their measured peak with the starter kit sounds as the sample), and the kick, the bass and the drums match the starter song's
 * own faders, so the master limiter stays idle for the starter song and is left for accidents. Songs that already have tracks are not touched.
 */
export const TRACK_DB: Record<TrackModule["id"], number> = { perc: -3, litesynth: -3, wavetable: -3, fm: -4.5, psyfx: -3, samplesynth: -6, psybass: BASS_DB, acid: ACID_VOL_DB, kick: KICK_DB, drumkit: DRUMS_DB };
export const ACID_SENDS: Record<string, number> = { [REVERB_BUS]: -14, [DELAY_BUS]: -16 };
/**
 * The Acid track's EQ: a low shelf of -12 dB at 150 Hz. The EQ3 has shelves and a peak, not a cut, so this is a shelf (12 dB down below 150 Hz, none at
 * the top), not a true high-pass; the Acid's own filter already keeps its resonance out of the lows.
 */
export const ACID_EQ: Record<string, number> = { low_freq: 150, low_gain: -12 };

/** The AssetRef a Sample Synth keeps (the row's name is for the list, not the song). */
const sampleRef = (s: TrackSample) => {
  const { name: _name, ...ref } = s;
  return { provider: "library", sensitive: false, retention: "keep", ...ref };
};

const free = (prefix: string, taken: readonly string[]) => {
  let n = 1;
  while (taken.includes(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/** A sample for a new Sample Synth track: the reference the song keeps (see `padSampleFor` in picker.ts). */
export type TrackSample = { id: string; provider?: string; licence?: string; parentAsset?: string; name?: string };

/** One envelope: instrument, home lane and first clip. Sample Synth leaves its lane empty until a sample is chosen. */
export function addTrackCommands(song: Song, moduleId: TrackModule["id"], opts: { sample?: TrackSample; name?: string } = {}): Command[] | undefined {
  const mod = TRACK_MODULES.find((m) => m.id === moduleId);
  if (mod === undefined) return undefined;
  const channelId = free(moduleId, song.channels.map((c) => c.id));
  const same = song.channels.filter((c) => c.instrument?.nodes[0]?.module.id === moduleId).length;
  const name = (opts.name ?? (same === 0 ? mod.label : `${mod.label} ${same + 1}`)).slice(0, 40);
  const eqVersion = song.channels.flatMap((c) => c.inserts.nodes).find((n) => n.module.id === "eq3")?.module.version ?? "0.1.0";
  const data: Record<string, unknown> =
    moduleId === "drumkit"
      ? { pads: starterPads() }
      : moduleId === "samplesynth"
        ? { ...(opts.sample ? { sample: sampleRef(opts.sample) } : {}), root: 60, loop: "off" }
        : moduleId === "wavetable"
          ? { osc1Table: { kind: "factory", id: "analog" }, osc2Table: { kind: "factory", id: "analog" } }
          : {};
  const commands: Command[] = [
    {
      op: "add",
      coll: "channels",
      item: {
        id: channelId,
        name,
        kind: "instrument",
        colour: CAPS[song.channels.length % CAPS.length],
        volDb: TRACK_DB[moduleId],
        instrument: { nodes: [{ id: "inst", module: { id: mod.id, version: mod.version }, state: { params: moduleId === "drumkit" ? { ...STARTER_PARAMS } : moduleId === "acid" ? { dist_type: 0 } : {}, data } }], macros: [] },
        inserts: chainOf([{ id: "eq", module: { id: "eq3", version: eqVersion }, state: { params: moduleId === "acid" ? { ...ACID_EQ } : {}, data: {} }, bypass: false }]),
        sends: song.buses.map((b) => (moduleId === "acid" && ACID_SENDS[b.id] !== undefined ? { bus: b.id, levelDb: ACID_SENDS[b.id]!, pre: false, on: true } : { bus: b.id, levelDb: -12, pre: false, on: false })),
      },
    },
  ];
  const laneId = free("L", song.lanes.map((l) => l.id));
  commands.push({ op: "add", coll: "lanes", item: { id: laneId, name, channel: channelId, blocks: [] } });
  if (moduleId !== "samplesynth") {
    const patternId = free(moduleId === "perc" ? "perc" : moduleId === "psyfx" ? "psyfx" : moduleId === "acid" ? "acid" : moduleId === "fm" ? "fm" : moduleId === "wavetable" ? "wt" : "lite", song.patterns.map((p) => p.id));
    const blockId = free("lb", song.lanes.flatMap((l) => l.blocks.map((b) => b.id)));
    const notes = moduleId === "kick" || moduleId === "drumkit" ? Array.from({ length: 4 }, (_, i) => ({ id: `n${i + 1}`, pitch: 36, start: i, duration: 0.25, velocity: 0.8, slide: false })) : moduleId === "psybass" ? Array.from({ length: 12 }, (_, i) => ({ id: `n${i + 1}`, pitch: 36, start: Math.floor(i / 3) + (i % 3 + 1) * 0.25, duration: 0.25, velocity: 0.8, slide: false })) : moduleId === "psyfx" ? [{ id: "n1", pitch: 60, start: 0, duration: 16, velocity: 0.8, slide: false }] : moduleId === "acid" ? acidRiff() : Array.from({ length: 16 }, (_, i) => ({ id: `n${i + 1}`, pitch: moduleId === "perc" ? 42 : LITE_NOTE, start: i * 0.25, duration: moduleId === "perc" ? 0.08 : 0.25, velocity: moduleId === "perc" ? [0.85, 0.45, 0.65, 0.5][i % 4]! : 0.8, slide: false }));
    commands.push(
      { op: "add", coll: "patterns", item: { id: patternId, kind: "midi", name: name, lengthBeats: moduleId === "psyfx" ? 16 : 4, notes: { [channelId]: notes } } },
      { op: "add", coll: `lanes/${laneId}/blocks`, item: { id: blockId, pattern: patternId, start: 0, length: moduleId === "psyfx" ? 16 : 4 } },
    );
  }
  return commands;
}

/** The columns a new Oracle grid starts with (scenes 1 to 8; the face can show up to 16). */
export const ORACLE_COLUMNS = 8;
/** A new Oracle track's fader: its cells are conformed generated audio at full level, so it starts under the others like a Sample Synth. */
export const ORACLE_TRACK_DB = -6;

/**
 * The commands that add an Oracle track: the instrument channel (head module `oracle` 0.1.0, the same EQ insert and sends as any track) and its grid
 * (the default rows, eight scenes, quantize `bar`, no cells) in ONE envelope, so it is one undo step. The grid lives in `song.oracle`, not in the node.
 * Oracle is a desk instrument with no pattern: nothing plays until a cell is launched.
 */
export function addOracleTrackCommands(song: Song, opts: { name?: string } = {}): Command[] {
  const channelId = free("oracle", [...song.channels.map((c) => c.id), ...song.oracle.map((o) => o.id)]);
  const same = song.channels.filter((c) => c.instrument?.nodes[0]?.module.id === "oracle").length;
  const name = (opts.name ?? (same === 0 ? "Oracle" : `Oracle ${same + 1}`)).slice(0, 40);
  const eqVersion = song.channels.flatMap((c) => c.inserts.nodes).find((n) => n.module.id === "eq3")?.module.version ?? "0.1.0";
  return [
    {
      op: "add",
      coll: "channels",
      item: {
        id: channelId,
        name,
        kind: "instrument",
        colour: CAPS[song.channels.length % CAPS.length],
        volDb: ORACLE_TRACK_DB,
        instrument: { nodes: [{ id: "inst", module: { id: "oracle", version: "0.1.0" }, state: { params: {}, data: {} } }], macros: [] },
        inserts: chainOf([{ id: "eq", module: { id: "eq3", version: eqVersion }, state: { params: {}, data: {} }, bypass: false }]),
        sends: song.buses.map((b) => ({ bus: b.id, levelDb: -12, pre: false, on: false })),
      },
    },
    {
      op: "add",
      coll: "oracle",
      item: {
        id: channelId,
        rows: ORACLE_DEFAULT_ROWS.map((r) => ({ id: r.id, name: r.name, role: r.role, engine: "ace-turbo", prompt: "" })),
        cells: [],
        scenes: Array.from({ length: ORACLE_COLUMNS }, (_, col) => ({ id: `s${col + 1}`, col, name: `Scene ${col + 1}` })),
        quantize: "bar",
      },
    },
  ];
}
