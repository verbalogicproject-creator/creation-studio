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
import { InlineTool } from "../../../desk/tools/InlineTool.tsx";
import { sampleDropPlan } from "../../../desk/editors/drops.ts";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { fillKitCommand, fillPlan, hitRows, kitBodyFor, loadKitCommand, padSampleOfHit, retitle, setPadsCommand, type HitRow, type HitType, type KitFile } from "../chopkit.ts";
import { kitPad, STARTER_PARAMS } from "../drumkit.ts";
import { Key } from "../controls/Key.tsx";
import { ForgeSheet } from "./ForgeView.tsx";
import { DEFAULT_CHOP, HitsPanel, type ChopSettings } from "./HitsPanel.tsx";
import { PackTab } from "./PackPanel.tsx";
import { IconPlay, IconPause } from "../controls/icons.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { filterRows, kitRows, lengthText, libraryRows, needsWav, padSampleFor, TABS, userKitRows, type LibraryAsset, type Row, type Tab } from "../picker.ts";
import { ensureSample, forgetSample, useSamples } from "../samples.ts";
import { chopTake, deleteKit, fetchKit, fetchKits, fetchLibrary, fetchPeaks, OfflineError, saveKit, setHitType, sliceTake, toWavAsset, uploadSample } from "../samplesApi.ts";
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
  desktop?: boolean;
  /** Undefined when this picker loads the one sample of a Sample Synth. */
  pad?: number;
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
  /** "Chop into hits": a long file of one-shots cut at its silences. */
  onChop?: (row: Row) => void;
  /** The key of the row being chopped. */
  chopping?: string;
  /** The Kit tab's kits and what can be done with them. */
  kits?: KitsProps;
  /** The Packs tab (a pack folder indexed in place), shown instead of the list when that tab is open. */
  packs?: ReactNode;
};

/** The Kit tab: which kit is showing, loading a whole kit, saving the pads as a kit. */
export type KitsProps = {
  kits: { id: string; name: string; builtIn: boolean }[];
  kitId: string;
  onKit: (id: string) => void;
  onLoad: () => void;
  name: string;
  onName: (n: string) => void;
  onSave: () => void;
  saving: boolean;
  /** A kit of that name exists: the next Save replaces it. */
  confirmReplace: boolean;
  onDelete: () => void;
  confirmDelete: boolean;
  message?: string;
  busy: boolean;
};

function RowItem({ desktop = false, row, n, selected, playing, peaks, onSelect, onPlay, onSlice, slicing, slice, onForge, onChop, chopping }: { desktop?: boolean; row: Row; onForge?: () => void; onChop?: () => void; chopping: boolean; n: number; selected: boolean; playing: boolean; peaks: number[] | undefined; onSelect: () => void; onPlay: () => void; onSlice: () => void; slicing: boolean; slice: boolean }) {
  return (
    <li className={`cs-srow${selected ? " is-selected" : ""}`} data-ctl={`picker.row.${n}`}>
      <Key ctl={`picker.play.${n}`} square variant="ghost" icon={playing ? <IconPause /> : <IconPlay />} ariaLabel={`${playing ? "Stop" : "Play"} ${row.name}`} onClick={onPlay} />
      <button type="button" className="cs-srow__pick" data-ctl={`picker.pick.${n}`} aria-pressed={selected} onClick={onSelect}>
        <span className="cs-srow__name">{row.name}</span>
        <span className="cs-srow__meta">
          {lengthText(row.seconds)}{desktop ? ", " : " · "}{desktop ? row.meta.replaceAll(" · ", ", ") : row.meta}
        </span>
        <MiniWave peaks={peaks} />
      </button>
      <span className="cs-chip" data-ctl={`picker.chip.${n}`}>
        {row.chip}
      </span>
      {(onForge !== undefined && row.origin !== "kit") || slice || (onChop !== undefined && row.choppable) ? (
        <div className="cs-srow__acts">
          {onForge !== undefined && row.origin !== "kit" && <Key ctl={`picker.forge.${n}`} variant="ghost" label="Forge this" ariaLabel={`Forge ${row.name}`} onClick={onForge} />}
          {slice && <Key ctl={`picker.slice.${n}`} variant="ghost" label={slicing ? "Slicing…" : "Slice"} disabled={slicing} ariaLabel={`Slice ${row.name} on its beat grid`} onClick={onSlice} />}
          {onChop !== undefined && row.choppable && <Key ctl={`picker.chop.${n}`} variant="ghost" label={chopping ? "Chopping…" : "Chop into hits"} disabled={chopping} ariaLabel={`Chop ${row.name} into hits at its silences`} onClick={onChop} />}
        </div>
      ) : null}
    </li>
  );
}

