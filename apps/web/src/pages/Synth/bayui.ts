// The rings on knobs and faders: the reach of the cables on ANY target of the patch bay (an instrument parameter, an insert's, a strip's volume, pan or send
// level), in the control's display units, read from the song's table. Cables whose source the engine owns are in it too, and say so (`engine`).
import type { ConnectionTarget, Song } from "@creation-studio/synth";
import { cablesOn } from "./bay.ts";
import { synthStore, useSynth } from "./store.ts";

export type Ring = { min: number; max: number; live: number; engine: boolean };

/** The ring of a target, or undefined when no cable reaches it. `scale` is the control's display scale (100 for a percent). */
export function ringOf(song: Song, target: ConnectionTarget | undefined, scale: number, shown: number): Ring | undefined {
  if (target === undefined || song.connections.length === 0) return undefined;
  const conns = cablesOn(song, target);
  if (conns.length === 0) return undefined;
  return { min: Math.min(...conns.map((c) => c.reach[0])) * scale, max: Math.max(...conns.map((c) => c.reach[1])) * scale, live: shown, engine: conns.every((c) => c.engine) };
}

export function useRing(target: ConnectionTarget | undefined, scale: number, shown: number): Ring | undefined {
  const song = useSynth((s) => s.song);
  return ringOf(song, target, scale, shown);
}

void synthStore;
