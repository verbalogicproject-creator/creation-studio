import { describe, expect, it } from "vitest";
import { MidiControl, MidiLink, specOf, type SongMidi } from "@creation-studio/synth";
import { encoderDelta, mappedValue, matchingLinks, namedInputs, InputNames, Pickup } from "./links.ts";
const control = (device = "Sliders") => MidiControl.parse({ id: device === "*" ? "any" : device, device, channel: 0, cc: 74 });
const link = (c = "Sliders", patch = {}) => MidiLink.parse({ id: c === "*" ? "any" : c, control: c === "*" ? "any" : c, target: { kind: "control", ref: c === "*" ? "any" : c }, ...patch });
const rows = (device: string): SongMidi => ({ controls: [control(device)], links: [link(device)] });
const cc = (device = "Sliders") => ({ device, channel: 0, cc: 74, value: 64 });
describe("controller routing and conversion", () => {
  it("uses song links before global links and skips orphan controls", () => {
    expect(matchingLinks(rows("Sliders"), { controls: [control("*")], links: [link("*")] }, cc()).song).toBe(true);
    expect(matchingLinks({ controls: [control()], links: [] }, rows("*"), cc()).song).toBe(false);
    expect(matchingLinks({ controls: [control()], links: [] }, rows("*"), cc(), ["Sliders"]).song).toBe(true);
  });
  it("routes two devices with the same CC to distinct links", () => {
    const song = { controls: [control("A"), control("B")], links: [link("A"), link("B")] };
    expect(matchingLinks(song, { controls: [], links: [] }, cc("A")).links.map((l) => l.id)).toEqual(["A"]);
    expect(matchingLinks(song, { controls: [], links: [] }, cc("B")).links.map((l) => l.id)).toEqual(["B"]);
  });
  it("picks up only after crossing, and re-arms after a software change", () => {
    const pickup = new Pickup(), l = link();
    expect(pickup.accept(l, 0.1, 0.5)).toBe(false); expect(pickup.accept(l, 0.4, 0.5)).toBe(false);
    expect(pickup.accept(l, 0.6, 0.5)).toBe(true); expect(pickup.accept(l, 0.7, 0.6)).toBe(true);
    expect(pickup.accept(l, 0.65, 0.9)).toBe(false); expect(pickup.accept(l, 0.95, 0.9)).toBe(true);
  });
  it.each(["relative-twos", "relative-offset", "relative-sign"] as const)("decodes %s including no-motion ticks", (mode) => {
    const data = mode === "relative-twos" ? [1, 127, 0] : mode === "relative-offset" ? [65, 63, 64] : [1, 65, 64];
    expect(data.map((v) => encoderDelta(mode, v))).toEqual([1, -1, 0]);
  });
  it("uses shared range, invert, curve and log taper conversion", () => {
    const spec = specOf({ min: 20, max: 20000, unit: "Hz" });
    const l = link("Sliders", { min: 0.2, max: 0.8, invert: true });
    expect(mappedValue(l, spec, 0)).toBeCloseTo(spec.track.fromPos(0.8));
    expect(mappedValue(l, spec, 1)).toBeCloseTo(spec.track.fromPos(0.2));
    expect(mappedValue(link("Sliders", { curve: "exponential" }), spec, 0.5)).toBeCloseTo(spec.track.fromPos(0.25));
  });
  it("indexes duplicate names consistently across reordered input enumeration", () => {
    const inputs = [{ id: "b", name: "Keys" }, { id: "a", name: "Keys" }, { id: "c", name: "Sliders" }];
    expect(namedInputs(inputs)).toEqual(namedInputs([...inputs].reverse()));
    expect(namedInputs(inputs).map((i) => i.name)).toEqual(["Keys (1)", "Keys (2)", "Sliders"]);
  });
});

it("retains duplicate-name indices when a peer disappears from MIDIAccess", () => {
  const names = new InputNames();
  const a = { id: "a", name: "Box" }, b = { id: "b", name: "Box" };
  expect(names.names([b, a]).map((p) => p.name)).toEqual(["Box (1)", "Box (2)"]);
  expect(names.names([a])[0]?.name).toBe("Box (1)");
  expect(names.names([b])[0]?.name).toBe("Box (2)");
  expect(names.names([b, a]).map((p) => p.name)).toEqual(["Box (1)", "Box (2)"]);
});
