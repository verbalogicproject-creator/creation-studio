import { describe, expect, it } from "vitest";
import { applyCommands } from "@creation-studio/synth";
import raw from "../../../../public/wam/profilter/descriptor.json?raw";
import { bayOf, targetCatalog } from "../bay.ts";
import { addHqFx, HQ_FX, hqFxLabel } from "../hqfx.ts";
import { parseDescriptor, setModuleFacts } from "../modules.ts";
import { createSynthStore } from "../store.ts";
import { psyTemplate } from "../template.ts";
import { createPointGesture, type Pos } from "./gesture.ts";
import { curve, freqAt, fromParams, resoAt, typeAllowed, xAt, yOfReso } from "./model.ts";
import { connectXyToFilter } from "./xy.ts";

setModuleFacts(parseDescriptor("profilter", JSON.parse(raw)));

describe("Pro Filter model", () => {
  it("is the second high-quality FX", () => {
    expect(HQ_FX).toEqual(["proeq", "profilter", "procomp"]);
    expect(hqFxLabel("profilter")).toBe("Pro Filter");
  });
  it("reads params with the descriptor defaults and keeps Notch and Peak Clean only", () => {
    expect(fromParams({}, { cutoff: 1000 }).cutoff).toBe(1000);
    expect(fromParams({ character: 1, type: 9, slope: 0 })).toMatchObject({ character: 1, type: 7, slope: 0 });
    expect([0, 1, 2, 3, 4].map((t) => typeAllowed(1, t))).toEqual([true, true, true, false, false]);
    expect([0, 1, 2, 3, 4].every((t) => typeAllowed(0, t))).toBe(true);
  });
  it("maps the cutoff and resonance axes both ways", () => {
    for (const f of [20, 100, 1000, 20000]) expect(freqAt(xAt(f, 360), 360)).toBeCloseTo(f, 6);
    for (const r of [0, 0.3, 1]) expect(resoAt(yOfReso(r, 190), 190)).toBeCloseTo(r, 9);
  });
  it("draws a low-pass that is flat below the cutoff, falls above it, and shows the Ladder small-signal curve", () => {
    for (const character of [0, 1]) {
      const c = curve(fromParams({ character, type: 0, cutoff: 1000, reso: 0.2, slope: 1 }), 48000);
      const at = (hz: number) => c.reduce((best, p) => Math.abs(Math.log(20 * (22000 / 20) ** p.x / hz)) < Math.abs(Math.log(20 * (22000 / 20) ** best.x / hz)) ? p : best).db;
      expect(at(50)).toBeGreaterThan(-3);
      expect(at(8000)).toBeLessThan(-20);
    }
  });
});

describe("Pro Filter point gesture", () => {
  const fixture = () => {
    const commits: [Pos, Pos][] = [], previews: Pos[] = [], restores: Pos[] = [];
    const g = createPointGesture({ width: 360, height: 190 }, { preview: (p) => previews.push(p), commit: (a, b) => commits.push([a, b]), restore: (p) => restores.push(p) });
    return { g, commits, previews, restores, start: { cutoff: 1000, reso: 0.2 } };
  };
  it("previews many moves and writes exactly once", () => {
    const f = fixture();
    f.g.down(1, { x: 100, y: 100 }, f.start);
    for (let x = 110; x <= 170; x += 10) f.g.move(1, { x, y: 60 });
    f.g.up(1); f.g.up(1);
    expect(f.commits).toHaveLength(1);
    expect(f.previews.length).toBe(7);
    expect(f.commits[0]![1].cutoff).toBeGreaterThan(1000);
    expect(f.commits[0]![1].reso).toBeGreaterThan(0.2);
  });
  it("cancel restores and commits nothing; a still tap commits nothing", () => {
    const f = fixture();
    f.g.down(1, { x: 100, y: 100 }, f.start); f.g.move(1, { x: 200, y: 20 }); f.g.cancel();
    expect(f.restores).toEqual([f.start]); expect(f.commits).toHaveLength(0);
    f.g.down(2, { x: 100, y: 100 }, f.start); f.g.up(2);
    expect(f.commits).toHaveLength(0);
  });
  it("a second finger makes the drag ten times finer", () => {
    const f = fixture();
    f.g.down(1, { x: 100, y: 100 }, f.start); f.g.down(2, { x: 200, y: 100 });
    f.g.move(1, { x: 120, y: 100 });
    expect(xAt(f.previews.at(-1)!.cutoff, 360) - xAt(1000, 360)).toBeCloseTo(2, 2);
  });
});

describe("Pro Filter XY recipe", () => {
  for (const owner of [{ kind: "channel", id: "bass" }, { kind: "bus", id: "verb" }, { kind: "master", id: "master" }] as const) {
    it(`adds a pad and two cables (X cutoff, Y resonance) with one undo on ${owner.kind}`, () => {
      let song = psyTemplate();
      song = applyCommands(song, addHqFx(song, owner, "profilter")!.commands).song;
      const patch = owner.kind === "master" ? song.master.inserts : owner.kind === "channel" ? song.channels.find(c => c.id === owner.id)!.inserts : song.buses.find(b => b.id === owner.id)!.inserts;
      patch.nodes.find(n => n.id === "profilter")!.state.params = { cutoff: 900, reso: 0.4 };
      const store = createSynthStore(song), result = connectXyToFilter(song, owner.id, "profilter");
      if ("problem" in result) throw Error(result.problem);
      expect(store.getState().edit("XY filter", result.commands)).toBe(true);
      const after = store.getState().song;
      const cables = after.connections.filter(c => c.source.kind === "control" && c.source.ref === result.control);
      expect(cables.map(c => c.target.kind === "insert" && c.target.param)).toEqual(["cutoff", "reso"]);
      expect(cables[0]!.source).not.toHaveProperty("axis");
      expect(cables[1]!.source).toMatchObject({ axis: "y" });
      const driven = [...bayOf(after).driven.values()];
      expect(driven.some(d => Math.abs(d.value - 900) < 1)).toBe(true);
      expect(driven.some(d => Math.abs(d.value - 0.4) < 0.01)).toBe(true);
      const moved = applyCommands(after, [{ op: "update", coll: "surface/controls", id: result.control, patch: { value: 1, value2: 1 } }]).song;
      expect([...bayOf(moved).driven.values()].some(d => d.value > 900)).toBe(true);
      expect(store.getState().undoStack).toHaveLength(1);
      store.getState().undo();
      expect(store.getState().song.connections).toEqual(song.connections);
      expect(store.getState().song.surface).toEqual(song.surface);
      expect(connectXyToFilter(after, owner.id, "profilter")).toHaveProperty("problem");
      const e = targetCatalog(after).find(e => e.target.kind === "insert" && e.target.owner === owner.id && e.target.param === "cutoff")!;
      expect(e.label).toContain("Pro Filter");
    });
  }
});
