import { Recorder, type Command, type RecordOptions, type Song } from "@creation-studio/synth";
import { beatsPerBar, collOf, freshIds, midiPattern } from "../../pages/Synth/roll.ts";

// The piano layout DAWs use (Ableton, Bitwig): the home row is the white keys from C (A, S, D, F, G, H, J, then K, L, ;, ' for the
// next octave) and the row above holds the black keys where they sit on a piano (W, E, T, Y, U, then O, P). R, Q and I play nothing,
// so R stays the Record key while Keys is on; Z and X move the octave.
export const KEY_NOTES: Readonly<Record<string, number>> = {
  a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11,
  k: 12, o: 13, l: 14, p: 15, ";": 16, "'": 17,
};
export function keyPitch(key: string, octave: number): number | undefined {
  const offset = KEY_NOTES[key.toLowerCase()];
  if (offset === undefined) return undefined;
  const pitch = octave * 12 + offset;
  return pitch >= 0 && pitch <= 127 ? pitch : undefined;
}
export const countInBeats = (song: Song, bars: number) => beatsPerBar(song) * bars;
export const countInEnd = (startSeconds: number, bpm: number, beats: number) => startSeconds + beats * 60 / bpm;

/** No mutation until stop: even a new destination stays in this take's pending commands. */
export function prepareTake(song: Song, channel: string, beat: number, options: RecordOptions = {}, selection?: { lane?: string; pattern?: string; block?: string }) {
  const selected = (lane: string, block: { id: string; pattern: string }) => selection && (selection.block !== undefined ? block.id === selection.block : selection.pattern !== undefined && block.pattern === selection.pattern && (selection.lane === undefined || lane === selection.lane));
  const candidates = song.lanes.flatMap((lane) => lane.blocks.flatMap((block) => {
    const pattern = midiPattern(song, block.pattern);
    return !lane.muted && !block.muted && block.start <= beat && beat < block.start + block.length && pattern && (Object.hasOwn(pattern.notes, channel) || selected(lane.id, block)) ? [{ block, pattern, lane: lane.id }] : [];
  })).sort((a, b) => b.block.start - a.block.start);
  const found = candidates.find((c) => selected(c.lane, c.block)) ?? candidates[0];
  const prefix: Command[] = [];
  const pattern = found?.pattern.id ?? freshIds(song.patterns.map((p) => p.id), 1, "p")[0]!;
  // A new destination starts at the bar holding the playhead (a fractional playhead must not make a clip off the grid).
  const start = found?.block.start ?? Math.floor(beat / beatsPerBar(song) + 1e-9) * beatsPerBar(song);
  const length = found?.pattern.lengthBeats ?? Math.max(beatsPerBar(song), song.loop.end - song.loop.start);
  let block = found?.block.id;
  let lane = found?.lane;
  if (!found) {
    const existingLane = song.lanes.find((l) => !l.muted);
    lane = existingLane?.id ?? freshIds(song.lanes.map((l) => l.id), 1, "L")[0]!;
    block = freshIds(song.lanes.flatMap((l) => l.blocks.map((b) => b.id)), 1, "b")[0]!;
    prefix.push({ op: "add", coll: "patterns", item: { id: pattern, kind: "midi", name: "Recorded pattern", lengthBeats: length, notes: { [channel]: [] } } });
    if (!existingLane) prefix.push({ op: "add", coll: "lanes", item: { id: lane, name: "Notes", blocks: [] } });
    prefix.push({ op: "add", coll: `lanes/${lane}/blocks`, item: { id: block, pattern, start, length, offset: 0, muted: false } });
  }
  const recorder = new Recorder({ ...options, loop: song.loop, origin: start - (found?.block.offset ?? 0), lengthBeats: length, existing: found?.pattern.notes[channel] ?? [], idPrefix: `rec${freshIds(found?.pattern.notes[channel]?.map((n) => n.id) ?? [], 1)[0]}_` });
  let stopped = false;
  return {
    recorder, pattern, block: block!, lane: lane!, channel,
    stop(at: number): Command[] {
      if (stopped) return [];
      stopped = true;
      const result = recorder.stop(at), coll = collOf({ pattern, channel });
      if (!result.add.length && !result.remove.length) return [];
      return [...prefix, ...result.remove.map((id): Command => ({ op: "remove", coll, id })), ...result.add.map((item): Command => ({ op: "add", coll, item }))];
    },
  };
}

export type NoteSink = { on(source: string, pitch: number, velocity: number): void; off(source: string): void; param(name: "bend" | "mod_wheel", unit: number): void; cc(channel: number, controller: number, value: number): boolean };
export type InputMessage = ReturnType<typeof import("@creation-studio/synth").parseMidiMessage>;
/** Pedal state belongs to the MIDI channel and device, not to the armed track. */
export class MidiRouter {
  private pedal = new Set<string>();
  private held = new Map<string, { group: string; released: boolean }>();
  constructor(private sink: NoteSink) {}
  message(device: string, m: InputMessage) {
    if (!("channel" in m)) return;
    const group = `${device}:${m.channel}`, source = `${group}:${"note" in m ? m.note : ""}`;
    if (m.type === "noteOn") { this.held.set(source, { group, released: false }); this.sink.on(source, m.note, m.velocity); }
    if (m.type === "noteOff") {
      const held = this.held.get(source);
      if (held && this.pedal.has(group)) held.released = true;
      else { this.held.delete(source); this.sink.off(source); }
    }
    if (m.type === "pitchbend") this.sink.param("bend", (m.value + 1) / 2);
    if (m.type === "cc") {
      const mapped = this.sink.cc(m.channel, m.controller, m.value);
      if (m.controller === 1 && !mapped) this.sink.param("mod_wheel", m.value / 127);
      if (m.controller === 64) {
        if (m.value >= 64) this.pedal.add(group);
        else { this.pedal.delete(group); for (const [key, h] of this.held) if (h.group === group && h.released) { this.held.delete(key); this.sink.off(key); } }
      }
      if (m.controller === 120 || m.controller === 123) {
        this.pedal.delete(group);
        for (const [key, h] of this.held) if (h.group === group) { this.sink.off(key); this.held.delete(key); }
      }
    }
  }
  clear(device?: string) {
    for (const [source, h] of this.held) if (!device || h.group.startsWith(`${device}:`)) { this.sink.off(source); this.held.delete(source); }
    for (const group of this.pedal) if (!device || group.startsWith(`${device}:`)) this.pedal.delete(group);
  }
}
