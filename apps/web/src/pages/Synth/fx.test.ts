// The Lite effects in the song: the template's set, "Add the Lite effects" as one undoable envelope,
// send on/off keeping the level, bypass, target ids and engine keys checked against the REAL compiler,
// and the EQ curve maths. No test here pins a measured number from a descriptor.
import { applyEnvelope, compileSong, Song, type ModuleInfo } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { eqCurve, eqPath, eqResponseDb, EQ_DEFAULTS } from "./eqcurve.ts";
import {
  DELAY_BUS,
  REVERB_BUS,
  busCommand,
  delaySyncName,
  duckCommand,
  insertBypassCommand,
  insertParamsCommand,
  lacksLiteEffects,
  liteEffectsCommands,
  sendCommand,
  withLiteEffects,
} from "./fx.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { engineKeyOf, paramValue, sendGainDb, targetExists, targetId, type ParamTarget } from "./params.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate, templateCommands } from "./template.ts";

// The compiler needs each module's inputs and outputs: read them from the shipped files.
const files = import.meta.glob("../../../public/wam/*/{descriptor,dsp-meta}.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
// A native module (the Drum Kit) has no dsp-meta.json: it takes no input and gives stereo out, as node/faust.ts says.
const byModule = new Map<string, { descriptor: Record<string, unknown>; meta?: { inputs: number; outputs: number } }>();
for (const [path, raw] of Object.entries(files)) {
  const [, id, file] = /wam\/([^/]+)\/(descriptor|dsp-meta)\.json$/.exec(path) as unknown as [string, string, string];
  const entry = byModule.get(id) ?? ({} as never);
  if (file === "descriptor") (entry as { descriptor: unknown }).descriptor = JSON.parse(raw);
  else (entry as { meta: unknown }).meta = JSON.parse(raw);
  byModule.set(id, entry);
}
// The panels load these when they open; the tests want the defaults known.
for (const [id, m] of byModule) setModuleFacts(parseDescriptor(id, m.descriptor));
const modules = new Map<string, ModuleInfo>(
  [...byModule].map(([id, m]) => [id, { type: id, instrument: !!m.descriptor.isInstrument, voices: (m.descriptor.faustMeta as { voices?: number } | undefined)?.voices ?? 0, inputs: m.meta?.inputs ?? 0, outputs: m.meta?.outputs ?? 2, native: m.descriptor.native as "sampler" | undefined, latencySamples: (m.descriptor.latency as number | undefined) ?? 0 }]),
);

/** The song as it was made before the Lite effects: no buses, no sends, no inserts, the old Zita on the master. */
function oldSong(): Song {
  const t = psyTemplate();
  return Song.parse({
    ...t,
    buses: [],
    channels: t.channels.map((c) => ({ ...c, sends: [], inserts: {} })),
    master: { inserts: { nodes: [{ id: "verb", module: { id: "zita", version: "0.1.0" }, state: { params: { wet: 0.12 }, data: {} } }] } },
  });
}
const send = (song: Song, ch: string, bus: string) => song.channels.find((c) => c.id === ch)!.sends.find((s) => s.bus === bus)!;
const apply = (song: Song, ...commands: Parameters<typeof applyEnvelope>[1]["commands"]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: "test-key-0001", commands });

