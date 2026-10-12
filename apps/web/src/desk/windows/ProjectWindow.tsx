import { useEffect, useRef, useState } from "react";
import { mediaOf, type JournalEntry, type VersionInfo, type Workspace } from "@creation-studio/synth";
import { browserJournal, type Journal } from "../../pages/Synth/journal.ts";
import { session, useSession } from "../../pages/Synth/session.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { ensureSample, forgetSample, useMissingSamples } from "../../pages/Synth/samples.ts";
import { MidiSection } from "../performance/MidiSection.tsx";
import { downloadProject, projectApi, type LibraryChoice, type ProjectApi } from "./projectApi.ts";

type Tab = "Versions" | "Recover" | "Missing media" | "MIDI";
export type ProjectWindowProps = { api?: ProjectApi; journal?: Journal; workspace?: Workspace };
const words = (e: unknown) => e instanceof Error ? e.message : String(e);
const entryKey = (entry: JournalEntry) => `${entry.songId}:${entry.idempotencyKey}`;
/** Calendar dates use the viewer's zone; optional arguments keep the labels deterministic in tests. */
export function versionDateLabel(at: string, now = new Date(), locale?: string, timeZone?: string): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return "Unknown date";
  const dayFormat = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", timeZone });
  const dayNumber = (value: Date) => {
    const parts = dayFormat.formatToParts(value);
    const part = (name: string) => Number(parts.find((p) => p.type === name)!.value);
    return Date.UTC(part("year"), part("month") - 1, part("day")) / 86400000;
  };
  const age = dayNumber(now) - dayNumber(date);
  if (age === 0) return `Today ${new Intl.DateTimeFormat(locale ?? "en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(date)}`;
  if (age === 1) return "Yesterday";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(date);
}
const styles = `
.desk .cs-project-root { color: var(--paper); background: var(--face); padding: 12px; min-height: 100%; font-size: var(--type-body); }
.desk .cs-project-root button, .desk .cs-project-root input { font: inherit; color: inherit; background: var(--well); border: 1px solid var(--lip); border-radius: 3px; padding: 6px 9px; }
.desk .cs-project-root button { cursor: pointer; } .desk .cs-project-root button:disabled { opacity: .5; cursor: default; }
.desk .cs-project-root :focus-visible { outline: 2px solid var(--pitch); outline-offset: 2px; }
.desk .cs-project-actions, .desk .cs-project-tabs, .desk .cs-project-row-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.desk .cs-project-tabs [aria-selected=true] { border-color: var(--pulse); color: var(--pulse); }
.desk .cs-project-list { list-style: none; padding: 0; margin: 12px 0; }
.desk .cs-project-row { border-top: 1px solid var(--edge); padding: 10px 0; }
.desk .cs-project-row p { margin: 0 0 8px; }
.desk .cs-project-row .cs-project-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-top: 4px; }
.desk .cs-project-meta { font-variant-numeric: tabular-nums; } .desk .cs-project-empty, .desk .cs-project-meta { color: var(--etched); }
.desk .cs-project-root pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 180px; overflow: auto; font-family: var(--font); }
.desk .cs-project-file { display: flex; align-items: center; gap: 6px; margin: 10px 0; }
.desk .cs-project-choices { display: flex; flex-direction: column; gap: 5px; max-height: 200px; overflow: auto; }
.desk .cs-project-error { color: var(--fault); } .desk .cs-project-root form { margin: 10px 0; }`;

