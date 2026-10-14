import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { MidiControl, MidiLink } from "@creation-studio/synth";
import { MidiDevicesContent } from "./MidiDevices.tsx";
import { useMidiSetup } from "./setup.ts";
import { usePerformance } from "../performance/controller.ts";
import { buildSurface } from "../sag/surface.ts";
import { knownIdentity } from "../sag/known.ts";
import { SourceShelf } from "../cables/SourceShelf.tsx";
import { psyTemplate } from "../../pages/Synth/template.ts";
afterEach(() => vi.restoreAllMocks());
it("declares every new rendered device-window control", () => {
  const control = MidiControl.parse({ id: "c", device: "Box", channel: 0, cc: 74 }), link = MidiLink.parse({ id: "l", control: "c", target: { kind: "strip", owner: "bass", param: "pan" } });
  useMidiSetup.setState({ ready: true, setup: { devices: [{ name: "Box", displayName: "Sliders", role: "controls" }], controls: [control], links: [link] } });
  usePerformance.setState({ inputs: [{ id: "box", name: "Box" }] });
  const html = renderToStaticMarkup(<MidiDevicesContent inputs={usePerformance.getState().inputs} midi="Connected" setup={useMidiSetup.getState().setup} ready saving={false} rows={{ controls: [], links: [] }} cables={[]} />), surface = buildSurface();
  const controls = [...html.matchAll(/<(button|input)[^>]*>/g)].map((m) => m[0]);
  expect(controls.length).toBeGreaterThan(10);
  for (const control of controls) {
    const id = /data-sag-id="([^"]+)"/.exec(control)?.[1];
    expect(id, control).toBeDefined(); expect(knownIdentity(surface, id!, [])).toBe(true);
  }
  expect(html).not.toContain("<select"); expect(html).toContain("Move to song");
});
it("shows uncabled song MIDI controls in wiring mode", () => {
  const song = psyTemplate(); song.midi.controls = [MidiControl.parse({ id: "dial", device: "Box", channel: 0, cc: 74, name: "Slider" })];
  const html = renderToStaticMarkup(<SourceShelf song={song} zIndex={10} onNew={() => {}} />);
  expect(html).toContain("src:source:midi:_:dial"); expect(knownIdentity(buildSurface(), "src:source:midi:_:dial", [])).toBe(true);
});

it("exposes encoder settings for a modulation-only source", () => {
  const control = MidiControl.parse({ id: "encoder", device: "Box", channel: 0, cc: 74 });
  const html = renderToStaticMarkup(<MidiDevicesContent inputs={[]} midi="Connected" setup={{ devices: [], controls: [], links: [] }} ready saving={false} rows={{ controls: [control], links: [] }} cables={[]} />);
  expect(html).toContain("Source encoder"); expect(html).toContain("c:midi.encoder:control%3Aencoder");
  expect(html).toContain("Forget source");
});
