import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { applyCommands, moduleSpec, type ConnectionSource } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { createSynthStore } from "../../pages/Synth/store.ts";
import { parseDescriptor, setModuleFacts } from "../../pages/Synth/modules.ts";
import { addCable, targetCatalog } from "../../pages/Synth/bay.ts";
import { marksOf, resetWire, toggleMark } from "../../pages/Synth/wire.ts";
import { studioBridge } from "../../pages/Synth/pluginbridge.ts";
import { COMMANDS } from "../registry.ts";
import { cableSourceChoices } from "../panels/model.ts";
import { sourceAnchor, targetAnchor } from "./anchors.ts";
import { connectEnds, connectMarks, connectionCommands, focusedChannel, marksCommands, newModulator, portEnd, portLegality, submit, type PickedEnd } from "./wiring.ts";
import { SourceShelf } from "./SourceShelf.tsx";
import { ParamMenu } from "../../../../../packages/plugin-ui/src/kit/ParamMenu.tsx";
import { CablesWindow } from "../windows/panels.tsx";
import { WindowState } from "@creation-studio/synth";

const raw = JSON.parse(readFileSync(new URL("../../../public/wam/psybass/descriptor.json", import.meta.url), "utf8"));
setModuleFacts(parseDescriptor("psybass", raw));
const spec = moduleSpec("psybass", raw);
const engine = { live: () => undefined, touch: () => undefined, applied: async () => undefined, ready: () => false };
function fixture() {
  const song = psyTemplate(), channel = song.channels.find((c) => c.instrument?.nodes[0]?.module.id === "psybass")!;
  const entry = targetCatalog(song).find((e) => e.target.kind === "instrument" && e.target.channel === channel.id && e.target.param === "cutoff")!;
  const source: ConnectionSource = { kind: "macro", channel: channel.id, ref: "m1" };
  const a: PickedEnd = { kind: "source", source }, b: PickedEnd = { kind: "target", entry };
  return { song, channel, entry, source, a, b };
}
beforeEach(resetWire);

describe("WM connection model", () => {
  it("filters ends for either picked direction and explains structural ports and same-kind ends", () => {
    const { song, a, b, source, entry } = fixture();
    expect(portLegality(song, targetAnchor(song, entry.target)!, a)).toEqual({ legal: true });
    expect(portLegality(song, sourceAnchor(source), b)).toEqual({ legal: true });
    expect(portLegality(song, "song#bpm", a, "Tempo")).toEqual({ legal: false, reason: "Tempo can't take a cable." });
    expect(portLegality(song, targetAnchor(song, entry.target)!, b)).toMatchObject({ legal: false, reason: "Pick a source jack at the other end." });
    expect(portLegality(song, "source:note:missing:velocity", b).legal).toBe(false);
  });
  it("checks self-targets, cycles and duplicates through addCable", () => {
    const { song, a, b, channel } = fixture();
    expect(portLegality(song, sourceAnchor(a.source), a)).toMatchObject({ legal: false, reason: expect.any(String) });
    const other: ConnectionSource = { kind: "macro", channel: channel.id, ref: "m2" };
    const otherEnd = portEnd(song, sourceAnchor(other), a)!;
    const commands = connectionCommands(song, a, otherEnd).commands!;
    const next = applyCommands(song, commands).song;
    expect(portLegality(next, sourceAnchor(a.source), { kind: "source", source: other })).toMatchObject({ legal: false, reason: expect.stringMatching(/cycl|loop/i) });
    const connected = applyCommands(song, connectionCommands(song, a, b).commands!).song;
    expect(portLegality(connected, targetAnchor(connected, b.entry.target)!, a)).toMatchObject({ legal: false, reason: expect.stringMatching(/already drives/) });
  });
  it("keeps a macro source jack distinct from the macro target sharing its anchor", () => {
    const { song, channel, source, a } = fixture();
    const macro = targetCatalog(song).find((e) => e.target.kind === "macro" && e.target.channel === channel.id && e.target.ref === "m1")!;
    const key = sourceAnchor(source);
    expect(targetAnchor(song, macro.target)).toBe(key);
    expect(portEnd(song, key, undefined, "source")).toEqual(a);
    expect(portEnd(song, key, undefined, "target")).toEqual({ kind: "target", entry: macro });
    expect(portLegality(song, key, a, "Macro jack", "source")).toMatchObject({ legal: false, reason: "Pick a parameter at the other end." });
  });
  it("makes identical addCable commands from source-to-port and port-to-source", () => {
    const { song, a, b, source, entry } = fixture();
    const forward = connectionCommands(song, a, b), reverse = connectionCommands(song, b, a);
    expect(forward).toEqual(reverse); expect(forward).toEqual(addCable(song, source, entry));
  });
  for (const reverse of [false, true]) it(`submits exactly one envelope for ${reverse ? "port-to-source" : "source-to-port"}`, () => {
    const { song, a, b } = fixture(), store = createSynthStore(song);
    expect(connectEnds(store, reverse ? b : a, reverse ? a : b)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1); expect(store.getState().log).toHaveLength(1);
    expect(connectEnds(store, a, b)).toBe(false); expect(store.getState().notice).toMatch(/already drives/);
    expect(store.getState().log).toHaveLength(1);
    store.getState().undo(); expect(store.getState().song.connections).toEqual(song.connections);
  });
  it("connects every mark in one envelope and refuses a batch atomically", () => {
    const { song, entry, channel, source } = fixture(), store = createSynthStore(song);
    const pan = targetCatalog(song).find((e) => e.target.kind === "strip" && e.target.owner === channel.id && e.target.param === "pan")!;
    toggleMark(song, entry.target); toggleMark(song, pan.target);
    expect(marksOf(song)).toHaveLength(2);
    expect(store.getState().log).toHaveLength(0);
    expect(marksCommands(song, source).commands?.filter((c) => c.op === "add" && c.coll === "connections")).toHaveLength(2);
    expect(connectMarks(store, source)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1); expect(store.getState().log).toHaveLength(1);
    expect(store.getState().song.connections.length).toBe(song.connections.length + 2);
    expect(connectMarks(store, source)).toBe(false); expect(store.getState().log).toHaveLength(1);
    store.getState().undo(); expect(store.getState().song.connections).toEqual(song.connections);
    expect(marksCommands(song, source, [{ kind: "strip", owner: "missing", param: "pan" }])).toMatchObject({ problem: expect.any(String) });
  });
  for (const kind of ["lfo", "random"] as const) it(`creates ${kind} alone or with a picked parameter in one envelope`, () => {
    const { song, channel, b } = fixture();
    for (const picked of [undefined, b]) {
      const store = createSynthStore(song), result = newModulator(song, channel.id, kind, picked);
      expect(submit(store, result, "New source")).toBe(true);
      expect(store.getState().log).toHaveLength(1); expect(store.getState().undoStack).toHaveLength(1);
      expect(store.getState().song.channels.find((c) => c.id === channel.id)!.instrument!.nodes.at(-1)!.module.id).toBe(kind);
      expect(store.getState().song.connections.length).toBe(song.connections.length + Number(!!picked));
      store.getState().undo();
      expect(store.getState().song.connections).toEqual(song.connections);
      expect(store.getState().song.channels.find((c) => c.id === channel.id)!.instrument!.nodes).toEqual(channel.instrument!.nodes);
    }
    expect(newModulator(song, undefined, kind, b)).toMatchObject({ problem: expect.any(String) });
  });
  it("gets the channel from the focused frame and never guesses a track for the master", () => {
    const { song, channel } = fixture();
    const win = WindowState.parse({ id: "focused", type: "instrument", ref: { kind: "channel", id: channel.id }, x: 0, y: 0, w: 500, h: 400, z: 0 });
    expect(focusedChannel(song, [win], win.id)).toBe(channel.id);
    expect(focusedChannel(song, [win])).toBeUndefined();
    expect(focusedChannel(song, [{ ...win, ref: { kind: "node", address: { owner: { kind: "master" }, patch: "inserts", node: "fx" } } }], win.id)).toBeUndefined();
  });
});

