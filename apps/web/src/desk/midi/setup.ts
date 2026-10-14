import { create } from "zustand";
import { MidiControl, MidiLink, SongMidi, type SongMidi as MidiRows } from "@creation-studio/synth";
import { targetKey } from "../../pages/Synth/lasttouched.ts";
import { readMappings, type Mapping, type MappingStorage } from "../../pages/Synth/midilearn.ts";

export type Device = { name: string; displayName: string; role: "notes" | "controls" | "both" };
export type Setup = MidiRows & { devices: Device[] };
export const emptySetup = (): Setup => ({ devices: [], controls: [], links: [] });
export const useMidiSetup = create<{ setup: Setup; ready: boolean; saving: boolean; problem?: string }>(() => ({ setup: emptySetup(), ready: false, saving: false }));
export const deviceRole = (name: string) => useMidiSetup.getState().setup.devices.find((d) => d.name === name)?.role ?? "both";
export function migrateMappings(setup: Setup, mappings: readonly Mapping[]): Setup {
  const next = structuredClone(setup);
  for (const [index, m] of mappings.entries()) {
    const target = { kind: "param" as const, ...m.address, param: m.param };
    if (next.links.some((l) => targetKey(l.target) === targetKey(target) && next.controls.some((c) => c.id === l.control && c.channel === m.channel && c.cc === m.controller && c.device === "*"))) continue;
    let control = next.controls.find((c) => c.device === "*" && c.channel === m.channel && c.kind === "cc" && c.cc === m.controller);
    if (!control) {
      let id = `legacy-cc-${m.channel}-${m.controller}`;
      while (next.controls.some((c) => c.id === id)) id += "_";
      control = MidiControl.parse({ id, device: "*", channel: m.channel, cc: m.controller, name: `CC ${m.controller}` });
      next.controls.push(control);
    }
    let id = `legacy-link-${index}`;
    while (next.links.some((l) => l.id === id)) id += "_";
    next.links.push(MidiLink.parse({ id, control: control.id, target, pickup: false }));
  }
  return next;
}
const storageOf = (): MappingStorage | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };
let queue = Promise.resolve();
let pending = 0;
export async function saveSetup(change: Setup | ((current: Setup) => Setup), request: typeof fetch = fetch): Promise<void> {
  pending++;
  useMidiSetup.setState({ saving: true, problem: undefined });
  const write = queue.then(async () => {
    const setup = typeof change === "function" ? change(useMidiSetup.getState().setup) : change;
    const response = await request("/api/midi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(setup) });
    if (!response.ok) throw new Error(`MIDI setup was not saved (${response.status}).`);
    const saved = await response.json() as Setup;
    useMidiSetup.setState({ setup: saved, ready: true });
  });
  queue = write.catch(() => {});
  try { await write; } catch (e) { useMidiSetup.setState({ problem: String(e) }); throw e; }
  finally { pending--; useMidiSetup.setState({ saving: pending > 0 }); }
}
export async function loadSetup(request: typeof fetch = fetch, storage = storageOf()): Promise<void> {
  try {
    const response = await request("/api/midi");
    if (!response.ok) throw new Error(`MIDI setup was not read (${response.status}).`);
    const body = await response.json() as Setup;
    const rows = SongMidi.parse(body);
    const setup: Setup = { ...rows, devices: body.devices ?? [] };
    const migrated = storage?.getItem("cs-midi-migrated-v1") === "1" ? setup : migrateMappings(setup, readMappings(storage));
    if (JSON.stringify(migrated) !== JSON.stringify(setup)) await saveSetup(migrated, request);
    else useMidiSetup.setState({ setup, ready: true, problem: undefined });
    storage?.setItem("cs-midi-migrated-v1", "1");
  } catch (e) { useMidiSetup.setState({ problem: `MIDI setup: ${String(e)}` }); }
}

/** Mapping settings do not overwrite the latest hardware value or its custom name. */
export function controlSettings(control: MidiControl) {
  const { device, channel, cc, encoder } = control;
  return { device, channel, cc, encoder };
}
export function editSetupLink(setup: Setup, link: MidiLink, hardware: MidiControl): Setup {
  return { ...setup, links: setup.links.map((l) => l.id === link.id ? link : l), controls: setup.controls.map((c) => c.id === hardware.id ? { ...c, ...controlSettings(hardware) } : c) };
}
