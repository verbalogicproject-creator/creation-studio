import { useRef, useState, type DragEvent, type ReactNode } from "react";
import type { Channel } from "@creation-studio/synth";
import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { isDeskDrag, readDrag } from "../drag.ts";
import { useWorkspace, workspaceStore } from "../workspace.ts";
import { PlaylistView } from "../../pages/Synth/parts/PlaylistView.tsx";
import { RollView } from "../../pages/Synth/parts/RollView.tsx";
import { DrumRoll } from "../../pages/Synth/parts/DrumRoll.tsx";
import { RackView } from "../../pages/Synth/parts/RackView.tsx";
import { AddTrackSheet } from "../../pages/Synth/parts/AddTrackSheet.tsx";
import { synthStore, useSynth } from "../../pages/Synth/store.ts";
import { loadSounds, useSounds } from "../../pages/Synth/sounds.ts";
import { padsOf } from "../../pages/Synth/drumkit.ts";
import { headNode } from "../../pages/Synth/params.ts";
import { ensureSample, forgetSample } from "../../pages/Synth/samples.ts";
import { Choice } from "../editors/Choice.tsx";
import { memoryFor } from "../editors/memory.ts";
import { commitDrop, openEditorTarget, openPatternEditor } from "../editors/actions.ts";
import { playlistDropPlan, rackDropPlan, rackDropReason, sampleDropPlan, sampleDropReason, type SampleTarget } from "../editors/drops.ts";
import { droppedSample } from "../editors/sample.ts";
import "../editors/editors.css";

