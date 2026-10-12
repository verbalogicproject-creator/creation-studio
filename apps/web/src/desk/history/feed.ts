// One requestAnimationFrame loop that samples the master's analysis feed into the ring (DK5). The FFT itself runs in the
// render Worker; this loop only copies 128 numbers every ROW_MS. While the window is minimised, paused or the audio is off,
// there is no loop and no spectrum slot held. When all the engine's spectrum slots are taken, it says so and tries again
// every second until one frees up (DK5 Grok review, Major 2).
import { useEffect, useRef, useState } from "react";
import { useAudio, watchMasterSpectrum } from "../../pages/Synth/audio.ts";
import { ROW_MS, SpectrumRing } from "./model.ts";

const RETRY_MS = 1000;

export function useHistoryFeed(running: boolean, paused: boolean): { ring: SpectrumRing; audioOn: boolean; busy: boolean } {
  const ring = useRef<SpectrumRing>(undefined as unknown as SpectrumRing);
  ring.current ??= new SpectrumRing();
  const audioOn = useAudio((s) => s.status === "ready");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!running || !audioOn || paused) { setBusy(false); return; }
    let raf = 0, retry: ReturnType<typeof setTimeout> | undefined, last = -Infinity, closed = false;
    let feed: ReturnType<typeof watchMasterSpectrum>;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (t - last < ROW_MS) return;
      const bands = feed?.read();
      if (!bands) return;
      last = t;
      ring.current.push(bands);
    };
    const start = () => {
      if (closed) return;
      feed = watchMasterSpectrum();
      if (!feed) { setBusy(true); retry = setTimeout(start, RETRY_MS); return; }
      setBusy(false);
      raf = requestAnimationFrame(frame);
    };
    start();
    return () => { closed = true; cancelAnimationFrame(raf); clearTimeout(retry); feed?.stop(); };
  }, [running, audioOn, paused]);
  return { ring: ring.current, audioOn, busy };
}
