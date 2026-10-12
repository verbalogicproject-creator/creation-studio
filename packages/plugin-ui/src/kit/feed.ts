// One animation frame loop over a face's analysis feed (T22): hands each new spectrum to `draw` (unless reduced motion is on)
// and returns the output level with a 1.5 s peak hold, updated about 15 times a second. The feed is stopped on unmount.
import { useEffect, useRef, useState, type RefObject } from "react";
import { levelDbOf, type AnalysisFeed, type ParamBridge } from "../bridge.ts";
import { prefersStill, viewOf } from "./realm.ts";

export type FeedLevel = { db: number; peak: number };

/** Acquire pre/post together. A partial pair is released before opening the legacy/master fallback. */
export function openAnalysisFeeds(bridge: ParamBridge, insert = false): { post: AnalysisFeed; pre?: AnalysisFeed; stop(): void } | undefined {
  if (insert && bridge.analysis?.tap) {
    const pre = bridge.analysis.tap("pre"), post = bridge.analysis.tap("post");
    if (pre && post) return { pre, post, stop: () => { pre.stop(); post.stop(); } };
    pre?.stop(); post?.stop();
  }
  const post = bridge.analysis?.watch(insert ? "master" : undefined);
  return post ? { post, stop: () => post.stop() } : undefined;
}

export function useAnalysisFeed(bridge: ParamBridge, draw?: (bands: Float32Array, input?: Float32Array) => void, host?: RefObject<Element | null>, insert = false): { level: FeedLevel | undefined; live: boolean } {
  const [level, setLevel] = useState<FeedLevel>();
  const [live, setLive] = useState(false);
  const painter = useRef(draw); painter.current = draw;
  useEffect(() => {
    let feed = openAnalysisFeeds(bridge, insert);
    setLive(feed !== undefined);
    if (!bridge.analysis) return;
    const view = viewOf(host?.current), still = prefersStill(host?.current);
    let raf = 0, peak = -Infinity, peakAt = 0, lastMeter = 0, lastOpen = 0;
    const frame = (t: number) => {
      raf = view.requestAnimationFrame(frame);
      if (feed && (feed.post.closed || feed.pre?.closed)) { feed.stop(); feed = undefined; setLevel(undefined); setLive(false); }
      // Faces can mount before audio starts. Retry unavailable feeds without holding partial taps.
      if (!feed && t - lastOpen > 250) { lastOpen = t; feed = openAnalysisFeeds(bridge, insert); setLive(feed !== undefined); }
      const bands = feed?.post.read();
      if (!bands) return;
      const db = levelDbOf(bands);
      if (db > peak || t - peakAt > 1500) { peak = db; peakAt = t; }
      if (t - lastMeter > 66) { lastMeter = t; setLevel({ db, peak }); }
      if (!still) painter.current?.(bands, feed?.pre?.read());
    };
    raf = view.requestAnimationFrame(frame);
    return () => { view.cancelAnimationFrame(raf); feed?.stop(); };
  }, [bridge, insert]);
  return { level, live };
}

/** Paint a band spectrum as a filled area on a canvas, with x from a frequency mapping (0..1 of the width). -90..0 dB fills the height. */
export function paintSpectrum(el: HTMLCanvasElement | null, bands: Float32Array, xOf: (hz: number) => number, fill = "rgba(159, 186, 172, .14)", clear = true) {
  const g = el?.getContext("2d");
  if (!el || !g) return;
  const w = el.clientWidth, h = el.clientHeight, dpr = viewOf(el).devicePixelRatio || 1;
  if (el.width !== Math.round(w * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (clear) g.clearRect(0, 0, w, h);
  g.beginPath(); g.moveTo(0, h);
  for (let i = 0; i < bands.length; i++) g.lineTo(xOf(20 * 1000 ** ((i + 0.5) / bands.length)) * w, h - Math.min(1, Math.max(0, (bands[i]! + 90) / 90)) * h);
  g.lineTo(w, h); g.closePath();
  g.fillStyle = fill; g.fill();
}

/** Input dim, output bright, on the same frequency scale behind the response curve. */
export function paintInsertSpectrum(el: HTMLCanvasElement | null, output: Float32Array, input: Float32Array | undefined, xOf: (hz: number) => number) {
  if (input) paintSpectrum(el, input, xOf, "rgba(159, 186, 172, .10)");
  paintSpectrum(el, output, xOf, "rgba(159, 186, 172, .24)", !input);
}
