import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { type ConnectionTarget } from "@creation-studio/synth";
import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { SourcePorts } from "../cables/SourcePorts.tsx";
import { Choice } from "../editors/Choice.tsx";
import { cableSourceChoices, cableTargetAddress, macroColumns, shapeWindowRef } from "../panels/model.ts";
import { workspaceStore, openPlugin, useWorkspace } from "../workspace.ts";
import { CableContent } from "../../pages/Synth/parts/CableSheet.tsx";
import { MacrosView } from "../../pages/Synth/parts/MacrosView.tsx";
import { ModulatorContent, ModulatorStrip, PanelVisibility } from "../../pages/Synth/parts/ModulatorPanel.tsx";
import { ShapeContent } from "../../pages/Synth/parts/ShapeEditor.tsx";
import { clearMarks, marksOf, storedMarks, toggleMark, useWire } from "../../pages/Synth/wire.ts";
import { sameTarget, targetCatalog } from "../../pages/Synth/bay.ts";
import { useModules } from "../../pages/Synth/modules.ts";
import { connectMarks } from "../cables/wiring.ts";
import { modulatorsOf } from "../../pages/Synth/mods.ts";
import { synthStore, useSynth } from "../../pages/Synth/store.ts";
import { channelFirst, useSelectedChannel } from "../followSelection.ts";
import { ThisTrack } from "../ThisTrack.tsx";
import "../panels/panels.css";

type PanelSize = { width: number; height: number };

/** A body measures its own frame, so a resize changes only this window's layout. */
function usePanelSize(element: RefObject<HTMLDivElement | null>): PanelSize {
  const [size, setSize] = useState<PanelSize>({ width: 0, height: 0 });
  useEffect(() => {
    const current = element.current;
    if (current === null) return;
    const read = () => setSize({ width: Math.max(0, Math.round(current.clientWidth)), height: Math.max(0, Math.round(current.clientHeight)) });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(current);
    return () => observer.disconnect();
  }, [element]);
  return size;
}

function PanelFrame({ window: win, className, children }: WindowBodyProps & { className: string; children: (size: PanelSize) => ReactNode }) {
  const element = useRef<HTMLDivElement>(null);
  const size = usePanelSize(element);
  const focused = useWorkspace((state) => state.focused === win.id);
  return <div ref={element} className={`desk-panel ${className}${focused && !win.minimised ? " cs-app" : ""}`} style={{ ["--desk-panel-width" as string]: `${size.width}px`, ["--desk-panel-height" as string]: `${size.height}px` }}>
    <div className="desk-panel-scroll"><div className="desk-panel-content"><PanelVisibility value={!win.minimised}>{children(size)}</PanelVisibility></div></div>
  </div>;
}

/** Only module targets have a plugin face. Other cable targets remain editable in this window. */
function openCableTarget(target: ConnectionTarget): void {
  const address = cableTargetAddress(synthStore.getState().song, target);
  if (address === undefined) {
    synthStore.getState().setNotice("This cable target has no plugin window.");
    return;
  }
  openPlugin(address);
}

export function ModulatorsWindow(props: WindowBodyProps) {
  const song = useSynth((state) => state.song);
  const [selected, setSelected] = useState<{ channel: string; node: string }>();
  const followed = useSelectedChannel();
  useEffect(() => { setSelected(undefined); }, [followed]);
  // The selected track's modulators come first, so its cables are what the window opens on.
  const mods = channelFirst(modulatorsOf(song), followed, (mod) => mod.channel);
  const current = mods.find((mod) => mod.channel === selected?.channel && mod.node === selected.node) ?? mods[0];
  return <PanelFrame {...props} className="desk-panel-modulators">{() => <>
    <ThisTrack note="Its modulators come first." />
    <SourcePorts song={song} sources={mods.map((mod) => mod.source)} />
    <ModulatorStrip Select={Choice} onOpenCableTarget={openCableTarget} onOpen={(channel, node) => setSelected({ channel, node })} />
    {current === undefined ? <p className="cs-panel__msg">No modulators are in this song. Add one from Macros.</p> : <ModulatorContent channel={current.channel} node={current.node} Select={Choice} onOpenCableTarget={openCableTarget} />}
  </>}</PanelFrame>;
}

