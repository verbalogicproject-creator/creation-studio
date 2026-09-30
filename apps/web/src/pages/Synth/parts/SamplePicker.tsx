// The sample picker (Lite design): a bottom sheet over the Drum Kit with three tabs (Kit, My library,
// Upload) and a fourth, Freesound, that is disabled and says "later". Rows have a play key (auditions with an
// <audio> element, without choosing), the name, the length, a small waveform, and a licence chip. Choosing a
// row and pressing "Use for pad N" is ONE command that puts the sample on the pad (the instrument patch
// copied, drumkit.ts setPadCommand); nothing changes on the pad until then.
//
// A take in "My library" has a Slice key: the server cuts it on its beat grid into library assets (one per
// beat, or four per beat), which then show as rows. An upload is sent to the server, transcoded to a WAV and
// added to the library. Whatever is chosen is WAV (the engine decodes only that): a library take in another
// format is converted first.
//
// PickerView is the sheet's content as a plain function of its props, so it renders in a test; SamplePicker
// holds the state and the calls.
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { setPadCommand } from "../drumkit.ts";
import { Key } from "../controls/Key.tsx";
import { ForgeSheet } from "./ForgeView.tsx";
import { IconPlay, IconPause } from "../controls/icons.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { filterRows, kitRows, lengthText, libraryRows, needsWav, padSampleFor, TABS, type LibraryAsset, type Row, type Tab } from "../picker.ts";
import { ensureSample, forgetSample, useSamples } from "../samples.ts";
import { fetchKit, fetchLibrary, fetchPeaks, OfflineError, sliceTake, toWavAsset, uploadSample } from "../samplesApi.ts";
import { synthStore } from "../store.ts";
import { PSY_STARTER, KIT_ID } from "../drumkit.ts";

export type PickerState = "loading" | "ready" | "empty" | "offline";
export type Grid = "beat" | "1/16";

/** A small waveform: bars of the peaks in a well. */
export function MiniWave({ peaks, ctl }: { peaks: number[] | undefined; ctl?: string }) {
  const n = 36;
  const bars = peaks === undefined ? [] : Array.from({ length: n }, (_, i) => peaks[Math.min(peaks.length - 1, Math.floor((i * peaks.length) / n))] ?? 0);
  return (
    <svg className="cs-mini-wave" viewBox="0 0 72 28" width="72" height="28" role="img" aria-label={peaks === undefined ? "Waveform loading" : "Waveform"} data-ctl={ctl}>
      {bars.map((p, i) => (
        <line key={i} x1={i * 2 + 1} x2={i * 2 + 1} y1={14 - Math.max(0.5, p * 12)} y2={14 + Math.max(0.5, p * 12)} />
      ))}
    </svg>
  );
}

export type PickerViewProps = {
  pad: number;
  tab: Tab;
  onTab: (t: Tab) => void;
  query: string;
  onQuery: (q: string) => void;
  rows: Row[];
  state: PickerState;
  error?: string;
  onRetry: () => void;
  selected: string | undefined;
  onSelect: (key: string) => void;
  playing: string | undefined;
  onPlay: (row: Row) => void;
  peaks: Record<string, number[] | undefined>;
  grid: Grid;
  onGrid: (g: Grid) => void;
  onSlice: (row: Row) => void;
  slicing: string | undefined;
  onFile: (e: ChangeEvent<HTMLInputElement>) => void;
  uploading: boolean;
  onUse: () => void;
  onCancel: () => void;
  using: boolean;
  /** "Forge this": open a library take or an upload in the Forge. */
  onForge?: (row: Row) => void;
};

