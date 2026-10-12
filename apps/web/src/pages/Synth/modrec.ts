// The modulation recorder (INV-051): arm a macro or a surface control, play, move it, stop. The moves are held in memory while the transport plays (nothing
// is written to the song), thinned to one point per 1/64 beat and a small value step; on stop each armed control that moved becomes ONE envelope: a painted
// shape on a modulation block, cabled to the control (set mode), all in a single command envelope (one undo step). A control that already has an automation
// shape is punched instead: only the recorded range is replaced (automation.ts `rideCore`, the same rule as a knob ride). A parameter's own
// "Record automation" (pluginbridge.ts) is the same idea for plugin parameters; XY pads are not recordable (a cable target has no axis).
import { create } from "zustand";
import type { Command, ConnectionSource, ConnectionTarget, Song } from "@creation-studio/synth";
import { applyCommands, specOf } from "@creation-studio/synth";
import { playbackBeat, useAudio } from "./audio.ts";
import { MACRO_FACTS, addCable, defaultReach, sameTarget, sourceName, sourceKey, targetCatalog } from "./bay.ts";
import { rideCore, type Take } from "./automation.ts";
import { placeShapeCommands } from "./playlist.ts";
import { addShapeCommand, newShape } from "./shapes.ts";
import { synthStore } from "./store.ts";

/** The finest spacing of recorded points, in beats, and the smallest value step (unit space) worth a new point. */
export const MODREC_STEP = 1 / 64;
export const MODREC_TOLERANCE = 0.004;

export type ModSample = { beat: number; value: number };

/** Collects one control's moves: a sample is kept when it is at least STEP beats and TOLERANCE after the last kept one (a loop wrap always is); the last one seen is added at the end so the line finishes where the hand did. */
export function createModTake(opts: { step?: number; tolerance?: number } = {}) {
  const step = opts.step ?? MODREC_STEP, tol = opts.tolerance ?? MODREC_TOLERANCE;
  const kept: ModSample[] = [];
  let seen: ModSample | undefined;
  let wrapped = false;
  return {
    add(beat: number, value: number, loopOn = false): void {
      const s = { beat, value: Math.min(1, Math.max(0, value)) };
      const last = kept.at(-1);
      seen = s;
      if (last === undefined) { kept.push(s); return; }
      if (s.beat < last.beat - 1e-9) { if (loopOn) wrapped = true; kept.push(s); return; }
      if (s.beat - last.beat >= step - 1e-9 && Math.abs(s.value - last.value) >= tol) kept.push(s);
    },
    get seen(): ModSample | undefined { return seen; },
    get count(): number { return kept.length; },
    /** The thinned line, ending on the last sample seen. */
    finish(): Take | undefined {
      if (kept.length === 0) return undefined;
      const out = [...kept];
      if (seen !== undefined && seen !== out.at(-1) && seen.beat >= out.at(-1)!.beat) out.push(seen);
      return { samples: out, wrapped };
    },
  };
}

/** The cable target a recordable source stands for: a macro or a control (not an XY axis). */
export function modTarget(song: Song, s: ConnectionSource): ConnectionTarget | undefined {
  if (s.kind === "macro") return song.channels.find((c) => c.id === s.channel)?.instrument === undefined ? undefined : { kind: "macro", channel: s.channel, ref: s.ref };
  if (s.kind === "control" && s.axis === undefined) {
    const c = song.surface.controls.find((x) => x.id === s.ref);
    return c !== undefined && c.type !== "xy" && c.type !== "shape" ? { kind: "control", ref: s.ref } : undefined;
  }
  return undefined;
}

/** A new shape on a modulation block, cabled to the target (set mode, the whole 0..1 range): the commands, or undefined when the song refuses the cable. */
export function envelopeCommands(song: Song, target: ConnectionTarget, name: string, span: { start: number; lengthBeats: number; points?: import("@creation-studio/synth").ShapePoint[] }): Command[] | { problem: string } | undefined {
  const entry = targetCatalog(song).find((e) => sameTarget(e.target, target)) ?? { target, param: MACRO_FACTS };
  const shape = newShape(song, { lengthBeats: span.lengthBeats, name: name.slice(0, 60) });
  if (span.points) shape.layers[0]!.points = span.points.map((p) => ({ ...p }));
  const next = { ...song, shapes: [...song.shapes, shape] };
  const place = placeShapeCommands(next, shape.id);
  if (!place) return undefined;
  const reach = defaultReach(entry);
  const cable = addCable(next, { kind: "shape", ref: shape.id, layer: shape.layers[0]!.id, axis: "y" }, entry, { mode: "set", min: reach.min, max: reach.max });
  if (!cable.commands) return { problem: cable.problem! };
  return [addShapeCommand(shape), ...place.commands.map((c) => c.op === "add" && c.coll === `lanes/${place.lane}/blocks` ? { ...c, item: { ...c.item, start: span.start, length: span.lengthBeats } } : c), ...cable.commands];
}

