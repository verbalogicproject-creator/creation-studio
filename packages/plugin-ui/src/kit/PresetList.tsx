import { useState } from "react";
import { PresetTag } from "@creation-studio/synth";
import type { PresetSummary } from "../bridge.ts";

export function PresetTags({ tags, onChange, limit = 12 }: { tags: string[]; onChange: (tags: string[]) => void; limit?: number }) {
  return <div className="pf-preset-tags" role="group" aria-label="Tags">{PresetTag.options.map((tag) => <button type="button" className="pf-key" key={tag} aria-pressed={tags.includes(tag)} disabled={!tags.includes(tag) && tags.length >= limit} onClick={() => onChange(tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag])}>{tag}</button>)}</div>;
}

export function filterPresets(list: PresetSummary[], search: string, tags: string[]) {
  const text = search.trim().toLocaleLowerCase();
  return list.filter((p) => p.name.toLocaleLowerCase().includes(text) && tags.every((t) => p.tags.includes(t)));
}

/** Preset browsing and user-library edits stay on the bridge supplied by the host. */
export function PresetList({ list, current, busy = false, onApply, onRename, onRemove, onClose }: {
  list: PresetSummary[]; current?: string; busy?: boolean;
  onApply: (id: string) => void; onRename?: (id: string, name: string) => void; onRemove?: (id: string) => void; onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [edit, setEdit] = useState<{ id: string; name: string }>();
  const [remove, setRemove] = useState<string>();
  const shown = filterPresets(list, search, tags);
  return <div className="pf-preset-panel" role="dialog" aria-label="Preset library" onKeyDown={(e) => { if (e.key === "Escape" && !busy) { e.stopPropagation(); onClose(); } }}>
    <label>Search presets<input autoFocus type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
    <PresetTags tags={tags} onChange={setTags} />
    {(["user", "factory"] as const).map((origin) => <section key={origin} aria-label={origin === "user" ? "Yours" : "Factory"}>
      <h3>{origin === "user" ? "Yours" : "Factory"}</h3>
      <ul>{shown.filter((p) => p.origin === origin).map((p) => <li key={p.id}>
        <button type="button" className="pf-key pf-preset-name" aria-current={p.id === current ? "true" : undefined} disabled={busy} onClick={() => onApply(p.id)}>{p.name}{p.id === current && <span> (Current)</span>}</button>
        {p.origin === "user" && <>
          {onRename && <button type="button" className="pf-key" disabled={busy} aria-label={`Rename ${p.name}`} onClick={() => { setEdit({ id: p.id, name: p.name }); setRemove(undefined); }}>Rename</button>}
          {onRemove && <button type="button" className="pf-key" disabled={busy} aria-label={`Delete ${p.name}`} onClick={() => { setRemove(p.id); setEdit(undefined); }}>Delete</button>}
        </>}
        {edit?.id === p.id && <form onSubmit={(e) => { e.preventDefault(); if (edit.name.trim() && edit.name.trim().length <= 60) onRename?.(p.id, edit.name.trim()); }}>
          <label>Preset name<input autoFocus required minLength={1} maxLength={60} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          <button className="pf-key" disabled={busy || !edit.name.trim()}>Save name</button><button type="button" className="pf-key" disabled={busy} onClick={() => setEdit(undefined)}>Cancel</button>
        </form>}
        {remove === p.id && <div role="group" aria-label="Confirm deletion"><p>Delete “{p.name}” from your library?</p><button type="button" className="pf-key" disabled={busy} onClick={() => onRemove?.(p.id)}>Confirm delete</button><button type="button" className="pf-key" disabled={busy} onClick={() => setRemove(undefined)}>Cancel</button></div>}
      </li>)}</ul>
    </section>)}
    {shown.length === 0 && <p>No presets match these filters.</p>}
    <button type="button" className="pf-key" disabled={busy} onClick={onClose}>Close</button>
  </div>;
}

export function PresetSave({ busy, onSave, onClose }: { busy: boolean; onSave: (name: string, tags: string[]) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  return <form className="pf-preset-panel" role="dialog" aria-label="Save as preset" onKeyDown={(e) => { if (e.key === "Escape" && !busy) { e.stopPropagation(); onClose(); } }} onSubmit={(e) => { e.preventDefault(); if (name.trim() && name.trim().length <= 60) onSave(name.trim(), tags); }}>
    <label>Preset name<input autoFocus required minLength={1} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
    <PresetTags tags={tags} onChange={setTags} />
    <button className="pf-key" disabled={busy || !name.trim()}>Save</button><button type="button" className="pf-key" disabled={busy} onClick={onClose}>Cancel</button>
  </form>;
}
