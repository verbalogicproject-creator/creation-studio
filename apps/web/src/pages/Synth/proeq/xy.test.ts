import { describe, expect, it } from "vitest";
import { applyCommands } from "@creation-studio/synth";
import raw from "../../../../public/wam/proeq/descriptor.json?raw";
import { bayOf, targetCatalog } from "../bay.ts";
import { addHqFx } from "../hqfx.ts";
import { parseDescriptor, setModuleFacts } from "../modules.ts";
import { createSynthStore } from "../store.ts";
import { psyTemplate } from "../template.ts";
import { connectXyToBand } from "./xy.ts";

setModuleFacts(parseDescriptor("proeq", JSON.parse(raw)));
describe("Pro EQ XY recipe", () => {
  for (const owner of [{ kind: "channel", id: "bass" }, { kind: "bus", id: "verb" }, { kind: "master", id: "master" }] as const) {
    it(`adds a pad and two cables with one undo on ${owner.kind}`, () => {
      let song = psyTemplate();
      song = applyCommands(song, addHqFx(song, owner, "proeq")!.commands).song;
      const patch = owner.kind === "master" ? song.master.inserts : owner.kind === "channel" ? song.channels.find(c => c.id === owner.id)!.inserts : song.buses.find(b => b.id === owner.id)!.inserts;
      patch.nodes.find(n => n.id === "proeq")!.state.params = { b3_on: 1, b3_freq: 3200, b3_gain: -4 };
      const store = createSynthStore(song), result = connectXyToBand(song, owner.id, "proeq", 3);
      if ("problem" in result) throw Error(result.problem);
      expect(store.getState().edit("XY band", result.commands)).toBe(true);
      const after = store.getState().song;
      expect(after.surface.controls).toHaveLength(song.surface.controls.length + 1);
      const cables = after.connections.filter(c => c.source.kind === "control" && c.source.ref === result.control);
      expect(cables).toHaveLength(2);
      expect(cables.map(c => c.target.kind === "insert" && c.target.param)).toEqual(["b3_freq", "b3_gain"]);
      const driven = [...bayOf(after).driven.values()];
      expect(driven.some(d => Math.abs(d.value - 3200) < .1)).toBe(true);
      expect(driven.some(d => Math.abs(d.value + 4) < .01)).toBe(true);
      const moved = applyCommands(after, [{ op: "update", coll: "surface/controls", id: result.control, patch: { value: 1, value2: 1 } }]).song;
      expect([...bayOf(moved).driven.values()].some(d => d.value > 3200)).toBe(true);
      expect([...bayOf(moved).driven.values()].some(d => d.value > -4)).toBe(true);
      expect(store.getState().undoStack).toHaveLength(1);
      store.getState().undo();
      expect(store.getState().song.connections).toEqual(song.connections);
      expect(store.getState().song.surface).toEqual(song.surface);
      expect(connectXyToBand(after, owner.id, "proeq", 3)).toHaveProperty("problem");
      const e = targetCatalog(after).find(e => e.target.kind === "insert" && e.target.owner === owner.id && e.target.param === "b3_freq")!;
      expect(`${e.group} · ${e.label}`).toContain("Band 3 · Freq");
    });
  }
});
