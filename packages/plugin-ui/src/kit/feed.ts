// One animation frame loop over a face's analysis feed (T22): hands each new spectrum to `draw` (unless reduced motion is on)
// and returns the output level with a 1.5 s peak hold, updated about 15 times a second. The feed is stopped on unmount.
import { useEffect, useRef, useState, type RefObject } from "react";
import { levelDbOf, type ParamBridge } from "../bridge.ts";
import { prefersStill, viewOf } from "./realm.ts";

export type FeedLevel = { db: number; peak: number };

export function useAnalysisFeed(bridge: ParamBridge, draw?: (bands: Float32Array) => void, host?: RefObject<Element | null>): { level: FeedLevel | undefined; live: boolean } {
  const [level, setLevel] = useState<FeedLevel>();
  const [live, setLive] = useState(false);
  const painter = useRef(draw); painter.current = draw;
  useEffect(() => {
    const feed = bridge.analysis?.watch();
    setLive(feed !== undefined);
    if (!feed) return;
    const view = viewOf(host?.current), still = prefersStill(host?.current);
    let raf = 0, peak = -Infinity, peakAt = 0, lastMeter = 0;
    const frame = (t: number) => {
      raf = view.requestAnimationFrame(frame);
      const bands = feed.read();
      if (!bands) return;
      const db = levelDbOf(bands);
      if (db > peak || t - peakAt > 1500) { peak = db; peakAt = t; }
      if (t - lastMeter > 66) { lastMeter = t; setLevel({ db, peak }); }
      if (!still) painter.current?.(bands);
    };
    raf = view.requestAnimationFrame(frame);
    return () => { view.cancelAnimationFrame(raf); feed.stop(); };
  }, [bridge]);
  return { level, live };
}

/** Paint a band spectrum as a filled area on a canvas, with x from a frequency mapping (0..1 of the width). -90..0 dB fills the height. */
export function paintSpectrum(el: HTMLCanvasElement | null, bands: Float32Array, xOf: (hz: number) => number, fill = "rgba(159, 186, 172, .14)") {
  const g = el?.getContext("2d");
  if (!el || !g) return;
  const w = el.clientWidth, h = el.clientHeight, dpr = viewOf(el).devicePixelRatio || 1;
  if (el.width !== Math.round(w * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.beginPath(); g.moveTo(0, h);
  for (let i = 0; i < bands.length; i++) g.lineTo(xOf(20 * 1000 ** ((i + 0.5) / bands.length)) * w, h - Math.min(1, Math.max(0, (bands[i]! + 90) / 90)) * h);
  g.lineTo(w, h); g.closePath();
  g.fillStyle = fill; g.fill();
}
