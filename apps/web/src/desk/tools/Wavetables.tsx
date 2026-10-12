// The Wavetables section of the Samples and kits window: the generated tables, the shipped AKWF set, your imported and made
// tables, an Import button and "Make a table from" a library sound. Choosing a table for a Wavetable track's oscillator is one
// command (one undo step, `setTableCommand`). No native select, no colours of its own: the tokens of the desk.
import { useEffect, useState } from "react";
import { factoryFrames, WT_TABLE_INFO } from "@creation-studio/synth";
import { synthStore, useSynth } from "../../pages/Synth/store.ts";
import { fetchLibrary } from "../../pages/Synth/samplesApi.ts";
import type { LibraryAsset } from "../../pages/Synth/picker.ts";
import { setTableCommand, tableOf, wavetableChannels, type Osc, type TableRef } from "../../pages/Synth/wavetable.ts";
import { fetchFrames, fetchMyTables, fetchShipped, importTable, makeTable, type ShippedTable } from "../../pages/Synth/wavetablesApi.ts";
import { Choice } from "../editors/Choice.tsx";

type Entry = { key: string; ref: TableRef; name: string; frames: number | undefined; note: string; draw: () => Promise<Float32Array[] | undefined> | Float32Array[] | undefined };

const drawn = new Map<string, Float32Array>();
/** The frame in the middle of a table, thinned to 96 points: what the small drawing shows. */
const middle = (frames: Float32Array[] | undefined): Float32Array | undefined => {
  const f = frames?.[Math.floor(frames.length / 2)];
  return f === undefined ? undefined : Float32Array.from({ length: 96 }, (_, i) => f[Math.floor(i * f.length / 96)]!);
};

