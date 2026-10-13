// Lane CC-F: the Chain Canvas face, its pure model and the factory chains. Every gesture the face makes is a command
// built here and applied to a real song, so the tests use the song model and not sound (the engine lane compiles the canvas).
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChainCanvasData, ModulePreset, Song, applyCommands, moduleSpec, nodeAt, type Command, type ModuleSpec } from "@creation-studio/synth";
import { FACES, TINTS, mockBridge, platesFor, platesItems } from "../src/index.ts";
import {
  ChainCanvasFace, IN, OUT, addEffectCommand, addMenu, branchCommand, bypassCommand, canvasDataCommand, closesLoop, connectCommand, defaultTarget, disconnectCommand,
  fitViewport, isLoop, layoutOf, loopEdgeCommand, loopPath, mappableParams, msToSamples, portPoint, readCanvas, removeNodeCommands, samplesToMs, tapIndex, withMacroName,
  withMacroTarget, withMix, withPos, withSolo, withTargetEdit, withoutTarget, type CanvasHost, type CanvasRef, type CatalogEntry,
} from "../src/chaincanvas/index.ts";

const publicDir = path.resolve(import.meta.dirname, "../../../apps/web/public");
const specs = new Map<string, ModuleSpec>();
const catalog: CatalogEntry[] = [];
for (const id of fs.readdirSync(path.join(publicDir, "wam")).sort()) {
  const f = path.join(publicDir, "wam", id, "descriptor.json");
  if (!fs.existsSync(f)) continue;
  const m = path.join(publicDir, "wam", id, "dsp-meta.json");
  const meta = fs.existsSync(m) ? JSON.parse(fs.readFileSync(m, "utf8")) as { inputs: number; outputs: number } : undefined;
  const spec = moduleSpec(id, JSON.parse(fs.readFileSync(f, "utf8")), meta && { inputs: meta.inputs, outputs: meta.outputs });
  specs.set(id, spec);
  catalog.push({ id, name: spec.name, version: spec.version, category: spec.category });
}
const specOf = (id: string) => specs.get(id);

const owner = { kind: "channel" as const, id: "lead" };
const ref: CanvasRef = { owner, patch: "inserts", canvas: "cc1" };
const canvasNode = (data: unknown) => ({ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { params: { mix: 1, out_gain: 2 }, data } });
const songWith = (data: unknown = { graph: { nodes: [], edges: [] } }) => Song.parse({
  schemaVersion: 2, id: "cc", title: "Canvas", created: "x", updated: "x",
  channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [canvasNode(data)], edges: [
    { id: "a", kind: "audio", from: { node: "in", port: "out" }, to: { node: "cc1", port: "in" } },
    { id: "b", kind: "audio", from: { node: "cc1", port: "out" }, to: { node: "out", port: "in" } }] } }],
});
const rawOf = (song: Song) => nodeAt(song, { owner, patch: "inserts", node: "cc1" })!.state.data as Record<string, unknown>;
const paramsOf = (song: Song) => nodeAt(song, { owner, patch: "inserts", node: "cc1" })!.state.params;
const entry = (id: string) => catalog.find((m) => m.id === id)!;
/** Apply what a gesture dispatches, as the store would: one envelope. */
const gesture = (song: Song, commands: Command[]) => applyCommands(song, commands);

function build(...modules: string[]): Song {
  let song = songWith();
  for (const m of modules) {
    const data = readCanvas(rawOf(song));
    song = gesture(song, [addEffectCommand(ref, data, entry(m)).command]).song;
  }
  return song;
}

describe("the Chain Canvas manifest entry", () => {
  it("is a custom face with its own tint, and its layout places every parameter", () => {
    const face = FACES.find((f) => f.module === "chaincanvas")!;
    expect(face.face).toBe("custom");
    expect(face.tint).toBe(TINTS.chaincanvas);
    expect(face.notYet).toEqual([]);
    const placed = new Set(platesFor("chaincanvas").flatMap(platesItems).map((i) => i.param));
    for (const p of specOf("chaincanvas")!.params) expect(placed.has(p.name), p.name).toBe(true);
  });
});

