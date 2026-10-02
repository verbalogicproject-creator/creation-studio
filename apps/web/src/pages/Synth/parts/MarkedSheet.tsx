// The Macros tab's list of marked parameters (wiring mode, wire.ts): what the user marked in the panels, the FX sheets and the mixer, with "Connect to…" on each row:
// an existing control (an XY pad offers both axes), or a NEW slider, knob or XY axis that is added with its cable in ONE envelope. While tap-tap connect has a source
// (wire.ts `source`), tapping a row cables that source to it at once instead.
import type { ConnectionSource, Song } from "@creation-studio/synth";
import { useMemo, useState } from "react";
import { addCable, sourceName, targetCatalog, type TargetEntry } from "../bay.ts";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { useModules } from "../modules.ts";
import { synthStore, useSynth } from "../store.ts";
import { announce, clearMarks, markedEntries, newControlAndCable, storedMarks, toggleMark, useWire, type NewControl } from "../wire.ts";

const NEW_CONTROLS: { id: string; label: string; nc: NewControl }[] = [
  { id: "slider", label: "New slider", nc: { type: "slider" } },
  { id: "knob", label: "New knob", nc: { type: "knob" } },
  { id: "xy-x", label: "New XY pad, X axis", nc: { type: "xy", axis: "x" } },
  { id: "xy-y", label: "New XY pad, Y axis", nc: { type: "xy", axis: "y" } },
];

/** The marked entries of the live song (a mark whose target is gone is not listed). */
export function useMarkedEntries(): TargetEntry[] {
  const song = useSynth((s) => s.song);
  const facts = useModules((s) => s.facts);
  const marks = useWire((s) => s.marks[song.id] ?? storedMarks(song.id));
  return useMemo(() => markedEntries(song, targetCatalog(song)), [song, facts, marks]);
}

export function MarkedSheet({ open, onClose, cols, page }: { open: boolean; onClose: () => void; cols: number; page: number }) {
  const song = useSynth((s) => s.song);
  const entries = useMarkedEntries();
  const source = useWire((s) => s.source);
  const [connecting, setConnecting] = useState<TargetEntry | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  if (!open) return null;

  const cable = (from: ConnectionSource, entry: TargetEntry) => {
    const r = addCable(synthStore.getState().song, from, entry);
    if (r.commands === undefined) return setProblem(r.problem);
    setProblem(undefined);
    const text = `${sourceName(synthStore.getState().song, from)} → ${entry.group} · ${entry.label}`;
    if (synthStore.getState().edit(`Cable ${text}`, r.commands)) announce(text, true);
    setConnecting(undefined);
  };
  const addNew = (entry: TargetEntry, nc: NewControl) => {
    const r = newControlAndCable(synthStore.getState().song, entry.target, nc, cols, page);
    if ("problem" in r) return setProblem(r.problem);
    setProblem(undefined);
    synthStore.getState().edit(`New ${nc.type} and cable to ${r.text}`, r.commands);
    setConnecting(undefined);
  };
  const controls = song.surface.controls.filter((c) => c.type === "slider" || c.type === "knob" || c.type === "xy");

  return (
    <Sheet open onClose={onClose} label="Marked parameters" ctl="macros.marked.sheet" title={<><Tape size="m">Marked · {entries.length}</Tape><span className="cs-entry__sub">for connection</span></>}>
      <div className="cs-conn">
        {problem !== undefined && (
          <div className="cs-banner cs-banner--error" role="alert" data-ctl="macros.marked.problem">
            {problem}
          </div>
        )}
        {connecting !== undefined ? (
          <ul className="cs-ctx" aria-label={`Connect ${connecting.label} to`} data-ctl="macros.marked.pick">
            <li>
              <Key ctl="macros.marked.pick.back" variant="ghost" label="Back" onClick={() => setConnecting(undefined)} />
            </li>
            <li className="cs-conn__note">
              {connecting.group} · {connecting.label}
            </li>
            {controls.flatMap((c) => {
              const axes: ConnectionSource[] = c.type === "xy" ? [{ kind: "control", ref: c.id }, { kind: "control", ref: c.id, axis: "y" }] : [{ kind: "control", ref: c.id }];
              return axes.map((a) => (
                <li key={`${c.id}${a.kind === "control" && a.axis === "y" ? "/y" : ""}`}>
                  <Key ctl={`macros.marked.pick.${c.id}${a.kind === "control" && a.axis === "y" ? ".y" : ""}`} className="cs-ctx__key" label={sourceName(song, a)} onClick={() => cable(a, connecting)} />
                </li>
              ));
            })}
            {NEW_CONTROLS.map((n) => (
              <li key={n.id}>
                <Key ctl={`macros.marked.new.${n.id}`} className="cs-ctx__key" label={n.label} onClick={() => addNew(connecting, n.nc)} />
              </li>
            ))}
          </ul>
        ) : entries.length === 0 ? (
          <p className="cs-panel__msg" data-ctl="macros.marked.empty">
            Nothing is marked. Turn on Wire in the bar below, then tap parameters in a panel, an effect or the mixer.
          </p>
        ) : (
          <>
            <ul className="cs-ctx" aria-label="Marked parameters">
              {entries.map((e, i) => (
                <li key={e.id} className="cs-ctx__pair">
                  <Key
                    ctl={`macros.marked.row.${i + 1}`}
                    className="cs-ctx__key"
                    label={
                      <span className="cs-ctx__text">
                        <span className="cs-ctx__label">{e.label}</span>
                        <span className="cs-ctx__hint">{source !== undefined ? `${e.group} · tap to connect ${sourceName(song, source)}` : e.group}</span>
                      </span>
                    }
                    onClick={() => (source !== undefined ? cable(source, e) : setConnecting(e))}
                  />
                  {source === undefined && <Key ctl={`macros.marked.row.${i + 1}.connect`} label="Connect to…" onClick={() => setConnecting(e)} />}
                  <Key ctl={`macros.marked.row.${i + 1}.unmark`} square variant="ghost" label="×" ariaLabel={`Unmark ${e.label}`} onClick={() => toggleMark(song as Song, e.target)} />
                </li>
              ))}
            </ul>
            <Key ctl="macros.marked.clear" variant="ghost" label={`Clear marks · ${entries.length}`} onClick={() => clearMarks(song.id)} />
          </>
        )}
      </div>
    </Sheet>
  );
}
