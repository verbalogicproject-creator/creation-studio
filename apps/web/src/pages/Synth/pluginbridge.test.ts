// The studio adapter passes the ParamBridge contract on the real song store and real descriptors, for an insert, a master
// insert and an instrument; the engine is a recorder (the page's audio needs a browser).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { moduleSpec, Song, canvasStructureKey, type ModulePreset, type NodeAddress } from "@creation-studio/synth";
import { bridgeContract } from "@creation-studio/plugin-ui";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { headNode, type ParamTarget } from "./params.ts";
import { studioBridge, engineTargetOf, type BridgeEngine } from "./pluginbridge.ts";
import { clearLastTouched, useLastTouched } from "./lasttouched.ts";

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
  it("makes Chain Canvas macro knobs last-touched targets through the shared bridge", () => {
    const { store, s, address } = withInsert("chaincanvas"), b = studioBridge(address, s, { store, engine: recorder().engine });
    clearLastTouched();
    const gesture = b.bridge.begin(["macro1"]);
    expect(useLastTouched.getState().target).toEqual({ kind: "param", ...address, param: "macro1" });
    gesture.cancel(); b.dispose(); clearLastTouched();
  });
  it("owns insert taps, maps their address and frees every reader on disposal", () => {
    const { store, s, address } = withInsert("proeq");
    const rec = recorder(), stop = vi.fn(), legacyStop = vi.fn();
    const tap = vi.fn((_key: string, _side: "pre" | "post") => ({ read: () => new Float32Array([1]), stop }));
    const spectrum = vi.fn(() => ({ read: () => new Float32Array([2]), stop: legacyStop }));
    const masterSpectrum = vi.fn(() => ({ read: () => new Float32Array([3]), stop: legacyStop }));
    const b = studioBridge(address, s, { store, engine: { ...rec.engine, tap, spectrum, masterSpectrum } });
    const pre = b.bridge.analysis!.tap!("pre")!, post = b.bridge.analysis!.tap!("post")!;
    expect(tap.mock.calls).toEqual([[`${address.owner.kind === "channel" ? address.owner.id : "master"}/fx1`, "pre"], [`${address.owner.kind === "channel" ? address.owner.id : "master"}/fx1`, "post"]]);
    expect(b.bridge.analysis!.watch()!.read()).toEqual(new Float32Array([2]));
    expect(b.bridge.analysis!.watch("master")!.read()).toEqual(new Float32Array([3]));
    pre.stop(); pre.stop();
    b.dispose(); b.dispose();
    post.stop();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(legacyStop).toHaveBeenCalledTimes(2);
    expect(post.read()).toBeUndefined();
    expect(b.bridge.analysis!.tap!("pre")).toBeUndefined();
    expect(b.bridge.analysis!.watch()).toBeUndefined();
  });

  for (const module of ["proeq", "profilter", "procomp", "comp", "blend"]) {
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
    expect(bridge.get(p.name).modulation).toMatchObject({ cables: 1, range: expect.any(Array) });
    off(); dispose();
  });

  it("reads uncabled compressor meters, refuses meter writes and stops polling on dispose", async () => {
    const { store, s, address } = withInsert("procomp");
    const rec = recorder();
    const owner = address.owner.kind === "channel" ? address.owner.id : "master";
    for (const [p, v] of Object.entries({ reduction: 0.5, input_level: 0.8, output_level: 0.4, key_on: 1 })) rec.applied.set(`${owner}/fx1#${p}`, v);
    const read = vi.spyOn(rec.engine, "applied");
    const b = studioBridge(address, s, { store, engine: rec.engine, pollMs: 5 });
    const off = b.bridge.subscribe(() => undefined);
    await new Promise((r) => setTimeout(r, 30));
    expect(b.bridge.get("reduction").applied).toBe(0.5);
    expect(b.bridge.get("input_level").applied).toBe(0.8);
    expect(b.bridge.get("key_on").applied).toBe(1);
    expect(await b.bridge.set("reduction", 0.9)).toBe(true);
    expect(rec.live).toHaveLength(0);
    expect(store.getState().song.channels[0]!.inserts.nodes.find((n) => n.id === "fx1")!.state.params.reduction).toBeUndefined();
    off(); b.dispose();
    const calls = read.mock.calls.length;
    await new Promise((r) => setTimeout(r, 20));
    expect(read.mock.calls.length).toBe(calls);
  });

  it("applies the factory bass duck and its Kick key as one undo step", () => {
    const { store, s, address, baseline } = withInsert("procomp", { kind: "channel", id: "bass" });
    const preset = JSON.parse(readFileSync(new URL("../../../public/presets/procomp/bass-sidechain-duck.json", import.meta.url), "utf8")) as ModulePreset;
    const b = studioBridge(address, s, { store, engine: recorder().engine, presets: () => [preset] });
    expect(b.bridge.presets.apply(preset.id)).toBe(true);
    expect(store.getState().undoStack.length).toBe(baseline + 1);
    expect(store.getState().song.channels.find((c) => c.id === "bass")!.inserts.nodes.find((n) => n.id === "fx1")!.key).toEqual({ from: { kind: "channel", id: "kick" }, tap: "pre" });
    store.getState().undo();
    expect(store.getState().song.channels.find((c) => c.id === "bass")!.inserts.nodes.find((n) => n.id === "fx1")!.key).toBeUndefined();
    b.dispose();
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

describe("preset library writes with injected fetch", () => {
  it("saves current effect parameters and data, renames and deletes through module routes", async () => {
    const { store, s, address } = withInsert("comp");
    const calls: { url: string; method: string; body: any }[] = [];
    const request: typeof fetch = async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: String(url), method: init!.method!, body });
      return Response.json(init?.method === "POST" ? { preset: { ...body, schemaVersion: 1, id: "user-save", origin: "user", created: "2026-10-12" } } : {});
    };
    const b = studioBridge(address, s, { store, engine: recorder().engine, fetch: request });
    await b.bridge.set("threshold", -30);
    const before = store.getState().undoStack.length;
    const saved = await b.bridge.presets.save!("  My comp  ", ["warm"]);
    expect(saved).toMatchObject({ id: "user-save", name: "My comp", origin: "user", tags: ["warm"] });
    expect(calls[0]).toEqual({ url: "/api/module-presets", method: "POST", body: { name: "My comp", tags: ["warm"], module: { id: "comp", version: s.version }, params: { threshold: -30 }, data: {} } });
    const { ModulePreset } = await import("@creation-studio/synth");
    expect(ModulePreset.safeParse({ ...calls[0]!.body, id: "user-save", origin: "user", created: "2026-10-12" }).success).toBe(true);
    expect(await b.bridge.presets.rename!(saved.id, "Renamed")).toBe(true);
    expect(b.bridge.presets.list()[0]?.name).toBe("Renamed");
    expect(await b.bridge.presets.remove!(saved.id)).toBe(true);
    expect(b.bridge.presets.list()).toEqual([]);
    expect(calls.slice(1)).toEqual([{ url: "/api/module-presets/comp/user-save", method: "PATCH", body: { name: "Renamed" } }, { url: "/api/module-presets/comp/user-save", method: "DELETE", body: undefined }]);
    expect(store.getState().undoStack.length).toBe(before);
    b.dispose();
  });

  it("saves a channel Sound with its track and uses the existing Sound rename route", async () => {
    const store = createSynthStore(psyTemplate());
    const ch = store.getState().song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
    const s = spec("psybass");
    const address: NodeAddress = { owner: { kind: "channel", id: ch.id }, patch: "instrument", node: headNode(ch)!.id };
    const calls: { url: string; method: string; body: any }[] = [];
    const request: typeof fetch = async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: String(url), method: init!.method!, body });
      return Response.json(init?.method === "POST" ? { sound: { ...body, schemaVersion: 1, id: "user-bass", origin: "user", created: "2026-10-12" } } : {});
    };
    const b = studioBridge(address, s, { store, engine: recorder().engine, fetch: request });
    const saved = await b.bridge.presets.save!("My rolling", ["bass", "tight"]);
    const { soundFromChannel } = await import("./sounds.ts");
    const { Sound } = await import("@creation-studio/synth");
    expect(calls[0]).toEqual({ url: "/api/sounds", method: "POST", body: soundFromChannel(store.getState().song, ch.id, { name: "My rolling", tags: ["bass", "tight"], withEffects: true }) });
    expect(Sound.safeParse({ ...calls[0]!.body, schemaVersion: 1, id: "user-bass", origin: "user", created: "2026-10-12" }).success).toBe(true);
    expect(saved.id).toBe("sound:user-bass");
    expect(b.bridge.presets.apply(saved.id)).toBe(true);
    await b.bridge.presets.rename!(saved.id, "Rolling copy");
    await b.bridge.presets.remove!(saved.id);
    expect(calls.slice(1).map(({ url, method }) => ({ url, method }))).toEqual([{ url: "/api/sounds/user-bass", method: "PUT" }, { url: "/api/sounds/user-bass", method: "DELETE" }]);
    b.dispose();
  });

  it("rejects invalid inputs and factory edits without fetching, and reports network failures", async () => {
    const { store, s, address } = withInsert("comp");
    let calls = 0;
    const b = studioBridge(address, s, { store, engine: recorder().engine, presets: () => [{ schemaVersion: 1, id: "factory", name: "Factory", module: { id: s.id, version: s.version }, params: {}, tags: [], origin: "factory", created: "2026-10-12" }], fetch: async () => { calls++; throw new Error("offline"); } });
    await expect(b.bridge.presets.save!(" ", [])).rejects.toThrow("1 to 60");
    await expect(b.bridge.presets.save!("a".repeat(61), [])).rejects.toThrow("1 to 60");
    await expect(b.bridge.presets.save!("Valid", ["invalid"])).rejects.toThrow("tags");
    expect(await b.bridge.presets.rename!("factory", "New")).toBe(false);
    expect(await b.bridge.presets.remove!("factory")).toBe(false);
    expect(calls).toBe(0);
    await expect(b.bridge.presets.save!("Valid", [])).rejects.toThrow("Could not reach");
    b.dispose();
  });

  it("reloads the library after each successful write", async () => {
    const { store, s, address } = withInsert("comp");
    let reloads = 0;
    const preset: ModulePreset = { schemaVersion: 1, id: "user-reloaded", name: "Saved", module: { id: s.id, version: s.version }, params: {}, tags: [], origin: "user", created: "2026-10-12" };
    const b = studioBridge(address, s, { store, engine: recorder().engine, fetch: async () => Response.json({ preset }), reloadPresets: async () => { reloads++; return { presets: [preset], sounds: [] }; } });
    const saved = await b.bridge.presets.save!("Saved", []);
    expect(b.bridge.presets.list().map((p) => p.id)).toContain(saved.id);
    expect(reloads).toBe(1);
    b.dispose();
  });
});