describe("the add menu", () => {
  it("offers effects and utilities and never a canvas inside a canvas", () => {
    const menu = addMenu(catalog).map((m) => m.id);
    expect(menu).toContain("drive");
    expect(menu).toContain("crossover");
    expect(menu).not.toContain("chaincanvas");
    expect(addMenu(catalog).every((m) => m.category === "effect" || m.category === "utility")).toBe(true);
  });
  it("adds an effect on the wire into Out by default, with a fresh id each time", () => {
    const song = build("drive", "drive");
    const graph = readCanvas(rawOf(song)).graph;
    expect(graph.nodes.map((n) => n.id)).toEqual(["drive", "drive2"]);
    expect(graph.edges.map((e) => `${e.from.node}>${e.to.node}`).sort()).toEqual(["drive2>out", "drive>drive2", "in>drive"]);
  });
  it("adds an effect on a chosen wire", () => {
    let song = build("drive", "profilter");
    const wire = readCanvas(rawOf(song)).graph.edges.find((e) => e.from.node === "drive" && e.to.node === "profilter")!;
    const added = addEffectCommand(ref, readCanvas(rawOf(song)), entry("delay"), wire.id);
    song = gesture(song, [added.command]).song;
    const edges = readCanvas(rawOf(song)).graph.edges.map((e) => `${e.from.node}>${e.to.node}`).sort();
    expect(edges).toEqual(["delay>profilter", "drive>delay", "in>drive", "profilter>out"]);
  });
});

