import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEnvelope, moduleSpec, type NodeAddress, type Song } from "@creation-studio/synth";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { parameterMenu, studioBridge } from "./pluginbridge.ts";
import { addModulatorCommands } from "./mods.ts";
import { addCable, targetCatalog } from "./bay.ts";
const spec = (id: string) => {
  const raw = JSON.parse(readFileSync(new URL(`../../../public/wam/${id}/descriptor.json`, import.meta.url), "utf8"));
  setModuleFacts(parseDescriptor(id, raw)); return moduleSpec(id, raw);
};
const engine = { live: () => undefined, touch: () => undefined, applied: async () => undefined, ready: () => false };
function fixture(kind: "instrument" | "insert" | "master" | "bus") {
  const store = createSynthStore(psyTemplate());
  const ch = store.getState().song.channels.find((c) => c.instrument?.nodes[0]?.module.id === "psybass")!;
  const s = spec(kind === "instrument" ? "psybass" : "eq3");
  const owner: NodeAddress["owner"] = kind === "master" ? { kind: "master" } : kind === "bus" ? { kind: "bus", id: store.getState().song.buses[0]!.id } : { kind: "channel", id: ch.id };
  const address: NodeAddress = { owner, patch: kind === "instrument" ? "instrument" : "inserts", node: kind === "instrument" ? ch.instrument!.nodes[0]!.id : "menu-fx" };
  if (kind !== "instrument") expect(store.getState().edit("insert", [{ op: "add_insert", owner, patch: "inserts", node: { id: address.node, module: { id: "eq3", version: s.version }, params: {} } }])).toBe(true);
  const param = kind === "instrument" ? "cutoff" : s.params.find((p) => p.caps.cablable)!.name;
  return { store, s, address, param, ch };
}
describe("parameter action menu", () => {
  for (const kind of ["instrument", "insert", "master", "bus"] as const) {
    it(`offers the correct actions for ${kind}`, () => {
      const { store, s, address, param } = fixture(kind);
      const menu = parameterMenu(store.getState().song, address, s, param);
      expect(menu.items.some((i) => i.id === "record-automation" && !i.disabled)).toBe(true);
      expect(menu.items.some((i) => i.id === "automate" && !i.disabled)).toBe(true);
      if (kind === "master" || kind === "bus") {
        expect(menu.items.some((i) => i.id === "new:lfo" && !i.disabled)).toBe(true);
        // Pending: coordinator (main session / Claude) must accept bus/master modulator owners in validate.ts.
        expect(menu.plan("new:lfo")).toMatchObject({ problem: expect.stringContaining("isn't in the song") });
      } else {
        expect(menu.items.filter((i) => i.group === "Connect to macro")).toHaveLength(4);
        expect(menu.items.filter((i) => i.group === "Modulate with…").map((i) => i.id)).toContain("new:random");
      }
    });
    it(`each enabled ${kind} song action makes exactly one valid envelope and undo step`, async () => {
      const f = fixture(kind), song = f.store.getState().song;
      const items = parameterMenu(song, f.address, f.s, f.param).items.filter((i) => !i.disabled && i.id !== "mark" && !i.id.startsWith("midi:") && i.id !== "record-automation" && !((kind === "bus" || kind === "master") && i.id.startsWith("new:")));
      for (const item of items) {
        const store = createSynthStore(structuredClone(song));
        const model = parameterMenu(store.getState().song, f.address, f.s, f.param);
        const commands = model.commands(item.id)!;
        expect(commands, item.id).toBeDefined();
        expect(() => applyEnvelope(song, { commands, baseRevision: song.revision, idempotencyKey: `test-menu-${item.id}` })).not.toThrow();
        const adapter = studioBridge(f.address, f.s, { store, engine });
        expect(await adapter.bridge.menu!.run(f.param, item.id), store.getState().error).toBe(true);
        expect(store.getState().undoStack, item.id).toHaveLength(1); expect(store.getState().log).toHaveLength(1);
        store.getState().undo(); expect(store.getState().song.connections).toEqual(song.connections);
        adapter.dispose();
      }
    });
  }
  it("connects an existing modulator, removes its cable and notifies the knob on both changes", async () => {
    const { store, s, address, param, ch } = fixture("instrument");
    store.getState().edit("LFO", addModulatorCommands(store.getState().song, ch.id, "lfo")!);
    const b = studioBridge(address, s, { store, engine });
    const heard: string[] = [], off = b.bridge.subscribe((ps) => heard.push(...ps));
    const item = b.bridge.menu!.items(param).find((i) => i.id.startsWith("mod:"))!;
    const baseline = store.getState().undoStack.length;
    expect(await b.bridge.menu!.run(param, item.id)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(baseline + 1);
    expect(b.bridge.get(param).modulation).toMatchObject({ cables: 1, range: expect.any(Array) }); expect(heard).toContain(param);
    const remove = b.bridge.menu!.items(param).find((i) => i.group === "Remove cables")!;
    heard.length = 0; expect(await b.bridge.menu!.run(param, remove.id)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(baseline + 2); expect(b.bridge.get(param).modulation).toBeUndefined(); expect(heard).toContain(param);
    off(); b.dispose();
  });
  it("places automation over selection, otherwise over the loop, flat at the current knob value", () => {
    const { store, s, address, param } = fixture("instrument"), song = store.getState().song;
    const block = song.lanes.flatMap((l) => l.blocks)[0]!;
    for (const selected of [[], [block.id]]) {
      const commands = parameterMenu(song, address, s, param, selected).commands("automate")!;
      const next = applyEnvelope(song, { commands, baseRevision: song.revision, idempotencyKey: `auto-test-${selected.length}` }).song;
      const shape = next.shapes.at(-1)!, pattern = next.patterns.find((p) => p.kind === "automation" && p.shape === shape.id)!;
      const placed = next.lanes.flatMap((l) => l.blocks).find((b) => b.pattern === pattern.id)!;
      expect(placed.start).toBe(selected.length ? block.start : song.loop.start);
      expect(placed.length).toBe(selected.length ? block.length : song.loop.end - song.loop.start);
      expect(shape.clock.kind).toBe("blocks"); expect(shape.layers[0]!.points[0]!.value).toBe(shape.layers[0]!.points[1]!.value);
    }
  });
  it("permits a channel modulator cable to a master insert through the bay", () => {
    const { store, address, param, ch } = fixture("master");
    store.getState().edit("LFO", addModulatorCommands(store.getState().song, ch.id, "lfo")!);
    const song: Song = store.getState().song;
    const entry = targetCatalog(song).find((e) => e.target.kind === "insert" && e.target.owner === "master" && e.target.node === address.node && e.target.param === param)!;
    const result = addCable(song, { kind: "modulator", channel: ch.id, ref: "lfo1" }, entry);
    expect(result.commands).toBeDefined(); expect(store.getState().edit("cross-owner cable", result.commands!)).toBe(true);
  });
});

for (const span of [0, 2048]) it(`DK5 automation clamps a ${span}-beat span for shape and block`, () => {
  const { store, s, address, param } = fixture("instrument");
  const song = { ...store.getState().song, loop: { enabled: false, start: 8, end: 8 + span } };
  const commands = parameterMenu(song, address, s, param).commands("automate")!;
  const next = applyEnvelope(song, { commands, baseRevision: song.revision, idempotencyKey: `clamp-span-${span}` }).song;
  const shape = next.shapes.at(-1)!;
  const pattern = next.patterns.find((p) => p.kind === "automation" && p.shape === shape.id)!;
  const block = next.lanes.flatMap((l) => l.blocks).find((b) => b.pattern === pattern.id)!;
  expect(shape.lengthBeats).toBe(span === 0 ? 0.25 : 1024);
  expect(block.length).toBe(shape.lengthBeats);
  expect(block.start).toBe(8);
});
it("DK5 returns the cable's specific duplicate refusal without adding undo", async () => {
  const { store, s, address, param } = fixture("instrument");
  const adapter = studioBridge(address, s, { store, engine });
  expect(await adapter.bridge.menu!.run(param, "macro:m1")).toBe(true);
  const before = store.getState().undoStack.length;
  const song = store.getState().song;
  const cable = song.connections.at(-1)!;
  const entry = targetCatalog(song).find((e) => JSON.stringify(e.target) === JSON.stringify(cable.target))!;
  const refused = addCable(song, cable.source, entry);
  expect(await adapter.bridge.menu!.run(param, "macro:m1")).toEqual({ problem: refused.problem });
  expect(store.getState().undoStack.length).toBe(before);
  adapter.dispose();
});
