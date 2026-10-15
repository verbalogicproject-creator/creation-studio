import { useEffect, useRef, useState } from "react";
import { collaborativeReport, director, journeyText, useDirector, type Journey, type JourneyKind } from "../../debug/director.ts";
import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { refusalList, type Refusal } from "../../debug/reporters.ts";
import { workspaceStore } from "../workspace.ts";
import "./journeys.css";

export const JOURNEY_KINDS: readonly JourneyKind[] = ["note", "cc", "gesture", "command", "cable", "arm", "engine", "record", "system"];
export type JourneyFilter = "all" | "broken" | JourneyKind;
export function visibleJourneys(journeys: readonly Journey[], filter: JourneyFilter) {
  return journeys.filter((j) => filter === "all" || (filter === "broken" ? j.broken !== undefined : j.kind === filter));
}
/** When a refusal was last said, in the console's words: "12 s ago", "3 min ago". */
export function refusalAge(last: number, now: number): string {
  const s = Math.max(0, Math.round((now - last) / 1000));
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
}
/** The Refusals tab: what the page told the user it could not do, most often first. */
export function RefusalList({ refusals, now }: { refusals: readonly Refusal[]; now: number }) {
  if (refusals.length === 0) return <p>No refusals yet. When the page says it cannot do something, it is counted here.</p>;
  return <ol className="journey-refusals" aria-label="Refusals">{refusals.map((r) => <li key={r.id} className="journey-refusal"><span className="journey-mark" data-broken="true">{r.count}x</span><span className="journey-title">{r.words}</span><span>{refusalAge(r.last, now)}</span></li>)}</ol>;
}
export function JourneyLamp() {
  const broken = useDirector((s) => s.broken);
  return <button type="button" className="desk-dev-lamp" data-tone={broken > 0 ? "fault" : "off"} aria-label={`Journeys: ${broken} broken`} data-hint="Open Journeys to trace notes, controls and song edits" onClick={() => workspaceStore.getState().open("journeys")}><span className="desk-dev-dot" aria-hidden="true" />Journeys {broken}</button>;
}
/** A separate active component ensures minimising unsubscribes from history and stops the session clock. */
export function JourneysBody({ window }: WindowBodyProps) { return window.minimised ? null : <JourneysConsole />; }
export function JourneysConsole() {
  const journeys = useDirector((s) => s.journeys);
  const sessionStart = useDirector((s) => s.sessionStart);
  const [filter, setFilter] = useState<JourneyFilter>("all");
  const [tab, setTab] = useState<"journeys" | "refusals">("journeys");
  const [clock, setClock] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const confirmation = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const visible = visibleJourneys(journeys, filter);
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 1000); return () => { clearInterval(timer); clearTimeout(confirmation.current); }; }, []);
  useEffect(() => { if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [journeys, filter]);
  const copy = async (report: boolean) => {
    const text = report ? collaborativeReport() : visible.map(journeyText).join("\n\n");
    setCopied(false); setFallback(""); clearTimeout(confirmation.current);
    try {
      const clipboard = list.current?.ownerDocument.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error("Clipboard unavailable");
      await clipboard.writeText(text);
      setCopied(true); confirmation.current = setTimeout(() => setCopied(false), 2000);
    } catch { setFallback(text || "No visible journeys"); }
  };
  const seconds = Math.max(0, Math.floor((clock - sessionStart) / 1000));
  return <section className="desk-journeys" aria-label="Journey console">
    <div className="journey-toolbar"><button type="button" onClick={() => { director.clear(); setFallback(""); setCopied(false); }}>Clear</button><button type="button" onClick={() => void copy(false)}>Copy</button><button type="button" title="Copy report for Claude" onClick={() => void copy(true)}>Copy report</button><span>Session {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span><span>{visible.length} shown / {journeys.length} kept</span><span role="status">{copied ? "Copied" : ""}</span></div>
    <div className="journey-tabs" role="group" aria-label="Console tabs">{(["journeys", "refusals"] as const).map((t) => <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === "journeys" ? "Journeys" : "Refusals"}</button>)}</div>
    {tab === "refusals" ? <RefusalList refusals={refusalList()} now={clock} /> : <>
    <div className="journey-filters" role="group" aria-label="Journey filters">{(["all", "broken", ...JOURNEY_KINDS] as const).map((kind) => <button type="button" key={kind} aria-pressed={filter === kind} onClick={() => { follow.current = true; setFilter(kind); }}>{kind[0].toUpperCase() + kind.slice(1)}</button>)}</div>
    {fallback && <label className="journey-fallback">Clipboard refused. Select and copy this text.<textarea readOnly aria-label="Report copy fallback" value={fallback} onFocus={(e) => e.currentTarget.select()} /></label>}
    <div ref={list} className="journey-list" onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
      {visible.length === 0 && <p>No journeys in this filter.</p>}
      {visible.map((j) => <details key={j.id} className="journey-row"><summary><span className="journey-mark" data-broken={j.broken !== undefined}>{j.broken !== undefined ? "✗" : j.done ? "✓" : "…"}</span><span>{j.kind}</span><span className="journey-title">{j.title}</span><span>{(j.stages.at(-1)?.at ?? 0).toFixed(0)} ms</span></summary><ol>{j.stages.map((stage, index) => <li key={index}><span className="journey-mark" data-broken={stage.ok === false}>{stage.ok === null ? "–" : stage.ok ? "✓" : "✗"}</span><span>{stage.name}</span><span>{stage.at.toFixed(0)} ms</span><span>{stage.detail}</span></li>)}</ol></details>)}
    </div>
    </>}
  </section>;
}
registerBody("journeys", JourneysBody);