describe("the template", () => {
  const t = psyTemplate();
  it("has a reverb return and a delay return with their effects", () => {
    expect(t.buses.map((b) => [b.id, b.kind, b.inserts.nodes[0]!.module.id])).toEqual([[REVERB_BUS, "return", "zita"], [DELAY_BUS, "return", "delay"]]);
    expect(t.buses[0]!.inserts.nodes[0]!.state.params.wet).toBe(1);
  });
  it("gives every channel a send to each return, off, at -12 dB, and an EQ", () => {
    for (const c of t.channels) {
      expect(c.sends.map((s) => [s.bus, s.levelDb, s.on])).toEqual([[REVERB_BUS, -12, false], [DELAY_BUS, -12, false]]);
      expect(c.inserts.nodes.filter((n) => n.module.id === "eq3")).toHaveLength(1);
    }
  });
  it("has a bypassed compressor on the bass only, a limiter on the master, and still ducks the bass from the kick", () => {
    const bass = t.channels.find((c) => c.id === "bass")!;
    expect(bass.inserts.nodes.map((n) => [n.module.id, n.bypass])).toEqual([["eq3", false], ["comp", true]]);
    expect(t.channels.find((c) => c.id === "kick")!.inserts.nodes.map((n) => n.module.id)).toEqual(["eq3"]);
    expect(t.master.inserts.nodes.map((n) => n.module.id)).toEqual(["limiter"]);
    expect(bass.duckFrom?.channel).toBe("kick");
  });
  it("is what the first-run commands build on an empty song, and needs nothing more", () => {
    expect(templateCommands(t).filter((c) => c.op === "add" && c.coll === "buses")).toHaveLength(2);
    expect(lacksLiteEffects(t)).toBe(false);
    expect(liteEffectsCommands(t)).toEqual([]);
  });
});

describe("Add the Lite effects", () => {
  it("is missing from an old song and is added as ONE envelope that equals the template's set", () => {
    const old = oldSong();
    expect(lacksLiteEffects(old)).toBe(true);
    const commands = liteEffectsCommands(old);
    expect(commands.length).toBeGreaterThan(0);
    const result = apply(old, ...commands);
    const want = withLiteEffects(old);
    expect(result.song.buses).toEqual(want.buses);
    expect(result.song.channels).toEqual(want.channels);
    expect(result.song.master.inserts).toEqual(want.master.inserts);
    // The old master reverb is kept; the limiter is added beside it.
    expect(result.song.master.inserts.nodes.map((n) => n.module.id)).toEqual(["zita", "limiter"]);
    expect(lacksLiteEffects(result.song)).toBe(false);
  });
  it("undoes in one step: the inverse restores the old song exactly", () => {
    const old = oldSong();
    const result = apply(old, ...liteEffectsCommands(old));
    const undone = applyEnvelope(result.song, { baseRevision: result.song.revision, idempotencyKey: "test-key-0002", commands: result.inverse });
    const strip = (s: Song) => ({ ...s, revision: 0, updated: "" });
    expect(strip(undone.song)).toEqual(strip(old));
  });
  it("through the store it is one edit and one undo step", () => {
    const store = createSynthStore(oldSong());
    expect(store.getState().edit("Add the Lite effects", liteEffectsCommands(store.getState().song))).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().song.buses).toHaveLength(2);
    store.getState().undo();
    expect(store.getState().song.buses).toHaveLength(0);
  });
});

