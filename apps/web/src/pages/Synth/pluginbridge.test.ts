// The studio adapter passes the ParamBridge contract on the real song store and real descriptors, for an insert, a master
// insert and an instrument; the engine is a recorder (the page's audio needs a browser).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { moduleSpec, type ModulePreset, type NodeAddress } from "@creation-studio/synth";
import { bridgeContract } from "@creation-studio/plugin-ui";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { headNode, type ParamTarget } from "./params.ts";
import { studioBridge, type BridgeEngine } from "./pluginbridge.ts";

const spec = (id: string) => moduleSpec(id, JSON.parse(readFileSync(new URL(`../../../public/wam/${id}/descriptor.json`, import.meta.url), "utf8")));

function recorder() {
  const live: { target: ParamTarget; value: number }[] = [];
  let touching = 0;
  const applied = new Map<string, number>();
  const engine: BridgeEngine = { live: (target, value) => live.push({ target, value }), touch: (a) => { touching += a ? 1 : -1; }, applied: async (k, p) => applied.get(`${k}#${p}`), ready: () => true };
  return { engine, live, touching: () => touching, applied };
}

function withInsert(module: string, owner: NodeAddress["owner"] = { kind: "channel", id: psyTemplate().channels[0]!.id }) {
  const store = createSynthStore(psyTemplate());
  const s = spec(module);
  expect(store.getState().edit("add", [{ op: "add_insert", owner, patch: "inserts", node: { id: "fx1", module: { id: module, version: s.version }, params: {} } }])).toBe(true);
  const address: NodeAddress = { owner, patch: "inserts", node: "fx1" };
  const baseline = store.getState().undoStack.length;
  return { store, s, address, baseline };
}