function RowItem({ row, n, selected, playing, peaks, onSelect, onPlay, onSlice, slicing, slice, onForge }: { row: Row; onForge?: () => void; n: number; selected: boolean; playing: boolean; peaks: number[] | undefined; onSelect: () => void; onPlay: () => void; onSlice: () => void; slicing: boolean; slice: boolean }) {
  return (
    <li className={`cs-srow${selected ? " is-selected" : ""}`} data-ctl={`picker.row.${n}`}>
      <Key ctl={`picker.play.${n}`} square variant="ghost" icon={playing ? <IconPause /> : <IconPlay />} ariaLabel={`${playing ? "Stop" : "Play"} ${row.name}`} onClick={onPlay} />
      <button type="button" className="cs-srow__pick" data-ctl={`picker.pick.${n}`} aria-pressed={selected} onClick={onSelect}>
        <span className="cs-srow__name">{row.name}</span>
        <span className="cs-srow__meta">
          {lengthText(row.seconds)} · {row.meta}
        </span>
        <MiniWave peaks={peaks} />
      </button>
      <span className="cs-chip" data-ctl={`picker.chip.${n}`}>
        {row.chip}
      </span>
      {onForge !== undefined && row.origin !== "kit" && <Key ctl={`picker.forge.${n}`} variant="ghost" label="Forge this" ariaLabel={`Forge ${row.name}`} onClick={onForge} />}
      {slice && <Key ctl={`picker.slice.${n}`} variant="ghost" label={slicing ? "Slicing…" : "Slice"} disabled={slicing} ariaLabel={`Slice ${row.name} on its beat grid`} onClick={onSlice} />}
    </li>
  );
}

export function PickerView(p: PickerViewProps) {
  const chosen = p.rows.find((r) => r.key === p.selected);
  return (
    <div className="cs-picker" data-ctl="picker">
      <div className="cs-seg cs-picker__tabs" role="tablist" aria-label="Where the sound comes from">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" className={`cs-mx__key${p.tab === t.id ? " is-on" : ""}`} data-ctl={`picker.tab.${t.id}`} aria-selected={p.tab === t.id} onClick={() => p.onTab(t.id)}>
            {t.label}
          </button>
        ))}
        <button type="button" role="tab" className="cs-mx__key" data-ctl="picker.tab.freesound" aria-selected={false} disabled title="Freesound comes later">
          Freesound · later
        </button>
      </div>

      {p.tab === "library" && (
        <div className="cs-picker__tools">
          <input className="cs-entry__input cs-picker__search" data-ctl="picker.search" type="search" value={p.query} placeholder="Search the library" aria-label="Search the library" onChange={(e) => p.onQuery(e.target.value)} />
          <div className="cs-seg" role="group" aria-label="Slice grid">
            <Key ctl="picker.grid.beat" toggle on={p.grid === "beat"} label="Beat" ariaLabel="Slice on every beat" onClick={() => p.onGrid("beat")} />
            <Key ctl="picker.grid.16" toggle on={p.grid === "1/16"} label="1/16" ariaLabel="Slice on every sixteenth" onClick={() => p.onGrid("1/16")} />
          </div>
        </div>
      )}

      {p.tab === "upload" && (
        <div className="cs-picker__upload">
          <label className="cs-key cs-key--default cs-picker__file">
            <span>{p.uploading ? "Uploading…" : "Choose a sound file"}</span>
            <input type="file" accept="audio/*" data-ctl="picker.file" aria-label="Choose an audio file to upload" disabled={p.uploading} onChange={p.onFile} />
          </label>
          <p className="cs-fx__none">WAV, MP3, FLAC or OGG up to 20 MB. It is converted to a 48 kHz WAV and kept in your library.</p>
        </div>
      )}

      {p.state === "loading" && (
        <p className="cs-panel__msg" role="status" data-ctl="picker.loading">
          Loading…
        </p>
      )}
      {p.state === "offline" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="picker.offline">
          {p.error ?? "The studio server did not answer."} The Kit tab works without the server.
          <div className="cs-banner__actions">
            <Key ctl="picker.retry" label="Try again" onClick={p.onRetry} />
          </div>
        </div>
      )}
      {p.state === "empty" && (
        <p className="cs-panel__msg" data-ctl="picker.empty">
          {p.tab === "upload" ? "Nothing uploaded yet." : p.query !== "" ? `No sounds match "${p.query}".` : "Nothing here yet."}
        </p>
      )}
      {p.state === "ready" && (
        <ul className="cs-srows" aria-label="Sounds">
          {p.rows.map((r, i) => (
            <RowItem key={r.key} row={r} n={i + 1} selected={p.selected === r.key} playing={p.playing === r.key} peaks={p.peaks[r.id]} onSelect={() => p.onSelect(r.key)} onPlay={() => p.onPlay(r)} onSlice={() => p.onSlice(r)} slicing={p.slicing === r.key} slice={p.tab === "library" && r.sliceable} onForge={p.onForge === undefined ? undefined : () => p.onForge!(r)} />
          ))}
        </ul>
      )}

      <div className="cs-entry__actions cs-picker__foot">
        <Key ctl="picker.cancel" variant="ghost" label="Cancel" onClick={p.onCancel} />
        <Key ctl="picker.use" label={p.using ? "Working…" : `Use for pad ${p.pad}`} disabled={chosen === undefined || p.using} title={chosen === undefined ? "Choose a sound first" : undefined} onClick={p.onUse} />
      </div>
      {chosen === undefined && (
        <p className="cs-fx__none" data-ctl="picker.hint">
          Choose a sound first. Nothing changes on the pad until you press Use.
        </p>
      )}
    </div>
  );
}

