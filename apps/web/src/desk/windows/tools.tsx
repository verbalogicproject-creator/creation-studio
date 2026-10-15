import { useEffect, useState } from "react";
import { headNode } from "../../pages/Synth/params.ts";
import { PAD_COUNT, padsOf } from "../../pages/Synth/drumkit.ts";
import { useSynth } from "../../pages/Synth/store.ts";
import { loadSounds } from "../../pages/Synth/sounds.ts";
import { SoundSheet } from "../../pages/Synth/parts/SoundSheet.tsx";
import { SamplePicker } from "../../pages/Synth/parts/SamplePicker.tsx";
import { MagicSheet } from "../../pages/Synth/parts/MagicSheet.tsx";
import { ExportSheet } from "../../pages/Synth/parts/ExportSheet.tsx";
import { DevPanel } from "../../pages/Synth/parts/DevPanel.tsx";
import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { workspaceStore } from "../workspace.ts";
import { Choice } from "../editors/Choice.tsx";
import { ToolShell } from "../tools/ToolShell.tsx";
import { Wavetables } from "../tools/Wavetables.tsx";
import { toolChannel, toolChannels } from "../tools/model.ts";
import "../tools/tools.css";

function TargetTool(props: WindowBodyProps & { kind: "sounds" | "samples" | "magic" }) {
  const song = useSynth((state) => state.song);
  const [selected, setSelected] = useState(props.window.ref?.kind === "channel" ? props.window.ref.id : undefined);
  const [pad, setPad] = useState(1);
  const channel = toolChannel(song, selected, props.kind);
  const module = channel && headNode(channel)?.module.id;
  const drums = module === "drumkit";
  const close = () => workspaceStore.getState().close(props.window.id);
  useEffect(() => { if (props.kind === "sounds") void loadSounds(); }, [props.kind]);
  return <ToolShell {...props}>
    <div className="desk-tool-target">
      <span>Channel</span>
      <Choice aria-label="Target channel" value={channel?.id ?? ""} onChange={(event) => setSelected(event.target.value)}>
        {toolChannels(song, props.kind).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Choice>
      {props.kind !== "sounds" && drums && channel && <><span>Pad</span><Choice aria-label="Target pad" value={pad} onChange={(event) => setPad(Number(event.target.value))}>
        {Array.from({ length: PAD_COUNT }, (_, index) => <option key={index} value={index + 1}>{index + 1}: {padsOf(song, channel.id)[index]?.name ?? "Empty"}</option>)}
      </Choice></>}
    </div>
    {!channel || !module ? <p>{props.kind === "samples" ? "Add a Drum Kit or Sample Synth channel in the rack to choose samples." : props.kind === "magic" ? "Add a Drum Kit channel in the rack to process a pad." : "Add an instrument channel in the rack to choose a Sound."}</p> :
      props.kind === "sounds" ? <SoundSheet key={`${song.id}:${channel.id}`} desktop open onClose={close} channelId={channel.id} moduleId={module} /> :
      props.kind === "samples" ? <SamplePicker key={`${song.id}:${channel.id}:${drums ? pad : "sample"}`} desktop open onClose={close} channelId={channel.id} {...(drums ? { pad } : {})} /> :
      !padsOf(song, channel.id)[pad - 1] ? <p>Choose a sample for this pad in Samples and kits before adding Magic.</p> :
      <MagicSheet key={`${song.id}:${channel.id}:${pad}`} desktop open onClose={close} channelId={channel.id} pad={pad} />}
    {props.kind === "samples" && <Wavetables />}
  </ToolShell>;
}
export function SoundsWindow(props: WindowBodyProps) { return <TargetTool {...props} kind="sounds" />; }
export function SamplesWindow(props: WindowBodyProps) { return <TargetTool {...props} kind="samples" />; }
export function MagicWindow(props: WindowBodyProps) { return <TargetTool {...props} kind="magic" />; }
export function ExportWindow(props: WindowBodyProps) {
  const songId = useSynth((state) => state.song.id);
  return <ToolShell {...props}><ExportSheet key={songId} desktop open onClose={() => workspaceStore.getState().close(props.window.id)} /></ToolShell>;
}
export function DevWindow(props: WindowBodyProps) {
  return <ToolShell {...props}><DevPanel desktop open onClose={() => workspaceStore.getState().close(props.window.id)} /></ToolShell>;
}
registerBody("sounds", SoundsWindow);
registerBody("samples", SamplesWindow);
registerBody("magic", MagicWindow);
registerBody("export", ExportWindow);
registerBody("dev", DevWindow);
