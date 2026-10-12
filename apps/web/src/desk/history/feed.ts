// One requestAnimationFrame loop that samples the master's analysis feed into the ring (DK5). The FFT itself runs in the
// render Worker; this loop only copies 128 numbers every ROW_MS. It stops while the window is minimised, while paused and
// when the audio is off.
import { useEffect, useRef, useState } from "react";
import { useAudio, watchMasterSpectrum } from "../../pages/Synth/audio.ts";
import { ROW_MS, SpectrumRing } from "./model.ts";

export function useHistoryFeed(running: boolean, paused: boolean): { ring: SpectrumRing; audioOn: boolean } {
  const ring = useRef<SpectrumRing>(undefined as unknown as SpectrumRing);
  ring.current ??= new SpectrumRing();
  const audioOn = useAudio((s) => s.status === "ready");
  const [, setSeen] = useState(0);
  useEffect(() => {
    if (!running || !audioOn) return;
    const feed = watchMasterSpectrum();
    if (!feed) return;
    let raf = 0, last = -Infinity;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (paused || t - last < ROW_MS) return;
      const bands = feed.read();
      if (!bands) return;
      last = t;
      ring.current.push(bands);
    };
    raf = requestAnimationFrame(frame);
    setSeen((n) => n + 1);
    return () => { cancelAnimationFrame(raf); feed.stop(); };
  }, [running, audioOn, paused]);
  return { ring: ring.current, audioOn };
}
