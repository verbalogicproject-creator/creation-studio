// Live values from a control or a macro that is being moved: every parameter its cables reach gets the value it would have, straight to the
// engine (audio.ts liveParam), never to the song. The song is written once, when the gesture ends (the control's own commit).
import type { ConnectionSource, Song } from "@creation-studio/synth";
import { liveParam } from "./audio.ts";
import { affectedTargets, evaluateBay, paramTargetsOf, sourceKey, type Override } from "./bay.ts";
import { paramValue } from "./params.ts";

const lastLive = new Map<string, number>();
/** The value a control or macro was last moved to (live, before its gesture was committed), or undefined if it has not been moved in this page. Recording reads it. */
export const getLive = (source: ConnectionSource): number | undefined => lastLive.get(sourceKey(source));

/** Send the live values the `overrides` (a control's or a macro's value, in a drag) make through the table. */
export function driveLive(song: Song, overrides: readonly Override[]): void {
  for (const o of overrides) lastLive.set(sourceKey(o.source), o.value);
  const ev = evaluateBay(song, overrides);
  for (const target of affectedTargets(song, overrides.map((o) => o.source))) {
    for (const p of paramTargetsOf(song, target)) {
      const v = paramValue(song, p, ev);
      if (v !== undefined) liveParam(p, v);
    }
  }
}