describe("cables", () => {
  it("connects two ports in one command, and refuses a port that isn't there", () => {
    const song = build("drive", "profilter");
    const data = readCanvas(rawOf(song));
    const { command, loop } = connectCommand(ref, data, specOf, { node: IN, port: "out" }, { node: "profilter", port: "in" });
    expect(loop).toBe(false);
    const next = gesture(song, [command]).song;
    expect(readCanvas(rawOf(next)).graph.edges).toHaveLength(data.graph.edges.length + 1);
    expect(() => connectCommand(ref, data, specOf, { node: "drive", port: "nope" }, { node: "profilter", port: "in" })).toThrow(/no output nope/);
    expect(() => connectCommand(ref, data, specOf, { node: "drive", port: "out" }, { node: "ghost", port: "in" })).toThrow(/not in this canvas/);
    expect(() => connectCommand(ref, data, specOf, { node: OUT, port: "in" }, { node: "drive", port: "in" })).toThrow();
  });

  it("makes a feedback cable of a cable back to an earlier node: a one-sample delay at gain 0.5", () => {
    const song = build("drive", "profilter");
    const data = readCanvas(rawOf(song));
    expect(closesLoop(data, "profilter", "drive")).toBe(true);
    expect(closesLoop(data, "drive", "profilter")).toBe(false);
    const { command, loop } = connectCommand(ref, data, specOf, { node: "profilter", port: "out" }, { node: "drive", port: "in" });
    expect(loop).toBe(true);
    const applied = gesture(song, [command]);
    const edge = readCanvas(rawOf(applied.song)).graph.edges.find((e) => isLoop(e))!;
    expect(edge).toMatchObject({ delaySamples: 1, gain: 0.5, from: { node: "profilter" }, to: { node: "drive" } });
    expect(applyCommands(applied.song, applied.inverse).song).toEqual(song);
  });

  it("makes a node's own output into its own input a loop too", () => {
    const data = readCanvas(rawOf(build("flanger")));
    const { loop } = connectCommand(ref, data, specOf, { node: "flanger", port: "out" }, { node: "flanger", port: "in" });
    expect(loop).toBe(true);
  });

  it("caps a loop's gain at 0.95 and its delay at one sample or more, in samples and milliseconds", () => {
    const song = build("drive", "profilter");
    const { command } = connectCommand(ref, readCanvas(rawOf(song)), specOf, { node: "profilter", port: "out" }, { node: "drive", port: "in" });
    const looped = gesture(song, [command]).song;
    const edge = readCanvas(rawOf(looped)).graph.edges.find((e) => isLoop(e))!;
    const hot = gesture(looped, [loopEdgeCommand(ref, edge.id, { gain: 3, delaySamples: 0 })]).song;
    expect(readCanvas(rawOf(hot)).graph.edges.find((e) => e.id === edge.id)).toMatchObject({ gain: 0.95, delaySamples: 1 });
    expect(msToSamples(10)).toBe(480);
    expect(samplesToMs(480)).toBe(10);
    expect(msToSamples(0)).toBe(1);
  });

  it("deletes a cable", () => {
    const song = build("drive");
    const wire = readCanvas(rawOf(song)).graph.edges[0]!;
    const next = gesture(song, [disconnectCommand(ref, wire.id)]).song;
    expect(readCanvas(rawOf(next)).graph.edges.map((e) => e.id)).not.toContain(wire.id);
  });

  it("inserts a parallel branch on a wire, through a Blend", () => {
    const song = build("drive");
    const data = readCanvas(rawOf(song));
    const wire = data.graph.edges.find((e) => e.from.node === "drive" && e.to.node === OUT)!;
    const next = gesture(song, [branchCommand(ref, data, wire.id, entry("profilter"), entry("blend").version)]).song;
    const graph = readCanvas(rawOf(next)).graph;
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(["blend", "drive", "profilter"]);
    expect(graph.edges.filter((e) => e.to.node === "blend").map((e) => ("port" in e.to ? e.to.port : "")).sort()).toEqual(["b", "in"]);
  });

  it("lets a Crossover's three outputs feed different effects", () => {
    let song = build("crossover", "drive", "profilter");
    const data = () => readCanvas(rawOf(song));
    const spec = specOf("crossover")!;
    expect(spec.ports.filter((p) => p.direction === "out").map((p) => p.name)).toEqual(["out", "out2", "out3"]);
    song = gesture(song, [connectCommand(ref, data(), specOf, { node: "crossover", port: "out2" }, { node: "drive", port: "in" }).command]).song;
    song = gesture(song, [connectCommand(ref, data(), specOf, { node: "crossover", port: "out3" }, { node: "profilter", port: "in" }).command]).song;
    const from = data().graph.edges.filter((e) => e.from.node === "crossover").map((e) => e.from.port);
    expect(from).toEqual(expect.arrayContaining(["out2", "out3"]));
  });
});