export function deskDragOver(event: DragEvent<HTMLElement>): void {
  if (!isDeskDrag(event.dataTransfer)) return;
  event.preventDefault(); event.dataTransfer.dropEffect = "copy";
}
/** Reused phone sheets find a .cs-app frame; only the focused editor supplies that portal host. */
function EditorShell({ window: win, children, onDrop }: WindowBodyProps & { children: ReactNode; onDrop?: (event: DragEvent<HTMLDivElement>) => void }) {
  const focused = useWorkspace((state) => state.focused === win.id);
  return <div className={`desk-editor desk-editor-${win.type}${focused && !win.minimised ? " cs-app" : ""}`} onDragOver={deskDragOver} onDropCapture={() => { if (workspaceStore.getState().focused !== win.id) workspaceStore.getState().focus(win.id); }} onDrop={onDrop} onKeyDown={(event) => {
    // The grid handles Escape to clear its selection before the frame returns focus to the bench.
    if (event.defaultPrevented) event.stopPropagation();
  }}><div className="desk-editor-content">{children}</div></div>;
}
export function PlaylistWindow(props: WindowBodyProps) {
  return <EditorShell {...props} onDrop={(event) => { event.preventDefault(); commitDrop({ problem: "Drop a pattern inside a playlist lane." }); }}>
    <PlaylistView visible={!props.window.minimised} desktop onOpen={openEditorTarget} onDragOver={deskDragOver} onPatternDrop={(event, beat, lane) => {
      event.preventDefault(); event.stopPropagation();
      commitDrop(playlistDropPlan(synthStore.getState().song, readDrag(event.dataTransfer), beat, lane));
    }} />
  </EditorShell>;
}
export function RollWindow(props: WindowBodyProps) {
  const song = useSynth((state) => state.song);
  const active = useWorkspace((state) => state.focused === props.window.id && !props.window.minimised);
  const memory = memoryFor(song, props.window);
  return <EditorShell {...props}><RollView visible={!props.window.minimised} memory={memory.roll} active={active} Select={Choice} onSubject={(pattern, channel) => openPatternEditor("roll", pattern, channel)} /></EditorShell>;
}
export function StepsWindow(props: WindowBodyProps) {
  const song = useSynth((state) => state.song), memory = memoryFor(song, props.window);
  return <EditorShell {...props}><DrumRoll visible={!props.window.minimised} memory={memory.steps} rollMemory={memory.roll} Select={Choice} onSubject={(pattern) => openPatternEditor("steps", pattern)} /></EditorShell>;
}
export function RackWindow(props: WindowBodyProps) {
  const song = useSynth((state) => state.song);
  const [samplePicker, setSamplePicker] = useState(false);
  const busy = useRef(false);
  const fail = (error: unknown) => synthStore.getState().setNotice(error instanceof Error ? error.message : String(error));
  async function add(event: DragEvent<HTMLDivElement>) {
    event.preventDefault(); event.stopPropagation();
    const payload = readDrag(event.dataTransfer), songId = synthStore.getState().song.id;
    if (payload?.kind === "module" && payload.category === "instrument" && payload.module === "samplesynth") { setSamplePicker(true); return; }
    const reason = rackDropReason(payload);
    if (reason) return fail(reason);
    if (busy.current) return fail("Wait for the current drop to finish.");
    busy.current = true;
    try {
      if (payload?.kind === "sound") await loadSounds();
      const current = synthStore.getState().song;
      if (current.id !== songId) throw new Error("The song changed while the drop loaded. Drop it again on this song.");
      commitDrop(rackDropPlan(current, payload, payload?.kind === "sound" ? useSounds.getState().list.find((sound) => sound.id === payload.sound) : undefined));
    } catch (error) { fail(error); } finally { busy.current = false; }
  }
  async function load(target: SampleTarget, event: DragEvent<HTMLElement>) {
    event.preventDefault(); event.stopPropagation();
    const payload = readDrag(event.dataTransfer), before = synthStore.getState().song;
    const reason = sampleDropReason(before, target, payload);
    if (reason) return fail(reason);
    if (busy.current) return fail("Wait for the current drop to finish.");
    if (payload?.kind !== "sample" && payload?.kind !== "pack-file") return;
    busy.current = true;
    try {
      const sample = await droppedSample(payload), current = synthStore.getState().song;
      if (current.id !== before.id) throw new Error("The song changed while the sample loaded. Drop it again on this song.");
      if (commitDrop(sampleDropPlan(current, target, payload, sample))) { forgetSample(sample.asset.id); void ensureSample(sample.asset.id).catch(fail); }
    } catch (error) { fail(error); } finally { busy.current = false; }
  }
  const rowDrop = (channel: Channel, event: DragEvent<HTMLDivElement>) => {
    const payload = readDrag(event.dataTransfer);
    if (payload?.kind === "module" || payload?.kind === "sound") void add(event);
    else void load({ channel: channel.id }, event);
  };
  return <EditorShell {...props} onDrop={(event) => void add(event)}>
    <RackView onOpenInstrument={(id) => workspaceStore.getState().open("instrument", { kind: "channel", id })}
      onOpenFx={(id) => workspaceStore.getState().open("mixer", { kind: "channel", id })}
      onForge={() => workspaceStore.getState().open("forge")} onDesigner={() => workspaceStore.getState().open("designer")}
      onRowDragOver={deskDragOver} onRowDrop={rowDrop} rowExtra={(channel) => headNode(channel)?.module.id === "drumkit" ?
        <div className="desk-rack-pads" role="group" aria-label={`${channel.name} sample drop pads`}>
          {padsOf(song, channel.id).map((pad, index) => <button key={index} type="button" data-hint="Drop a sample or audio pack file on this pad" aria-label={`${channel.name} pad ${index + 1}: ${pad?.name ?? "Empty"}`} onClick={() => workspaceStore.getState().open("instrument", { kind: "channel", id: channel.id })} onDragOver={deskDragOver} onDrop={(event) => void load({ channel: channel.id, pad: index + 1 }, event)}>{index + 1} {pad?.name ?? "Empty"}</button>)}
        </div> : undefined} />
    {samplePicker && <AddTrackSheet desktop open initialModule="samplesynth" onClose={() => setSamplePicker(false)} />}
  </EditorShell>;
}
registerBody("playlist", PlaylistWindow);
registerBody("roll", RollWindow);
registerBody("steps", StepsWindow);
registerBody("rack", RackWindow);