describe("studioBridge", () => {
  for (const module of ["proeq", "profilter", "comp", "blend"]) {
    it(`passes the contract on a channel insert (${module})`, async () => {
      const fails = await bridgeContract(() => {
        const { store, s, address, baseline } = withInsert(module);
        const b = studioBridge(address, s, { store, engine: recorder().engine });
        return { bridge: b.bridge, undoSteps: () => store.getState().undoStack.length - baseline, moveApplied: b.moveApplied };
      });
      expect(fails).toEqual([]);
    });
  }

  it("passes the contract on a master insert", async () => {
    const fails = await bridgeContract(() => {
      const { store, s, address, baseline } = withInsert("eq3", { kind: "master" });
      const b = studioBridge(address, s, { store, engine: recorder().engine });
      return { bridge: b.bridge, undoSteps: () => store.getState().undoStack.length - baseline, moveApplied: b.moveApplied };
    });
    expect(fails).toEqual([]);
  });

  it("passes the contract on an instrument whose parameter starts at its default", async () => {
    const fails = await bridgeContract(() => {
      const store = createSynthStore(psyTemplate());
      const channel = store.getState().song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
      const s = spec("psybass");
      const node = headNode(channel)!;
      // The contract moves the first editable continuous parameter from its default: reset it so the template's sound does not matter.
      const first = s.params.find((p) => p.caps.editable && p.control === "continuous")!;
      const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: node.id };
      store.getState().edit("reset", [{ op: "set_params", address, params: { [first.name]: first.default } }]);
      const baseline = store.getState().undoStack.length;
      const b = studioBridge(address, s, { store, engine: recorder().engine });
      return { bridge: b.bridge, undoSteps: () => store.getState().undoStack.length - baseline, moveApplied: b.moveApplied };
    });
    expect(fails).toEqual([]);
  });

  it("moves the engine during a gesture, puts it back on cancel, and balances touch", () => {
    const { store, s, address } = withInsert("proeq");
    const rec = recorder();
    const { bridge } = studioBridge(address, s, { store, engine: rec.engine });
    const p = s.params.find((x) => x.caps.editable && x.control === "continuous")!;
    const g = bridge.begin([p.name]);
    g.set(p.name, p.max);
    expect(rec.live.at(-1)).toEqual({ target: { kind: "insert", owner: address.owner.kind === "channel" ? address.owner.id : "master", node: "fx1", param: p.name }, value: p.max });
    expect(rec.touching()).toBe(1);
    g.cancel();
    expect(rec.live.at(-1)?.value).toBe(p.default);
    expect(rec.touching()).toBe(0);
    expect(store.getState().song.revision).toBeGreaterThan(0);
  });

  it("hears undo as a change, and clamps a gesture to the parameter's range", async () => {
    const { store, s, address } = withInsert("comp");
    const { bridge } = studioBridge(address, s, { store, engine: recorder().engine });
    const p = s.params.find((x) => x.caps.editable && x.control === "continuous")!;
    await bridge.set(p.name, p.max + 1000);
    expect(bridge.get(p.name).base).toBe(p.max);
    const heard: string[] = [];
    bridge.subscribe((c) => heard.push(...c));
    store.getState().undo();
    expect(heard).toContain(p.name);
    expect(bridge.get(p.name).base).toBe(p.default);
  });

  it("reads back cabled values only, and reports the cable count", async () => {
    const { store, s, address } = withInsert("proeq");
    const rec = recorder();
    const p = s.params.find((x) => x.caps.cablable)!;
    const owner = address.owner.kind === "channel" ? address.owner.id : "master";
    expect(store.getState().edit("lfo", [
      { op: "add", coll: "connections", item: { id: "c1", source: { kind: "song", ref: "beat" }, target: { kind: "insert", owner, node: "fx1", param: p.name }, min: p.min, max: p.max } },
    ])).toBe(true);
    rec.applied.set(`${owner}/fx1#${p.name}`, 123);
    const { bridge, dispose } = studioBridge(address, s, { store, engine: rec.engine, pollMs: 5 });
    const off = bridge.subscribe(() => undefined);
    await new Promise((r) => setTimeout(r, 30));
    expect(bridge.get(p.name).applied).toBe(123);
    expect(bridge.get(p.name).modulation).toEqual({ cables: 1 });
    off(); dispose();
  });

  it("applies a preset as one undo step and refuses a newer major version", () => {
    const { store, s, address } = withInsert("comp");
    const p = s.params.find((x) => x.caps.editable && x.control === "continuous")!;
    const preset = (id: string, version: string): ModulePreset => ({ schemaVersion: 1, id, name: id, module: { id: "comp", version }, params: { [p.name]: p.max }, tags: [], origin: "factory", created: "2026-10-11" });
    const { bridge } = studioBridge(address, s, { store, engine: recorder().engine, presets: () => [preset("hard", s.version), preset("future", "99.0.0")] });
    expect(bridge.presets.list().map((x) => x.id)).toEqual(["hard", "future"]);
    const before = store.getState().undoStack.length;
    expect(bridge.presets.apply("future")).toBe(false);
    expect(bridge.presets.apply("hard")).toBe(true);
    expect(store.getState().undoStack.length).toBe(before + 1);
    expect(bridge.get(p.name).base).toBe(p.max);
  });

  it("A/B recall is one undo step", async () => {
    const { store, s, address } = withInsert("comp");
    const p = s.params.find((x) => x.caps.editable && x.control === "continuous")!;
    const { bridge } = studioBridge(address, s, { store, engine: recorder().engine });
    bridge.presets.ab("store-a");
    await bridge.set(p.name, p.max);
    const before = store.getState().undoStack.length;
    bridge.presets.ab("recall-a");
    expect(store.getState().undoStack.length).toBe(before + 1);
    expect(bridge.get(p.name).base).toBe(p.default);
  });
});

describe("Sounds on an instrument's preset strip", () => {
  it("lists the instrument's Sounds beside its presets and applies one as one apply_sound step", async () => {
    const store = createSynthStore(psyTemplate());
    const channel = store.getState().song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
    const s = spec("psybass");
    const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: headNode(channel)!.id };
    const sound = { schemaVersion: 1, id: "deep", name: "Deep", module: { id: "psybass", version: s.version }, params: { cutoff: 120 }, tags: ["bass"], origin: "factory", created: "2026-10-12" } as never;
    const { bridge } = studioBridge(address, s, { store, engine: recorder().engine, sounds: () => [sound] });
    expect(bridge.capabilities.presets).toBe(true);
    expect(bridge.presets.list().map((p) => p.name)).toEqual(["Deep"]);
    const before = store.getState().undoStack.length;
    expect(bridge.presets.apply("sound:deep")).toBe(true);
    expect(store.getState().undoStack.length).toBe(before + 1);
    expect(bridge.get("cutoff").base).toBe(120);
  });
});