describe("data writes go through one apply_preset, keeping what the face does not know", () => {
  it("stores a node position, one undo step, and keeps the canvas's parameters and engine keys", () => {
    let song = build("drive");
    song = gesture(song, [canvasDataCommand(ref, { id: "chaincanvas", version: "0.1.0" }, paramsOf(song), { ...rawOf(song), compiled: { hash: "abc" } })]).song;
    const before = song;
    const raw = rawOf(song);
    const moved = gesture(song, [canvasDataCommand(ref, { id: "chaincanvas", version: "0.1.0" }, paramsOf(song), withPos(raw, "drive", { x: 120.4, y: 80.6 }))]);
    expect(readCanvas(rawOf(moved.song)).graph.nodes[0]!.pos).toEqual({ x: 120, y: 81 });
    expect(rawOf(moved.song).compiled).toEqual({ hash: "abc" });
    expect(paramsOf(moved.song)).toEqual({ mix: 1, out_gain: 2 });
    expect(applyCommands(moved.song, moved.inverse).song).toEqual(before);
  });

  it("stores per-node mix (1 is the default and is not kept) and solo", () => {
    const song = build("drive");
    const raw = rawOf(song);
    const half = withMix(raw, "drive", 0.5);
    expect(readCanvas(half).mix).toEqual({ drive: 0.5 });
    expect(readCanvas(withMix(half, "drive", 1)).mix).toEqual({});
    const soloed = withSolo(raw, "drive");
    expect(readCanvas(soloed).solo).toBe("drive");
    expect("solo" in withSolo(soloed, undefined)).toBe(false);
    const next = gesture(song, [canvasDataCommand(ref, { id: "chaincanvas", version: "0.1.0" }, paramsOf(song), withSolo(half, "drive"))]).song;
    expect(readCanvas(rawOf(next))).toMatchObject({ mix: { drive: 0.5 }, solo: "drive" });
  });

  it("bypasses an inner node with set_bypass", () => {
    const song = build("drive");
    const next = gesture(song, [bypassCommand(ref, "drive", true)]).song;
    expect(readCanvas(rawOf(next)).graph.nodes[0]!.bypass).toBe(true);
  });

  it("maps a macro: add, edit the range, invert, remove, in the data", () => {
    let raw = rawOf(build("drive"));
    const p = specOf("drive")!.params.find((x) => x.name === "drive")!;
    const target = defaultTarget("drive", p, 6);
    expect(target).toMatchObject({ node: "drive", param: "drive", min: 6, max: 24, curve: "linear", invert: false });
    raw = withMacroTarget(withMacroName(raw, 1, "Intensity"), 1, target);
    expect(readCanvas(raw).macros).toEqual([{ slot: 1, name: "Intensity", targets: [target] }]);
    raw = withTargetEdit(raw, 1, 0, { min: 2, max: 18, invert: true });
    expect(readCanvas(raw).macros[0]!.targets[0]).toMatchObject({ min: 2, max: 18, invert: true });
    expect(readCanvas(withMacroTarget(raw, 1, target)).macros[0]!.targets).toHaveLength(0);
    expect(readCanvas(withoutTarget(raw, 1, 0)).macros[0]!.targets).toEqual([]);
    const song = build("drive");
    const next = gesture(song, [canvasDataCommand(ref, { id: "chaincanvas", version: "0.1.0" }, paramsOf(song), raw)]).song;
    expect(readCanvas(rawOf(next)).macros[0]!.name).toBe("Intensity");
    expect(defaultTarget("x", { ...p, min: 20, max: 20000, curve: "log" }, 1000).curve).toBe("logarithmic");
  });

  it("only maps parameters a user edits and a cable may target", () => {
    const names = mappableParams(specOf("progate")).map((p) => p.name);
    expect(names).toContain("threshold");
    for (const meter of ["input_level", "output_level", "reduction"]) expect(names).not.toContain(meter);
  });

  it("removes a node that a macro, the mix and the solo name, in one envelope the song accepts", () => {
    let song = build("drive", "profilter");
    const p = specOf("drive")!.params.find((x) => x.name === "drive")!;
    let raw = withSolo(withMix(withMacroTarget(rawOf(song), 2, defaultTarget("drive", p, 6)), "drive", 0.4), "drive");
    song = gesture(song, [canvasDataCommand(ref, { id: "chaincanvas", version: "0.1.0" }, paramsOf(song), raw)]).song;
    raw = rawOf(song);
    const result = gesture(song, removeNodeCommands(ref, { id: "chaincanvas", version: "0.1.0" }, paramsOf(song), raw, "drive"));
    const data = readCanvas(rawOf(result.song));
    expect(data.graph.nodes.map((n) => n.id)).toEqual(["profilter"]);
    expect(data.solo).toBeUndefined();
    expect(data.mix).toEqual({});
    expect(data.macros).toEqual([]);
    expect(data.graph.edges.map((e) => `${e.from.node}>${e.to.node}`).sort()).toEqual(["in>profilter", "profilter>out"]);
    expect(applyCommands(result.song, result.inverse).song).toEqual(song);
  });
});