describe("DK4 review fixes", () => {
  it("a disposed bridge cancels its open gestures: the engine returns to the base and touch is balanced", () => {
    const store = createSynthStore(psyTemplate());
    const s = spec("comp");
    expect(store.getState().edit("add", [{ op: "add_insert", owner: { kind: "channel", id: "bass" }, patch: "inserts", node: { id: "fx1", module: { id: "comp", version: s.version }, params: {} } }])).toBe(true);
    const rec = recorder();
    const b = studioBridge({ owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "fx1" }, s, { store, engine: rec.engine });
    const p = s.params.find((x) => x.caps.editable && x.control === "continuous")!;
    const g = b.bridge.begin([p.name]);
    g.set(p.name, p.max);
    expect(rec.touching()).toBe(1);
    b.dispose();
    expect(rec.touching()).toBe(0);
    expect(rec.live.at(-1)?.value).toBe(p.default);
  });
});

describe("Psy FX sequencer bridge", () => {
  it("uses saved data timing when params are missing, and persists a move back to defaults", async () => {
    const { addTrackCommands } = await import("./addtrack.ts");
    const store = createSynthStore(psyTemplate());
    store.getState().edit("Psy FX", addTrackCommands(store.getState().song, "psyfx")!);
    const channel = store.getState().song.channels.at(-1)!, instrument = structuredClone(channel.instrument)!;
    instrument.nodes[0]!.state.data.seq = { steps: 64, rate: "1/8", swing: 0.5 };
    store.getState().edit("saved pattern", [{ op: "update", coll: "channels", id: channel.id, patch: { instrument } }]);
    const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: instrument.nodes[0]!.id };
    const b = studioBridge(address, spec("psyfx"), { store, engine: recorder().engine });
    expect(b.bridge.get("seq_steps").base).toBe(64);
    expect(b.bridge.get("seq_rate").base).toBe(1);
    expect(b.bridge.get("seq_swing").base).toBe(0.5);
    const before = store.getState().undoStack.length;
    expect(b.bridge.set("seq_steps", 16)).toBe(true);
    expect(store.getState().undoStack.length).toBe(before + 1);
    expect(b.bridge.context!.seq!().steps).toBe(16);
    b.dispose();
  });
  it("stores seq and timing in one undo step, exposes a detached read-only context and follows undo/redo", async () => {
    const { addTrackCommands } = await import("./addtrack.ts");
    const store = createSynthStore(psyTemplate());
    expect(store.getState().edit("Psy FX", addTrackCommands(store.getState().song, "psyfx")!)).toBe(true);
    const channel = store.getState().song.channels.at(-1)!, node = headNode(channel)!;
    const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: node.id };
    const b = studioBridge(address, spec("psyfx"), { store, engine: recorder().engine });
    const baseline = store.getState().undoStack.length;
    let changes = 0;
    const off = b.bridge.context!.subscribe(() => changes++);
    const pattern = { steps: 32, rate: "1/8T", swing: 0.4, lanes: { pitch: [12, -7], gate: [1, 0], prob: [1, 0.5], filter: [0.8], fx: [0.3] } };
    expect(b.bridge.action!("seq", pattern)).toBe(true);
    expect(store.getState().undoStack.length).toBe(baseline + 1);
    const current = headNode(store.getState().song.channels.at(-1)!)!;
    expect(current.state.data.seq).toMatchObject({ steps: 32, rate: "1/8T", swing: 0.4 });
    expect(current.state.params).toMatchObject({ seq_steps: 32, seq_rate: 3, seq_swing: 0.4 });
    const view = b.bridge.context!.seq!();
    expect(view.lanes.pitch.slice(0, 2)).toEqual([12, -7]);
    expect(Object.isFrozen(view)).toBe(true); expect(Object.isFrozen(view.lanes.pitch)).toBe(true);
    pattern.lanes.pitch[0] = 20;
    expect(b.bridge.context!.seq!().lanes.pitch[0]).toBe(12);
    expect(changes).toBe(1);
    store.getState().undo(); expect(b.bridge.context!.seq!().lanes.gate.every((x) => x === 0)).toBe(true);
    store.getState().redo(); expect(b.bridge.context!.seq!().steps).toBe(32); expect(changes).toBe(3);
    const before = store.getState().undoStack.length;
    expect(b.bridge.action!("seq", { rate: "bad" })).toBe(false);
    expect(store.getState().undoStack.length).toBe(before);
    off(); b.dispose();
  });
});
it("WT3 exposes read-only frames and a string table pick as one undoable data action", async () => {
  const song = psyTemplate(), s = spec("wavetable");
  const channel = song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  const node = headNode(channel)!; node.module = { id: "wavetable", version: s.version }; node.state = { params: {}, data: {} };
  const store = createSynthStore(song), address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: node.id };
  const b = studioBridge(address, s, { store, engine: recorder().engine, fetch: (async () => Response.json({ tables: [] })) as typeof fetch });
  const table = b.bridge.table!; let changes = 0;
  const off = table.subscribe(() => { changes++; });
  try {
    expect(table.frames(1)).toHaveLength(32); expect(table.name(1)).toBe("Analog");
    const baseline = store.getState().undoStack.length;
    expect(await b.bridge.action("table", { osc: 2, ref: "factory:sine" })).toBe(true);
    expect(store.getState().undoStack.length).toBe(baseline + 1);
    expect(table.frames(2)).toHaveLength(1); expect(table.name(1)).toBe("Analog"); expect(table.name(2)).toBe("Sine");
    expect(changes).toBeGreaterThan(0);
    store.getState().undo(); expect(table.name(2)).toBe("Analog");
    expect(await b.bridge.action("table", { osc: 1, ref: "factory:missing" })).toBe(false);
    expect(await b.bridge.action("table", { osc: 3, ref: "factory:sine" })).toBe(false);
  } finally { off(); b.dispose(); }
});

