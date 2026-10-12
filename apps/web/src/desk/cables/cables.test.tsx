import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Connection, applyEnvelope } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { createSynthStore } from "../../pages/Synth/store.ts";
import { parseDescriptor, setModuleFacts } from "../../pages/Synth/modules.ts";
import { addCable, targetCatalog } from "../../pages/Synth/bay.ts";
import { CableDrawing } from "./CableLayer.tsx";
import { CablePopover } from "./CablePopover.tsx";
import { sourceAnchor, stripAnchor, targetAnchor } from "./anchors.ts";
import { cableDragged } from "./geometry.ts";
import { editCable } from "./model.ts";

setModuleFacts(parseDescriptor("psybass", JSON.parse(readFileSync(new URL("../../../public/wam/psybass/descriptor.json", import.meta.url), "utf8"))));
function fixture() {
  const song = psyTemplate(), channel = song.channels.find((c) => c.instrument?.nodes[0]?.module.id === "psybass")!;
  const entry = targetCatalog(song).find((e) => e.target.kind === "instrument" && e.target.channel === channel.id && e.target.param === "cutoff")!;
  const source = { kind: "macro" as const, channel: channel.id, ref: "m1" };
  const commands = addCable(song, source, entry).commands!;
  const result = applyEnvelope(song, { commands, baseRevision: song.revision, idempotencyKey: "fixture-cable" });
  return { song: result.song, source, cable: result.song.connections.at(-1)! };
}
describe("desk cable layer", () => {
  it("renders two anchored cables, clips each under other windows including overlaps", () => {
    const { song, cable } = fixture();
    const second = Connection.parse({ ...cable, id: "other", source: { kind: "note", channel: cable.source.kind === "macro" ? cable.source.channel : "", ref: "velocity" } });
    const anchors = new Map([
      [sourceAnchor(cable.source), { x: 20, y: 25, window: "macros" }],
      [sourceAnchor(second.source), { x: 30, y: 60, window: "roll" }],
      [targetAnchor(song, cable.target)!, { x: 170, y: 30, window: "plugin" }],
    ]);
    const snapshot = { anchors, width: 300, height: 200, boxes: [{ id: "unrelated", x: 80, y: 0, w: 30, h: 200 }, { id: "overlap", x: 90, y: 0, w: 50, h: 200 }] };
    const html = renderToStaticMarkup(<CableDrawing song={{ ...song, connections: [cable, second] }} snapshot={snapshot} mode="focused" focused="macros" />);
    expect(html.match(/data-cable=/g)).toHaveLength(2); expect(html.match(/<clipPath/g)).toHaveLength(4);
    expect(html).toContain('opacity="0.45"'); expect(html).toContain('opacity="1"'); expect(html).toContain('clip-rule="evenodd"');
    expect(renderToStaticMarkup(<CableDrawing song={song} snapshot={snapshot} mode="off" />)).toBe("");
    anchors.delete(sourceAnchor(cable.source));
    expect(renderToStaticMarkup(<CableDrawing song={song} snapshot={snapshot} mode="full" />)).toContain("desk-cable-stub");
  });
  it("uses addressKey ports on modules and ownerKey strip ports", () => {
    const { song, cable } = fixture();
    expect(targetAnchor(song, cable.target)).toMatch(/^channel:.*\/instrument\/.*#/);
    expect(stripAnchor({ kind: "bus", id: "verb" }, "sendLevel", "echo")).toBe("bus:verb/strip#sendLevel/echo");
    expect(sourceAnchor({ kind: "shape", ref: "s1", layer: "l1", axis: "z" })).toBe("source:shape:_:s1/l1/z");
  });
  for (const patch of [{ depth: .25 }, { min: 100 }, { max: 1000 }, { mode: "set" as const }, { invert: true }, { smoothMs: 80 }, { on: false }, "delete" as const]) it(`edits ${JSON.stringify(patch)} in one undo step`, () => {
    const { song, cable } = fixture(); const store = createSynthStore(song);
    expect(editCable(store, cable.id, patch)).toBe(true); expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().log).toHaveLength(1); expect(store.getState().error).toBeUndefined();
    store.getState().undo(); expect(store.getState().song.connections).toEqual(song.connections);
  });
  it("renders all popover fields", () => {
    const { song, cable } = fixture();
    const html = renderToStaticMarkup(<CablePopover song={song} cable={cable} x={0} y={0} close={() => undefined} />);
    for (const label of ["Depth (%)", "Reach min", "Reach max", "Mode", "Invert", "Smoothing (ms)", "Delete cable"]) expect(html).toContain(label);
    expect(html).not.toContain("<select");
    expect(html).toContain('role="radiogroup" aria-label="Mode"');
    expect(html.match(/role="radio"/g)).toHaveLength(2);
  });
});

it("DK5 ignores source clicks and jitter below four pixels", () => {
  const from = { x: 10, y: 10 };
  expect(cableDragged(from, from)).toBe(false);
  expect(cableDragged(from, { x: 12, y: 13 })).toBe(false);
  expect(cableDragged(from, { x: 14, y: 10 })).toBe(true);
  expect(cableDragged(from, { x: 13, y: 13 })).toBe(true);
});
