// The Packs tab of the sample picker: a folder of one-shots (a sample pack) indexed where it is. Pick a pack, then a folder, then a file: tap to hear it (it streams from
// the pack, nothing is copied), Use puts it on the pad the sheet was opened for (only then is it copied into the library, with the pack's name as provenance), and
// "Send to the Forge" uses it and opens the Forge on it. "Fill the kit" takes one sample per pad by folder type, with a shuffle for others; "Save as kit" keeps the
// pads as a user kit. What a file NAME says (a tempo, a key) is shown as a claim ("name says: 140 BPM, A# Phrygian"), never as measured.
// PackPanelView is a plain function of its props, so it renders in a test; PackTab holds the state and the calls.
import { useEffect, useMemo, useRef, useState } from "react";
import { kitBodyFor, type HitType } from "../chopkit.ts";
import { IconPause, IconPlay } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { forgetSample, ensureSample } from "../samples.ts";
import { OfflineError, saveKit } from "../samplesApi.ts";
import { synthStore } from "../store.ts";
import {
  DEFAULT_PACK_PATH, addPack, dirLabel, displayName, fetchPackFiles, fetchPackMidi, fetchPacks, groupFolders, fillFromPackCommand, forgetPack, packFileUrl, packFillPlan, padSampleOfPack, rowFacts, sizeText, takePackFile,
  type PackFile, type PackFillItem, type PackMidiFile, type PackPage, type PackSummary,
} from "../packs.ts";
import { drumPatternPlan, loadDrumPatternCommands, patternName, previewHits, previewPattern, readPackMidi } from "../packmidi.ts";
import { auditionNote } from "../audio.ts";
import { setPadsCommand } from "../chopkit.ts";

const PAGE = 50;
const FILL_TYPES: HitType[] = ["snare", "clap", "hat-closed", "hat-open", "cymbal", "perc", "other"];

export type PackPanelProps = {
  desktop?: boolean;
  pad: number;
  state: "loading" | "ready" | "offline";
  error?: string;
  packs: PackSummary[];
  roots: string[];
  packId: string | undefined;
  onPack: (id: string) => void;
  /** The top folder opened, and a sub-folder of it (undefined: all of the top). */
  top: string | undefined;
  onTop: (top: string) => void;
  sub: string | undefined;
  onSub: (sub: string | undefined) => void;
  query: string;
  onQuery: (q: string) => void;
  page: PackPage | undefined;
  loadingPage: boolean;
  onMore: () => void;
  playing: string | undefined;
  onPlay: (f: PackFile) => void;
  onUse: (f: PackFile) => void;
  onForge: (f: PackFile) => void;
  /** The file being copied into the library right now. */
  busyPath: string | undefined;
  addPath: string;
  onAddPath: (p: string) => void;
  onAdd: () => void;
  adding: boolean;
  onForget: () => void;
  confirmForget: boolean;
  plan: PackFillItem[] | undefined;
  onShuffle: () => void;
  onFill: () => void;
  filling: boolean;
  onSave: () => void;
  message?: string;
  /** The pack's MIDI files (drum patterns), when read; the one being heard; the last load's words (what it made, and the notes that are not drum notes). */
  midiFiles?: PackMidiFile[];
  midiPlaying?: string;
  onMidiPreview?: (f: PackMidiFile) => void;
  onMidiLoad?: (f: PackMidiFile) => void;
  midiBusy?: string;
  midiMessage?: string;
  midiUnmapped?: string[];
};

