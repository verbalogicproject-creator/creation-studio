import { touchTarget } from "./lasttouched.ts";
// Live values from a control or a macro that is being moved: every parameter its cables reach gets the value it would have, straight to the
// engine (audio.ts liveParam), never to the song. The song is written once, when the gesture ends (the control's own commit).
import type { ConnectionSource, Song } from "@creation-studio/synth";
import { holdNode, sendNode, setTouched } from "./audio.ts";
import { sourceKey, sourceName, type Override } from "./bay.ts";
import { synthStore } from "./store.ts";
import { modRecCapture, modRecRelease } from "./modrec.ts";

const lastLive = new Map<string, number>();
/** The value a control or macro was last moved to (live, before its gesture was committed), or undefined if it has not been moved in this page. Recording reads it. */
export const getLive = (source: ConnectionSource): number | undefined => lastLive.get(sourceKey(source));

/**
 * A control or a macro is being moved: ONE value per source to the engine, which applies every cable from it (A16). The page no longer works out what each driven
 * parameter should be; what it SHOWS (rings, panel values) is computed from the same cables on the song, by nodes.ts.
 */
export function driveLive(song: Song, overrides: readonly Override[]): void {
  for (const o of overrides) {
    if (o.source.kind === "control" && o.source.axis !== "y") touchTarget({ kind: "control", ref: o.source.ref }, sourceName(song, o.source).replace(/\u00b7/g, ","));
    else if (o.source.kind === "macro") touchTarget(o.source, sourceName(song, o.source).replace(/\u00b7/g, ","));
    lastLive.set(sourceKey(o.source), o.value);
    sendNode(o.source, o.value);
    modRecCapture(o.source, o.value);
  }
}

/** onTouch for a control or macro: the finger counts as a touch (the engine renders close to the playhead) and HOLDS the sources, so cables into them yield to the hand. */
export const touching = (sources: readonly ConnectionSource[]) => (active: boolean) => {
  setTouched(active);
  for (const s of sources) {
    if (active && s.kind === "control" && s.axis !== "y") touchTarget({ kind: "control", ref: s.ref }, sourceName(synthStore.getState().song, s).replace(/\u00b7/g, ","));
    else if (active && s.kind === "macro") touchTarget(s, sourceName(synthStore.getState().song, s).replace(/\u00b7/g, ","));
    holdNode(s, active);
    if (!active) modRecRelease(s);
  }
};
