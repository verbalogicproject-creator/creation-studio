// Pro EQ listen control (DOM-free): `listen` is 0 (off) or a band 1..8. It is only ever a bridge GESTURE that is never
// committed, so it is audible at once, never an undo step and never saved in the song; letting go cancels the gesture, which
// returns the parameter to its base (0). A hold (Alt or a long press on a handle) wins over a latch (the inspector key) and
// gives it back when released.
import type { Gesture, ParamBridge } from "../bridge.ts";

export const LISTEN_PARAM = "listen";

export function createListen(bridge: ParamBridge) {
  const supported = bridge.spec.params.some((p) => p.name === LISTEN_PARAM);
  let gesture: Gesture | undefined, current = 0, held = 0, latched = 0;
  const apply = (band: number) => {
    if (!supported || band === current) return;
    gesture?.cancel(); gesture = undefined; current = 0;
    if (band >= 1 && band <= 8) { gesture = bridge.begin([LISTEN_PARAM]); gesture.set(LISTEN_PARAM, band); current = band; }
  };
  return {
    get supported() { return supported; },
    /** The band being listened to now (0 = none). */
    get band() { return current; },
    get latched() { return latched; },
    hold(band: number) { held = band; apply(band); },
    release() { if (!held) return; held = 0; apply(latched); },
    toggleLatch(band: number) { latched = latched === band ? 0 : band; if (!held) apply(latched); },
    /** Never leave it on: the face unmounts, the window loses focus. */
    dispose() { held = 0; latched = 0; apply(0); },
  };
}
export type ListenControl = ReturnType<typeof createListen>;
