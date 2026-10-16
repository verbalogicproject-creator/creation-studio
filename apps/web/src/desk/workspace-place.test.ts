import { describe, expect, it } from "vitest";
import { createWorkspaceStore } from "./workspace.ts";

const rig = () => createWorkspaceStore({ getItem: () => null, setItem: () => undefined });
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const openFrom = (opener: { x: number; y: number; w: number; h: number }) => {
  const store = rig(), s = store.getState();
  s.switchSong("a"); s.setBench({ w: 1920, h: 1080 });
  const roll = s.open("roll", { kind: "pattern", id: "p" }); s.geometry(roll, opener);
  const rolled = store.getState().windows.find((w) => w.id === roll)!;
  const face = s.open("instrument", { kind: "channel", id: "bass" });
  return { store, rolled, face: store.getState().windows.find((w) => w.id === face)! };
};
describe("an instrument opens beside its editor, never over it", () => {
  it("from a roll at the left edge", () => {
    const { rolled, face } = openFrom({ x: 0, y: 0, w: 700, h: 500 });
    expect(overlap(rolled, face)).toBe(false);
    expect(face.x).toBeGreaterThanOrEqual(rolled.x + rolled.w);
  });
  it("from a roll filling the left half", () => {
    const { rolled, face } = openFrom({ x: 0, y: 0, w: 960, h: 1080 });
    expect(overlap(rolled, face)).toBe(false);
  });
  it("goes below when the right side is too narrow, and face-fit growth never pushes it back over", () => {
    const { store, rolled, face } = openFrom({ x: 500, y: 0, w: 1420, h: 400 });
    expect(overlap(rolled, face)).toBe(false);
    expect(face.y).toBeGreaterThanOrEqual(rolled.y + rolled.h);
    store.getState().geometry(face.id, { x: face.x, y: face.y, w: face.w, h: face.h + 900 });
    const grown = store.getState().windows.find((w) => w.id === face.id)!;
    expect(overlap(rolled, grown)).toBe(false);
  });
});
