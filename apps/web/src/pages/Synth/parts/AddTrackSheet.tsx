// "Add track": the instrument modules a track can start from, listed from their descriptors. Choosing one adds the channel in ONE envelope
// (addtrack.ts: the module's defaults, an EQ, sends off, a colour; the Lite Synth also plays a one-bar line at once). The Sample Synth needs a
// sample, so its entry shows the sounds first (the built-in kit, then the library) and the track is added with the one you choose.
import { useEffect, useMemo, useState } from "react";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { TRACK_MODULES, addTrackCommands, type TrackModule } from "../addtrack.ts";
import { loadModuleFacts, useModules } from "../modules.ts";
import { KIT_ID, PSY_STARTER } from "../drumkit.ts";
import { filterRows, kitRows, libraryRows, needsWav, padSampleFor, type LibraryAsset, type Row } from "../picker.ts";
import { fetchKit, fetchLibrary, toWavAsset } from "../samplesApi.ts";
import { synthStore } from "../store.ts";

/** The list of modules. `names` are the descriptors' names where loaded. */
export function AddTrackList({ names, onPick }: { names: Record<string, string | undefined>; onPick: (m: TrackModule) => void }) {
  return (
    <ul className="cs-ctx" aria-label="Instruments" data-ctl="addtrack.list">
      {TRACK_MODULES.map((m) => (
        <li key={m.id}>
          <Key
            ctl={`addtrack.${m.id}`}
            className="cs-ctx__key"
            onClick={() => onPick(m)}
            label={
              <span className="cs-ctx__text">
                <span className="cs-ctx__label">{names[m.id] ?? m.label}</span>
                <span className="cs-ctx__hint">{m.blurb}</span>
              </span>
            }
          />
        </li>
      ))}
    </ul>
  );
}

/** The sample choice for a Sample Synth track. */
function SamplePick({ onBack, onDone, desktop = false }: { onBack: () => void; onDone: () => void; desktop?: boolean }) {
  const [kit, setKit] = useState<Row[]>(() => kitRows({ id: KIT_ID, name: "Psy Starter", pads: PSY_STARTER.map((p) => ({ name: p.name, file: `${p.file}.wav` })) }));
  const [library, setLibrary] = useState<LibraryAsset[]>([]);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetchKit().then((k) => setKit(kitRows(k))).catch(() => undefined);
    fetchLibrary().then(setLibrary).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  const rows = useMemo(() => filterRows([...kit, ...libraryRows(library)], ""), [kit, library]);
  const choose = async (row: Row) => {
    setBusy(true);
    try {
      const id = needsWav(row) ? (await toWavAsset(row.id)).asset.id : undefined;
      const s = padSampleFor(row, id === undefined ? {} : { id });
      const cmds = addTrackCommands(synthStore.getState().song, "samplesynth", { sample: { ...s.asset, name: row.name }, name: `Sample${desktop ? ": " : " · "}${row.name}`.slice(0, 40) });
      if (cmds !== undefined && synthStore.getState().edit(`Add Sample Synth track ${row.name}`, cmds)) onDone();
      else setError(synthStore.getState().error ?? "The track could not be added.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="cs-conn" data-ctl="addtrack.sample">
      <Key ctl="addtrack.sample.back" variant="ghost" label="Instruments" onClick={onBack} />
      <p className="cs-conn__note">Choose the sound the keyboard will play.</p>
      {error !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="addtrack.error">
          {error}
        </div>
      )}
      <ul className="cs-ctx" aria-label="Sounds">
        {rows.map((r, i) => (
          <li key={r.key}>
            <Key
              ctl={`addtrack.sample.${i + 1}`}
              className="cs-ctx__key"
              disabled={busy}
              onClick={() => void choose(r)}
              label={
                <span className="cs-ctx__text">
                  <span className="cs-ctx__label">{r.name}</span>
                  <span className="cs-ctx__hint">{r.meta}</span>
                </span>
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AddTrackSheet({ open, onClose, initialModule, desktop = false }: { open: boolean; onClose: () => void; initialModule?: "samplesynth"; desktop?: boolean }) {
  const facts = useModules((s) => s.facts);
  const [view, setView] = useState<"list" | "sample">(initialModule === "samplesynth" ? "sample" : "list");
  useEffect(() => {
    void loadModuleFacts(TRACK_MODULES.map((m) => m.id));
  }, []);
  const names = useMemo(() => Object.fromEntries(TRACK_MODULES.map((m) => [m.id, facts[m.id]?.name])), [facts]);
  const pick = (m: TrackModule) => {
    if (m.id === "samplesynth") return setView("sample");
    const cmds = addTrackCommands(synthStore.getState().song, m.id);
    if (cmds !== undefined && synthStore.getState().edit(`Add ${names[m.id] ?? m.label} track`, cmds)) onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} label="Add a track" ctl="addtrack.sheet" tall title={<><Tape size="m">Add track</Tape><span className="cs-entry__sub">Choose an instrument</span></>}>
      {view === "list" ? <AddTrackList names={names} onPick={pick} /> : <SamplePick desktop={desktop} onBack={() => setView("list")} onDone={onClose} />}
    </Sheet>
  );
}
