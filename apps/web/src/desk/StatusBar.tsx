import { useEffect, useState, type RefObject } from "react";
import { session, useSession } from "../pages/Synth/session.ts";
export function hintOf(target: EventTarget | null): string {
  if (!(target instanceof Element)) return "";
  const hint = target.closest("[data-hint]")?.getAttribute("data-hint");
  return hint ?? target.closest("[aria-label]")?.getAttribute("aria-label") ?? "";
}
export function StatusBar({ root }: { root: RefObject<HTMLElement | null> }) {
  const [hint, setHint] = useState("");
  const rate = useSession("sampleRate");
  const save = useSession("saveText");
  const [stats, setStats] = useState(() => session.stats());
  useEffect(() => {
    const desk = root.current;
    if (!desk) throw new Error("The status bar needs a mounted desk root.");
    const read = (e: Event) => setHint(hintOf(e.target));
    const clear = () => setHint("");
    desk.addEventListener("pointerover", read); desk.addEventListener("focusin", read); desk.addEventListener("pointerleave", clear);
    const timer = window.setInterval(() => setStats(session.stats()), 250);
    return () => { window.clearInterval(timer); desk.removeEventListener("pointerover", read); desk.removeEventListener("focusin", read); desk.removeEventListener("pointerleave", clear); };
  }, [root]);
  return <footer className="desk-status" aria-label="Desk status"><span className="desk-hint">{hint}</span><span>{rate === undefined ? "Sample rate unavailable" : `${(rate / 1000).toLocaleString()} kHz`}</span><span>{stats.latencyMs === undefined ? "Latency unavailable" : `${stats.latencyMs.toFixed(1)} ms latency`}</span><span>{stats.underruns} underruns</span><span>{save}</span></footer>;
}
