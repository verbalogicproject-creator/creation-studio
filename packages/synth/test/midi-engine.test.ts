import { describe, expect, it } from "vitest";
import { Song, compileSong, EngineCore, resolve, specOf, NODE_KEY, RenderAhead, createShared, views } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";
const song = () => Song.parse({ schemaVersion: 2, id: "midi", title: "Controllers", created: "x", updated: "x", channels: [{ id: "lead", name: "Lead", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "psybass", version: "0.4.0" }, state: { params: { cutoff: 100 } } }] } }], midi: { controls: [{ id: "dial", device: "Box", channel: 0, cc: 74, value: 0.75 }] }, connections: [{ id: "c", source: { kind: "midi", ref: "dial" }, target: { kind: "instrument", channel: "lead", param: "cutoff" }, min: 100, max: 6400, mode: "set" }] });
describe("MIDI modulation engine", () => {
  it("compiles a MIDI source and applies its saved value offline through the shared converter", () => {
    const compiled = compileSong(song(), installedModules()), core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, 48000);
    expect(compiled.program.bay?.rows[0]?.source).toEqual({ kind: "node", key: "midi:dial" });
    const parameter = installedModules().get("psybass")!.params!.find((p) => p.name === "cutoff")!;
    const expected = (value: number) => resolve(specOf(parameter), 100, [{ source: value, c: { min: 100, max: 6400, mode: "set", depth: 1, invert: false, curve: "linear" } }]);
    const render = (at: number) => core.render(at, 128, [new Float32Array(128), new Float32Array(128)]);
    render(0); expect(core.appliedValue("lead/inst", "cutoff")).toBeCloseTo(expected(0.75), 2);
    core.push([{ frame: 128, key: NODE_KEY, param: "midi:dial", value: 0.25 }]); render(128); render(256);
    expect(core.appliedValue("lead/inst", "cutoff")).toBeCloseTo(expected(0.25), 2);
  });
  it("routes live worker values through RenderAhead and retains them on seek", () => {
    const s = song(), compiled = compileSong(s, installedModules()), shared = createShared(32768);
    // The initial fixture omitted this required capacity. A NaN ahead limit made step() loop forever.
    // Fail before entering the synchronous renderer if a future fixture loses its capacity again.
    expect(Number.isSafeInteger(shared.cap) && shared.cap > 0).toBe(true);
    const ra = new RenderAhead(views(shared), { song: s, infos: installedModules(), modules: loadModules(compiled.types), sampleRate: 48000 });
    ra.setMidi({ dial: 0.5 }); ra.seek(0); ra.step();
    ra.setEngineControls(true); ra.setEngineControls(false);
    expect(ra.appliedValue("lead/inst", "cutoff")).toBeCloseTo(800, 2);
    const next = song(); next.id = "other"; next.midi.controls[0]!.value = 1;
    ra.setSong(next, false, 0); ra.seek(0); ra.step();
    expect(ra.appliedValue("lead/inst", "cutoff")).toBeCloseTo(6400, 2);
  });
});