/** One line that says which key is for what. */
function ChopHelp() {
  return (
    <p className="cs-fx__none" data-ctl="picker.chop.help">
      Slice is for a loop on a beat grid. Chop into hits is for a file of one-shots (a drum kit as one long file) that are separated by silence.
    </p>
  );
}

/** The Kit tab: the kits to pick from, loading one onto all the pads, and saving the pads as a kit. */
function KitTools({ k }: { k: KitsProps }) {
  const current = k.kits.find((x) => x.id === k.kitId);
  return (
    <div className="cs-kits" data-ctl="picker.kits">
      <div className="cs-seg cs-seg--wrap" role="group" aria-label="Kits">
        {k.kits.map((x) => (
          <Key key={x.id} ctl={`picker.kit.${x.id}`} toggle on={x.id === k.kitId} label={x.name} ariaLabel={`Show the kit ${x.name}`} onClick={() => k.onKit(x.id)} />
        ))}
      </div>
      <div className="cs-picker__tools">
        <Key ctl="picker.kit.load" label="Load whole kit" disabled={k.busy || current === undefined} ariaLabel={`Put every pad of ${current?.name ?? "the kit"} on the Drum Kit`} onClick={k.onLoad} />
        {current !== undefined && !current.builtIn && <Key ctl="picker.kit.delete" variant={k.confirmDelete ? "danger" : "ghost"} label={k.confirmDelete ? "Press again to delete" : "Delete this kit"} ariaLabel={`Delete the kit ${current.name} (its sounds stay in the library)`} onClick={k.onDelete} />}
      </div>
      <div className="cs-picker__tools">
        <input className="cs-entry__input cs-picker__search" data-ctl="picker.kit.name" type="text" value={k.name} maxLength={80} placeholder="Name for a kit of the pads you have now" aria-label="Kit name" onChange={(e) => k.onName(e.target.value)} />
        <Key ctl="picker.kit.save" label={k.saving ? "Saving…" : k.confirmReplace ? "Press again to replace" : "Save pads as kit"} disabled={k.saving || k.name.trim() === ""} onClick={k.onSave} />
      </div>
      {k.message !== undefined && (
        <p className="cs-fx__none" role="status" data-ctl="picker.kit.message">
          {k.message}
        </p>
      )}
    </div>
  );
}

