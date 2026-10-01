// Add track: a new channel with an instrument, in ONE envelope. The node has the module's own defaults (no parameters set), an EQ insert like the
// Lite Rack's, every send off, and a colour. The Lite Synth also gets a one-bar pattern of sixteenth notes on C3 on a lane of its own, so it is heard at
// once; the Drum Kit gets the starter sounds (its pads are samples); the Sample Synth needs a sample and is not made without one. Pure: no DOM.
import type { Command, Song } from "@creation-studio/synth";
import { STARTER_PARAMS, starterPads } from "./drumkit.ts";
import { CAPS } from "./params.ts";

export type TrackModule = { id: "litesynth" | "samplesynth" | "psybass" | "acid" | "kick" | "drumkit"; label: string; blurb: string; version: string };

/** The instrument modules a track can start from (names shown from the descriptors once they are loaded). */
export const TRACK_MODULES: readonly TrackModule[] = [
  { id: "litesynth", label: "Lite Synth", blurb: "Two oscillators, a filter, an LFO and the tempo-locked envelope. Plays a sixteenth-note line at once.", version: "0.1.0" },
  { id: "samplesynth", label: "Sample Synth", blurb: "One sample played across the keyboard. You choose the sample first.", version: "0.1.0" },
  { id: "psybass", label: "Psy Bass", blurb: "The rolling psy bass.", version: "0.3.0" },
  { id: "acid", label: "Acid", blurb: "A resonant acid bass with accent and slide. Plays a 16-step riff at once.", version: "0.1.0" },
  { id: "kick", label: "Kick", blurb: "A synthesised kick.", version: "0.2.0" },
  { id: "drumkit", label: "Drum Kit", blurb: "Eight pads with the starter sounds.", version: "0.1.0" },
];

/** C3, where C4 is 60 (the note names the panels show). */
export const LITE_NOTE = 48;

/**
 * A new Acid track's one-bar riff: sixteen steps on A1 with octave jumps to A2, accents on steps 1, 7, 13 and 16, and slides into steps 5, 10 and 14. A note
 * that the next one slides into is held long enough to reach it (tied); the others have the short gate of the 303 feel. Page-made, so the track is heard at once.
 */
export function acidRiff(): { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean }[] {
  const steps: [number, boolean, boolean][] = [[33, true, false], [33, false, false], [45, false, false], [33, false, false], [33, false, true], [36, false, false], [33, true, false], [45, false, false], [33, false, false], [33, false, true], [38, false, false], [33, false, false], [45, true, false], [33, false, true], [36, false, false], [33, true, false]];
  return steps.map(([pitch, accent, slide], i) => ({ id: `n${i + 1}`, pitch, start: i * 0.25, duration: steps[i + 1]?.[2] === true ? 0.3 : 0.125, velocity: 0.8, slide, accent }));
}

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

/** The commands that add a track of this module. undefined for a Sample Synth without a sample, or an unknown module. */
export function addTrackCommands(song: Song, moduleId: TrackModule["id"], opts: { sample?: TrackSample; name?: string } = {}): Command[] | undefined {
  const mod = TRACK_MODULES.find((m) => m.id === moduleId);
  if (mod === undefined || (moduleId === "samplesynth" && opts.sample === undefined)) return undefined;
  const channelId = free(moduleId, song.channels.map((c) => c.id));
  const same = song.channels.filter((c) => c.instrument?.nodes[0]?.module.id === moduleId).length;
  const name = (opts.name ?? (same === 0 ? mod.label : `${mod.label} ${same + 1}`)).slice(0, 40);
  const eqVersion = song.channels.flatMap((c) => c.inserts.nodes).find((n) => n.module.id === "eq3")?.module.version ?? "0.1.0";
  const data: Record<string, unknown> =
    moduleId === "drumkit"
      ? { pads: starterPads() }
      : moduleId === "samplesynth"
        ? { sample: sampleRef(opts.sample!), root: 60, loop: "off" }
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
        instrument: { nodes: [{ id: "inst", module: { id: mod.id, version: mod.version }, state: { params: moduleId === "drumkit" ? { ...STARTER_PARAMS } : {}, data } }], macros: [] },
        inserts: { nodes: [{ id: "eq", module: { id: "eq3", version: eqVersion }, state: { params: {}, data: {} }, bypass: false }], edges: [], macros: [] },
        sends: song.buses.map((b) => ({ bus: b.id, levelDb: -12, pre: false, on: false })),
      },
    },
  ];
  if (moduleId === "litesynth" || moduleId === "acid") {
    const patternId = free(moduleId === "acid" ? "acid" : "lite", song.patterns.map((p) => p.id));
    const laneId = free("L", song.lanes.map((l) => l.id));
    const blockId = free("lb", song.lanes.flatMap((l) => l.blocks.map((b) => b.id)));
    const notes = moduleId === "acid" ? acidRiff() : Array.from({ length: 16 }, (_, i) => ({ id: `n${i + 1}`, pitch: LITE_NOTE, start: i * 0.25, duration: 0.25, velocity: 0.8, slide: false }));
    commands.push(
      { op: "add", coll: "patterns", item: { id: patternId, kind: "midi", name: name, lengthBeats: 4, notes: { [channelId]: notes } } },
      { op: "add", coll: "lanes", item: { id: laneId, name, blocks: [] } },
      { op: "add", coll: `lanes/${laneId}/blocks`, item: { id: blockId, pattern: patternId, start: 0, length: 64 } },
    );
  }
  return commands;
}