export function MacrosWindow(props: WindowBodyProps) {
  const song = useSynth((state) => state.song);
  const sources = [...cableSourceChoices(song).filter((c) => c.source.kind === "macro" || c.source.kind === "control").map((c) => c.source), ...song.surface.controls.filter((c) => c.type === "xy").map((c) => ({ kind: "control" as const, ref: c.id, axis: "y" as const }))];
  return <PanelFrame {...props} className="desk-panel-macros">{(size) => <><SourcePorts song={song} sources={sources} /><MacrosView cols={macroColumns(size.width)} Select={Choice} onOpenCableTarget={openCableTarget} onOpenShape={(id) => workspaceStore.getState().open("shape", shapeWindowRef(id))} /></>}</PanelFrame>;
}

export function ShapeWindow(props: WindowBodyProps) {
  const song = useSynth((state) => state.song);
  const sources = cableSourceChoices(song).filter((c) => c.source.kind === "shape" && props.window.ref.kind === "shape" && c.source.ref === props.window.ref.id).map((c) => c.source);
  const ref = props.window.ref;
  return <PanelFrame {...props} className="desk-panel-shape">{() => ref.kind !== "shape"
    ? <p className="cs-panel__msg">Choose a shape tile in Macros to open its editor.</p>
    : <><SourcePorts song={song} sources={sources} /><ShapeContent shapeId={ref.id} onClose={() => workspaceStore.getState().close(props.window.id)} Select={Choice} onOpenCableTarget={openCableTarget} /></>}</PanelFrame>;
}

export function CablesWindow(props: WindowBodyProps) {
  const song = useSynth((state) => state.song);
  useWire((state) => state.marks[song.id] ?? storedMarks(song.id));
  useModules((state) => state.facts);
  const marks = marksOf(song), catalog = targetCatalog(song);
  const followed = useSelectedChannel();
  // The selected track's sources come first, so the window opens on its cables.
  const choices = channelFirst(cableSourceChoices(song), followed, (choice) => choice.home);
  const [selected, setSelected] = useState<string>();
  useEffect(() => { setSelected(undefined); }, [followed]);
  const source = choices.find((choice) => choice.id === selected) ?? choices[0];
  return <PanelFrame {...props} className="desk-panel-cables">{() => source === undefined
    ? <p className="cs-panel__msg">No cable sources are available in this song yet.</p>
    : <>
      <ThisTrack note="Its sources come first." />
      <SourcePorts song={song} sources={choices.filter((c) => ["song", "note", "meter"].includes(c.source.kind)).map((c) => c.source)} />
      <div className="desk-panel-cables-toolbar">
        <label className="desk-panel-source">
          <span className="cs-knob__name">Source</span>
          <Choice aria-label="Cable source" value={source.id} onChange={(event) => setSelected(event.target.value)}>
            {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
          </Choice>
        </label>
      </div>
      <section aria-label="Marked parameters">
        <strong>Marks ({marks.length})</strong>
        {marks.length === 0 ? <p>Use a parameter menu to mark it for connection.</p> : <ul>{marks.map((target) => {
          const entry = catalog.find((e) => sameTarget(e.target, target))!;
          return <li key={entry.id}>{entry.group}, {entry.label.replace(/\u00b7/g, ",")} <button type="button" onClick={() => toggleMark(song, target)}>Unmark</button></li>;
        })}</ul>}
        <button type="button" disabled={!marks.length} onClick={() => connectMarks(synthStore, source.source)}>Connect marks to… {source.label.replace(/\u00b7/g, ",")}</button>
        <button type="button" disabled={!marks.length} onClick={() => clearMarks(song.id)}>Clear marks</button>
      </section>
      <CableContent sources={[source.source]} home={source.home} Select={Choice} onOpenTarget={openCableTarget} />
    </>}</PanelFrame>;
}

registerBody("modulators", ModulatorsWindow);
registerBody("macros", MacrosWindow);
registerBody("shape", ShapeWindow);
registerBody("cables", CablesWindow);