export function PickerView(p: PickerViewProps) {
  const chosen = p.rows.find((r) => r.key === p.selected);
  const target = p.pad === undefined ? "Sample Synth" : `pad ${p.pad}`;
  const tabs = TABS.filter((t) => p.pad !== undefined || (t.id !== "kit" && t.id !== "packs"));
  return (
    <div className="cs-picker" data-ctl="picker">
      <div className="cs-seg cs-picker__tabs" role="tablist" aria-label="Where the sound comes from">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" className={`cs-mx__key${p.tab === t.id ? " is-on" : ""}`} data-ctl={`picker.tab.${t.id}`} aria-selected={p.tab === t.id} onClick={() => p.onTab(t.id)}>
            {t.label}
          </button>
        ))}
        <button type="button" role="tab" className="cs-mx__key" data-ctl="picker.tab.freesound" aria-selected={false} disabled title="Freesound comes later">
          Freesound{p.desktop ? ", " : " · "}later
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
      {p.tab === "library" && p.onChop !== undefined && <ChopHelp />}

      {p.tab === "upload" && (
        <div className="cs-picker__upload">
          <label className="cs-key cs-key--default cs-picker__file">
            <span>{p.uploading ? "Uploading…" : "Choose a sound file"}</span>
            <input type="file" accept="audio/*" data-ctl="picker.file" aria-label="Choose an audio file to upload" disabled={p.uploading} onChange={p.onFile} />
          </label>
          <p className="cs-fx__none">WAV, MP3, FLAC or OGG up to 20 MB. It is converted to a 48 kHz WAV and kept in your library.</p>
          {p.onChop !== undefined && <ChopHelp />}
        </div>
      )}

      {p.tab === "kit" && p.pad !== undefined && p.kits !== undefined && <KitTools k={p.kits} />}
      {p.tab === "packs" && p.packs}

      {p.tab !== "packs" && p.error !== undefined && p.state !== "offline" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="picker.error">
          {p.error}
        </div>
      )}
      {p.tab !== "packs" && p.state === "loading" && (
        <p className="cs-panel__msg" role="status" data-ctl="picker.loading">
          Loading…
        </p>
      )}
      {p.tab !== "packs" && p.state === "offline" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="picker.offline">
          {p.error ?? "The studio server did not answer."} The Kit tab works without the server.
          <div className="cs-banner__actions">
            <Key ctl="picker.retry" label="Try again" onClick={p.onRetry} />
          </div>
        </div>
      )}
      {p.tab !== "packs" && p.state === "empty" && (
        <p className="cs-panel__msg" data-ctl="picker.empty">
          {p.tab === "upload" ? "Nothing uploaded yet." : p.query !== "" ? `No sounds match "${p.query}".` : "Nothing here yet."}
        </p>
      )}
      {p.tab !== "packs" && p.state === "ready" && (
        <ul className="cs-srows" aria-label="Sounds">
          {p.rows.map((r, i) => (
            <RowItem desktop={p.desktop} key={r.key} row={r} n={i + 1} selected={p.selected === r.key} playing={p.playing === r.key} peaks={p.peaks[r.id]} onSelect={() => p.onSelect(r.key)} onPlay={() => p.onPlay(r)} onSlice={() => p.onSlice(r)} slicing={p.slicing === r.key} slice={p.tab === "library" && r.sliceable} onForge={p.onForge === undefined ? undefined : () => p.onForge!(r)} onChop={p.onChop === undefined || p.tab === "kit" ? undefined : () => p.onChop!(r)} chopping={p.chopping === r.key} />
          ))}
        </ul>
      )}

      <div className="cs-entry__actions cs-picker__foot">
        <Key ctl="picker.cancel" variant="ghost" label="Cancel" onClick={p.onCancel} />
        {p.tab !== "packs" && <Key ctl="picker.use" label={p.using ? "Working…" : `Use for ${target}`} disabled={chosen === undefined || p.using} title={chosen === undefined ? "Choose a sound first" : undefined} onClick={p.onUse} />}
      </div>
      {p.tab !== "packs" && chosen === undefined && (
        <p className="cs-fx__none" data-ctl="picker.hint">
          Choose a sound first. Nothing changes on the {p.pad === undefined ? "Sample Synth" : "pad"} until you press Use.
        </p>
      )}
    </div>
  );
}