/** Content only. The desk owns the frame and the session owns the song and engine. */
export function ProjectWindow({ api = projectApi, journal = browserJournal, workspace }: ProjectWindowProps = {}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const songId = useSession("songId"), revision = useSession("revision"), save = useSession("save");
  const probed = useMissingSamples();
  const [tab, setTab] = useState<Tab>("Versions");
  const [versions, setVersions] = useState<VersionInfo[]>([]), [entries, setEntries] = useState<JournalEntry[]>([]);
  const [missing, setMissing] = useState<string[]>([]), [choices, setChoices] = useState<LibraryChoice[]>([]);
  const [locating, setLocating] = useState<string>(), [query, setQuery] = useState("");
  const [naming, setNaming] = useState(false), [name, setName] = useState("");
  const [discard, setDiscard] = useState<string>(), [includeUser, setIncludeUser] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>(), [notice, setNotice] = useState<string>();
  const [generation, setGeneration] = useState(0);
  const saved = save === "saved", refresh = () => setGeneration((v) => v + 1);
  useEffect(() => {
    let active = true;
    setVersions([]); setMissing([]); setEntries([]); setLocating(undefined); setDiscard(undefined); setError(undefined);
    const load = async () => {
      if (tab === "Recover") { const rows = await journal.list(); if (active) setEntries(rows); }
      else if (songId && tab === "Versions") { const rows = await api.versions(songId); if (active) setVersions(rows); }
      else if (songId && tab === "Missing media") { const rows = await api.missing(songId); if (active) setMissing(rows); }
    };
    void load().catch((e: unknown) => { if (active) setError(words(e)); });
    const timer = tab === "Recover" ? setInterval(() => { void journal.list().then((rows) => { if (active) setEntries(rows); }).catch((e: unknown) => { if (active) setError(words(e)); }); }, 1000) : undefined;
    return () => { active = false; if (timer !== undefined) clearInterval(timer); };
  }, [api, journal, songId, revision, tab, generation]);
  async function act(action: () => Promise<void>, reload = true) {
    if (busy) return;
    setBusy(true); setError(undefined);
    try { await action(); if (reload) refresh(); } catch (e) { setError(words(e)); } finally { setBusy(false); }
  }
  const used = new Set(mediaOf(synthStore.getState().song).map((m) => m.id));
  const pendingKeys = new Set(synthStore.getState().pending.map((e) => `${songId}:${e.idempotencyKey}`));
  const recoverable = entries.filter((e) => !pendingKeys.has(entryKey(e)));
  const missingIds = [...new Set([...missing, ...probed.filter((id) => used.has(id))])];
  async function saveFile(format: "csp" | "cspz") {
    if (!songId) throw new Error("Open a saved song before saving a project file.");
    const blob = await api.save(songId, format, workspace, includeUser);
    downloadProject(blob, `${songId}.${format}`);
    setNotice("The project download is ready.");
  }
  return <div className="cs-project-root">
    <style>{styles}</style>
    <div className="cs-project-actions">
      <button disabled={busy || !songId || !saved} onClick={() => void act(() => saveFile("csp"))}>Save project (.csp)</button>
      <button disabled={busy || !songId || !saved} onClick={() => void act(() => saveFile("cspz"))}>Collect and save (.cspz)</button>
    </div>
    <label className="cs-project-file"><input type="checkbox" checked={includeUser} onChange={(e) => setIncludeUser(e.target.checked)} /> Include my Sounds and presets</label>
    <div className="cs-project-file"><button type="button" disabled={busy || !saved} onClick={() => fileInput.current?.click()}>Open project…</button><input ref={fileInput} hidden aria-label="Open project file" type="file" accept=".csp,.cspz,application/json,application/zip" disabled={busy || !saved} onChange={(e) => {
      const file = e.target.files?.[0]; e.target.value = "";
      if (file) void act(async () => {
        const imported = await api.open(file);
        await session.openSong(imported.song.id);
        setMissing(imported.missing);
        setNotice(imported.missing.length ? `Opened the project. ${imported.missing.length} samples are missing; use Missing media to locate them.` : "Opened the project.");
      });
    }} /></div>
    {!saved && <p className="cs-project-empty">Wait for the song to save before changing versions or project files.</p>}
    {notice && <p className="cs-project-notice" role="status">{notice}</p>}
    {error && <p className="cs-project-error" role="alert">{error}</p>}
    <div className="cs-project-tabs" role="tablist" aria-label="Project">
      {(["Versions", "Recover", "Missing media", "MIDI"] as const).map((value) => <button key={value} role="tab" aria-selected={tab === value} aria-controls={`cs-project-${value.replace(" ", "-")}`} onClick={() => setTab(value)}>{value}</button>)}
    </div>
    <div className="cs-project-panel" role="tabpanel" id={`cs-project-${tab.replace(" ", "-")}`} aria-label={tab}>
      {tab === "MIDI" && <MidiSection />}
      {tab === "Versions" && <>
        <button disabled={busy || !songId || !saved} onClick={() => setNaming(true)}>Save version…</button>
        {naming && <form onSubmit={(e) => { e.preventDefault(); if (songId) void act(async () => { await api.saveVersion(songId, name.trim()); setNaming(false); setName(""); }); }}>
          <label>Version name <input autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button disabled={busy || !name.trim() || !saved}>Save version</button> <button type="button" onClick={() => setNaming(false)}>Cancel</button>
        </form>}
        {versions.length === 0 ? <p className="cs-project-empty">No saved versions yet.</p> : <ul className="cs-project-list">{versions.map((v) => <li className="cs-project-row" key={v.revision}>
          <p>{v.label || "Saved version"} <span className="cs-project-meta">Revision {v.revision} <time dateTime={v.at}>{versionDateLabel(v.at)}</time></span></p>
          <div className="cs-project-row-actions"><button disabled={busy || !saved} onClick={() => void act(async () => { await api.restore(songId!, v.revision, false); await session.refresh(); setNotice(`Restored revision ${v.revision}.`); })}>Restore</button>
            <button disabled={busy || !saved} onClick={() => void act(async () => { const song = await api.restore(songId!, v.revision, true); await session.openSong(song.id); })}>Open as new song</button></div>
        </li>)}</ul>}
      </>}
      {tab === "Recover" && <>
        {recoverable.length === 0 ? <p className="cs-project-empty">No edits need recovery.</p> : <ul className="cs-project-list">{recoverable.map((entry) => <li className="cs-project-row" key={entryKey(entry)}>
          <p>{entry.label ?? "Unnamed edit"} <span className="cs-project-meta">{entry.songId}</span> <time className="cs-project-meta" dateTime={entry.at}>{versionDateLabel(entry.at)}</time></p>
          <details><summary>Read edit</summary><pre>{JSON.stringify(entry, null, 2)}</pre></details>
          {discard === entryKey(entry) ? <div><p>Discard this edit? This cannot be undone.</p><button disabled={busy} onClick={() => void act(async () => { await journal.remove(entry.songId, entry.idempotencyKey); setDiscard(undefined); })}>Discard edit</button> <button onClick={() => setDiscard(undefined)}>Keep edit</button></div> : <button onClick={() => setDiscard(entryKey(entry))}>Discard</button>}
        </li>)}</ul>}
      </>}
      {tab === "Missing media" && <>
        {missingIds.length === 0 ? <p className="cs-project-empty">No samples are missing.</p> : <ul className="cs-project-list">{missingIds.map((id) => <li className="cs-project-row" key={id}>
          <p>{id}</p><div className="cs-project-row-actions"><button disabled={busy || !saved} onClick={() => void act(async () => { setChoices(await api.library()); setLocating(id); setQuery(""); }, false)}>Locate…</button>
            <button disabled={busy} onClick={() => void act(async () => { forgetSample(id); await ensureSample(id); setMissing(await api.missing(songId!)); })}>Retry</button></div>
          {locating === id && <div><label>Find a library sample <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} /></label><div className="cs-project-choices" role="group" aria-label="Library samples">
            {choices.filter((a) => a.title.toLowerCase().includes(query.toLowerCase()) || a.id.includes(query)).map((a) => <button key={a.id} disabled={busy} onClick={() => void act(async () => { await api.relink(songId!, id, a.id); forgetSample(id); await session.refresh(); setLocating(undefined); setMissing(await api.missing(songId!)); })}>{a.title} <span className="cs-project-meta">{a.id}</span></button>)}
            {choices.length === 0 && <p className="cs-project-empty">No library samples are available.</p>}
          </div><button onClick={() => setLocating(undefined)}>Cancel</button></div>}
        </li>)}</ul>}
      </>}
    </div>
  </div>;
}
