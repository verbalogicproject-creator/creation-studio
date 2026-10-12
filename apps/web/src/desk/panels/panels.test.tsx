import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { applyCommands, Connection, Shape, WindowState } from "@creation-studio/synth";
import { bodyFor } from "../bodies.ts";
import { WINDOWS } from "../registry.ts";
import { cableSourceChoices, cableTargetAddress, macroColumns, shapeWindowRef } from "./model.ts";
import { CablesWindow, MacrosWindow, ModulatorsWindow, ShapeWindow } from "../windows/panels.tsx";
import { Choice } from "../editors/Choice.tsx";
import { CableContent } from "../../pages/Synth/parts/CableSheet.tsx";
import { ModulatorContent } from "../../pages/Synth/parts/ModulatorPanel.tsx";
import { ShapeContent } from "../../pages/Synth/parts/ShapeEditor.tsx";
import { addModulatorCommands, modulatorsOf } from "../../pages/Synth/mods.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";

const initial = synthStore.getState();
afterEach(() => synthStore.setState(initial, true));

const windowFor = (type: "modulators" | "macros" | "shape" | "cables") => WindowState.parse({
  id: `${type}-window`, type, x: 0, y: 0, w: 900, h: 560,
  ref: type === "shape" ? { kind: "shape", id: "missing-shape" } : { kind: "song" },
});

describe("desk panel windows", () => {
  it("registers and renders every panel against the template without a DOM or a native select", () => {
    synthStore.setState({ song: psyTemplate() });
    const cases = [
      ["modulators", ModulatorsWindow], ["macros", MacrosWindow], ["shape", ShapeWindow], ["cables", CablesWindow],
    ] as const;
    for (const [type, Body] of cases) {
      expect(bodyFor(type)).toBe(Body);
      expect(WINDOWS.find((window) => window.type === type)?.status).toBe("built");
      const markup = renderToStaticMarkup(<Body window={windowFor(type)} />);
      expect(markup).toContain(`desk-panel-${type}`);
      expect(markup).not.toContain("<select");
    }
  });

  it("uses a window-sized macro grid and exposes the available cable sources", () => {
    const song = psyTemplate();
    expect(macroColumns(0)).toBe(4);
    expect(macroColumns(608)).toBe(6);
    expect(macroColumns(2000)).toBe(8);
    expect(cableSourceChoices(song).map((choice) => choice.id)).toContain("song:beat");
  });

  it("replaces each active panel selector with the desk choice control", () => {
    const song = psyTemplate();
    const commands = addModulatorCommands(song, "bass", "envfollow")!;
    const modulated = applyCommands(song, commands).song;
    const modulator = modulatorsOf(modulated).find((candidate) => candidate.type === "envfollow")!;
    const shaped = { ...song, shapes: [Shape.parse({ id: "shape-one", name: "Shape one", lengthBeats: 4, grid: 0.25, clock: { kind: "song", mode: "loop", start: 0 }, layers: [{ id: "layer-one", points: [{ beat: 0, value: 0.5 }] }] })] };
    const cabled = { ...song, connections: [Connection.parse({ id: "cable-one", source: { kind: "song", ref: "beat" }, target: { kind: "strip", owner: "bass", param: "pan" }, min: -1, max: 1, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 0, on: true })] };
    const markup = renderToStaticMarkup(<><ModulatorContent channel={modulator.channel} node={modulator.node} given={modulated} Select={Choice} /><ShapeContent shapeId="shape-one" given={shaped} startTool="record" Select={Choice} /><CableContent sources={[{ kind: "song", ref: "beat" }]} given={cabled} Select={Choice} /></>);
    expect(markup).not.toContain("<select");
    expect(markup.match(/aria-haspopup="listbox"/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("panel window flows", () => {
  it("builds the shape reference as data before the workspace opens it", () => {
    expect(shapeWindowRef("breakdown-sweep")).toEqual({ kind: "shape", id: "breakdown-sweep" });
  });

  it("maps module cable targets to their plugin address and leaves non-module targets in the Cables window", () => {
    const song = psyTemplate();
    const channel = song.channels.find((candidate) => candidate.instrument !== undefined)!;
    const address = cableTargetAddress(song, { kind: "instrument", channel: channel.id, param: "cutoff" });
    expect(address).toMatchObject({ owner: { kind: "channel", id: channel.id }, patch: "instrument" });
    const insertOwner = song.channels.find((candidate) => candidate.inserts.nodes.length > 0);
    if (insertOwner !== undefined) {
      const node = insertOwner.inserts.nodes[0]!;
      expect(cableTargetAddress(song, { kind: "insert", owner: insertOwner.id, node: node.id, param: "mix" })).toEqual({ owner: { kind: "channel", id: insertOwner.id }, patch: "inserts", node: node.id });
    }
    expect(cableTargetAddress(song, { kind: "strip", owner: channel.id, param: "pan" })).toBeUndefined();
    expect(cableTargetAddress(song, { kind: "control", ref: "surface" })).toBeUndefined();
  });
});
