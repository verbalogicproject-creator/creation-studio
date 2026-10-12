import { VOICE, type VoiceFeed, type VoiceState } from "../engine/voice.ts";

/** One polling clock and one engine slot per bridge, whatever the number of readers.
 * Opening can fail while audio starts or slots are full; retry while subscribed.
 */
export function voiceSubscription(open: () => VoiceFeed | undefined) {
  const listeners = new Set<(state: VoiceState | undefined) => void>();
  let feed: VoiceFeed | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => { feed?.stop(); feed = undefined; };
  const tick = () => {
    timer = undefined;
    if (!listeners.size) return;
    feed ??= open();
    const state = feed?.read();
    for (const listener of listeners) listener(state);
    if (listeners.size) timer = setTimeout(tick, Math.ceil(1000 / VOICE.HZ));
  };
  return {
    subscribe(listener: (state: VoiceState | undefined) => void) {
      const first = listeners.size === 0;
      listeners.add(listener);
      // Data starts on the clock, so opening readers cannot exceed the update limit.
      if (first) timer = setTimeout(tick, Math.ceil(1000 / VOICE.HZ));
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true; listeners.delete(listener);
        if (!listeners.size) { clearTimeout(timer); timer = undefined; reset(); }
      };
    },
    reset,
    dispose() { listeners.clear(); clearTimeout(timer); timer = undefined; reset(); },
  };
}
