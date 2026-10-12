import { bridgeStore } from "../pages/Synth/bridge-client.ts";
import { devLamps } from "./tools/model.ts";
import { workspaceStore } from "./workspace.ts";
import "./tools/tools.css";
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
  const audio = useSession("audio");
  const lost = useSession("lost");
  const [bridge, setBridge] = useState(() => bridgeStore.getState());
  useEffect(() => bridgeStore.subscribe(setBridge), []);
  const lamps = devLamps({ ...stats, audio, lost }, bridge);
  return <footer className="desk-status" aria-label="Desk status"><span className="desk-hint">{hint}</span><span>{rate === undefined ? "Sample rate unavailable" : `${(rate / 1000).toLocaleString()} kHz`}</span><span>{stats.latencyMs === undefined ? "Latency unavailable" : `${stats.latencyMs.toFixed(1)} ms latency`}</span>{Object.entries(lamps).map(([name, lamp]) => <button key={name} type="button" className="desk-dev-lamp" data-tone={lamp.tone} aria-label={lamp.label} data-hint={lamp.label} onClick={() => workspaceStore.getState().open("dev")}><span aria-hidden="true" className="desk-dev-dot" />{name === "engine" ? `${stats.underruns} underruns` : "Agent"}</button>)}<span>{save}</span></footer>;
}