function Trace({ entry }: { entry: Entry }) {
  const [shape, setShape] = useState<Float32Array | undefined>(drawn.get(entry.key));
  useEffect(() => {
    if (shape !== undefined) return;
    let live = true;
    void Promise.resolve(entry.draw()).then((frames) => {
      const m = middle(frames);
      if (m !== undefined) drawn.set(entry.key, m);
      if (live) setShape(m);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the table; `entry` is rebuilt every render
  }, [entry.key, shape]);
  const points = shape === undefined ? "" : Array.from(shape, (v, i) => `${i},${(20 - v * 18).toFixed(1)}`).join(" ");
  return <svg className="desk-wt-trace" viewBox="0 0 95 40" aria-hidden="true" focusable="false"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

function Group({ title, entries, current, onPick }: { title: string; entries: Entry[]; current: TableRef | undefined; onPick: (ref: TableRef) => void }) {
  const [open, setOpen] = useState(false);
  return <details className="desk-wt-group" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
    <summary>{title} ({entries.length})</summary>
    {open && <ul className="desk-wt-list">
      {entries.map((entry) => {
        const on = current !== undefined && current.kind === entry.ref.kind && current.id === entry.ref.id;
        return <li key={entry.key}>
          <button type="button" className="desk-wt-row" aria-pressed={on} data-ctl={`wavetables.pick.${entry.key}`} onClick={() => onPick(entry.ref)}>
            <Trace entry={entry} />
            <span className="desk-wt-name">{entry.name}</span>
            <span className="desk-wt-meta">{entry.frames === undefined ? "" : `${entry.frames} frames`}</span>
            <span className="desk-wt-note">{entry.note}</span>
          </button>
        </li>;
      })}
    </ul>}
  </details>;
}

const generated: Entry[] = WT_TABLE_INFO.map((t) => ({ key: `gen-${t.id}`, ref: { kind: "factory", id: t.id }, name: t.name, frames: undefined, note: t.description, draw: () => factoryFrames(t.id) }));
const shippedEntries = (list: ShippedTable[]): Entry[] => list.map((t) => ({ key: `wt-${t.id}`, ref: { kind: "asset", id: t.id }, name: t.name, frames: t.frames, note: t.description, draw: () => fetchFrames(t.id) }));
const mineEntries = (list: { asset: LibraryAsset; frames: number }[]): Entry[] => list.map(({ asset, frames }) => ({ key: `my-${asset.id}`, ref: { kind: "asset", id: asset.id }, name: asset.title, frames, note: typeof asset.meta.licence === "string" ? asset.meta.licence : "", draw: () => fetchFrames(asset.id) }));

const FRAME_CHOICES = [8, 16, 32, 64, 128];

export function Wavetables() {
  const song = useSynth((s) => s.song);
  const channels = wavetableChannels(song);
  const [selected, setSelected] = useState<string | undefined>();
  const [osc, setOsc] = useState<Osc>(1);
  const channel = channels.find((c) => c.id === selected) ?? channels[0];
  const [shipped, setShipped] = useState<ShippedTable[]>([]);
  const [mine, setMine] = useState<{ asset: LibraryAsset; frames: number }[]>([]);
  const [library, setLibrary] = useState<LibraryAsset[]>([]);
  const [source, setSource] = useState("");
  const [frames, setFrames] = useState(32);
  const [mode, setMode] = useState<"slice" | "cycle">("slice");
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | undefined>();
  const refresh = () => fetchMyTables().then((r) => setMine(r.tables)).catch(() => undefined);
  useEffect(() => {
    void fetchShipped().then((r) => setShipped(r.tables)).catch(() => undefined);
    void refresh();
  }, []);
  useEffect(() => {
    if (!making) return;
    void fetchLibrary().then((list) => { const audio = list.filter((a) => a.mime.startsWith("audio/") && a.meta.kind !== "wavetable"); setLibrary(audio); setSource((s) => s || audio[0]?.id || ""); }).catch(() => undefined);
  }, [making]);

  const current = channel === undefined ? undefined : tableOf(song, channel.id, osc);
  const pick = (ref: TableRef) => {
    if (channel === undefined) return;
    const cmd = setTableCommand(synthStore.getState().song, channel.id, osc, ref);
    if (cmd !== undefined && synthStore.getState().edit(`Oscillator ${osc} table`, [cmd])) setMessage({ tone: "ok", text: `Oscillator ${osc} now plays ${ref.id}.` });
  };
  const done = (made: { asset: { id: string; title: string }; frames: number }) => {
    setMessage({ tone: "ok", text: `${made.asset.title}: ${made.frames} frames added to Yours.` });
    return refresh();
  };
  const fail = (e: unknown) => setMessage({ tone: "error", text: e instanceof Error ? e.message : "That did not work." });

  return <section className="desk-wt" data-ctl="wavetables.section" aria-label="Wavetables">
    <h3>Wavetables</h3>
    {channel === undefined ? <p>Add a Wavetable track in the rack to choose its tables.</p> : <div className="desk-tool-target">
      <span>Track</span>
      <Choice aria-label="Wavetable track" value={channel.id} onChange={(e) => setSelected(e.target.value)}>
        {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Choice>
      <span>Oscillator</span>
      <Choice aria-label="Oscillator" value={osc} onChange={(e) => setOsc(Number(e.target.value) === 2 ? 2 : 1)}>
        <option value={1}>Oscillator 1</option>
        <option value={2}>Oscillator 2</option>
      </Choice>
    </div>}
    <div className="desk-tool-target">
      <label className="cs-key cs-key--default">
        <span>{busy ? "Working…" : "Import a table"}</span>
        <input type="file" accept=".wav,audio/wav,audio/x-wav" data-ctl="wavetables.import" aria-label="Import a wavetable WAV file" disabled={busy} onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          importTable(file, file.name).then(done).catch(fail).finally(() => setBusy(false));
        }} />
      </label>
      <button type="button" className="cs-key" data-ctl="wavetables.make" aria-expanded={making} onClick={() => setMaking(!making)}>Make a table from…</button>
    </div>
    {making && <div className="desk-tool-target" data-ctl="wavetables.maker">
      <Choice aria-label="Library sound" value={source} onChange={(e) => setSource(e.target.value)}>
        {library.length === 0 ? <option value="">No sounds in the library</option> : library.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
      </Choice>
      <Choice aria-label="Frames" value={frames} onChange={(e) => setFrames(Number(e.target.value))}>
        {FRAME_CHOICES.map((n) => <option key={n} value={n}>{n} frames</option>)}
      </Choice>
      <Choice aria-label="Cut" value={mode} onChange={(e) => setMode(e.target.value === "cycle" ? "cycle" : "slice")}>
        <option value="slice">Whole slices</option>
        <option value="cycle">One cycle per slice</option>
      </Choice>
      <button type="button" className="cs-key cs-key--default" disabled={busy || source === ""} onClick={() => { setBusy(true); makeTable(source, frames, mode).then(done).catch(fail).finally(() => setBusy(false)); }}>Make table</button>
    </div>}
    {message && <p role={message.tone === "error" ? "alert" : "status"} data-tone={message.tone}>{message.text}</p>}
    <Group title="Yours" entries={mineEntries(mine)} current={current} onPick={pick} />
    <Group title="Built in" entries={generated} current={current} onPick={pick} />
    <Group title="AKWF, free to use (CC0)" entries={shippedEntries(shipped)} current={current} onPick={pick} />
  </section>;
}
