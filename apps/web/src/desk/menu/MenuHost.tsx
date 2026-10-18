import { useEffect, useRef, useState, type ReactNode } from "react";
import { workspaceStore } from "../workspace.ts";
import { addPackFolder, newFromTemplate, openRecent, saveAs, saveTemplateFromSong } from "./files.ts";
import { BUILT_IN_TEMPLATES, deleteUserTemplate, userTemplates, type Template } from "../../pages/Synth/templates.ts";
import { host, useMenuHost } from "./host.ts";

const words = (e: unknown) => e instanceof Error ? e.message : String(e);
function Dialog({ label, children, onClose }: { label: string; children: ReactNode; onClose(): void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>("input, button")?.focus(); }, []);
  return <div className="desk-menu-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section ref={ref} role="dialog" aria-modal="true" aria-label={label} className="desk-palette desk-menu-dialog" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); onClose(); } }}>
      <h2>{label}</h2>{children}
    </section>
  </div>;
}

/** A one-field form: the saved-as name, or a pack folder's path. */
function AskText({ label, field, initial, action, submit, onClose, hint }: { label: string; field: string; initial: string; action(value: string): Promise<void>; submit: string; onClose(): void; hint?: string }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return <Dialog label={label} onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); setBusy(true); setError(undefined); action(value).then(onClose, (err: unknown) => { setError(words(err)); setBusy(false); }); }}>
      <label htmlFor="desk-menu-field">{field}</label>
      <input id="desk-menu-field" required maxLength={1024} value={value} onChange={(e) => setValue(e.target.value)} />
      {hint && <p>{hint}</p>}
      {error && <p role="alert" className="cs-project-error">{error}</p>}
      <div className="desk-menu-actions"><button type="submit" disabled={busy || !value.trim()}>{submit}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </form>
  </Dialog>;
}

/** File, New from template: the built-in templates and your own, and a way to keep the open song's structure as a new one. */
function TemplatesDialog({ onClose }: { onClose(): void }) {
  const [mine, setMine] = useState<Template[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const load = () => userTemplates().then(setMine, (e: unknown) => setError(words(e)));
  useEffect(() => { void load(); }, []);
  const make = (t: Template) => { setBusy(true); setError(undefined); newFromTemplate(t).then(onClose, (e: unknown) => { setError(words(e)); setBusy(false); }); };
  return <Dialog label="New from template" onClose={onClose}>
    <ul>{[...BUILT_IN_TEMPLATES, ...mine].map((t) => <li key={t.id}><button type="button" disabled={busy} onClick={() => make(t)}>{t.label}</button> <span>{t.blurb}</span>
      {t.user && <button type="button" aria-label={`Delete the template ${t.label}`} onClick={() => { void deleteUserTemplate(t.id).then(load, (e: unknown) => setError(words(e))); }}>Delete</button>}</li>)}</ul>
    <form onSubmit={(e) => { e.preventDefault(); setError(undefined); saveTemplateFromSong(name).then(() => { setName(""); return load(); }, (err: unknown) => setError(words(err))); }}>
      <label htmlFor="desk-template-name">From this song</label>
      <input id="desk-template-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <p>Keeps this song's tracks, Sounds and sections as a template of your own. Notes and audio are left out.</p>
      <div className="desk-menu-actions"><button type="submit" disabled={!name.trim()}>Save as template</button></div>
    </form>
    {error && <p role="alert" className="cs-project-error">{error}</p>}
    <div className="desk-menu-actions"><button type="button" onClick={onClose}>Close</button></div>
  </Dialog>;
}

/** The dialogs and the short notice the menu bar's commands ask for (host.ts). Mounted once in the desk. */
export function MenuHost() {
  const dialog = useMenuHost((s) => s.dialog);
  const notice = useMenuHost((s) => s.notice);
  const recent = useMenuHost((s) => s.recent);
  const close = () => host.show(undefined);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useMenuHost.getState().clearNotice(), notice.tone === "fault" ? 12000 : 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  return <>
    {dialog?.kind === "new-unsaved" && <Dialog label="Start a new project" onClose={close}>
      <p>This song has changes that are not saved yet. Keep them: wait for the save badge to say saved, then choose New project again.</p>
      <p>If the badge does not clear, Project, Recover lists the edits that are still waiting.</p>
      <div className="desk-menu-actions"><button type="button" onClick={() => { workspaceStore.getState().open("project"); close(); }}>Open Project</button><button type="button" onClick={close}>Keep editing</button></div>
    </Dialog>}
    {dialog?.kind === "saveas" && <AskText label="Save as" field="Name of the new project" initial={dialog.title} submit="Save a copy" action={(v) => saveAs(v)} onClose={close} hint="This makes a new song from the saved one and opens it. The original stays in your library. Chrome then asks where to save the file; Save (Ctrl+S) rewrites that file." />}
    {dialog?.kind === "pack" && <AskText label="Add a sample pack folder" field="Folder path" initial="" submit="Add pack" action={addPackFolder} onClose={close} hint="The full path of a folder of audio files, starting with /. The files are read in place and never copied." />}
    {dialog?.kind === "templates" && <TemplatesDialog onClose={close} />}
    {dialog?.kind === "recent" && <Dialog label="Open recent" onClose={close}>
      {recent.length === 0 ? <p>Nothing opened yet. Songs you open appear here.</p> : <ul>{recent.map((r) => <li key={r.id}><button type="button" onClick={() => { close(); void openRecent(r.id).catch((e: unknown) => host.say(words(e), "fault")); }}>{r.title || "Untitled song"}</button></li>)}</ul>}
      <div className="desk-menu-actions"><button type="button" onClick={close}>Close</button></div>
    </Dialog>}
    {notice && <div className="desk-menu-notice" role={notice.tone === "fault" ? "alert" : "status"} data-tone={notice.tone} onClick={() => useMenuHost.getState().clearNotice()}>{notice.text}</div>}
  </>;
}
