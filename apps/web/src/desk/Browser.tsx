import { installTrackFollow, finishAddedTrack } from "./editors/actions.ts";
import { sagIds } from "./sag/ids.ts";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { api, type Asset } from "../api.ts";
import { session } from "../pages/Synth/session.ts";
import { useSounds, loadSounds } from "../pages/Synth/sounds.ts";
import { useModules, loadModuleFacts } from "../pages/Synth/modules.ts";
import { useSamples } from "../pages/Synth/samples.ts";
import { fetchKit, fetchLibrary } from "../pages/Synth/samplesApi.ts";
import { kitRows, type LibraryAsset, type Row } from "../pages/Synth/picker.ts";
import { fetchPacks, fetchPackFiles, type PackSummary, type PackFile } from "../pages/Synth/packs.ts";
import { DRAG_MIME, type DragPayload } from "./registry.ts";
import { useWorkspace, workspaceStore } from "./workspace.ts";
import { MODULE_CATALOG } from "./catalog.ts";
import { addOracleTrackCommands, addTrackCommands, TRACK_MODULES, type TrackModule } from "../pages/Synth/addtrack.ts";
import { synthStore } from "../pages/Synth/store.ts";

/** A click on an instrument adds a track with it (one undo step); dragging still drops it where you want. */
function addInstrument(module: string, name: string) {
  const store = synthStore.getState();
  // The Samples window cannot target a Sample Synth yet: the rack's add sheet picks the sample with the track.
  if (module === "samplesynth") { store.setNotice("Sample Synth needs a sample: drag Sample Synth onto the Channel rack and choose one."); return; }
  if (module === "oracle") {
    // The Oracle track and its grid, in one envelope (one undo step).
    if (store.edit("Add Oracle track", addOracleTrackCommands(store.song))) finishAddedTrack(synthStore.getState().song.channels.at(-1)!.id);
    else store.setNotice("The Oracle could not be added.");
    return;
  }
  if (!TRACK_MODULES.some((m) => m.id === module)) { store.setNotice(`${name} cannot start a track. Drag it onto a track's insert slot instead.`); return; }
  const commands = addTrackCommands(store.song, module as TrackModule["id"]);
  if (commands && store.edit(`Add ${name} track`, commands)) { finishAddedTrack(synthStore.getState().song.channels.at(-1)!.id); store.setNotice(undefined); }
  else store.setNotice(`${name} could not be added.`);
}