describe("WM surfaces without a DOM", () => {
  it("registers W with the View menu independently of cable visibility", () => {
    expect(COMMANDS.find((c) => c.id === "cables.wire")).toEqual({ id: "cables.wire", label: "Wire", menu: "View", keys: "W" });
    expect(COMMANDS.find((c) => c.id === "view.cables")?.keys).toBe("C");
  });
  it("renders all source jacks grouped by track, including both XY axes", () => {
    const { song, channel } = fixture();
    const xy = { id: "xy1", type: "xy" as const, name: "XY", x: 0, y: 0, w: 1, h: 1, value: .5, value2: .5, latch: false };
    const next = { ...song, surface: { ...song.surface, controls: [...song.surface.controls, xy] } };
    const html = renderToStaticMarkup(<SourceShelf song={next} channel={channel.id} onNew={() => undefined} zIndex={10} />);
    for (const choice of cableSourceChoices(next)) expect(html).toContain(`data-port="${sourceAnchor(choice.source)}"`);
    expect(html).toContain('data-port-role="source"');
    expect(html).toContain("source:control:_:xy1/y");
    expect(html).toContain("New LFO"); expect(html).toContain("New Random"); expect(html).toContain(channel.name);
    expect(html).not.toContain("<select");
  });
  it("tags the parameter menu boundary so the whole control resolves its jack", () => {
    const { song, channel } = fixture(), store = createSynthStore(song);
    const adapter = studioBridge({ owner: { kind: "channel", id: channel.id }, patch: "instrument", node: channel.instrument!.nodes[0]!.id }, spec, { store, engine });
    const html = renderToStaticMarkup(<ParamMenu bridge={adapter.bridge} param="cutoff"><span>Control</span></ParamMenu>);
    expect(html).toContain(`data-param-port="${adapter.bridge.address}#cutoff"`); adapter.dispose();
  });
  it("offers mark and unmark without a song edit or undo step", async () => {
    const { song, channel, entry } = fixture(), store = createSynthStore(song);
    const adapter = studioBridge({ owner: { kind: "channel", id: channel.id }, patch: "instrument", node: channel.instrument!.nodes[0]!.id }, spec, { store, engine });
    expect(adapter.bridge.menu!.items("cutoff").find((i) => i.id === "mark")?.label).toBe("Mark for connection");
    expect(await adapter.bridge.menu!.run("cutoff", "mark")).toBe(true);
    expect(marksOf(song)).toEqual([entry.target]);
    expect(adapter.bridge.menu!.items("cutoff").find((i) => i.id === "mark")?.label).toBe("Unmark");
    expect(store.getState().undoStack).toHaveLength(0); expect(store.getState().log).toHaveLength(0);
    expect(await adapter.bridge.menu!.run("cutoff", "mark")).toBe(true); expect(marksOf(song)).toHaveLength(0);
    adapter.dispose();
  });
  it("renders the Cables marks section with no phone wiring host or key", () => {
    const win = WindowState.parse({ id: "cables", type: "cables", ref: { kind: "song" }, x: 0, y: 0, w: 640, h: 560, z: 0 });
    const html = renderToStaticMarkup(<CablesWindow window={win} />);
    expect(html).toContain("Marked parameters"); expect(html).toContain("Connect marks to…");
    expect(html).not.toContain('data-ctl="wire.toggle"'); expect(html).not.toContain("<select");
  });
});