it("WT3 polls native matrix targets, refreshes their range during edits and removes applied read-back when a slot is off", async () => {
  const song = psyTemplate(), s = spec("wavetable");
  const channel = song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  const node = headNode(channel)!; node.module = { id: "wavetable", version: s.version };
  node.state = { params: { osc1_pos: 0.5, mod1_source: 2, mod1_target: 1, mod1_depth: 0.2 }, data: {} };
  const store = createSynthStore(song), rec = recorder();
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: node.id };
  rec.applied.set(`${channel.id}/${node.id}#osc1_pos`, 0.65);
  const b = studioBridge(address, s, { store, engine: rec.engine, pollMs: 5 });
  const changed: string[] = []; const off = b.bridge.subscribe((names) => changed.push(...names));
  try {
    await vi.waitFor(() => expect(b.bridge.get("osc1_pos").applied).toBe(0.65));
    expect(b.bridge.get("osc1_pos").modulation).toEqual({ cables: 1, range: [0.3, 0.7] });
    const g = b.bridge.begin(["mod1_depth"]); g.set("mod1_depth", -0.1);
    expect(b.bridge.get("osc1_pos").modulation).toEqual({ cables: 1, range: [0.4, 0.6] });
    g.cancel(); expect(b.bridge.get("osc1_pos").modulation?.range).toEqual([0.3, 0.7]);
    await b.bridge.set("mod1_source", 0);
    expect(b.bridge.get("osc1_pos").modulation).toBeUndefined(); expect(b.bridge.get("osc1_pos").applied).toBeUndefined();
    expect(changed).toContain("osc1_pos");
  } finally { off(); b.dispose(); }
});


