import { describe, expect, it } from "vitest";
import { applyCommands, curveAt } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { createSynthStore } from "../../pages/Synth/store.ts";
import { ControllerRecorder } from "./cc-record.ts";
const target = { kind: "strip" as const, owner: "bass", param: "pan" as const };
describe("controller ride recording", () => {
  it("returns one envelope with one shape per touched target and one undo step", () => {
    const song = psyTemplate(), recorder = new ControllerRecorder(), volume = { ...target, param: "volDb" as const };
    recorder.add(song, target, -0.5, 1); recorder.add(song, target, 0.5, 2);
    recorder.add(song, volume, -24, 1); recorder.add(song, volume, -6, 2);
    const take = recorder.stop(song, 3), store = createSynthStore(song);
    expect(take.label).toBe("Record controller moves"); expect(store.getState().edit(take.label, take.commands)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1); expect(store.getState().song.shapes).toHaveLength(song.shapes.length + 2);
    expect(store.getState().song.shapes.at(-2)?.name).toBe(`${song.channels.find((c) => c.id === "bass")!.name} pan recorded`);
    expect(store.getState().song.patterns.filter((p) => p.kind === "automation")).toHaveLength(2);
    store.getState().undo(); expect(store.getState().song.shapes).toEqual(song.shapes);
  });
  it("punches only the recorded range of existing automation", () => {
    const song = psyTemplate(), first = new ControllerRecorder();
    first.add(song, target, -0.8, 0); first.add(song, target, 0.8, 8);
    const recorded = applyCommands(song, first.stop(song, 8).commands).song;
    const points = recorded.shapes.at(-1)!.layers[0]!.points, before = curveAt(points, 1, 8, false);
    const punch = new ControllerRecorder(); punch.add(recorded, target, 0.1, 3); punch.add(recorded, target, 0.2, 4);
    const edited = applyCommands(recorded, punch.stop(recorded, 4).commands).song;
    expect(edited.shapes).toHaveLength(recorded.shapes.length);
    expect(curveAt(edited.shapes.at(-1)!.layers[0]!.points, 1, 8, false)).toBeCloseTo(before);
    expect(curveAt(edited.shapes.at(-1)!.layers[0]!.points, 3.5, 8, false)).not.toBeCloseTo(curveAt(points, 3.5, 8, false));
  });
});
