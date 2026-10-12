// The Live lamp: lit while a channel is armed for playing by hand (notes then sound within one audio block), with the channel's name; a plain notice, tappable,
// when the guard switched live playing off because the phone could not keep up. `useArm` is what a view calls to say which channel it plays.
import { useEffect } from "react";
import { releaseArm, retryLive, useLive, wantArm } from "../audio.ts";
import { useSynth } from "../store.ts";

/** A view that plays `channelId` by hand: arm it while the view is on screen, let go when it leaves or the channel changes. */
export function useArm(channelId: string | undefined) {
  useEffect(() => {
    if (channelId === undefined) return;
    wantArm(channelId);
    return () => releaseArm(channelId);
  }, [channelId]);
}

export function LiveLamp() {
  const armed = useLive((s) => s.armed);
  const notice = useLive((s) => s.notice);
  const name = useSynth((s) => (armed === null ? undefined : s.song.channels.find((c) => c.id === armed)?.name));
  if (notice !== undefined) {
    return (
      <button type="button" className="cs-live cs-live--notice" data-ctl="header.live.notice" role="alert" onClick={retryLive}>
        <i className="cs-live__lamp" aria-hidden="true" />
        <span>{notice}</span>
      </button>
    );
  }
  if (armed === null) return null;
  return (
    <span className="cs-live is-on" data-ctl="header.live" role="status" title="Notes you play on this track go through the whole song: its effects, sends and the master">
      <i className="cs-live__lamp" aria-hidden="true" />
      <span>Live · {name ?? armed}</span>
    </span>
  );
}