describe("sends, duck, bypass, buses", () => {
  const t = psyTemplate();
  it("a send switched off keeps its level, and on restores it", () => {
    const on = apply(t, sendCommand(t, "bass", REVERB_BUS, { levelDb: -9, on: true })!).song;
    expect(send(on, "bass", REVERB_BUS)).toMatchObject({ levelDb: -9, on: true });
    const off = apply(on, sendCommand(on, "bass", REVERB_BUS, { on: false })!).song;
    expect(send(off, "bass", REVERB_BUS)).toMatchObject({ levelDb: -9, on: false });
    const back = apply(off, sendCommand(off, "bass", REVERB_BUS, { on: true })!).song;
    expect(send(back, "bass", REVERB_BUS).levelDb).toBe(-9);
    // What the engine gets: silence when off, level + fader when on (the compiler's rule).
    const target: ParamTarget = { kind: "send", channel: "bass", bus: REVERB_BUS, param: "gainDb" };
    expect(paramValue(off, target)).toBe(-96);
    expect(paramValue(back, target)).toBe(-9 + back.channels.find((c) => c.id === "bass")!.volDb);
    expect(sendGainDb(-3, { levelDb: -12, pre: true, on: true })).toBe(-12);
    expect(sendCommand(t, "bass", "nope", { on: true })).toBeUndefined();
  });
  it("bypass keeps the node and its values; a bypassed insert has no engine unit", () => {
    const eqUp = apply(t, insertParamsCommand(t, { kind: "channel", id: "bass" }, "comp", { threshold: -24 })!).song;
    const bypassed = eqUp.channels.find((c) => c.id === "bass")!.inserts.nodes.find((n) => n.id === "comp")!;
    expect(bypassed.state.params.threshold).toBe(-24);
    expect(bypassed.bypass).toBe(true);
    const target: ParamTarget = { kind: "insert", owner: "bass", node: "comp", param: "threshold" };
    expect(targetExists(eqUp, target)).toBe(false);
    const used = apply(eqUp, insertBypassCommand(eqUp, { kind: "channel", id: "bass" }, "comp", false)!).song;
    expect(targetExists(used, target)).toBe(true);
    expect(paramValue(used, target)).toBe(-24);
    expect(insertBypassCommand(t, { kind: "channel", id: "kick" }, "comp", true)).toBeUndefined();
  });
  it("an insert on a bus and on the master is edited through the same helper", () => {
    const bus = apply(t, insertParamsCommand(t, { kind: "bus", id: REVERB_BUS }, "zita", { rt60_mid: 4 })!).song;
    expect(paramValue(bus, { kind: "insert", owner: REVERB_BUS, node: "zita", param: "rt60_mid" })).toBe(4);
    const master = apply(t, insertParamsCommand(t, { kind: "master", id: "master" }, "limiter", { ceiling: -3 })!).song;
    expect(paramValue(master, { kind: "insert", owner: "master", node: "limiter", param: "ceiling" })).toBe(-3);
    expect(busCommand(t, "nope", { volDb: 0 })).toBeUndefined();
    expect(paramValue(apply(t, busCommand(t, REVERB_BUS, { volDb: -4 })!).song, { kind: "bus", bus: REVERB_BUS, param: "gainDb" })).toBe(-4);
  });
  it("the duck's depth is one command; there is no flag, so off is depth 0", () => {
    const off = apply(t, duckCommand(t, "bass", { depthDb: 0 })!).song;
    expect(off.channels.find((c) => c.id === "bass")!.duckFrom).toMatchObject({ channel: "kick", depthDb: 0 });
    expect(duckCommand(t, "kick", { depthDb: 3 })).toBeUndefined();
  });
  it("names the delay note values", () => {
    expect(delaySyncName(4)).toBe("1/8 dotted");
    expect(delaySyncName(0)).toBe("Free (ms)");
    expect(delaySyncName(99)).toBe("—");
  });
});

