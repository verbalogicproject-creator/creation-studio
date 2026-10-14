import { useEffect, useState } from "react";
import { MidiControl, MidiLink, type SongMidi, type Connection, type Command } from "@creation-studio/synth";
import { registerBody } from "../bodies.ts";
import { Choice } from "../editors/Choice.tsx";
import { workspaceStore } from "../workspace.ts";
import { useSynth, synthStore } from "../../pages/Synth/store.ts";
import { useMidiLearn, linkLastTouched, cancelMidiLearn, type Learning } from "../../pages/Synth/midilearn.ts";
import { connectMidi, releaseAll, usePerformance } from "../performance/controller.ts";
import { midiTarget, targetLabel } from "../performance/targets.ts";
import { midiId } from "./ids.ts";
import { saveSetup, controlSettings, editSetupLink, useMidiSetup, type Device, type Setup } from "./setup.ts";

function failure(e: unknown) { synthStore.getState().setNotice(String(e)); }
export function MidiDevices() {
  const inputs = usePerformance((s) => s.inputs), midi = usePerformance((s) => s.midi);
  const setup = useMidiSetup((s) => s.setup), ready = useMidiSetup((s) => s.ready), saving = useMidiSetup((s) => s.saving), problem = useMidiSetup((s) => s.problem);
  const rows = useSynth((s) => s.song.midi), cables = useSynth((s) => s.song.connections);
  const learning = useMidiLearn((s) => s.learning);
  return <MidiDevicesContent inputs={inputs} midi={midi} setup={setup} ready={ready} saving={saving} problem={problem} rows={rows} cables={cables} learning={learning} />;
}
export function MidiDevicesContent({ inputs, midi, setup, ready, saving, problem, rows, cables, learning }: { inputs: { id: string; name: string }[]; midi: string; setup: Setup; ready: boolean; saving: boolean; problem?: string; rows: SongMidi; cables: Connection[]; learning?: Learning }) {
  const devices = [...new Set([...inputs.map((i) => i.name), ...setup.devices.map((d) => d.name)])];
  return <section aria-label="MIDI devices" style={{ padding: 16, overflow: "auto", height: "100%" }}>
    <button type="button" data-sag-id={midiId("connect")} onClick={() => void connectMidi()}>Connect MIDI</button>
    <button type="button" data-sag-id={midiId("learn", "last")} onClick={() => { if (!linkLastTouched()) synthStore.getState().setNotice("Touch a control first, then choose Link to controller."); }}>Link to controller…</button>
    <p role="status">{midi}</p>
    {learning && <p role="status">Move a controller to {learning.mode === "move" ? "link" : "modulate"} {learning.name}. <button type="button" data-sag-id={midiId("cancel")} onClick={cancelMidiLearn}>Cancel learn</button></p>}
    {problem && <p role="alert">{problem}</p>}
    {!ready && <p>Reading the studio's MIDI setup.</p>}
    <h3>Devices</h3>
    <p>Choose which devices play notes. Controller links use the device name, channel and CC independently of the selected note input.</p>
    {devices.length === 0 && <p>Connect a keyboard or controller to list its inputs.</p>}
    {devices.map((name) => <DeviceRow key={name} device={setup.devices.find((d) => d.name === name) ?? { name, displayName: name, role: "both" }} connected={inputs.some((i) => i.name === name)} disabled={!ready || saving} />)}
    {rows.controls.filter((c) => !rows.links.some((l) => l.control === c.id)).map((control) => <ControlRow key={control.id} control={control} />)}
    <h3>Song links</h3><p>Song assignments take priority over global assignments for the same hardware control.</p>
    {rows.links.length === 0 && <p>No move links in this song.</p>}
    {rows.links.map((link) => <LinkRow key={link.id} link={link} control={rows.controls.find((c) => c.id === link.control)!} global={false} />)}
    {cables.filter((c) => c.source.kind === "midi").map((c) => <div key={c.id}><span>{c.source.kind === "midi" ? rows.controls.find((r) => r.id === c.source.ref)?.name : "MIDI"} modulates {"param" in c.target ? c.target.param : c.target.ref}</span> <button type="button" data-sag-id={midiId("cables", c.id)} onClick={() => workspaceStore.getState().open("cables")}>Edit cable</button> <button type="button" data-sag-id={midiId("forget", c.id)} onClick={() => synthStore.getState().edit("Forget MIDI modulation", [{ op: "remove", coll: "connections", id: c.id }])}>Forget</button></div>)}
    <h3>Global links</h3><p>Global move links are stored in this studio and used when their target exists in the open song.</p>
    {setup.links.length === 0 && <p>No global links.</p>}
    {setup.links.map((link) => <LinkRow key={link.id} link={link} control={setup.controls.find((c) => c.id === link.control)!} global />)}
  </section>;
}
function DeviceRow({ device, connected, disabled }: { device: Device; connected: boolean; disabled: boolean }) {
  const [display, setDisplay] = useState(device.displayName);
  const save = (patch: Partial<Device>) => {
    releaseAll();
    void saveSetup((setup) => ({ ...setup, devices: [...setup.devices.filter((d) => d.name !== device.name), { ...(setup.devices.find((d) => d.name === device.name) ?? device), ...patch }] })).catch(failure);
  };
  return <fieldset disabled={disabled}><legend>{device.name} ({connected ? "connected" : "disconnected"})</legend>
    <label>Display name <input data-sag-id={midiId("display", device.name)} aria-label={`${device.name} display name`} value={display} maxLength={120} onChange={(e) => setDisplay(e.target.value)} onBlur={() => { if (display.trim() && display !== device.displayName) save({ displayName: display.trim() }); }} /></label>
    <label>Role <Choice data-sag-id={midiId("role", device.name)} aria-label={`${device.name} role`} value={device.role} onChange={(e) => save({ role: e.target.value as Device["role"] })}><option value="notes">Notes</option><option value="controls">Controls</option><option value="both">Notes and controls</option></Choice></label>
    <button type="button" data-sag-id={midiId("forget", `device:${device.name}`)} onClick={() => { void saveSetup((setup) => ({ ...setup, devices: setup.devices.filter((d) => d.name !== device.name) })).catch(failure); }}>Forget device setup</button>
  </fieldset>;
}
/** A modulation-only source still needs hardware/encoder settings of its own. */
function ControlRow({ control }: { control: MidiControl }) {
  const [draft, setDraft] = useState(control);
  useEffect(() => { setDraft(control); }, [control.id, control.device, control.channel, control.cc, control.encoder]);
  const id = (action: Parameters<typeof midiId>[0]) => midiId(action, `control:${control.id}`);
  return <fieldset><legend>{control.name || `${control.device} CC ${control.cc}`}</legend>
    <label>Device <input data-sag-id={id("device")} aria-label="Source device" value={draft.device} maxLength={120} onChange={(e) => setDraft({ ...draft, device: e.target.value })} /></label>
    <label>Channel <input data-sag-id={id("channel")} aria-label="Source channel" type="number" min={1} max={16} value={draft.channel + 1} onChange={(e) => setDraft({ ...draft, channel: Number(e.target.value) - 1 })} /></label>
    <label>CC <input data-sag-id={id("cc")} aria-label="Source CC" type="number" min={0} max={127} value={draft.cc} onChange={(e) => setDraft({ ...draft, cc: Number(e.target.value) })} /></label>
    <label>Encoder <Choice data-sag-id={id("encoder")} aria-label="Source encoder" value={draft.encoder} onChange={(e) => setDraft({ ...draft, encoder: e.target.value as MidiControl["encoder"] })}><option value="absolute">Absolute</option><option value="relative-twos">Two's complement</option><option value="relative-offset">Binary offset</option><option value="relative-sign">Sign bit</option></Choice></label>
    <button type="button" data-sag-id={id("apply")} disabled={!MidiControl.safeParse(draft).success} onClick={() => synthStore.getState().edit("Edit MIDI source", [{ op: "update", coll: "midi/controls", id: control.id, patch: controlSettings(draft) }])}>Apply</button>
    <button type="button" data-sag-id={id("forget")} onClick={() => {
      const song = synthStore.getState().song;
      const commands: Command[] = [...song.connections.filter((c) => c.source.kind === "midi" && c.source.ref === control.id).map((c): Command => ({ op: "remove", coll: "connections", id: c.id })), ...song.midi.links.filter((l) => l.control === control.id).map((l): Command => ({ op: "remove", coll: "midi/links", id: l.id })), { op: "remove", coll: "midi/controls", id: control.id }];
      synthStore.getState().edit("Forget MIDI source", commands);
    }}>Forget source</button>
  </fieldset>;
}
function LinkRow({ link, control, global }: { link: MidiLink; control: MidiControl; global: boolean }) {
  const [draft, setDraft] = useState(link), [hardware, setHardware] = useState(control);
  const savedLink = JSON.stringify(link);
  useEffect(() => { setDraft(link); setHardware(control); }, [savedLink, control.id, control.device, control.channel, control.cc, control.encoder]);
  const ref = `${global ? "global" : "song"}:${link.id}`, id = (action: Parameters<typeof midiId>[0]) => midiId(action, ref);
  const ready = useMidiSetup((s) => s.ready), saving = useMidiSetup((s) => s.saving);
  const update = () => {
    if (global) void saveSetup((current) => editSetupLink(current, draft, hardware)).catch(failure);
    else synthStore.getState().edit("Edit controller link", [{ op: "update", coll: "midi/links", id: link.id, patch: draft }, { op: "update", coll: "midi/controls", id: control.id, patch: controlSettings(hardware) }]);
  };
  const forget = () => {
    if (global) { void saveSetup((setup) => ({ ...setup, links: setup.links.filter((l) => l.id !== link.id) })).catch(failure); }
    else synthStore.getState().edit("Forget controller link", [{ op: "remove", coll: "midi/links", id: link.id }]);
  };
  const transfer = async () => {
    const song = synthStore.getState().song;
    if (global) {
      if (!midiTarget(song, link.target)) { failure("This link's target is not in the open song."); return; }
      const c = MidiControl.parse({ ...control, id: `midi-${crypto.randomUUID()}` }), l = MidiLink.parse({ ...link, id: `link-${crypto.randomUUID()}`, control: c.id });
      const commands: Command[] = [{ op: "add", coll: "midi/controls", item: c }, { op: "add", coll: "midi/links", item: l }];
      if (synthStore.getState().edit("Move controller link to song", commands)) await saveSetup((setup) => ({ ...setup, links: setup.links.filter((r) => r.id !== link.id) }));
    } else {
      const c = MidiControl.parse({ ...control, id: `global-${crypto.randomUUID()}` }), l = MidiLink.parse({ ...link, id: `global-${crypto.randomUUID()}`, control: c.id });
      await saveSetup((setup) => ({ ...setup, controls: [...setup.controls, c], links: [...setup.links, l] }));
      // If the open song changed while saving, leave its link intact rather than editing another song.
      if (synthStore.getState().song.id === song.id) synthStore.getState().edit("Make controller link global", [{ op: "remove", coll: "midi/links", id: link.id }, ...(!song.midi.links.some((r) => r.id !== link.id && r.control === control.id) && !song.connections.some((r) => r.source.kind === "midi" && r.source.ref === control.id) ? [{ op: "remove" as const, coll: "midi/controls", id: control.id }] : [])]);
    }
  };
  return <fieldset><legend>{control.device} / channel {control.channel + 1} / CC {control.cc} → {targetLabel(synthStore.getState().song, link.target)}</legend>
    <label>Device <input data-sag-id={id("device")} aria-label="Link device" maxLength={120} value={hardware.device} onChange={(e) => setHardware({ ...hardware, device: e.target.value })} /></label>
    <label>Channel <input data-sag-id={id("channel")} aria-label="Link channel" type="number" min={1} max={16} value={hardware.channel + 1} onChange={(e) => setHardware({ ...hardware, channel: Number(e.target.value) - 1 })} /></label>
    <label>CC <input data-sag-id={id("cc")} aria-label="Link CC" type="number" min={0} max={127} value={hardware.cc} onChange={(e) => setHardware({ ...hardware, cc: Number(e.target.value) })} /></label>
    <label>Range start <input data-sag-id={id("min")} aria-label="Controller range start" type="number" min={0} max={1} step={0.01} value={draft.min} onChange={(e) => setDraft({ ...draft, min: Number(e.target.value) })} /></label>
    <label>Range end <input data-sag-id={id("max")} aria-label="Controller range end" type="number" min={0} max={1} step={0.01} value={draft.max} onChange={(e) => setDraft({ ...draft, max: Number(e.target.value) })} /></label>
    <label><input data-sag-id={id("invert")} aria-label="Invert controller" type="checkbox" checked={draft.invert} onChange={(e) => setDraft({ ...draft, invert: e.target.checked })} /> Invert</label>
    <label><input data-sag-id={id("pickup")} aria-label="Controller pickup" type="checkbox" checked={draft.pickup} onChange={(e) => setDraft({ ...draft, pickup: e.target.checked })} /> Pickup</label>
    <label>Curve <Choice data-sag-id={id("curve")} aria-label="Controller curve" value={draft.curve} onChange={(e) => setDraft({ ...draft, curve: e.target.value as MidiLink["curve"] })}>{["linear", "exponential", "logarithmic", "gain", "equal-power"].map((c) => <option key={c} value={c}>{c}</option>)}</Choice></label>
    <label>Encoder <Choice data-sag-id={id("encoder")} aria-label="Controller encoder" value={hardware.encoder} onChange={(e) => setHardware({ ...hardware, encoder: e.target.value as MidiControl["encoder"] })}><option value="absolute">Absolute</option><option value="relative-twos">Two's complement</option><option value="relative-offset">Binary offset</option><option value="relative-sign">Sign bit</option></Choice></label>
    <button type="button" data-sag-id={id("apply")} disabled={saving || !MidiLink.safeParse(draft).success || !MidiControl.safeParse(hardware).success} onClick={update}>Apply</button>
    <button type="button" data-sag-id={id("forget")} disabled={saving} onClick={forget}>Forget</button>
    <button type="button" data-sag-id={id(global ? "to-song" : "to-global")} disabled={!ready || saving} onClick={() => void transfer().catch(failure)}>{global ? "Move to song" : "Make global"}</button>
  </fieldset>;
}
registerBody("mididevices", MidiDevices);
