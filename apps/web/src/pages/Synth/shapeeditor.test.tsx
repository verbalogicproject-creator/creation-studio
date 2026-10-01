// The Shape editor and the tile as markup, what the recorder can record from, and the editor's words. The model and the gestures are in shapes.test.ts.
import { applyEnvelope, type Command, type Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addCable } from "./bay.ts";
import { MacrosView } from "./parts/MacrosView.tsx";
import { ShapeContent, currentValue, recordSources } from "./parts/ShapeEditor.tsx";
import { CONTROL_TYPES } from "./surface.ts";
import { addLayerCommand, addShapeTile, placeStamp, setPointsCommand, stamp } from "./shapes.ts";
import { psyTemplate } from "./template.ts";

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `sh-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const t = psyTemplate();
const tile = (): Song => apply(t, ...addShapeTile(t, 4)!.commands!).song;
const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const tag = (m: string, ctl: string) => {
  const at = m.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
};
const CUTOFF = { name: "cutoff", address: "cutoff", type: "slider" as const, min: 40, max: 8000, default: 300, step: undefined, unit: "Hz", curve: "log" as const };
const uniqueIds = (m: string) => {
  const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
  expect(new Set(ids).size).toBe(ids.length);
};

describe("the tile on the Macros canvas", () => {
  it("Add offers Shape among the control types", () => {
    expect(CONTROL_TYPES).toContain("shape");
  });
  it("shows a small preview of the shape with a dot on each unmuted layer, and opens the editor on a tap", () => {
    let s = tile();
    s = apply(s, addLayerCommand(s, "shape1")!).song;
    s = apply(s, { op: "update", coll: "shapes", id: "shape1", patch: { layers: s.shapes[0]!.layers.map((l, i) => (i === 1 ? { ...l, muted: true } : l)) } }).song;
    const id = s.surface.controls[0]!.id;
    const m = html(<MacrosView cols={4} given={s} />);
    expect(tag(m, `surface.${id}`)).toContain("grid-column:1 / span 2");
    const button = tag(m, `surface.${id}.shape`);
    expect(button).toContain("<button");
    expect(button).toContain("a shape of 2 layers");
    expect(button).toContain("Tap to edit");
    expect(m).toContain(`data-ctl="surface.${id}.dot.1"`);
    expect(m).not.toContain(`data-ctl="surface.${id}.dot.2"`); // the muted layer has no dot
    expect(m).toContain("stroke-dasharray"); // and is drawn dashed, so it is not told apart by colour alone
    uniqueIds(m);
  });
  it("a tile whose shape is gone says so", () => {
    const s = tile();
    const gone = { ...s, shapes: [] } as Song;
    expect(html(<MacrosView cols={4} given={gone} />)).toContain("shape that is not in the song");
  });
  it("a tile's menu has Edit shape and no Connections (cables are per layer, in the editor)", async () => {
    const { surfaceMenu } = await import("./surfacemenu.ts");
    const { createSynthStore } = await import("./store.ts");
    const store = createSynthStore(tile());
    const id = store.getState().song.surface.controls[0]!.id;
    const ask = { rename: () => undefined, move: () => undefined, resize: () => undefined, cables: () => undefined, remove: () => undefined, edit: () => undefined };
    expect(surfaceMenu({ controlId: id, ask, store }).map((i) => i.id)).toEqual(["edit", "rename", "colour", "move", "resize", "delete"]);
  });
});

describe("the editor", () => {
  it("shows the plot with its grid, the layers as keys with their names, the tools, the axis, the settings and the cables key", () => {
    const s = tile();
    const m = html(<ShapeContent shapeId="shape1" given={s} />);
    expect(tag(m, "shape.plot")).toContain('role="application"');
    expect(tag(m, "shape.plot")).toMatch(/aria-label="Shape, 1 bar\. Points tool\."/);
    expect(m).toContain('data-ctl="shape.layer.l1"');
    expect(tag(m, "shape.layer.l1")).toContain('aria-pressed="true"');
    expect(m).toContain("1 Amber 1"); // a name tag, not colour alone
    for (const tool of ["draw", "points", "stamp", "steps", "record", "paintz"]) expect(m).toContain(`data-ctl="shape.tool.${tool}"`);
    expect(tag(m, "shape.tool.points")).toContain('aria-pressed="true"');
    expect(tag(m, "shape.axis.y")).toContain('aria-pressed="true"');
    expect(m).toMatch(/data-ctl="shape\.cables"[^>]*><span class="cs-key__label">Cables… · 0<\/span>/);
    expect(tag(m, "shape.length.4")).toContain('aria-pressed="true"');
    expect(tag(m, "shape.clock.loop")).toContain('aria-pressed="true"');
    expect(tag(m, "shape.grid.1-16")).toContain('aria-pressed="true"');
    expect(m).toMatch(/data-ctl="shape.readout"[^>]*>1 bar · grid 1\/16 · loops with the song/);
    expect(m).toContain('data-ctl="shape.point.0"');
    expect(m).toContain('data-ctl="shape.point.1"');
    expect(tag(m, "shape.undo")).toContain("<button");
    for (const ms of [0.25, 16, 256]) expect(m).toContain(`data-ctl="shape.length.${ms}"`);
    for (const c of ["amber", "blue", "green", "red", "yellow"]) expect(m).toContain(`data-ctl="shape.colour.${c}"`);
    uniqueIds(m);
  });
  it("draws z as thickness and shade, from the same reader: a layer with z has segments of different widths; every line has a name tag", () => {
    let s = tile();
    s = apply(s, setPointsCommand(s, "shape1", "l1", "z", [{ beat: 0, value: 0, curve: "linear", tension: 0 }, { beat: 4, value: 1, curve: "linear", tension: 0 }])!).song;
    const m = html(<ShapeContent shapeId="shape1" given={s} />);
    const widths = new Set([...m.matchAll(/stroke-width="([0-9.]+)"/g)].map((x) => x[1]));
    expect(widths.size).toBeGreaterThan(4);
    expect(m).toContain("· z"); // the layer key says it carries z
    expect(m).toMatch(/stroke-opacity="0\.3/); // the light end of z is drawn lighter
  });
  it("a muted layer is dashed; a layer with cables counts them; the selected layer's key says so", () => {
    let s = tile();
    s = apply(s, addLayerCommand(s, "shape1")!).song;
    s = apply(s, ...addCable(s, { kind: "shape", ref: "shape1", layer: "l1", axis: "y" }, { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: CUTOFF }).commands!).song;
    s = apply(s, { op: "update", coll: "shapes", id: "shape1", patch: { layers: s.shapes[0]!.layers.map((l) => (l.id === "l2" ? { ...l, muted: true } : l)) } }).song;
    const m = html(<ShapeContent shapeId="shape1" given={s} />);
    expect(m).toContain("(muted)");
    expect(m).toContain("stroke-dasharray");
    expect(m).toMatch(/data-ctl="shape.cables"[^>]*>[^]*?Cables… · 1/);
    expect(tag(m, "shape.layer.l2")).toContain('aria-pressed="false"');
  });
  it("the stamp tool shows the eight stamps, cycles, low, high and Place", () => {
    const m = html(<ShapeContent shapeId="shape1" given={tile()} startTool="stamp" />);
    for (const k of ["sine", "triangle", "sawUp", "sawDown", "square", "rampUp", "rampDown", "steps"]) expect(m).toContain(`data-ctl="shape.stamp.${k}"`);
    for (const k of ["cycles", "low", "high", "place"]) expect(m).toContain(`data-ctl="shape.stamp.${k}"`);
    expect(m).toContain("Place over the whole shape");
    expect(m).not.toContain('data-ctl="shape.point.0"');
  });
  it("the step tool shows a column for each grid step, with a convert key until the line is steps; a stamped saw reads as a free curve", () => {
    const m = html(<ShapeContent shapeId="shape1" given={tile()} startTool="steps" />);
    expect(m).toContain('data-ctl="shape.steps.convert"');
    expect(m).toContain('data-ctl="shape.step.16"');
    expect(m).not.toContain('data-ctl="shape.step.17"');
    const saw = apply(tile(), setPointsCommand(tile(), "shape1", "l1", "y", placeStamp([], "sawUp", { start: 0, length: 4, cycles: 2, shapeLength: 4 }))!).song;
    expect(html(<ShapeContent shapeId="shape1" given={saw} startTool="steps" />)).toContain('data-ctl="shape.steps.convert"');
    expect(stamp("steps", { start: 0, length: 4, steps: Array(16).fill(0.5) })).toHaveLength(17);
  });
  it("too many steps says so in words instead of drawing them", () => {
    let s = tile();
    s = apply(s, { op: "update", coll: "shapes", id: "shape1", patch: { lengthBeats: 64 } }).song;
    const m = html(<ShapeContent shapeId="shape1" given={s} startTool="steps" />);
    expect(m).toContain('data-ctl="shape.steps.toomany"');
    expect(m).toContain("the most is 128");
  });
  it("the record tool lists the controls and macros it can record, and says what it will replace", () => {
    let s = tile();
    s = apply(s, { op: "add", coll: "surface/controls", item: { id: "sl", type: "slider", name: "Sweep", x: 0, y: 4, w: 1, h: 2, value: 0.4, latch: false } }, { op: "add", coll: "surface/controls", item: { id: "xy", type: "xy", name: "", x: 2, y: 4, w: 2, h: 2, value: 0.1, value2: 0.9, latch: false } }).song;
    const m = html(<ShapeContent shapeId="shape1" given={s} startTool="record" />);
    expect(m).toContain("Choose a control or a macro");
    expect(m).toContain(">Sweep<");
    expect(m).toContain("xy X");
    expect(m).toContain("xy Y");
    expect(m).toContain("Bass Macro 1");
    expect(tag(m, "shape.record.arm")).toContain("disabled");
    expect(m).toMatch(/data-ctl="shape.record.status"[^>]*>Recording replaces the layer&#x27;s height/);
    const list = recordSources(s);
    expect(list.map((x) => x.label)).toEqual(expect.arrayContaining(["Sweep", "xy X", "xy Y", "Bass Macro 1"]));
    expect(list.some((x) => x.source.kind === "control" && s.surface.controls.find((c) => c.id === (x.source as { ref: string }).ref)?.type === "shape")).toBe(false);
    expect(currentValue(s, { kind: "control", ref: "sl" })).toBe(0.4);
    expect(currentValue(s, { kind: "control", ref: "xy", axis: "y" })).toBe(0.9);
    expect(currentValue(s, { kind: "macro", channel: "bass", ref: "m1" })).toBe(0);
  });
  it("Paint z reads as its own tool with its own hint, and no axis switch (it always paints z)", () => {
    const m = html(<ShapeContent shapeId="shape1" given={tile()} startTool="paintz" />);
    expect(m).toContain("its height sets z");
    expect(m).not.toContain('data-ctl="shape.axis.y"');
    expect(tag(m, "shape.tool.paintz")).toContain('aria-pressed="true"');
  });
  it("a note clock says there is no playhead; a once clock asks where it starts", () => {
    let s = tile();
    s = apply(s, { op: "update", coll: "shapes", id: "shape1", patch: { clock: { kind: "note", channel: "bass" } } }).song;
    const m = html(<ShapeContent shapeId="shape1" given={s} />);
    expect(m).toContain("restarts on the notes of bass (no playhead)");
    expect(tag(m, "shape.clock.note")).toContain('aria-pressed="true"');
    expect(tag(m, "shape.clock.channel")).toContain("<select");
    const once = apply(tile(), { op: "update", coll: "shapes", id: "shape1", patch: { clock: { kind: "song", mode: "once", start: 8 } } }).song;
    const o = html(<ShapeContent shapeId="shape1" given={once} />);
    expect(tag(o, "shape.clock.start")).toContain('value="8"');
    expect(o).toContain("plays once from beat 8");
  });
  it("says so when the shape is not in the song", () => {
    expect(html(<ShapeContent shapeId="nope" given={t} />)).toContain("not in the song any more");
  });
});
