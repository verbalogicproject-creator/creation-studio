// The modulation recorder: thinning, nothing written while recording, one envelope per control in one undo step, and the replace-the-range rule.
import { beforeEach, describe, expect, it } from "vitest";
import { curveAt, type Song } from "@creation-studio/synth";
import { useAudio } from "./audio.ts";
import { macroSource } from "./macros.ts";
import { MODREC_STEP, createModTake, finishModRec, isModArmed, modRecCapture, modRecRelease, resetModRec, toggleModRec, useModRec } from "./modrec.ts";
import { synthStore } from "./store.ts";
import { addControl } from "./surface.ts";
import { psyTemplate } from "./template.ts";

const m1 = macroSource("bass", "m1"), m2 = macroSource("bass", "m2");
const song = () => synthStore.getState().song;
const play = (on: boolean) => useAudio.setState({ playing: on });
const envelopes = (s: Song, ref: string) => s.connections.filter((c) => c.source.kind === "shape" && c.target.kind === "macro" && c.target.ref === ref);
const shapeOf = (s: Song, cableIndex: number, ref: string) => s.shapes.find((x) => x.id === (envelopes(s, ref)[cableIndex]!.source as { ref: string }).ref)!;

beforeEach(() => {
  resetModRec(); play(false);
  synthStore.getState().loadSong(psyTemplate(), { sync: "memory" });
});

describe("thinning", () => {
  it("keeps at most one point per 1/64 beat and drops value changes under the tolerance", () => {
    const t = createModTake();
    for (let i = 0; i <= 640; i++) t.add(i / 640, i / 640); // 640 samples in one beat
    const take = t.finish()!;
    expect(take.samples.length).toBeLessThanOrEqual(Math.floor(1 / MODREC_STEP) + 2);
    for (let i = 1; i < take.samples.length - 1; i++) expect(take.samples[i]!.beat - take.samples[i - 1]!.beat).toBeGreaterThanOrEqual(MODREC_STEP - 1e-9);
    const flat = createModTake();
    for (let i = 0; i < 100; i++) flat.add(i * 0.1, 0.5 + (i % 2) * 0.001);
    expect(flat.count).toBe(1);
    expect(flat.finish()!.samples.at(-1)!.beat).toBeCloseTo(9.9); // the line still ends where the hand did
  });
  it("marks a loop wrap and keeps the samples in performance order", () => {
    const t = createModTake();
    t.add(3.9, 0.2, true); t.add(4, 0.4, true); t.add(0, 0.9, true); t.add(0.5, 0.1, true);
    const take = t.finish()!;
    expect(take.wrapped).toBe(true);
    expect(take.samples.map((s) => s.beat)).toEqual([3.9, 4, 0, 0.5]);
  });
});

describe("recording a macro", () => {
  it("writes nothing while recording, nothing when not armed or not playing, and one undoable envelope on stop", () => {
    expect(isModArmed(m1)).toBe(false);
    play(true);
    modRecCapture(m1, 0.5, 1); // not armed: ignored
    expect(toggleModRec(m1)).toBe(true);
    expect(useModRec.getState().armed).toHaveLength(1);
    play(false);
    modRecCapture(m1, 0.5, 1); // not playing: ignored
    play(true);
    const before = song(), undo = synthStore.getState().undoStack.length;
    for (let i = 0; i <= 8; i++) modRecCapture(m1, i / 8, 1 + i * 0.25);
    modRecRelease(m1, 3.5);
    expect(song()).toBe(before);
    expect(synthStore.getState().undoStack).toHaveLength(undo);
    expect(useModRec.getState().recording).toBe(true);
    play(false);
    expect(synthStore.getState().undoStack).toHaveLength(undo + 1);
    const s = song();
    expect(envelopes(s, "m1")).toHaveLength(1);
    expect(envelopes(s, "m1")[0]!.mode).toBe("set");
    const shape = shapeOf(s, 0, "m1");
    expect(shape.clock.kind).toBe("blocks");
    expect(s.lanes.some((l) => l.blocks.some((b) => b.start === 1))).toBe(true);
    expect(curveAt(shape.layers[0]!.points, 0, shape.lengthBeats, false)).toBeCloseTo(0, 2);
    expect(curveAt(shape.layers[0]!.points, 2, shape.lengthBeats, false)).toBeCloseTo(1, 2);
    synthStore.getState().undo();
    expect(song().shapes).toHaveLength(before.shapes.length);
    expect(song().connections).toHaveLength(before.connections.length);
  });
  it("makes one envelope per control, all in ONE undo step, and a surface control is recordable", () => {
    const added = addControl(song(), "slider", 4);
    expect(synthStore.getState().edit("Add slider", added.commands!)).toBe(true);
    const fader = { kind: "control" as const, ref: added.id! };
    expect(toggleModRec(m1) && toggleModRec(m2) && toggleModRec(fader)).toBe(true);
    const undo = synthStore.getState().undoStack.length;
    play(true);
    for (const [src, v] of [[m1, 0.2], [m2, 0.6], [fader, 0.9]] as const) { modRecCapture(src, v, 2); modRecCapture(src, v / 2, 3); }
    play(false);
    expect(synthStore.getState().undoStack).toHaveLength(undo + 1);
    const s = song();
    expect(envelopes(s, "m1")).toHaveLength(1);
    expect(envelopes(s, "m2")).toHaveLength(1);
    expect(s.connections.filter((c) => c.source.kind === "shape" && c.target.kind === "control" && c.target.ref === added.id)).toHaveLength(1);
    expect(s.shapes.length).toBe(3);
  });
  it("cannot arm an XY pad", () => {
    const added = addControl(song(), "xy", 4);
    synthStore.getState().edit("Add xy", added.commands!);
    expect(toggleModRec({ kind: "control", ref: added.id! })).toBe(false);
    expect(useModRec.getState().armed).toHaveLength(0);
  });
  it("recording over a take replaces only the recorded range", () => {
    toggleModRec(m1);
    play(true);
    for (let i = 0; i <= 16; i++) modRecCapture(m1, 0.2, 1 + i * 0.5); // beats 1 to 9, flat 0.2
    play(false);
    const first = song();
    const shape = shapeOf(first, 0, "m1");
    const start = first.lanes.flatMap((l) => l.blocks).find((b) => b.pattern && first.patterns.find((p) => p.id === b.pattern && p.kind === "automation" && p.shape === shape.id))!.start;
    play(true);
    for (let i = 0; i <= 4; i++) modRecCapture(m1, 0.9, 4 + i * 0.5); // beats 4 to 6 at 0.9
    play(false);
    const s = song();
    expect(s.shapes).toHaveLength(first.shapes.length);
    expect(envelopes(s, "m1")).toHaveLength(1);
    const pts = shapeOf(s, 0, "m1").layers[0]!.points;
    const at = (beat: number) => curveAt(pts, beat - start, shape.lengthBeats, false);
    expect(at(2)).toBeCloseTo(0.2, 2);
    expect(at(5)).toBeCloseTo(0.9, 2);
    expect(at(8)).toBeCloseTo(0.2, 2);
  });
  it("disarming drops a take that was not written", () => {
    toggleModRec(m1);
    play(true);
    modRecCapture(m1, 0.5, 1); modRecCapture(m1, 0.8, 2);
    toggleModRec(m1);
    play(false);
    expect(song().shapes).toHaveLength(0);
  });
  it("is a no-op with nothing recorded", () => {
    toggleModRec(m1);
    expect(finishModRec()).toBe(false);
  });
});