it("FX3 reads the host tempo at the audible beat without an edit", () => {
  const song = psyTemplate(); song.tempo = [{ beat: 0, bpm: 130 }, { beat: 4, bpm: 150 }];
  const channel = song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  const store = createSynthStore(song), engine = recorder().engine; let beat = 0; engine.beat = () => beat;
  const b = studioBridge({ owner: { kind: "channel", id: channel.id }, patch: "instrument", node: headNode(channel)!.id }, spec("psybass"), { store, engine });
  try {
    expect(b.bridge.context!.tempo!()).toBe(130); beat = 4; expect(b.bridge.context!.tempo!()).toBe(150);
    expect(store.getState().undoStack).toHaveLength(0);
  } finally { b.dispose(); }
});

it("voice subscriptions bind the instrument key, share one feed, and release capture at close or adapter disposal", () => {
  vi.useFakeTimers();
  const song = psyTemplate(), s = spec("wavetable");
  const channel = song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  const node = headNode(channel)!; node.module = { id: "wavetable", version: s.version }; node.state = { params: {}, data: {} };
  const store = createSynthStore(song), rec = recorder();
  let ready = false; rec.engine.ready = () => ready;
  const stop = vi.fn(), read = vi.fn(() => undefined), open = vi.fn(() => ({ read, stop })); rec.engine.voice = open;
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: node.id };
  const b = studioBridge(address, s, { store, engine: rec.engine });
  try {
    expect(open).not.toHaveBeenCalled();
    const offA = b.bridge.voice!.subscribe(() => {}), offB = b.bridge.voice!.subscribe(() => {});
    vi.advanceTimersByTime(34); expect(open).not.toHaveBeenCalled();
    ready = true; vi.advanceTimersByTime(100);
    expect(open).toHaveBeenCalledExactlyOnceWith(`${channel.id}/${node.id}`);
    offA(); expect(stop).not.toHaveBeenCalled(); offB(); expect(stop).toHaveBeenCalledTimes(1);
    b.bridge.voice!.subscribe(() => {}); vi.advanceTimersByTime(34); expect(open).toHaveBeenCalledTimes(2);
    b.dispose(); expect(stop).toHaveBeenCalledTimes(2);
  } finally { b.dispose(); vi.useRealTimers(); }
});

