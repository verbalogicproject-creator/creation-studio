// Discoverable contracts for CLI and MCP agents; all schemas come from the command union.
import fs from "node:fs";
import path from "node:path";
import { zodToJsonSchema } from "zod-to-json-schema";
import { Command } from "../commands.ts";
import { cablableParams, moduleSpec, portsOf } from "../schema/spec.ts";
import { wamDir } from "./faust.ts";

// Keep the source doc comments verbatim where present. Coverage is checked against Command.
const descriptions: Record<Command["op"], string> = {
  set: "Replace a song field.",
  add: "Add an item to a collection.",
  remove: "Remove an item from a collection.",
  update: "Patch an item in a collection; a null value removes an optional field.",
  transpose_pattern: "Transpose selected notes in a pattern by semitones.",
  quantize_notes: "Quantize note starts and optionally lengths to a grid.",
  split_note: "Split a note at a beat into two notes.",
  merge_notes: "Merge selected notes into the first note.",
  update_notes: "Patch several notes in one step.",
  commit_take_as_pattern: "Create a MIDI pattern from a take, optionally placing it in a lane.",
  make_unique: "Copy a block's pattern so it can be edited on its own; on an automation clip the curve and the cables it drives are copied too, so editing the copy never changes the others. One undo step.",
  set_notes_muted: "Mute or unmute notes: a muted note stays in the pattern and the editors but never plays or exports. One undo step.",
  new_clip: "Make a new, empty notes clip for one track at a spot on a lane (named after the track: \"Kick 2\"), creating the lane if needed; an empty lane with no home track takes this track as its home. One undo step.",
  set_clip_fades: "Set an audio clip's gain (dB) and fades (beats and curve); null removes one. The two fades never overlap: together they fit the clip. One undo step.",
  set_lane_channel: "Set or clear a lane's home track (a hint for the desk: header, open-instrument button, the track new clips are made for). Playback is unchanged.",
  split_pattern_by_channel: "Split a block whose pattern plays several tracks into one clip per track, each on that track's home lane (made if missing), at the same place, as one clip per repeat of the pattern; the source lane goes when it is left empty with no home track. Playback is unchanged. One undo step.",
  split_into_repeats: "Split a clip longer than its pattern into one clip per repeat (the first keeps its id and fade-in, the last its fade-out, all the gain; a fade longer than its piece is shortened, as Slice does). Otherwise what plays is unchanged. One undo step.",
  split_all_into_repeats: "Split every clip longer than its pattern, on every lane (or only `lanes`), into one clip per repeat, as split_into_repeats does for one. One undo step.",
  slice_range: "Cut every clip that crosses the start or end of a time range (all lanes, or `lanes`; only `blocks` when given), so the range holds whole clips. Notes that start inside a piece play as before; a note that crosses a cut ends there, as in FL (the user's choice, 2026-10-16), unless `carryTails`: then the right piece gets its own copy of the pattern holding each cut note's tail (when the piece does not repeat the pattern). One undo step.",
  clear_range: "Remove what plays in a time range (all lanes, or `lanes`); with `channel`, only that track's clips and notes (a shared pattern gets its own copy, never an in-place edit). One undo step.",
  duplicate_range: "Copy a time range (all lanes, or `lanes`) to just after it, or to `to`, over what was there. One undo step.",
  insert_time: "Insert empty time at a beat: clips, sections and the song end after it move later; a clip across it is cut. One undo step.",
  delete_time: "Delete a time range: what plays in it goes; clips, sections and the song end after it move earlier. One undo step.",
  place_audio: "Put an audio file on the playlist at a beat: a clip on its own audio track (reused when the file already has one), on the lane if the span is free there, else on a new lane below; stretch follows the song tempo from the measured BPM. One undo step.",
  place_stems: "Put stems of an audio block on their own tracks under it (one channel, pattern and lane per stem, same placement); mute the original block. One undo step.",
  commit_oracle_take: "Record an Oracle take: each launch of a grid cell becomes an audio block on the row's own audio track (made on first use), on a lane where it fits. One undo step.",
  apply_sound: "Load a Sound (preset) onto a channel: the instrument, and the inserts, sends, duck and macros the Sound carries. One undo step.",
  add_insert: "Put an effect on a wire (`onEdge`), or at the end of the chain (just before `out`).",
  remove_insert: "Take an effect out; its wire is healed (what fed it feeds what it fed), and its cables go with it.",
  move_insert: "Move an effect onto another wire of the same patch.",
  add_branch: "A parallel branch on a wire: the module beside the dry path, both into a new Blend at 50 %. Runs once the graph engine is here.",
  connect_audio: "Connect two audio ports in a patch.",
  disconnect_audio: "Remove an audio edge from a patch.",
  set_edge: "Set an audio edge's delay or gain.",
  set_params: "Several parameters of one node in one step (an EQ handle moves frequency and gain together).",
  set_bypass: "Set a node's bypass state.",
  set_key: "Set or clear a node's sidechain key source and tap.",
  add_bus: "Add a return or group bus.",
  remove_bus: "Remove a bus: what used it outputs to the master, sends and keys to it go, and its cables go.",
  set_output: "Route a channel or bus to another bus, or to the master (null).",
  add_send: "Add a send to a bus.",
  remove_send: "Remove a send to a bus.",
  set_send: "Set a send's level, pre/post tap or enabled state.",
  remove_track: "Delete a track and everything that only made sense with it (notes, its audio patterns and their blocks, cables, note-clock shapes, keys, ducks).",
  set_pad_output: "Route pad `pad` of a Drum Kit track to track `channel` (it then plays only that pad), or back to the kit (`source: null`).",
  set_canvas_compiled: "Record a Chain Canvas's compiled Faust program (hash and structure fingerprint); sent quietly by the page when a compile is ready.",
  apply_preset: "Apply a module preset to a node: its parameters replace the node's (the rest return to defaults); its data, when it has some, replaces the node's.",
};

export function commandCatalog() {
  return Object.entries(descriptions).map(([op, description]) => ({ op, description }));
}

const schemas = new Map<string, ReturnType<typeof zodToJsonSchema>>();
/** Full command schema, or one op's schema. Cached; unknown ops are rejected. */
export function commandSchema(op?: string) {
  const key = op === undefined ? "*" : `op:${op}`;
  let schema = schemas.get(key);
  if (!schema) {
    const command = op === undefined ? Command : [...Command.options[0].options, ...Command.options[1].options, ...Command.options[2].options].find((c) => c.shape.op.value === op);
    if (!command) throw new Error(`Unknown command op: ${op}`);
    schema = zodToJsonSchema(command, { $refStrategy: "none" });
    schemas.set(key, schema);
  }
  return schema;
}

function readModule(id: string) {
  if (!/^[A-Za-z0-9._:-]+$/.test(id) || id === "." || id === "..") throw new Error(`Invalid module id: ${id}`);
  const dir = path.join(wamDir, id);
  const descriptor = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
  const metaFile = path.join(dir, "dsp-meta.json");
  const dsp = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, "utf8")) : undefined;
  return moduleSpec(id, descriptor, dsp);
}

export function listModules() {
  return fs.readdirSync(wamDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(wamDir, d.name, "descriptor.json")))
    .map((d) => readModule(d.name)).sort((a, b) => a.id.localeCompare(b.id))
    .map(({ id, name, category, version, licence }) => ({ id, name, category, version, licence }));
}

export function moduleInfo(id: string) {
  const spec = readModule(id);
  return { ...spec, ports: [...portsOf(spec, "in"), ...portsOf(spec, "out")], cablableParams: cablableParams(spec) };
}