describe("the layout", () => {
  it("lays nodes out in columns by depth, In at the left and Out at the right, and a stored position wins", () => {
    const data = readCanvas(rawOf(build("drive", "profilter")));
    const layout = layoutOf(data, specOf);
    expect(layout[IN]!.x).toBeLessThan(layout.drive!.x);
    expect(layout.drive!.x).toBeLessThan(layout.profilter!.x);
    expect(layout.profilter!.x).toBeLessThan(layout[OUT]!.x);
    const placed = layoutOf(readCanvas(withPos(rawOf(build("drive", "profilter")), "drive", { x: 500, y: 40 })), specOf);
    expect(placed.drive).toMatchObject({ x: 500, y: 40 });
    expect(layoutOf(data, specOf, { drive: { x: 9, y: 9 } }).drive).toMatchObject({ x: 9, y: 9 });
  });

  it("puts parallel branches in the same column on different rows, and a loop wire doesn't push a node forward", () => {
    const song = build("drive");
    const data = readCanvas(rawOf(song));
    const wire = data.graph.edges.find((e) => e.to.node === OUT)!;
    const branched = readCanvas(rawOf(gesture(song, [branchCommand(ref, data, wire.id, entry("profilter"), entry("blend").version)]).song));
    const l = layoutOf(branched, specOf);
    expect(l.profilter!.x).toBeGreaterThan(l.drive!.x);
    expect(l.blend!.x).toBeGreaterThan(l.profilter!.x);
    const loopData = readCanvas(rawOf(gesture(song, [connectCommand(ref, data, specOf, { node: "drive", port: "out" }, { node: "drive", port: "in" }).command]).song));
    expect(layoutOf(loopData, specOf).drive!.x).toBe(layoutOf(data, specOf).drive!.x);
  });

  it("finds ports and fits a viewport", () => {
    const data = readCanvas(rawOf(build("crossover")));
    const l = layoutOf(data, specOf);
    const ports = specOf("crossover")!.ports;
    const [a, b, c] = ["out", "out2", "out3"].map((n) => portPoint(l.crossover!, ports, n, "out"));
    expect(a!.x).toBe(l.crossover!.x + l.crossover!.w);
    expect(b!.y - a!.y).toBe(20);
    expect(c!.y - b!.y).toBe(20);
    const view = fitViewport(Object.values(l), 760, 330);
    expect(view.scale).toBeGreaterThan(0.2);
    expect(loopPath({ x: 200, y: 60 }, { x: 40, y: 60 })).toMatch(/^M 200 60 C/);
  });

  it("indexes the tap over the canvas's wires, from 1, and 0 for none", () => {
    const data = readCanvas(rawOf(build("drive")));
    expect(tapIndex(data, undefined)).toBe(0);
    expect(tapIndex(data, "ghost")).toBe(0);
    expect(tapIndex(data, data.graph.edges[1]!.id)).toBe(2);
  });
});

