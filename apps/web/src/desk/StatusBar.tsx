import { useMidiLearn } from "../pages/Synth/midilearn.ts";
import { CpuMeter } from "../pages/Synth/parts/CpuReadout.tsx";
import { JourneyLamp } from "./windows/journeys.tsx";
import { usePerformance } from "./performance/controller.ts";
import { useLocalHealth } from "./copilot/localModel.ts";
import { synthStore } from "../pages/Synth/store.ts";
import { bridgeStore } from "../pages/Synth/bridge-client.ts";
import { devLamps } from "./tools/model.ts";
import { workspaceStore } from "./workspace.ts";
import { GpuChip } from "./gpu/GpuChip.tsx";
import "./tools/tools.css";
import { useEffect, useState, type RefObject } from "react";
import { session, useSession } from "../pages/Synth/session.ts";
export function hintOf(target: EventTarget | null): string {
  if (!(target instanceof Element)) return "";
  const hint = target.closest("[data-hint]")?.getAttribute("data-hint");
  return hint ?? target.closest("[aria-label]")?.getAttribute("aria-label") ?? "";
}
export function StatusBar({ root }: { root: RefObject<HTMLElement | null> }) {
  const keys = usePerformance((s) => s.keys), recording = usePerformance((s) => s.recording), countdown = usePerformance((s) => s.countdown);
  const learning = useMidiLearn((s) => s.learning);
  const [hint, setHint] = useState("");
  const local = useLocalHealth();
  const rate = useSession("sampleRate");
  const save = useSession("saveText");
  const [stats, setStats] = useState(() => session.stats());
  const [stretch, setStretch] = useState(() => session.stretchFallbacks());
  const [freshUnderrun, setFreshUnderrun] = useState(false);
  useEffect(() => {
    const desk = root.current;
    if (!desk) throw new Error("The status bar needs a mounted desk root.");
    const read = (e: Event) => setHint(hintOf(e.target));
    const clear = () => setHint("");
    desk.addEventListener("pointerover", read); desk.addEventListener("focusin", read); desk.addEventListener("pointerleave", clear);
    let seen = stats.underruns, faultUntil = -Infinity;
    const timer = window.setInterval(() => {
      const next = session.stats(), now = performance.now();
      if (next.underruns > seen) faultUntil = now + 2000;
      if (next.underruns < seen) faultUntil = -Infinity;
      seen = next.underruns;
      setStats(next);
      setStretch(session.stretchFallbacks());
      setFreshUnderrun(now < faultUntil);
    }, 250);
    return () => { window.clearInterval(timer); desk.removeEventListener("pointerover", read); desk.removeEventListener("focusin", read); desk.removeEventListener("pointerleave", clear); };
  }, [root]);
  const audio = useSession("audio");
  const lost = useSession("lost");
  const [bridge, setBridge] = useState(() => bridgeStore.getState());
  useEffect(() => bridgeStore.subscribe(setBridge), []);
  const lamps = devLamps({ ...stats, audio, lost }, bridge);
  return <footer className="desk-status" aria-label="Desk status"><span className="desk-hint" role="status">{learning ? `Move a controller to ${learning.mode === "move" ? "link" : "modulate"} ${learning.name}. Escape cancels.` : hint}</span><CpuMeter cpu={stats.cpu} budget={stats.budget} freshUnderrun={freshUnderrun} />{stretch.count > 0 && <span role="status" title={stretch.latest.map((f) => `${f.blockId} (${f.patternId ?? "unknown pattern"}): ${f.reason}`).join(", ")}>{stretch.count} stretched {stretch.count === 1 ? "clip plays" : "clips play"} as tape: {stretch.latest.some((f) => f.reason === "unavailable") ? "stretching unavailable" : "too many at once"}</span>}<span>{rate === undefined ? "Sample rate unavailable" : `${(rate / 1000).toLocaleString()} kHz`}</span><span>{stats.latencyMs === undefined ? "Latency unavailable" : `${stats.latencyMs.toFixed(1)} ms latency`}</span>{Object.entries(lamps).map(([name, lamp]) => <button key={name} type="button" className="desk-dev-lamp" data-tone={lamp.tone} aria-label={lamp.label} data-hint={lamp.label} onClick={() => workspaceStore.getState().open("dev")}><span aria-hidden="true" className="desk-dev-dot" />{name === "engine" ? `${stats.underruns} underruns` : "Agent"}</button>)}<button type="button" className="desk-dev-lamp" data-tone={local.state === "on" ? "on" : local.state === "busy" ? "busy" : "off"} aria-label={`Local model: ${local.state}`} data-hint={local.reason ?? `Local model: ${local.state}`} onClick={() => { synthStore.getState().setNotice(`Start the local model in a terminal: ${local.start}`); workspaceStore.getState().open("copilot"); }}><span aria-hidden="true" className="desk-dev-dot" />Local model {local.state}</button><GpuChip /><button type="button" onClick={() => workspaceStore.getState().open("midi")} data-hint="Open MIDI and keys: your MIDI keyboard, the computer keys and recording settings">MIDI / Keys {keys ? "on" : "off"}{recording === "count-in" ? ` / Count-in ${countdown}` : recording === "recording" ? " / Recording" : ""}</button><JourneyLamp /><span>{save}</span></footer>;
}