export type BrowserItem = { id: string; name: string; keywords?: string; payload?: DragPayload; onOpen?: () => void; hint?: string };
export const filterItems = <T extends BrowserItem>(items: readonly T[], query: string): T[] => {
  const q = query.trim().toLowerCase();
  return items.filter((i) => `${i.name} ${i.keywords ?? ""}`.toLowerCase().includes(q));
};
export function writeDrag(e: DragEvent, payload: DragPayload) {
  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
  e.dataTransfer.effectAllowed = "copy";
}
export function BrowserItems({ items, section = "items" }: { items: readonly BrowserItem[]; section?: string }) {
  return <ul className="desk-browser-items">{items.map((i) => <li key={i.id}>
    <button data-sag-id={sagIds.browser(section, i.id)} type="button" draggable={i.payload !== undefined} onDragStart={(e) => { if (i.payload) writeDrag(e, i.payload); }} onClick={i.onOpen} data-hint={i.hint ?? (i.payload ? `Drag ${i.name} into a window` : i.name)}>{i.name}</button>
  </li>)}</ul>;
}
const words = (error: unknown) => error instanceof Error ? error.message : String(error);
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <details className="desk-browser-section" open><summary>{title}</summary>{children}</details>;
}
function PackFiles({ pack, query }: { pack: PackSummary; query: string }) {
  const [files, setFiles] = useState<PackFile[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string>();
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => { setOffset(0); setFiles([]); }, [query]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(undefined);
    const timer = window.setTimeout(() => {
      void fetchPackFiles(pack.id, { q: query, offset, limit: 200 }).then((page) => {
        if (live) { setFiles((old) => offset === 0 ? page.files : [...old, ...page.files]); setTotal(page.total); }
      }, (e: unknown) => { if (live) setError(words(e)); });
    }, 180);
    return () => { live = false; window.clearTimeout(timer); };
  }, [open, pack.id, query, offset]);
  return <details onToggle={(e) => setOpen(e.currentTarget.open)}><summary>{pack.name}</summary>
    {error && <p role="alert">{error}</p>}
    <BrowserItems section={`pack:${pack.id}`} items={files.map((f) => ({ id: f.path, name: f.name, hint: "Open Samples and kits to use this pack file", onOpen: () => { workspaceStore.getState().open("samples"); } }))} />
    {files.length < total && <button type="button" onClick={() => setOffset(files.length)}>Show more files</button>}
  </details>;
}
export function Browser() {
  useEffect(installTrackFollow, []);
  const width = useWorkspace((s) => s.browserWidth);
  const [query, setQuery] = useState("");
  const [songs, setSongs] = useState<{ id: string; title: string }[]>([]);
  const [library, setLibrary] = useState<LibraryAsset[]>([]);
  const [kit, setKit] = useState<Row[]>([]);
  const [packs, setPacks] = useState<PackSummary[]>([]);
  const [takes, setTakes] = useState<Asset[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const sounds = useSounds((s) => s.list);
  const soundStatus = useSounds((s) => s.status);
  const soundError = useSounds((s) => s.error);
  const facts = useModules((s) => s.facts);
  const failed = useModules((s) => s.failed);
  const samples = useSamples((s) => s.info);
  const missing = useSamples((s) => s.missing);
  const drag = useRef<{ x: number; width: number } | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = async <T,>(section: string, request: Promise<T>, put: (v: T) => void) => {
      await request.then((value) => { if (live) put(value); }, (error: unknown) => { if (live) setErrors((old) => ({ ...old, [section]: words(error) })); });
    };
    void Promise.all([
      load("Project", fetch("/api/songs").then(async (r) => { if (!r.ok) throw new Error(`Songs could not be read (${r.status}).`); return await r.json() as { id: string; title: string }[]; }), setSongs),
      load("Samples", fetchLibrary(), setLibrary),
      load("Kit", fetchKit(), (k) => setKit(kitRows(k))),
      load("Packs", fetchPacks(), (p) => setPacks(p.packs)),
      load("Generated takes", api.assets({ limit: "200" }), setTakes),
    ]).then(() => { if (live) setLoading(false); });
    void loadSounds();
    void loadModuleFacts(MODULE_CATALOG.map((m) => m.id));
    return () => { live = false; };
  }, []);
  const sampleItems: BrowserItem[] = [...kit.map((r) => ({ id: r.id, name: r.name, payload: { kind: "sample" as const, asset: r.id } })),
    ...library.filter((a) => a.mime.startsWith("audio/")).map((a) => ({ id: a.id, name: a.title, payload: { kind: "sample" as const, asset: a.id } }))];
  for (const id of Object.keys(samples)) if (!sampleItems.some((i) => i.id === id)) sampleItems.push({ id, name: id, payload: { kind: "sample", asset: id } });
  const soundItems = filterItems(sounds.map((s) => ({ id: s.id, name: s.name, keywords: `${s.tags.join(" ")} ${s.description ?? ""}`, payload: { kind: "sound" as const, sound: s.id, module: s.module.id } })), query);
  return <aside className="desk-browser" aria-label="Browser" style={{ width, flexBasis: width }}>
    <div className="desk-browser-heading">Browser</div>
    <label className="desk-search"><span className="desk-sr">Search browser</span><input aria-label="Search browser" placeholder="Search browser" value={query} onChange={(e) => setQuery(e.target.value)} /><button type="button" aria-label="Clear search" onClick={() => setQuery("")}>×</button></label>
    <div className="desk-browser-scroll">
      {loading && <p role="status">Reading the library…</p>}
      {Object.entries(errors).map(([section, error]) => <p role="alert" key={section}>{section}: {error}</p>)}
      <Section title="Instruments and effects">{(["instrument", "effect", "modulator", "utility"] as const).map((category) => <div key={category}>
        <h3>{({ instrument: "Instruments", effect: "Effects", modulator: "Modulators", utility: "Utilities" })[category]}</h3>
        <BrowserItems section="modules" items={filterItems(MODULE_CATALOG.filter((m) => m.category === category).map((m) => ({ id: m.id, name: facts[m.id]?.name ?? m.name, payload: { kind: "module" as const, module: m.id, version: m.version, category: m.category }, ...(category === "instrument" ? { onOpen: () => addInstrument(m.id, facts[m.id]?.name ?? m.name), hint: `Click to add a ${facts[m.id]?.name ?? m.name} track, or drag it into a window` } : {}) })), query)} />
      </div>)}{Object.entries(failed).map(([id, error]) => <p key={id} role="alert">{id}: {error}</p>)}</Section>
      <Section title="Project"><BrowserItems section="songs" items={filterItems(songs.map((s) => ({ id: s.id, name: s.title, onOpen: () => {
        void session.openSong(s.id).catch((e: unknown) => setErrors((old) => ({ ...old, Project: words(e) })));
      }, hint: `Open ${s.title}` })), query)} /></Section>
      <Section title="Samples and packs">{missing.map((id) => <div key={id} className="desk-missing"><p>Sample missing: {id}</p><button type="button" onClick={() => { workspaceStore.getState().open("project"); }}>Locate sample</button></div>)}<BrowserItems section="samples" items={filterItems(sampleItems, query)} />{packs.map((p) => <PackFiles key={p.id} pack={p} query={query} />)}</Section>
      <Section title="Sounds">
        {soundStatus === "loading" && <p>Reading Sounds…</p>}{soundError && <p role="alert">{soundError}</p>}
        <BrowserItems section="sounds" items={soundItems} />
        {soundItems.length === 0 && soundStatus === "ready" && <div className="desk-empty"><strong>{query ? `No Sounds match “${query}”` : "No Sounds found"}</strong><p>Try an instrument name or a shorter search.</p><button type="button" onClick={() => setQuery("")}>Clear search</button></div>}
      </Section>
      <Section title="Generated takes"><BrowserItems section="takes" items={filterItems(takes.filter((a) => a.mime.startsWith("audio/") && ["clip", "pro", "realtime", "sfx"].includes(a.kind)).map((a) => ({ id: a.id, name: a.title, keywords: a.tags.join(" "), payload: { kind: "sample" as const, asset: a.id } })), query)} /></Section>
    </div>
    <div className="desk-browser-resize" role="separator" aria-label="Browser width" aria-orientation="vertical" aria-valuemin={240} aria-valuemax={264} aria-valuenow={width} tabIndex={0} data-hint="Drag or use arrow keys to resize the browser" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, width }; }} onPointerMove={(e) => { if (drag.current) workspaceStore.getState().browserWidthTo(drag.current.width + e.clientX - drag.current.x); }} onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }} onLostPointerCapture={() => { drag.current = undefined; }} onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); workspaceStore.getState().browserWidthTo(width + (e.key === "ArrowRight" ? 8 : -8)); } }} />
  </aside>;
}
