import { applyCommands, toUnit, type Song, type Command, type ShapePoint } from "@creation-studio/synth";
import { midiTarget, midiTargetEntry, targetKey, targetLabel } from "./targets.ts";
import type { MidiTarget } from "../../pages/Synth/lasttouched.ts";
import { rideCore } from "../../pages/Synth/automation.ts";
import { createModTake } from "../../pages/Synth/modrec.ts";
import { addCable, targetCatalog, sameTarget } from "../../pages/Synth/bay.ts";
import { newShape, addShapeCommand } from "../../pages/Synth/shapes.ts";
import { placeShapeCommands } from "../../pages/Synth/playlist.ts";

function recordingEnvelope(song: Song, info: NonNullable<ReturnType<typeof midiTarget>>, span: { start: number; lengthBeats: number; points?: ShapePoint[] }): Command[] | undefined {
  const entry = targetCatalog(song).find((e) => sameTarget(e.target, info.cable)) ?? midiTargetEntry(song, info);
  const shape = newShape(song, { lengthBeats: span.lengthBeats, name: `${targetLabel(song, info.target)} recorded`.slice(0, 60) });
  shape.layers[0]!.points = span.points ?? [];
  const next = { ...song, shapes: [...song.shapes, shape] };
  const place = placeShapeCommands(next, shape.id);
  const cable = addCable(next, { kind: "shape", ref: shape.id, layer: shape.layers[0]!.id, axis: "y" }, entry, { mode: "set", min: info.converter.min, max: info.converter.max });
  if (!place || !cable.commands) return;
  return [addShapeCommand(shape), ...place.commands.map((c) => c.op === "add" && c.coll === `lanes/${place.lane}/blocks` ? { ...c, item: { ...c.item, start: span.start, length: span.lengthBeats } } : c), ...cable.commands];
}
/** One recorder for every hardware-linked destination, stamped at the audible beat by its caller. */
export class ControllerRecorder {
  private takes = new Map<string, { target: MidiTarget; take: ReturnType<typeof createModTake> }>();
  add(song: Song, target: MidiTarget, value: number, beat: number) {
    const info = midiTarget(song, target);
    if (!info) return;
    const key = targetKey(target);
    let entry = this.takes.get(key);
    if (!entry) { entry = { target: structuredClone(target), take: createModTake() }; this.takes.set(key, entry); }
    entry.take.add(beat, toUnit(info.converter, value), song.loop.enabled);
  }
  stop(song: Song, beat: number): { label: string; commands: Command[] } {
    const commands: Command[] = [];
    let next = song;
    for (const { target, take } of this.takes.values()) {
      if (take.seen) take.add(beat, take.seen.value, song.loop.enabled);
      const info = midiTarget(next, target), recorded = take.finish();
      if (!info || !recorded) continue;
      const plan = rideCore(next, { target: info.cable, converter: info.converter, base: info.base, build: (span) => recordingEnvelope(next, info, span) },
        { ...recorded, samples: recorded.samples.map((s) => ({ ...s, value: info.converter.track.fromPos(s.value) })) });
      if (!plan) continue;
      next = applyCommands(next, plan).song;
      commands.push(...plan);
    }
    this.takes.clear();
    return { label: "Record controller moves", commands };
  }
  clear() { this.takes.clear(); }
}