export function SamplePicker({ open, onClose, desktop = false, channelId, pad }: { desktop?: boolean; open: boolean; onClose: () => void; channelId: string; pad?: number }) {
  const [tab, setTab] = useState<Tab>(pad === undefined ? "library" : "kit");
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
  const [forging, setForging] = useState<{ id: string; name: string; seconds: number | undefined } | undefined>(undefined);
  const [chopping, setChopping] = useState<string | undefined>(undefined);
  const [hits, setHits] = useState<{ source: Row; rows: HitRow[]; reused: boolean } | undefined>(undefined);
  const [chopSettings, setChopSettings] = useState<ChopSettings>(DEFAULT_CHOP);
  const [kits, setKits] = useState<KitFile[]>([]);
  const [kitId, setKitId] = useState<string>(KIT_ID);
  const [kitName, setKitName] = useState("");
  const [kitMessage, setKitMessage] = useState<string | undefined>(undefined);
  const [kitSaving, setKitSaving] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const kitInfo = useSamples((s) => s.info);

  // Each opening starts fresh.
  useEffect(() => {
    if (open) {
      setTab(pad === undefined ? "library" : "kit");
      setQuery("");
      setSelected(undefined);
      setPlaying(undefined);
      setError(undefined);
      setHits(undefined);
      setKitId(KIT_ID);
      setKitMessage(undefined);
      setConfirmReplace(false);
      setConfirmDelete(false);
    } else audio.current?.pause();
  }, [open]);

  // The kits: the built-in one and the user's saved ones (the picker still works with the built-in list when the server does not answer).
  const refreshKits = () =>
    fetchKits()
      .then((k) => setKits(k.kits))
      .catch(() => undefined);
  useEffect(() => {
    if (open && pad !== undefined) void refreshKits();
  }, [open, pad]);

  // The kit's rows: the real kit.json when the server has it (it lists real lengths), else the built-in list.
  useEffect(() => {
    if (!open || pad === undefined) return;
    let live = true;
    fetchKit()
      .then((k) => live && setKit(kitRows(k)))
      .catch(() => undefined);
    for (const p of PSY_STARTER) void ensureSample(`kit:${KIT_ID}/${p.file}`);
    return () => {
      live = false;
    };
  }, [open, pad]);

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

  const userKit = kitId === KIT_ID ? undefined : kits.find((k) => k.id === kitId);
  const rows = useMemo<Row[]>(() => {
    if (tab === "packs") return [];
    if (tab === "kit") return userKit === undefined ? kit : userKitRows(userKit);
    if (tab === "upload") return libraryRows(uploads);
    // The hits of a chopped file are reached through the file's Chop key; they would bury everything else here (up to 128 a file) unless searched for.
    return filterRows(libraryRows(query === "" ? library.filter((a) => a.model !== "chop") : library), "");
  }, [tab, kit, userKit, library, uploads, query]);
  const shown = tab === "library" && state === "loading" ? [] : rows;
  const viewState: PickerState = tab === "library" && (state === "loading" || state === "offline") ? state : shown.length === 0 ? "empty" : "ready";

  // Waveforms: the kit's come from the decoded files, the library's from the server (the first rows only).
  useEffect(() => {
    if (!open) return;
    let live = true;
    for (const r of rows.slice(0, 30)) {
      if (peaks[r.id] !== undefined || r.id.startsWith("kit:")) continue;
      fetchPeaks(r.id)
        .then((p) => live && setPeaks((old) => ({ ...old, [r.id]: p })))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [open, tab, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  // The hits' waveforms, a few at a time (a file can hold over a hundred).
  useEffect(() => {
    if (hits === undefined) return;
    let live = true;
    const todo = hits.rows.filter((h) => peaks[h.id] === undefined);
    void (async () => {
      for (let i = 0; i < todo.length && live; i += 4) {
        await Promise.all(
          todo.slice(i, i + 4).map((h) =>
            fetchPeaks(h.id)
              .then((p) => live && setPeaks((old) => ({ ...old, [h.id]: p })))
              .catch(() => undefined),
          ),
        );
      }
    })();
    return () => {
      live = false;
    };
  }, [hits]); // eslint-disable-line react-hooks/exhaustive-deps
  const allPeaks = useMemo(() => ({ ...peaks, ...Object.fromEntries(Object.entries(kitInfo).map(([id, i]) => [id, i.peaks])) }), [peaks, kitInfo]);

  const play = (row: { key: string; url: string }) => {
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
      const target = pad === undefined ? { channel: channelId } : { channel: channelId, pad };
      const plan = sampleDropPlan(synthStore.getState().song, target, { kind: "sample", asset: sample.asset.id }, sample);
      if ("problem" in plan) {
        setError(plan.problem);
        return;
      }
      if (synthStore.getState().edit(plan.label, plan.commands)) {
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

  const fail = (err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
    setState(err instanceof OfflineError ? "offline" : "ready");
  };

  // ---------- chop ----------

  const showHits = (source: Row, made: Awaited<ReturnType<typeof chopTake>>) => setHits({ source, rows: hitRows(made.assets), reused: made.reused });
  const chop = async (row: Row) => {
    setChopping(row.key);
    setError(undefined);
    try {
      showHits(row, await chopTake(row.id, chopSettings));
    } catch (err) {
      fail(err);
    } finally {
      setChopping(undefined);
    }
  };
  const rechop = async () => {
    if (hits === undefined) return;
    setChopping(hits.source.key);
    try {
      showHits(hits.source, await chopTake(hits.source.id, chopSettings));
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChopping(undefined);
    }
  };
  const retype = (h: HitRow, type: HitType) => {
    if (hits === undefined) return;
    const before = hits;
    setHits({ ...hits, rows: hits.rows.map((r) => (r.id === h.id ? { ...r, type, corrected: true, confidence: 1, title: retitle(r.title, type) } : r)) });
    setHitType(h.id, retitle(h.title, type), type).catch((err: unknown) => {
      setHits(before);
      setError(err instanceof Error ? err.message : String(err));
    });
  };
  const planned = useMemo(() => (hits === undefined ? [] : fillPlan(hits.rows)), [hits]);
  const afterPads = (ids: string[]) => {
    for (const id of ids) {
      forgetSample(id);
      void ensureSample(id);
    }
    onClose();
  };
  const fill = () => {
    if (hits === undefined) return;
    const cmd = fillKitCommand(synthStore.getState().song, channelId, planned);
    if (cmd === undefined || !synthStore.getState().edit("Fill the kit from hits", [cmd])) return;
    afterPads(planned.flatMap((i) => (i.hit === undefined ? [] : [i.hit.id])));
  };
  const useHit = (h: HitRow) => {
    if (pad === undefined) return;
    const sample = padSampleOfHit(h);
    const cmd = setPadsCommand(synthStore.getState().song, channelId, [{ pad, sample }]);
    if (cmd !== undefined && synthStore.getState().edit(`Pad ${pad} sample`, [cmd])) afterPads([h.id]);
  };

  // ---------- kits ----------

  const builtIn = { id: KIT_ID, name: "Psy Starter", builtIn: true };
  const kitList = kits.length > 0 ? kits : [builtIn];
  const kitFile = (): Pick<KitFile, "pads"> | undefined => {
    const found = kits.find((k) => k.id === kitId);
    if (found !== undefined) return found;
    if (kitId !== KIT_ID) return undefined;
    return { pads: PSY_STARTER.map((p, i) => ({ pad: i + 1, name: p.name, asset: kitPad(i).asset, ...(STARTER_PARAMS[`pad${i + 1}/choke`] === undefined ? {} : { params: { choke: STARTER_PARAMS[`pad${i + 1}/choke`]! } }) })) };
  };
  const loadKit = () => {
    const file = kitFile();
    if (file === undefined) return;
    const cmd = loadKitCommand(synthStore.getState().song, channelId, file);
    if (cmd === undefined || !synthStore.getState().edit(`Load kit ${kitList.find((k) => k.id === kitId)?.name ?? ""}`.trim(), [cmd])) return;
    afterPads(file.pads.map((p) => p.asset.id));
  };
  const saveKitNow = async () => {
    const body = kitBodyFor(synthStore.getState().song, channelId, kitName);
    if (body === undefined) {
      setKitMessage("There are no sounds on the pads to save.");
      return;
    }
    setKitSaving(true);
    try {
      const made = await saveKit({ ...body, replace: confirmReplace });
      setConfirmReplace(false);
      setKitMessage(`Saved ${made.kit.name}: ${made.kit.pads.length} pads. The sounds stay in your library.`);
      await refreshKits();
      setKitId(made.kit.id);
      setSelected(undefined);
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      setConfirmReplace(text.includes("already exists"));
      setKitMessage(text);
    } finally {
      setKitSaving(false);
    }
  };
  const removeKit = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setConfirmDelete(false);
    try {
      await deleteKit(kitId);
      setKitMessage("Kit deleted. Its sounds stay in your library.");
      setKitId(KIT_ID);
      await refreshKits();
    } catch (err) {
      setKitMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const Frame = desktop ? InlineTool : Sheet;
  const targetName = pad === undefined ? "Sample Synth" : `pad ${pad}`;
  return (
    <Frame open={open} onClose={onClose} label={`Choose a sound for ${targetName}`} ctl="picker.sheet" tall title={<><Tape size="m">{pad === undefined ? "Sample" : `Pad ${pad}`}</Tape><span className="cs-entry__sub">Choose a sound</span></>}>
      {desktop && <p className="cs-fx__none">Chop and Forge editing are pending their desk controls. Library and upload are available here{pad === undefined ? "." : ", along with kits and packs."}</p>}
      <audio ref={audio} onEnded={() => setPlaying(undefined)} preload="none" />
      {hits !== undefined && pad !== undefined ? (
        <HitsPanel
          pad={pad}
          source={hits.source.name}
          rows={hits.rows}
          reused={hits.reused}
          peaks={allPeaks}
          playing={playing}
          onPlay={(h) => play({ key: h.id, url: h.url })}
          onType={retype}
          onUse={useHit}
          plan={planned}
          onFill={fill}
          onBack={() => {
            setHits(undefined);
            setError(undefined);
          }}
          busy={false}
          error={error}
          settings={chopSettings}
          onSettings={setChopSettings}
          onRechop={() => void rechop()}
          rechopping={chopping !== undefined}
        />
      ) : (
      <PickerView
        desktop={desktop}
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
        onForge={desktop ? undefined : (r) => setForging({ id: r.id, name: r.name, seconds: r.seconds })}
        {...(pad === undefined ? {} : {
          packs: <PackTab desktop={desktop} open={open && tab === "packs"} channelId={channelId} pad={pad} onClose={onClose} play={play} playing={playing} onForge={(a) => setForging({ id: a.id, name: a.title, seconds: a.duration ?? undefined })} />,
          onChop: desktop ? undefined : (r: Row) => void chop(r),
          kits: {
            kits: kitList,
            kitId,
            onKit: (id: string) => {
              setKitId(id);
              setSelected(undefined);
              setConfirmDelete(false);
              setKitMessage(undefined);
            },
            onLoad: loadKit,
            name: kitName,
            onName: (n: string) => {
              setKitName(n);
              setConfirmReplace(false);
            },
            onSave: () => void saveKitNow(),
            saving: kitSaving,
            confirmReplace,
            onDelete: () => void removeKit(),
            confirmDelete,
            message: kitMessage,
            busy: using,
          },
        })}
        chopping={pad === undefined ? undefined : chopping}
      />
      )}
      {forging !== undefined && <ForgeSheet open onClose={() => setForging(undefined)} source={{ id: forging.id, title: forging.name, duration: forging.seconds }} />}
    </Frame>
  );
}