describe("target ids and engine keys, against the real compiler", () => {
  const song = psyTemplate();
  // The compiler leaves a bypassed node out, so compile a song with the comp in use as well.
  const inUse = apply(song, insertBypassCommand(song, { kind: "channel", id: "bass" }, "comp", false)!).song;
  const compiled = compileSong(inUse, modules);
  const unitKeys = new Set(compiled.program.units.map((u) => ("key" in u ? u.key : undefined)).filter((k): k is string => k !== undefined));

  /** Every target the page can make for this song. */
  function allTargets(s: Song): ParamTarget[] {
    const out: ParamTarget[] = [];
    const inserts = (owner: string, patch: Song["master"]["inserts"]) => {
      for (const n of patch.nodes) for (const p of byModule.get(n.module.id)!.descriptor.parameters as { name: string; type: string }[]) if (p.type === "hslider") out.push({ kind: "insert", owner, node: n.id, param: p.name });
    };
    for (const c of s.channels) {
      out.push({ kind: "strip", channel: c.id, param: "gainDb" }, { kind: "strip", channel: c.id, param: "pan" }, { kind: "strip", channel: c.id, param: "mute" });
      for (const x of c.sends) out.push({ kind: "send", channel: c.id, bus: x.bus, param: "gainDb" });
      inserts(c.id, c.inserts);
    }
    for (const b of s.buses) {
      out.push({ kind: "bus", bus: b.id, param: "gainDb" }, { kind: "bus", bus: b.id, param: "pan" }, { kind: "bus", bus: b.id, param: "mute" });
      inserts(b.id, b.inserts);
    }
    out.push({ kind: "master", param: "gainDb" });
    inserts("master", s.master.inserts);
    return out;
  }

  it("gives every target an engine unit that the compiled program really has", () => {
    const targets = allTargets(inUse);
    expect(targets.length).toBeGreaterThan(40);
    for (const t of targets) {
      const key = engineKeyOf(t, compiled);
      expect(key, targetId(t)).toBeDefined();
      expect(unitKeys.has(key!), `${targetId(t)} -> ${key}`).toBe(true);
      expect(targetExists(inUse, t), targetId(t)).toBe(true);
      expect(paramValue(inUse, t), targetId(t)).toBeTypeOf("number");
    }
  });
  it("target ids are unique", () => {
    const ids = allTargets(inUse).map(targetId);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("a bypassed comp has no unit in the program, and targetExists says so", () => {
    const withoutComp = compileSong(song, modules);
    const keys = new Set(withoutComp.program.units.map((u) => ("key" in u ? u.key : undefined)));
    expect(keys.has("bass/comp")).toBe(false);
    expect(targetExists(song, { kind: "insert", owner: "bass", node: "comp", param: "mix" })).toBe(false);
    expect(keys.has("bass/eq")).toBe(true);
  });
  it("insert parameters exist on the module (unknown names are not made up)", () => {
    for (const t of allTargets(inUse)) {
      if (t.kind !== "insert") continue;
      const node = (t.owner === "master" ? inUse.master.inserts : (inUse.channels.find((c) => c.id === t.owner) ?? inUse.buses.find((b) => b.id === t.owner))!.inserts).nodes.find((n) => n.id === t.node)!;
      const names = (byModule.get(node.module.id)!.descriptor.parameters as { name: string }[]).map((p) => p.name);
      expect(names).toContain(t.param);
    }
  });
  it("the meter parameters of the descriptors are read as meters, never as knobs", () => {
    setModuleFacts(parseDescriptor("comp", byModule.get("comp")!.descriptor));
    const comp = parseDescriptor("comp", byModule.get("comp")!.descriptor);
    expect(comp.parameters.find((p) => p.name === "reduction")!.type).toBe("meter");
    expect(comp.cpuPerInstance).toBeTypeOf("number");
    expect(comp.cpuPerVoice).toBeUndefined();
  });
});

describe("the EQ curve", () => {
  it("is flat at 0 dB with flat gains", () => {
    for (const p of eqCurve(EQ_DEFAULTS)) expect(Math.abs(p.db)).toBeLessThan(1e-6);
  });
  it("a boosted mid peaks at its own gain at its centre and leaves the ends alone", () => {
    const p = { ...EQ_DEFAULTS, mid_gain: 6 };
    expect(eqResponseDb(p, 1000)).toBeCloseTo(6, 1);
    expect(Math.abs(eqResponseDb(p, 20))).toBeLessThan(0.5);
    expect(Math.abs(eqResponseDb(p, 20000))).toBeLessThan(0.5);
  });
  it("shelves lift their side and leave the far side alone, and cuts go the other way", () => {
    const low = { ...EQ_DEFAULTS, low_gain: 9 };
    expect(eqResponseDb(low, 25)).toBeGreaterThan(8);
    expect(Math.abs(eqResponseDb(low, 5000))).toBeLessThan(0.5);
    const high = { ...EQ_DEFAULTS, high_gain: -9 };
    expect(eqResponseDb(high, 16000)).toBeLessThan(-8);
    expect(Math.abs(eqResponseDb(high, 200))).toBeLessThan(0.5);
  });
  it("draws a path across the box with 0 dB in the middle", () => {
    const d = eqPath(EQ_DEFAULTS, 100, 40, 5);
    expect(d.startsWith("M0.0 20.0")).toBe(true);
    expect(d.split("L")).toHaveLength(5);
  });
});