function FileRow({ desktop = false, f, n, pad, playing, busy, onPlay, onUse, onForge }: { desktop?: boolean; f: PackFile; n: number; pad: number; playing: boolean; busy: boolean; onPlay: () => void; onUse: () => void; onForge: () => void }) {
  return (
    <li className="cs-srow cs-pfile" data-ctl={`picker.pack.file.${n}`}>
      <Key ctl={`picker.pack.play.${n}`} square variant="ghost" icon={playing ? <IconPause /> : <IconPlay />} ariaLabel={`${playing ? "Stop" : "Play"} ${displayName(f.name)}`} onClick={onPlay} />
      <div className="cs-srow__pick">
        <span className="cs-srow__name" data-ctl={`picker.pack.name.${n}`}>
          {displayName(f.name)}
        </span>
        <span className="cs-srow__meta" data-ctl={`picker.pack.facts.${n}`}>
          {[f.dir.includes("/") ? f.dir.split("/").slice(1).join(" / ") : "", ...rowFacts(f)].filter((x) => x !== "").join(desktop ? ", " : " · ")}
        </span>
      </div>
      <span className="cs-chip" data-ctl={`picker.pack.tag.${n}`}>
        {f.tag === "" ? "pack" : f.tag}
      </span>
      <div className="cs-srow__acts">
        <Key ctl={`picker.pack.use.${n}`} variant="ghost" label={busy ? "Working…" : `Use for pad ${pad}`} disabled={busy} ariaLabel={`Use ${displayName(f.name)} for pad ${pad}`} onClick={onUse} />
        <Key ctl={`picker.pack.forge.${n}`} variant="ghost" label="Forge" disabled={busy || desktop} title={desktop ? "Forge editing is pending its desk controls" : undefined} ariaLabel={`Send ${displayName(f.name)} to the Forge`} onClick={onForge} />
      </div>
    </li>
  );
}

