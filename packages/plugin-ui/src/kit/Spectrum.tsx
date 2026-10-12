import { useEffect, useRef, useState } from "react";
import { levelDbOf, type ParamBridge } from "../bridge.ts";
import { Meter } from "./Meter.tsx";
import { prefersStill, viewOf } from "./realm.ts";

/** The dB range the glass draws: the floor and the top of the scale. */
export const SPECTRUM_DB = { floor: -90, top: 0 } as const;
/** A level in dB as 0..1 of the meter's travel (-60 dB to 0 dB). */
export const meterNorm = (db: number) => Number.isFinite(db) ? Math.min(1, Math.max(0, (db + 60) / 60)) : 0;

/**
 * The node's output as the listener hears it, from the bridge's analysis feed (T22): a filled band spectrum in the glass and
 * an output meter with peak hold. One animation frame loop per face; the feed is stopped on unmount. Without a feed (the
 * engine is off, or the bridge has none) it says so, and reduced motion freezes the drawing while the meter keeps reading.
 */
export function SpectrumGlass({ bridge }: { bridge: ParamBridge }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [level, setLevel] = useState<{ db: number; peak: number } | undefined>(undefined);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const feed = bridge.analysis?.watch();
    setLive(feed !== undefined);
    if (!feed) return;
    const view = viewOf(canvas.current), still = prefersStill(canvas.current);
    let raf = 0, peak = -Infinity, peakAt = 0, lastMeter = 0;
    const draw = (t: number) => {
      raf = view.requestAnimationFrame(draw);
      const bands = feed.read();
      if (!bands) return;
      const db = levelDbOf(bands);
      if (db > peak || t - peakAt > 1500) { peak = db; peakAt = t; }
      if (t - lastMeter > 66) { lastMeter = t; setLevel({ db, peak }); }
      const el = canvas.current, g = el?.getContext("2d");
      if (!el || !g || still) return;
      const w = el.clientWidth, h = el.clientHeight, dpr = viewOf(el).devicePixelRatio || 1;
      if (el.width !== Math.round(w * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const y = (v: number) => h - (Math.min(SPECTRUM_DB.top, Math.max(SPECTRUM_DB.floor, v)) - SPECTRUM_DB.floor) / (SPECTRUM_DB.top - SPECTRUM_DB.floor) * h;
      const css = viewOf(el).getComputedStyle(el);
      g.beginPath(); g.moveTo(0, h);
      for (let i = 0; i < bands.length; i++) g.lineTo((i + 0.5) / bands.length * w, y(bands[i]!));
      g.lineTo(w, h); g.closePath();
      g.fillStyle = css.getPropertyValue("--pf-analysis-fill").trim() || "rgba(150, 170, 160, .18)"; g.fill();
      g.strokeStyle = css.getPropertyValue("--pf-analysis-line").trim() || "rgba(170, 190, 180, .55)"; g.lineWidth = 1; g.stroke();
    };
    raf = view.requestAnimationFrame(draw);
    return () => { view.cancelAnimationFrame(raf); feed.stop(); };
  }, [bridge]);
  const text = level && Number.isFinite(level.db) ? `${level.db.toFixed(1)} dB` : "No signal";
  return <>
    <canvas ref={canvas} className="pf-spectrum" aria-hidden="true" />
    {!live && <div className="pf-display-name pf-spectrum-off">Start the audio to see the output</div>}
    <div className="pf-spectrum-meter"><Meter label="Output" level={meterNorm(level?.db ?? -Infinity)} peak={level ? meterNorm(level.peak) : undefined} valueText={text} /></div>
  </>;
}