describe("the face", () => {
  const hostFor = (song: Song, edits: { label: string; commands: Command[] }[] = [], opened: string[] = []): CanvasHost => ({
    ref, module: { id: "chaincanvas", version: "0.1.0" }, data: rawOf(song), params: paramsOf(song), catalog, specOf,
    edit: (label, commands) => { edits.push({ label, commands }); return true; }, openNode: (id) => { opened.push(id); },
  });
  const render = (song: Song, extra: Partial<CanvasHost> = {}) => {
    const m = mockBridge(specOf("chaincanvas")!);
    return renderToStaticMarkup(<ChainCanvasFace bridge={m.bridge} canvas={{ ...hostFor(song), ...extra }} />);
  };

  it("draws In, Out, a node per effect with its bypass lamp, solo key and mix, the ports, and the cables", () => {
    const song = build("drive", "profilter");
    const html = render(song);
    expect(html).toContain('data-end="in"');
    expect(html).toContain('data-end="out"');
    for (const node of ["drive", "profilter"]) {
      expect(html).toContain(`data-node="${node}"`);
      expect(html).toContain(`data-cc-port="${node}:in"`);
      expect(html).toContain(`data-cc-port="${node}:out"`);
    }
    expect(html).toContain('aria-label="Bypass Drive"');
    expect(html).toContain('aria-label="Solo Drive"');
    expect(html).toContain('aria-label="Mix of Drive"');
    expect(html.match(/class="pf-cc-cable[ "]/g)).toHaveLength(3);
    expect(html).toContain("Add effect");
  });

  it("draws a feedback cable as a loop with its gain, and the band outputs of a Crossover by name", () => {
    let song = build("drive", "profilter");
    song = gesture(song, [connectCommand(ref, readCanvas(rawOf(song)), specOf, { node: "profilter", port: "out" }, { node: "drive", port: "in" }).command]).song;
    expect(render(song)).toMatch(/pf-cc-cable is-loop/);
    expect(render(song)).toContain("loop 0.50");
    const xo = render(build("crossover"));
    for (const band of ["low", "mid", "high"]) expect(xo).toContain(`>${band}</span>`);
  });

  it("gives every control a SAG id from the shared mint and no hand-made ones", () => {
    const html = render(build("drive"));
    const ids = [...html.matchAll(/data-sag-id="([^"]+)"/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(30);
    for (const id of ids) expect(id, id).toMatch(/^(c|p):/);
    for (const id of ids.filter((x) => x.startsWith("c:face.cc."))) expect(id, id).toMatch(/^c:face\.cc\.[a-z.-]+:mock\/chaincanvas(#.+)?$/);
    const mine = ids.filter((x) => x.startsWith("c:face.cc."));
    expect(mine.filter((x, i) => mine.indexOf(x) !== i)).toEqual([]);
    for (const action of ["cc.add", "cc.bypass", "cc.solo", "cc.mix", "cc.port", "cc.macro.map", "cc.macro.name"]) expect(ids.some((id) => id.startsWith(`c:face.${action}:`)), action).toBe(true);
  });

  it("places all ten parameters with their port anchors and the eight macro knobs in a strip", () => {
    const html = render(build("drive"));
    for (const p of specOf("chaincanvas")!.params) {
      expect(html, p.name).toContain(`data-port="mock/chaincanvas#${p.name}"`);
      expect(html, p.name).toContain(`data-sag-id="p:mock/chaincanvas#${p.name}"`);
    }
    expect(html.match(/data-macro="\d"/g)).toHaveLength(8);
  });

  it("names the macros from the data and counts their targets", () => {
    let song = build("drive");
    const p = specOf("drive")!.params.find((x) => x.name === "drive")!;
    const raw = withMacroTarget(withMacroName(rawOf(song), 3, "Intensity"), 3, defaultTarget("drive", p, 6));
    song = gesture(song, [canvasDataCommand(ref, { id: "chaincanvas", version: "0.1.0" }, paramsOf(song), raw)]).song;
    const html = render(song);
    expect(html).toContain('value="Intensity"');
    expect(html).toContain("Map (1)");
  });

  it("passes the state matrix like the other custom faces", () => {
    const html = render(build("drive", "profilter"));
    expect(html).toContain("pf-presets");
    expect(html).not.toMatch(/<select/i);
    expect(html).not.toContain("·");
    expect(html).not.toContain("→");
    expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\b[A-Z]{4,}\b/);
    for (const m of html.matchAll(/class="(pf-(?:knob|segments|latch) [^"]*)"/g)) expect(m[1]).toMatch(/is-(rest|modulated|disabled)/);
  });

  it("renders an empty canvas and a canvas with no host at all", () => {
    expect(render(songWith())).toContain("Empty canvas");
    const bare = renderToStaticMarkup(<ChainCanvasFace bridge={mockBridge(specOf("chaincanvas")!).bridge} />);
    expect(bare).toContain('data-face="chaincanvas"');
    expect(bare).toContain("Empty canvas");
  });
});

