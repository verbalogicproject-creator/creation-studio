// The History window (DK5): the master's spectrum over the last ~20 s in Surface, Ridges or Flat.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { WindowBodyProps } from "../bodies.ts";
import { useHistoryFeed } from "./feed.ts";
import { HOME, type View } from "./Surface.tsx";
import { ROWS, chooseMode, hasWebGL, hoverAt, ageOfT, type Hover, type Mode } from "./model.ts";
import { paintFlat, paintRidges, ridgeAge } from "./paint.ts";
import "./history.css";

const Surface = lazy(() => import("./Surface.tsx"));

const MODES: { id: Mode; label: string }[] = [{ id: "surface", label: "Surface" }, { id: "ridges", label: "Ridges" }, { id: "flat", label: "Flat" }];

export const NO_AUDIO = "Start the audio to see the history";
export const BUSY = "Every spectrum slot is in use. Close a plugin window with a spectrum, and History starts by itself";

export function HistoryBody({ window: win }: WindowBodyProps) {
  const [wanted, setWanted] = useState<Mode>("surface");
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState<Hover>();
  const [cost, setCost] = useState<number>();
  const dev = typeof location !== "undefined" && new URLSearchParams(location.search).has("dev");
  const env = useMemo(() => ({ reducedMotion: typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches, webgl: hasWebGL() }), []);
  const choice = chooseMode(wanted, env);
  const { ring, audioOn, busy } = useHistoryFeed(!win.minimised, paused);
  const view = useRef<View>({ ...HOME });
  const canvas = useRef<HTMLCanvasElement>(null);
  const baselines = useRef<number[]>([]);
  const mode = choice.mode;

  // Flat and Ridges repaint when a new spectrum has been pushed (or the window is resized).
  useEffect(() => {
    // Paused or minimised, the picture is frozen: no loop at all.
    if (mode === "surface" || win.minimised || paused) return;
    let raf = 0, seen = -1, w = -1, h = -1;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      if (!el) return;
      if (ring.pushed === seen && el.clientWidth === w && el.clientHeight === h) return;
      seen = ring.pushed; w = el.clientWidth; h = el.clientHeight;
      if (mode === "flat") paintFlat(el, ring); else baselines.current = paintRidges(el, ring);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [mode, ring, win.minimised, paused]);

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (mode === "flat") setHover(hoverAt(ring, 1 - y, ageOfT(x)));
    else {
      const b = baselines.current;
      let best = 0;
      for (let i = 1; i < b.length; i++) if (Math.abs(b[i]! - y) < Math.abs(b[best]! - y)) best = i;
      setHover(hoverAt(ring, x, ridgeAge(best, ROWS)));
    }
  };

  return <div className="history" data-mode={mode}>
    <div className="history-bar">
      <div role="radiogroup" aria-label="History view" className="history-modes">
        {MODES.map((m) => <button key={m.id} type="button" role="radio" aria-checked={wanted === m.id} className={wanted === m.id ? "on" : ""} onClick={() => setWanted(m.id)}>{m.label}</button>)}
      </div>
      <button type="button" aria-pressed={paused} className={paused ? "on" : ""} onClick={() => setPaused((p) => !p)}>{paused ? "Resume" : "Pause"}</button>
      <output className="history-read" aria-live="off">
        {hover ? `${Math.round(hover.hz)} Hz${hover.note ? ` (${hover.note})` : ""}, ${hover.db.toFixed(1)} dB, ${hover.secondsAgo.toFixed(1)} s ago` : " "}
      </output>
    </div>
    {choice.reason && <p className="history-why" role="status">{choice.reason}</p>}
    <div className="history-stage">
      {!audioOn
        ? <p className="history-empty" role="status">{NO_AUDIO}</p>
        : busy
        ? <p className="history-empty" role="status">{BUSY}</p>
        : mode === "surface"
          ? <Suspense fallback={<p className="history-empty">Loading</p>}><Surface ring={ring} view={view} paused={paused} frozen={paused || win.minimised} onHover={setHover} {...(dev ? { onCost: (ms: number) => setCost(ms) } : {})} /></Suspense>
          : <canvas ref={canvas} className="history-canvas" onPointerMove={onMove} onPointerLeave={() => setHover(undefined)} aria-label={`Spectrum history, ${mode}`} />}
      {dev && cost !== undefined && <span className="history-dev">{cost.toFixed(2)} ms / frame</span>}
    </div>
  </div>;
}