it("W3 creates a multi-port slot 16 route in one envelope, follows undo and polls source meters", async () => {
  const song = psyTemplate(), s = spec("wavetable");
  const channel = song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  const node = headNode(channel)!; node.module = { id: "wavetable", version: s.version }; node.state = { params: {}, data: {} };
  const store = createSynthStore(song), rec = recorder();
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: node.id };
  rec.applied.set(`${channel.id}/${node.id}#mod_value_velocity`, .8);
  rec.applied.set(`${channel.id}/${node.id}#osc1_pos`, .6);
  const b = studioBridge(address, s, { store, engine: rec.engine, pollMs: 5 }), changed: string[] = [];
  const off = b.bridge.subscribe((names) => changed.push(...names));
  try {
    const before = store.getState().undoStack.length;
    const values = { mod16_source: 4, mod16_target: 1, mod16_depth: .5, mod16_curve: .6, mod16_bipolar: 0, mod16_aux_source: 0, mod16_aux_depth: 1, mod16_bypass: 0 };
    const gesture = b.bridge.begin(Object.keys(values));
    for (const [param, value] of Object.entries(values)) gesture.set(param, value);
    expect(await gesture.commit(), store.getState().error).toBe(true);
    expect(store.getState().undoStack.length).toBe(before + 1);
    for (const [param, value] of Object.entries(values)) expect(b.bridge.get(param).base).toBe(value);
    expect(changed).toContain("osc1_pos"); expect(b.bridge.get("osc1_pos").modulation?.cables).toBe(1);
    await vi.waitFor(() => expect(b.bridge.get("mod_value_velocity").applied).toBe(.8));
    await vi.waitFor(() => expect(b.bridge.get("osc1_pos").applied).toBe(.6));
    await b.bridge.set("mod_value_velocity", 1); expect(b.bridge.get("mod_value_velocity").base).toBe(0);
    store.getState().undo(); expect(b.bridge.get("mod16_source").base).toBe(0); expect(b.bridge.get("osc1_pos").modulation).toBeUndefined();
    store.getState().redo(); expect(b.bridge.get("mod16_curve").base).toBe(.6);
    const cancel = b.bridge.begin(["mod16_depth", "mod16_aux_depth"]); cancel.set("mod16_depth", -.4); cancel.set("mod16_aux_depth", .2); cancel.cancel();
    expect(b.bridge.get("mod16_depth").base).toBe(.5); expect(store.getState().undoStack.length).toBe(before + 1);
  } finally { off(); b.dispose(); }
});