export function SamplePicker({ open, onClose, channelId, pad }: { open: boolean; onClose: () => void; channelId: string; pad: number }) {
  const [tab, setTab] = useState<Tab>("kit");
  const [query, setQuery] = useState("");
  const [kit, setKit] = useState<Row[]>(() => kitRows({ id: KIT_ID, name: "Psy Starter", pads: PSY_STARTER.map((p) => ({ name: p.name, file: `${p.file}.wav` })) }));
  const [library, setLibrary] = useState<LibraryAsset[]>([]);
  const [uploads, setUploads] = useState<LibraryAsset[]>([]);
  const [state, setState] = useState<PickerState>("ready");
  const [error, setError] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [playing, setPlaying] = useState<string | undefined>(undefined);
  const [grid, setGrid] = useState<Grid>("beat");
  const [slicing, setSlicing] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [using, setUsing] = useState(false);
  const [peaks, setPeaks] = useState<Record<string, number[] | undefined>>({});
  const [attempt, setAttempt] = useState(0);
  const [forging, setForging] = useState<Row | undefined>(undefined);
  const audio = useRef<HTMLAudioElement>(null);
  const kitInfo = useSamples((s) => s.info);

  // Each opening starts fresh.
  useEffect(() => {
    if (open) {
      setTab("kit");
      setQuery("");
      setSelected(undefined);
      setPlaying(undefined);
      setError(undefined);
    } else audio.current?.pause();
  }, [open]);

  // The kit's rows: the real kit.json when the server has it (it lists real lengths), else the built-in list.
  useEffect(() => {
    if (!open) return;
    let live = true;
    fetchKit()
      .then((k) => live && setKit(kitRows(k)))
      .catch(() => undefined);
    for (const p of PSY_STARTER) void ensureSample(`kit:${KIT_ID}/${p.file}`);
    return () => {
      live = false;
    };
  }, [open]);

  // The library, when its tab is showing (and after a search or a retry).
  useEffect(() => {
    if (!open || tab !== "library") return;
    let live = true;
    setState("loading");
    const t = window.setTimeout(() => {
      fetchLibrary(query)
        .then((a) => {
          if (live) {
            setLibrary(a);
            setError(undefined);
            setState("ready");
          }
        })
        .catch((e: unknown) => {
          if (live) {
            setError(e instanceof Error ? e.message : String(e));
            setState("offline");
          }
        });
    }, query === "" ? 0 : 300);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [open, tab, query, attempt]);

  const rows = useMemo<Row[]>(() => {
    if (tab === "kit") return kit;
    if (tab === "upload") return libraryRows(uploads);
    return filterRows(libraryRows(library), "");
  }, [tab, kit, library, uploads]);
  const shown = tab === "library" && state === "loading" ? [] : rows;
  const viewState: PickerState = tab === "library" && (state === "loading" || state === "offline") ? state : shown.length === 0 ? "empty" : "ready";

  // Waveforms: the kit's come from the decoded files, the library's from the server (the first rows only).
  useEffect(() => {
    if (!open || tab === "kit") return;
    let live = true;
    for (const r of rows.slice(0, 30)) {
      if (peaks[r.id] !== undefined) continue;
      fetchPeaks(r.id)
        .then((p) => live && setPeaks((old) => ({ ...old, [r.id]: p })))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [open, tab, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const allPeaks = useMemo(() => ({ ...peaks, ...Object.fromEntries(Object.entries(kitInfo).map(([id, i]) => [id, i.peaks])) }), [peaks, kitInfo]);

  const play = (row: Row) => {
    const el = audio.current;
    if (el === null) return;
    if (playing === row.key) {
      el.pause();
      setPlaying(undefined);
      return;
    }
    el.src = row.url;
    void el.play().catch(() => setPlaying(undefined));
    setPlaying(row.key);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file === undefined) return;
    setUploading(true);
    setError(undefined);
    try {
      const made = await uploadSample(file, file.name);
      setUploads((u) => [made.asset, ...u]);
      setSelected(`lib:${made.asset.id}`);
      setState("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState(err instanceof OfflineError ? "offline" : "ready");
    } finally {
      setUploading(false);
    }
  };

  const slice = async (row: Row) => {
    setSlicing(row.key);
    try {
      await sliceTake(row.id, grid);
      setAttempt((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState(err instanceof OfflineError ? "offline" : "ready");
    } finally {
      setSlicing(undefined);
    }
  };

  const use = async () => {
    const row = rows.find((r) => r.key === selected);
    if (row === undefined) return;
    setUsing(true);
    try {
      const id = needsWav(row) ? (await toWavAsset(row.id)).asset.id : undefined;
      const sample = padSampleFor(row, id === undefined ? {} : { id });
      const cmd = setPadCommand(synthStore.getState().song, channelId, pad, sample);
      if (cmd !== undefined && synthStore.getState().edit(`Pad ${pad} sample`, [cmd])) {
        forgetSample(sample.asset.id);
        void ensureSample(sample.asset.id);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState(err instanceof OfflineError ? "offline" : "ready");
    } finally {
      setUsing(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} label={`Choose a sound for pad ${pad}`} ctl="picker.sheet" tall title={<><Tape size="m">Pad {pad}</Tape><span className="cs-entry__sub">Choose a sound</span></>}>
      <audio ref={audio} onEnded={() => setPlaying(undefined)} preload="none" />
      <PickerView
        pad={pad}
        tab={tab}
        onTab={(t) => {
          setTab(t);
          setSelected(undefined);
          setError(undefined);
          setState("ready");
        }}
        query={query}
        onQuery={setQuery}
        rows={shown}
        state={viewState}
        error={error}
        onRetry={() => setAttempt((n) => n + 1)}
        selected={selected}
        onSelect={setSelected}
        playing={playing}
        onPlay={play}
        peaks={allPeaks}
        grid={grid}
        onGrid={setGrid}
        onSlice={(r) => void slice(r)}
        slicing={slicing}
        onFile={(e) => void onFile(e)}
        uploading={uploading}
        onUse={() => void use()}
        onCancel={onClose}
        using={using}
        onForge={setForging}
      />
      {forging !== undefined && <ForgeSheet open onClose={() => setForging(undefined)} source={{ id: forging.id, title: forging.name, duration: forging.seconds }} />}
    </Sheet>
  );
}