export function PackPanelView(p: PackPanelProps) {
  const pack = p.packs.find((x) => x.id === p.packId);
  const filled = (p.plan ?? []).filter((i) => i.file !== undefined).length;
  const tops = useMemo(() => (pack === undefined ? [] : groupFolders(pack.folders)), [pack]);
  const openTop = tops.find((t) => t.top === p.top);
  return (
    <div className="cs-picker cs-packs" data-ctl="picker.packs">
      {p.state === "loading" && (
        <p className="cs-panel__msg" role="status" data-ctl="picker.pack.loading">
          Loading…
        </p>
      )}
      {p.state === "offline" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="picker.pack.offline">
          {p.error ?? "The studio server did not answer."}
        </div>
      )}
      {p.error !== undefined && p.state !== "offline" && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="picker.pack.error">
          {p.error}
        </div>
      )}

      <div className="cs-picker__tools" data-ctl="picker.pack.add.row">
        <input
          className="cs-entry__input cs-picker__search"
          data-ctl="picker.pack.path"
          type="text"
          value={p.addPath}
          placeholder={DEFAULT_PACK_PATH}
          aria-label="Path of a pack folder"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => p.onAddPath(e.target.value)}
        />
        <Key ctl="picker.pack.add" label={p.adding ? "Adding…" : "Add a pack folder"} disabled={p.adding || p.addPath.trim() === ""} onClick={p.onAdd} />
      </div>
      <p className="cs-fx__none" data-ctl="picker.pack.help">
        A pack folder is read where it is and not copied: a sample is copied into your library only when you use it. The folder has to be under your home or /storage/emulated/0 (the server&apos;s STUDIO_PACK_ROOTS changes that).
      </p>

      {p.state === "ready" && p.packs.length === 0 && (
        <p className="cs-panel__msg" data-ctl="picker.pack.none">
          No pack yet. Paste the path of a folder of samples above.
        </p>
      )}
      {p.packs.length > 0 && (
        <div className="cs-seg cs-seg--wrap" role="group" aria-label="Packs">
          {p.packs.map((x) => (
            <Key key={x.id} ctl={`picker.pack.pick.${x.id}`} toggle on={x.id === p.packId} label={x.name} ariaLabel={`Open the pack ${x.name}`} onClick={() => p.onPack(x.id)} />
          ))}
        </div>
      )}

      {pack !== undefined && (
        <>
          <p className="cs-fx__none" data-ctl="picker.pack.summary">
            {pack.files} samples{p.desktop ? ", " : " · "}{sizeText(pack.bytes)}
            {pack.midi > 0 ? `${p.desktop ? ", " : " · "}${pack.midi} MIDI patterns (drum patterns, below)` : ""}
          </p>

          <section className="cs-hits__fill" aria-label="Fill the kit from this pack" data-ctl="picker.pack.fill">
            <h3 className="cs-hits__head">Fill the kit from this pack</h3>
            {p.plan === undefined ? (
              <p className="cs-fx__none">Looking at the folders…</p>
            ) : (
              <ul className="cs-hits__plan" data-ctl="picker.pack.fill.plan">
                {p.plan.map((i) => (
                  <li key={i.pad} data-ctl={`picker.pack.fill.item.${i.pad}`} className={i.file === undefined ? "is-none" : undefined}>
                    <b>Pad {i.pad}</b> {i.slot}: {i.file === undefined ? `no ${i.slot.toLowerCase()} folder found, the pad stays as it is` : displayName(i.file.name)}
                  </li>
                ))}
              </ul>
            )}
            <p className="cs-fx__none">One sample per pad by its folder (kicks are left alone: the kick has its own track). The two hats go in choke group 1.</p>
            <div className="cs-picker__tools">
              <Key ctl="picker.pack.shuffle" label="Shuffle" ariaLabel="Pick other samples for the pads" disabled={p.plan === undefined || p.filling} onClick={p.onShuffle} />
              <Key ctl="picker.pack.fill.go" label={p.filling ? "Working…" : `Fill the kit (${filled} ${filled === 1 ? "pad" : "pads"})`} disabled={filled === 0 || p.filling} onClick={p.onFill} />
              <Key ctl="picker.pack.save" label="Save as kit" ariaLabel={`Save the pads now on the Drum Kit as a kit named ${pack.name}`} disabled={p.filling} onClick={p.onSave} />
            </div>
            {p.message !== undefined && (
              <p className="cs-fx__none" role="status" data-ctl="picker.pack.message">
                {p.message}
              </p>
            )}
          </section>

          {pack.midi > 0 && (
            <section className="cs-hits__fill" aria-label="Drum patterns from this pack" data-ctl="picker.pack.midi">
              <h3 className="cs-hits__head">Drum patterns</h3>
              <p className="cs-fx__none">Load puts a pattern on the drum roll as a new pattern (one undo step). Notes are mapped by General MIDI drum notes onto the kick and the kit&apos;s 8 pads; other notes play as perc and are listed. Hear plays it on the kit without changing the song.</p>
              {p.midiFiles === undefined ? (
                <p className="cs-fx__none" role="status">Looking for the patterns…</p>
              ) : (
                <ul className="cs-srows" aria-label="Drum patterns" data-ctl="picker.pack.midi.files">
                  {p.midiFiles.map((m, i) => (
                    <li key={m.path} className="cs-srow" data-ctl={`picker.pack.midi.file.${i + 1}`}>
                      <div className="cs-srow__pick">
                        <span className="cs-srow__name">{patternName(m.path)}</span>
                        <span className="cs-srow__meta">{m.path.includes("/") ? m.path.split("/").slice(0, -1).join(" / ") : ""}</span>
                      </div>
                      <div className="cs-srow__acts">
                        <Key ctl={`picker.pack.midi.hear.${i + 1}`} variant="ghost" label={p.midiPlaying === m.path ? "Stop" : "Hear"} ariaLabel={`${p.midiPlaying === m.path ? "Stop" : "Hear"} the pattern ${patternName(m.path)} on the kit`} disabled={p.onMidiPreview === undefined} onClick={() => p.onMidiPreview?.(m)} />
                        <Key ctl={`picker.pack.midi.load.${i + 1}`} variant="ghost" label={p.midiBusy === m.path ? "Working…" : "Load"} ariaLabel={`Load the pattern ${patternName(m.path)} as a new pattern`} disabled={p.midiBusy !== undefined || p.onMidiLoad === undefined} onClick={() => p.onMidiLoad?.(m)} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {p.midiMessage !== undefined && (
                <p className="cs-fx__none" role="status" data-ctl="picker.pack.midi.message">{p.midiMessage}</p>
              )}
              {(p.midiUnmapped ?? []).length > 0 && (
                <ul className="cs-hits__plan" data-ctl="picker.pack.midi.unmapped" aria-label="Notes that are not drum notes">
                  {p.midiUnmapped!.map((u) => <li key={u}>{u}</li>)}
                </ul>
              )}
            </section>
          )}

          <div className="cs-seg cs-seg--wrap" role="group" aria-label="Folders in the pack" data-ctl="picker.pack.dirs">
            {tops.map((d, i) => (
              <Key key={d.top} ctl={`picker.pack.top.${i + 1}`} toggle on={d.top === p.top} label={`${dirLabel(d.top)} (${d.files})`} ariaLabel={`Open the folder ${dirLabel(d.top)}, ${d.files} samples${d.subs.length > 0 ? `, ${d.subs.length} folders inside` : ""}`} onClick={() => p.onTop(d.top)} />
            ))}
          </div>
          {openTop !== undefined && openTop.subs.length > 0 && (
            <div className="cs-seg cs-seg--wrap" role="group" aria-label={`Folders in ${openTop.top}`} data-ctl="picker.pack.subs">
              <Key ctl="picker.pack.sub.all" toggle on={p.sub === undefined} label={`All of ${openTop.top} (${openTop.files})`} ariaLabel={`All ${openTop.files} samples of ${openTop.top}`} onClick={() => p.onSub(undefined)} />
              {openTop.subs.map((s, i) => (
                <Key key={s.dir} ctl={`picker.pack.sub.${i + 1}`} toggle on={s.dir === p.sub} label={`${s.label} (${s.files})`} ariaLabel={`Open ${s.label}, ${s.files} samples`} onClick={() => p.onSub(s.dir)} />
              ))}
            </div>
          )}

          {p.top !== undefined && (
            <>
              <input className="cs-entry__input cs-picker__search" data-ctl="picker.pack.q" type="search" value={p.query} placeholder="Search this folder" aria-label="Search this folder" onChange={(e) => p.onQuery(e.target.value)} />
              {p.page === undefined || p.loadingPage ? (
                <p className="cs-panel__msg" role="status" data-ctl="picker.pack.files.loading">
                  Loading…
                </p>
              ) : p.page.files.length === 0 ? (
                <p className="cs-panel__msg" data-ctl="picker.pack.files.none">
                  {p.query === "" ? "Nothing in this folder." : `No samples match "${p.query}".`}
                </p>
              ) : (
                <ul className="cs-srows" aria-label="Samples" data-ctl="picker.pack.files">
                  {p.page.files.map((f, i) => (
                    <FileRow desktop={p.desktop} key={f.path} f={f} n={i + 1} pad={p.pad} playing={p.playing === `pack:${f.path}`} busy={p.busyPath === f.path} onPlay={() => p.onPlay(f)} onUse={() => p.onUse(f)} onForge={() => p.onForge(f)} />
                  ))}
                </ul>
              )}
              {p.page !== undefined && p.page.files.length < p.page.total && (
                <Key ctl="picker.pack.more" label={`Show more (${p.page.total - p.page.files.length} left)`} disabled={p.loadingPage} onClick={p.onMore} />
              )}
            </>
          )}

          <div className="cs-entry__actions">
            <Key ctl="picker.pack.forget" variant={p.confirmForget ? "danger" : "ghost"} label={p.confirmForget ? "Press again to forget" : "Forget this pack"} ariaLabel={`Forget the pack ${pack.name}: only the list goes; the folder and the samples you used stay`} onClick={p.onForget} />
          </div>
        </>
      )}
    </div>
  );
}

/** The Packs tab with its state and calls. `play` hears a file through the picker's one audio element; `onForge` opens the Forge on a used file. */
export function PackTab({ desktop = false, open, channelId, pad, onClose, play, playing, onForge }: { desktop?: boolean; open: boolean; channelId: string; pad: number; onClose: () => void; play: (row: { key: string; url: string }) => void; playing: string | undefined; onForge: (asset: { id: string; title: string; duration: number | null }) => void }) {
  const [state, setState] = useState<"loading" | "ready" | "offline">("loading");
  const [error, setError] = useState<string | undefined>(undefined);
  const [packs, setPacks] = useState<PackSummary[]>([]);
  const [roots, setRoots] = useState<string[]>([]);
  const [packId, setPackId] = useState<string | undefined>(undefined);
  const [top, setTop] = useState<string | undefined>(undefined);
  const [sub, setSub] = useState<string | undefined>(undefined);
  /** The folder the files and the search cover: the sub-folder, else the whole top folder. */
  const under = sub ?? top;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<PackPage | undefined>(undefined);
  const [loadingPage, setLoadingPage] = useState(false);
  const [busyPath, setBusyPath] = useState<string | undefined>(undefined);
  const [addPath, setAddPath] = useState(DEFAULT_PACK_PATH);
  const [adding, setAdding] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [pools, setPools] = useState<Partial<Record<HitType, PackFile[]>> | undefined>(undefined);
  const [shuffle, setShuffle] = useState(0);
  const [filling, setFilling] = useState(false);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const seq = useRef(0);
  const [midiFiles, setMidiFiles] = useState<PackMidiFile[] | undefined>(undefined);
  const [midiPlaying, setMidiPlaying] = useState<string | undefined>(undefined);
  const [midiBusy, setMidiBusy] = useState<string | undefined>(undefined);
  const [midiMessage, setMidiMessage] = useState<string | undefined>(undefined);
  const [midiUnmapped, setMidiUnmapped] = useState<string[]>([]);
  const stopPreview = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stopPreview.current?.(), []);

  const fail = (e: unknown) => {
    setError(e instanceof Error ? e.message : String(e));
    if (e instanceof OfflineError) setState("offline");
  };
  const refresh = (select?: string) =>
    fetchPacks()
      .then((r) => {
        setPacks(r.packs);
        setRoots(r.roots);
        setState("ready");
        setPackId((cur) => select ?? (cur !== undefined && r.packs.some((x) => x.id === cur) ? cur : r.packs[0]?.id));
      })
      .catch((e: unknown) => {
        setState(e instanceof OfflineError ? "offline" : "ready");
        fail(e);
      });
  useEffect(() => {
    if (open) {
      setError(undefined);
      setMessage(undefined);
      void refresh();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // A pack with MIDI files: its drum patterns are listed (read in place, nothing is copied).
  useEffect(() => {
    stopPreview.current?.();
    setMidiFiles(undefined);
    setMidiPlaying(undefined);
    setMidiMessage(undefined);
    setMidiUnmapped([]);
    const mine = packs.find((x) => x.id === packId);
    if (packId === undefined || mine === undefined || mine.midi === 0) return;
    let live = true;
    void fetchPackMidi(packId).then((r) => live && setMidiFiles(r.files), (e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [packId, packs]); // eslint-disable-line react-hooks/exhaustive-deps

  // A pack picked: its folders are shown, and the fill plan's pools are read (the files of each type, up to 200).
  useEffect(() => {
    setTop(undefined);
    setSub(undefined);
    setPage(undefined);
    setQuery("");
    setPools(undefined);
    setShuffle(0);
    setConfirmForget(false);
    if (packId === undefined) return;
    let live = true;
    void Promise.all(FILL_TYPES.map((t) => fetchPackFiles(packId, { type: t, limit: 200 }).then((r) => [t, r.files] as const))).then(
      (all) => live && setPools(Object.fromEntries(all) as Partial<Record<HitType, PackFile[]>>),
      (e: unknown) => live && fail(e),
    );
    return () => {
      live = false;
    };
  }, [packId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A folder picked, or searched: its first page.
  useEffect(() => {
    if (packId === undefined || under === undefined) return;
    const mine = ++seq.current;
    setLoadingPage(true);
    const t = window.setTimeout(() => {
      fetchPackFiles(packId, { under, q: query, limit: PAGE })
        .then((r) => mine === seq.current && setPage(r))
        .catch((e: unknown) => mine === seq.current && fail(e))
        .finally(() => mine === seq.current && setLoadingPage(false));
    }, query === "" ? 0 : 250);
    return () => window.clearTimeout(t);
  }, [packId, under, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const more = () => {
    if (packId === undefined || under === undefined || page === undefined) return;
    setLoadingPage(true);
    fetchPackFiles(packId, { under, q: query, offset: page.files.length, limit: PAGE })
      .then((r) => setPage((cur) => (cur === undefined ? r : { ...r, files: [...cur.files, ...r.files] })))
      .catch(fail)
      .finally(() => setLoadingPage(false));
  };
  const plan = useMemo(() => (pools === undefined ? undefined : packFillPlan(pools, shuffle)), [pools, shuffle]);

  const afterPads = (ids: string[]) => {
    for (const id of ids) {
      forgetSample(id);
      void ensureSample(id);
    }
  };
  const use = async (f: PackFile) => {
    if (packId === undefined) return;
    setBusyPath(f.path);
    setError(undefined);
    try {
      const used = await takePackFile(packId, f.path);
      const sample = padSampleOfPack(f, used.ref);
      const cmd = setPadsCommand(synthStore.getState().song, channelId, [{ pad, sample }]);
      if (cmd !== undefined && synthStore.getState().edit(`Pad ${pad} sample`, [cmd])) {
        afterPads([sample.asset.id]);
        onClose();
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusyPath(undefined);
    }
  };
  const forge = async (f: PackFile) => {
    if (packId === undefined) return;
    setBusyPath(f.path);
    setError(undefined);
    try {
      const used = await takePackFile(packId, f.path);
      onForge({ id: used.asset.id, title: displayName(f.name), duration: used.asset.duration });
    } catch (e) {
      fail(e);
    } finally {
      setBusyPath(undefined);
    }
  };
  const fill = async () => {
    if (packId === undefined || plan === undefined) return;
    setFilling(true);
    setError(undefined);
    try {
      const picked = plan.filter((i): i is PackFillItem & { file: PackFile } => i.file !== undefined);
      const used = [];
      for (const i of picked) {
        const u = await takePackFile(packId, i.file.path);
        used.push({ pad: i.pad, sample: padSampleOfPack(i.file, u.ref) });
      }
      const cmd = fillFromPackCommand(synthStore.getState().song, channelId, used);
      if (cmd !== undefined && synthStore.getState().edit("Fill the kit from a pack", [cmd])) {
        afterPads(used.map((u) => u.sample.asset.id));
        onClose();
      }
    } catch (e) {
      fail(e);
    } finally {
      setFilling(false);
    }
  };
  const save = async () => {
    const pack = packs.find((x) => x.id === packId);
    const body = pack === undefined ? undefined : kitBodyFor(synthStore.getState().song, channelId, pack.name);
    if (body === undefined) {
      setMessage("There are no sounds on the pads to save.");
      return;
    }
    try {
      const made = await saveKit(body);
      setMessage(`Saved ${made.kit.name}: ${made.kit.pads.length} pads. Find it in the Kit tab.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };
  const midiPlan = async (f: PackMidiFile) => {
    const file = await readPackMidi(packId!, f.path);
    const plan = drumPatternPlan(synthStore.getState().song, file);
    if (plan === undefined) throw new Error("This song has no Drum Kit track for the pads. Add one first.");
    return plan;
  };
  const midiPreview = async (f: PackMidiFile) => {
    if (packId === undefined) return;
    stopPreview.current?.();
    if (midiPlaying === f.path) {
      setMidiPlaying(undefined);
      return;
    }
    setError(undefined);
    try {
      const plan = await midiPlan(f);
      const song = synthStore.getState().song;
      setMidiUnmapped(plan.unmappedText);
      setMidiPlaying(f.path);
      stopPreview.current = previewPattern(previewHits(song, channelId, plan), song.tempo[0]?.bpm ?? 140, plan.pattern.lengthBeats, (h) => void auditionNote(h.channel, h.pitch, Math.round(h.velocity * 127), 250, h.accent), undefined, () => setMidiPlaying(undefined));
    } catch (e) {
      fail(e);
    }
  };
  const midiLoad = async (f: PackMidiFile) => {
    if (packId === undefined) return;
    setMidiBusy(f.path);
    setError(undefined);
    try {
      const plan = await midiPlan(f);
      const made = loadDrumPatternCommands(synthStore.getState().song, channelId, plan, patternName(f.path));
      if (made === undefined) throw new Error("The selected track is not in the song.");
      const ok = synthStore.getState().edit(`Load the drum pattern ${patternName(f.path)}`, made.commands);
      setMidiUnmapped(plan.unmappedText);
      setMidiMessage(ok ? `Loaded ${patternName(f.path)} as a new pattern: ${plan.hits} hits${made.skippedKick > 0 ? `, ${made.skippedKick} kick hits left out (the song has no kick track)` : ""}${plan.unmappedText.length > 0 ? `, ${plan.unmappedText.length} kinds of notes played as perc (listed below)` : ""}.` : "The song did not accept the pattern.");
    } catch (e) {
      fail(e);
    } finally {
      setMidiBusy(undefined);
    }
  };
  const add = async () => {
    setAdding(true);
    setError(undefined);
    try {
      const r = await addPack(addPath.trim());
      await refresh(r.pack.id);
    } catch (e) {
      fail(e);
    } finally {
      setAdding(false);
    }
  };
  const forget = async () => {
    if (packId === undefined) return;
    if (!confirmForget) {
      setConfirmForget(true);
      return;
    }
    setConfirmForget(false);
    try {
      await forgetPack(packId);
      setPackId(undefined);
      await refresh();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <PackPanelView
      desktop={desktop}
      pad={pad}
      state={state}
      error={error}
      packs={packs}
      roots={roots}
      packId={packId}
      onPack={setPackId}
      top={top}
      sub={sub}
      onTop={(t) => {
        setTop(t);
        setSub(undefined);
      }}
      onSub={setSub}
      query={query}
      onQuery={setQuery}
      page={page}
      loadingPage={loadingPage}
      onMore={more}
      playing={playing}
      onPlay={(f) => packId !== undefined && play({ key: `pack:${f.path}`, url: packFileUrl(packId, f.path) })}
      onUse={(f) => void use(f)}
      onForge={(f) => void forge(f)}
      busyPath={busyPath}
      addPath={addPath}
      onAddPath={setAddPath}
      onAdd={() => void add()}
      adding={adding}
      onForget={() => void forget()}
      confirmForget={confirmForget}
      plan={plan}
      onShuffle={() => setShuffle((n) => n + 1)}
      onFill={() => void fill()}
      filling={filling}
      onSave={() => void save()}
      message={message}
      midiFiles={midiFiles}
      midiPlaying={midiPlaying}
      onMidiPreview={(f) => void midiPreview(f)}
      onMidiLoad={(f) => void midiLoad(f)}
      midiBusy={midiBusy}
      midiMessage={midiMessage}
      midiUnmapped={midiUnmapped}
    />
  );
}