/** The commands for a set of takes, one envelope: each take punched over its automation shape or made a new one. Takes that come to nothing are left out. */
export function modrecCommands(song: Song, takes: readonly { source: ConnectionSource; take: Take }[]): Command[] {
  const commands: Command[] = [];
  let next = song;
  for (const { source, take } of takes) {
    const target = modTarget(next, source);
    if (target === undefined) continue;
    const plan = rideCore(next, { target, converter: specOf(MACRO_FACTS), base: 0, build: (span) => envelopeCommands(next, target, `${sourceName(next, source)} recorded`, span) }, take);
    if (!plan) continue;
    commands.push(...plan);
    next = applyCommands(next, plan).song;
  }
  return commands;
}

// ---------- the recorder's state ----------

const sources = new Map<string, ConnectionSource>();
const live = new Map<string, ReturnType<typeof createModTake>>();

export const useModRec = create<{ armed: string[]; recording: boolean }>(() => ({ armed: [], recording: false }));
export const isModArmed = (s: ConnectionSource): boolean => useModRec.getState().armed.includes(sourceKey(s));
let installed = false;

/** Latch a source on or off. Returns whether it is armed now (false for a source that cannot be recorded). */
export function toggleModRec(s: ConnectionSource): boolean {
  const key = sourceKey(s);
  if (modTarget(synthStore.getState().song, s) === undefined) return false;
  const armed = useModRec.getState().armed;
  if (armed.includes(key)) { sources.delete(key); live.delete(key); useModRec.setState({ armed: armed.filter((k) => k !== key) }); return false; }
  sources.set(key, s);
  useModRec.setState({ armed: [...armed, key] });
  install();
  return true;
}

/** A value reached the engine for a source (live.ts driveLive): kept in memory when it is armed and the transport plays. Never touches the song. */
export function modRecCapture(s: ConnectionSource, value: number, beat?: number): void {
  const key = sourceKey(s);
  if (!sources.has(key) || !useAudio.getState().playing) return;
  let take = live.get(key);
  if (!take) { take = createModTake(); live.set(key, take); useModRec.setState({ recording: true }); }
  take.add(beat ?? playbackBeat(), value, synthStore.getState().song.loop.enabled);
}

/** The finger let go: the line holds the last value up to now. */
export function modRecRelease(s: ConnectionSource, beat?: number): void {
  const take = live.get(sourceKey(s));
  if (take?.seen !== undefined && useAudio.getState().playing) take.add(beat ?? playbackBeat(), take.seen.value, synthStore.getState().song.loop.enabled);
}

/** Write what was recorded, if anything: ONE edit. Returns whether the song changed. */
export function finishModRec(): boolean {
  const takes = [...live].flatMap(([key, t]) => { const take = t.finish(); return take && sources.has(key) ? [{ source: sources.get(key)!, take }] : []; });
  live.clear();
  useModRec.setState({ recording: false });
  if (takes.length === 0) return false;
  const commands = modrecCommands(synthStore.getState().song, takes);
  return commands.length > 0 && synthStore.getState().edit(takes.length === 1 ? `Record ${sourceName(synthStore.getState().song, takes[0]!.source)}` : "Record controls", commands);
}

function install() {
  if (installed) return;
  installed = true;
  useAudio.subscribe((s, prev) => { if (prev.playing && !s.playing) finishModRec(); });
  synthStore.subscribe((s, prev) => { if (s.song.id !== prev.song.id) resetModRec(); });
}

/** For tests: forget every arm and take. */
export function resetModRec(): void {
  sources.clear(); live.clear();
  useModRec.setState({ armed: [], recording: false });
}