describe("hybrid canvas bridge targets", () => {
  const graph = { nodes: [{ id: "x", module: { id: "utility", version: "0.1.0" }, state: { params: {} } }], edges: [
    { id: "i", kind: "audio", from: { node: "in", port: "out" }, to: { node: "x", port: "in" } },
    { id: "o", kind: "audio", from: { node: "x", port: "out" }, to: { node: "out", port: "in" } },
    { id: "f", kind: "audio", from: { node: "x", port: "out" }, to: { node: "x", port: "in" }, delaySamples: 1, gain: 0.5 },
  ] };
  const address: NodeAddress = { owner: { kind: "channel", id: "lead" }, patch: "inserts", canvas: "cc", node: "x" };
  const song = () => Song.parse({ schemaVersion: 2, id: "s", title: "s", created: "x", updated: "x", channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [{ id: "cc", module: { id: "chaincanvas", version: "0.1.0" }, state: { data: { graph } } }] } }] });
  it("keeps the canvas address when an inner effect becomes last touched", () => {
    const store = createSynthStore(song()), b = studioBridge(address, spec("utility"), { store, engine: recorder().engine });
    clearLastTouched();
    const gesture = b.bridge.begin(["gain"]);
    expect(useLastTouched.getState().target).toEqual({ kind: "param", ...address, param: "gain" });
    gesture.cancel(); b.dispose(); clearLastTouched();
  });
  it("uses native parameter names for an inline node and prefixed names for a ready loop", () => {
    const s = song();
    expect(engineTargetOf(s, address, "gain")).toEqual({ key: "lead/cc:x", target: { kind: "insert", owner: "lead", node: "cc:x", param: "gain" } });
    const key = (JSON.parse(canvasStructureKey({ graph })) as string[])[0]!;
    s.channels[0]!.inserts.nodes[0]!.state.data.compiled = { loops: { [key]: "a".repeat(64) } };
    expect(engineTargetOf(s, address, "gain")).toEqual({ key: "lead/cc:loop:1:x", target: { kind: "insert", owner: "lead", node: "cc:loop:1:x", param: "x/gain" } });
  });
});