describe("the factory chains", () => {
  const dir = path.join(publicDir, "presets", "chaincanvas");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  it("ships the five chains the brief names and the Polish prototype", () => {
    expect(files).toEqual(["dub-delay-throw.json", "feedback-flanger.json", "gated-reverb.json", "multiband-grit.json", "polish-prototype.json", "psy-lead.json"]);
  });
  for (const file of files) {
    it(`${file}: applies to a canvas, uses real modules, ports and parameters in range, and names its macros`, () => {
      const preset = ModulePreset.parse(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));
      expect(preset.module.id).toBe("chaincanvas");
      expect(preset.origin).toBe("factory");
      const data = ChainCanvasData.parse(preset.data);
      expect(data.graph.nodes.length).toBeGreaterThan(0);
      const ids = new Set(data.graph.nodes.map((n) => n.id));
      for (const n of data.graph.nodes) {
        const spec = specOf(n.module.id);
        expect(spec, n.module.id).toBeDefined();
        expect(spec!.version).toBe(n.module.version);
        for (const [name, v] of Object.entries(n.state.params)) {
          const p = spec!.params.find((x) => x.name === name);
          expect(p, `${n.id}.${name}`).toBeDefined();
          expect(v).toBeGreaterThanOrEqual(p!.min);
          expect(v).toBeLessThanOrEqual(p!.max);
        }
      }
      for (const e of data.graph.edges) {
        if (!("port" in e.to)) continue;
        if (e.from.node !== IN) expect(audioOut(data, e.from.node, e.from.port), `${e.id} from`).toBe(true);
        if (e.to.node !== OUT) expect(audioIn(data, e.to.node, e.to.port), `${e.id} to`).toBe(true);
        if (e.delaySamples > 0) expect(e.gain ?? 1).toBeLessThanOrEqual(0.95);
      }
      expect(data.macros.length).toBeGreaterThanOrEqual(2);
      for (const m of data.macros) {
        expect(m.name, `macro ${m.slot}`).not.toBe("");
        expect(m.targets.length).toBeGreaterThan(0);
        for (const t of m.targets) {
          expect(ids.has(t.node)).toBe(true);
          const p = specOf(data.graph.nodes.find((n) => n.id === t.node)!.module.id)!.params.find((x) => x.name === t.param);
          expect(p, `${t.node}.${t.param}`).toBeDefined();
          for (const v of [t.min, t.max]) { expect(v).toBeGreaterThanOrEqual(p!.min); expect(v).toBeLessThanOrEqual(p!.max); }
        }
      }
      // The song accepts it: the preset is applied as the face's own preset strip would.
      const song = gesture(songWith(), [{ op: "apply_preset", address: { owner, patch: "inserts", node: "cc1" }, preset } as Command]).song;
      expect(readCanvas(rawOf(song)).graph.nodes).toHaveLength(data.graph.nodes.length);
      // And the face draws it, every inner node with its controls.
      const html = renderToStaticMarkup(<ChainCanvasFace bridge={mockBridge(specOf("chaincanvas")!).bridge}
        canvas={{ ref, module: preset.module, data: rawOf(song), params: paramsOf(song), catalog, specOf, edit: () => true, openNode: () => undefined }} />);
      for (const n of data.graph.nodes) expect(html).toContain(`data-node="${n.id}"`);
    });
  }
  const audioOut = (d: ChainCanvasData, node: string, port: string) => { const m = d.graph.nodes.find((n) => n.id === node)?.module.id; return specOf(m ?? "")?.ports.some((p) => p.direction === "out" && p.name === port) ?? false; };
  const audioIn = (d: ChainCanvasData, node: string, port: string) => { const m = d.graph.nodes.find((n) => n.id === node)?.module.id; return specOf(m ?? "")?.ports.some((p) => p.direction === "in" && p.name === port) ?? false; };

  it("the loops are the Faust kind: one-sample delays at the preset's stated gain", () => {
    const read = (f: string) => ChainCanvasData.parse((JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { data: unknown }).data);
    expect(read("feedback-flanger.json").graph.edges.find((e) => isLoop(e))).toMatchObject({ delaySamples: 1, gain: 0.6 });
    expect(read("dub-delay-throw.json").graph.edges.filter((e) => isLoop(e))).toHaveLength(1);
  });
});
