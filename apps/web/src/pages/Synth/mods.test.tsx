// Modulators on screen: which the song has, the commands (add, set, follow, remove), the strip and the panel as markup, the live trace. The engine applies the cables.
import { applyEnvelope, type Command, type Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import envRaw from "../../../public/wam/envfollow/descriptor.json?raw";
import lfoRaw from "../../../public/wam/lfo/descriptor.json?raw";
import randomRaw from "../../../public/wam/random/descriptor.json?raw";
import { addCable, sourceName } from "./bay.ts";
import { MOD_ITEMS, MOD_KINDS, MOD_SYNC_NAMES, LFO_SHAPE_NAMES, TRACE_LENGTH, addModulatorCommands, followedChannel, modParamsCommand, modSourceCommand, modulatorSource, modulatorsOf, pushTrace, removeModulatorCommands, tracePoints } from "./mods.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { MacrosView } from "./parts/MacrosView.tsx";
import { ModulatorContent, ModulatorStrip } from "./parts/ModulatorPanel.tsx";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

for (const [id, raw] of [["lfo", lfoRaw], ["envfollow", envRaw], ["random", randomRaw]] as const) setModuleFacts(parseDescriptor(id, JSON.parse(raw)));
let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `mod-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const t = psyTemplate();
const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const tag = (m: string, ctl: string) => {
  const at = m.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
};
const withMod = (type: "lfo" | "envfollow" | "random" = "lfo", channel = "bass", base: Song = t): Song => apply(base, ...addModulatorCommands(base, channel, type)!).song;
const CUTOFF = { name: "cutoff", address: "cutoff", type: "slider" as const, min: 40, max: 8000, default: 300, step: undefined, unit: "Hz", curve: "log" as const };

describe("the modulators of a song", () => {
  it("adding one is ONE command that puts a node in the track's instrument patch; undo takes it out; the song validates", () => {
    const cmds = addModulatorCommands(t, "bass", "lfo")!;
    expect(cmds).toHaveLength(1);
    const r = apply(t, ...cmds);
    const nodes = r.song.channels.find((c) => c.id === "bass")!.instrument!.nodes;
    expect(nodes.map((x) => x.module.id)).toEqual(["psybass", "lfo"]);
    expect(nodes[1]).toMatchObject({ id: "lfo1", state: { params: {}, data: {} }, bypass: false });
    expect(apply(r.song, ...r.inverse).song.channels.find((c) => c.id === "bass")!.instrument!.nodes).toHaveLength(1);
  });
  it("lists them with names a person reads: the track and the kind, numbered when a track has two of a kind", () => {
    let s = withMod("lfo");
    expect(modulatorsOf(s).map((m) => m.name)).toEqual(["Bass LFO"]);
    s = withMod("lfo", "bass", s);
    s = withMod("envfollow", "kick", s);
    s = withMod("random", "bass", s);
    expect(modulatorsOf(s).map((m) => [m.channel, m.node, m.name])).toEqual([["kick", "envfollow1", "Kick Follower"], ["bass", "lfo1", "Bass LFO 1"], ["bass", "lfo2", "Bass LFO 2"], ["bass", "random1", "Bass Random"]]);
    expect(modulatorsOf(t)).toEqual([]);
    expect(modulatorsOf(s)[1]!.source).toEqual({ kind: "modulator", channel: "bass", ref: "lfo1" });
    expect(sourceName(s, { kind: "modulator", channel: "bass", ref: "lfo2" })).toBe("Bass LFO 2");
    expect(sourceName(s, { kind: "modulator", channel: "bass", ref: "gone" })).toBe("Bass modulator gone");
  });
  it("refuses a track with no instrument and a kind that is not a modulator", () => {
    const s = apply(t, { op: "add", coll: "channels", item: { id: "a1", name: "Audio", kind: "audio" } }).song;
    expect(addModulatorCommands(s, "a1", "lfo")).toBeUndefined();
    expect(addModulatorCommands(t, "nope", "lfo")).toBeUndefined();
    expect(addModulatorCommands(t, "bass", "reverb" as never)).toBeUndefined();
  });
  it("sets parameters in ONE command that keeps the others and undoes; and names the track a follower listens to", () => {
    const s = withMod("envfollow");
    const r = apply(s, modParamsCommand(s, "bass", "envfollow1", { attack_ms: 30, floor_db: -40 })!);
    expect(r.changes).toHaveLength(1);
    expect(r.song.channels.find((c) => c.id === "bass")!.instrument!.nodes[1]!.state.params).toEqual({ attack_ms: 30, floor_db: -40 });
    const again = apply(r.song, modParamsCommand(r.song, "bass", "envfollow1", { release_ms: 500 })!).song;
    expect(again.channels.find((c) => c.id === "bass")!.instrument!.nodes[1]!.state.params).toEqual({ attack_ms: 30, floor_db: -40, release_ms: 500 });
    expect(modParamsCommand(s, "bass", "nope", { a: 1 })).toBeUndefined();
    expect(followedChannel(s, "bass", "envfollow1")).toBe("bass");
    const f = apply(s, modSourceCommand(s, "bass", "envfollow1", "kick")!).song;
    expect(followedChannel(f, "bass", "envfollow1")).toBe("kick");
    expect(f.channels.find((c) => c.id === "bass")!.instrument!.nodes[1]!.state.data.source_channel).toBe("kick");
    expect(modSourceCommand(s, "bass", "envfollow1", "nowhere")).toBeUndefined();
    expect(followedChannel(apply(s, { op: "update", coll: "channels", id: "bass", patch: { instrument: { ...s.channels.find((c) => c.id === "bass")!.instrument!, nodes: s.channels.find((c) => c.id === "bass")!.instrument!.nodes.map((x) => (x.id === "envfollow1" ? { ...x, state: { ...x.state, data: { source_channel: "gone" } } } : x)) } } }).song, "bass", "envfollow1")).toBe("bass");
  });
  it("a cable from a modulator is a row with a modulator source (the engine applies it); removing the modulator takes its cables first, in one envelope, and undo brings both back", () => {
    let s = withMod("lfo");
    const r = addCable(s, modulatorSource("bass", "lfo1"), { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: CUTOFF });
    s = apply(s, ...r.commands!).song;
    expect(s.connections[0]!.source).toEqual({ kind: "modulator", channel: "bass", ref: "lfo1" });
    const cmds = removeModulatorCommands(s, "bass", "lfo1")!;
    expect(cmds.map((c) => c.op)).toEqual(["remove", "remove_insert"]);
    const done = apply(s, ...cmds);
    expect(done.song.connections).toEqual([]);
    expect(modulatorsOf(done.song)).toEqual([]);
    const back = apply(done.song, ...done.inverse).song;
    expect(back.connections).toHaveLength(1);
    expect(modulatorsOf(back)).toHaveLength(1);
    expect(removeModulatorCommands(s, "bass", "nope")).toBeUndefined();
  });
  it("offers LFO, Follower and Random, with the LFO's six shapes and the delay's note values with Hz for free", () => {
    expect(MOD_KINDS.map((k) => k.label)).toEqual(["LFO", "Follower", "Random"]);
    expect(LFO_SHAPE_NAMES).toHaveLength(6);
    expect(MOD_SYNC_NAMES).toHaveLength(11);
    expect(MOD_SYNC_NAMES[0]).toBe("Free (Hz)");
    expect(MOD_SYNC_NAMES[4]).toBe("1/8 dotted");
    expect(MOD_ITEMS.lfo.map((i) => i.param)).toEqual(["shape", "sync", "rate_hz", "phase", "retrig", "smooth_ms", "anchor"]);
    expect(MOD_ITEMS.envfollow.map((i) => i.param)).toEqual(["attack_ms", "release_ms", "floor_db"]);
    expect(MOD_ITEMS.random.map((i) => i.param)).toEqual(["sync", "rate_hz", "retrig", "smooth_ms"]);
  });
  it("every parameter the panel shows is a real one of its descriptor, and the panel covers all of them", () => {
    for (const [kind, raw] of [["lfo", lfoRaw], ["envfollow", envRaw], ["random", randomRaw]] as const) {
      const names = parseDescriptor(kind, JSON.parse(raw)).parameters.map((p) => p.name).sort();
      expect(MOD_ITEMS[kind].map((i) => i.param).sort(), kind).toEqual(names);
    }
  });
});

describe("the trace of the last second", () => {
  it("keeps the last 20 readings, held to 0..1, and draws them as a polyline across the box", () => {
    let tr: number[] = [];
    for (let i = 0; i < 30; i++) tr = pushTrace(tr, i / 29);
    expect(tr).toHaveLength(TRACE_LENGTH);
    expect(tr.at(-1)).toBe(1);
    expect(pushTrace([], 2)).toEqual([1]);
    expect(pushTrace([], -1)).toEqual([0]);
    expect(tracePoints([0, 1], 100, 20)).toBe("0.0,20.0 100.0,0.0");
    expect(tracePoints([0.5], 100, 20)).toBe("0.0,10.0");
    expect(tracePoints([], 100, 20)).toBe("");
  });
});

describe("the strip and the panel as markup", () => {
  it("the Macros tab shows no strip without modulators, and a tile for each with its name, its track and its cable count", () => {
    expect(html(<MacrosView cols={4} given={t} />)).not.toContain("mod.strip");
    let s = withMod("lfo");
    s = apply(s, ...addCable(s, modulatorSource("bass", "lfo1"), { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: CUTOFF }).commands!).song;
    s = withMod("envfollow", "kick", s);
    const m = html(<MacrosView cols={4} given={s} />);
    expect(m).toContain('data-ctl="mod.strip"');
    expect(tag(m, "mod.tile.bass.lfo1")).toContain('aria-label="Bass LFO on Bass · instrument, 1 cable. Tap to open."');
    expect(tag(m, "mod.tile.kick.envfollow1")).toContain("0 cables");
    expect(m).toContain("Bass · instrument · 1 cable · stopped");
    expect(m).toContain("cs-modtile__trace"); // the trace box is there (the line draws while playing)
    expect(m.indexOf("mod.strip")).toBeLessThan(m.indexOf("macros.grid"));
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("the strip alone is nothing for a song without modulators", () => {
    expect(html(<ModulatorStrip given={t} />)).toBe("");
  });
  it("an LFO's panel has Shape as keys, Sync as a stepper with the note value's name, Rate, Phase, Retrigger and Smooth, and Cables…", () => {
    const m = html(<ModulatorContent channel="bass" node="lfo1" given={withMod("lfo")} />);
    expect(tag(m, "mod.panel")).toContain('data-kind="lfo"');
    for (let i = 0; i < 6; i++) expect(m).toContain(`data-ctl="mod.lfo1.shape.${i}"`);
    expect(tag(m, "mod.lfo1.shape.0")).toContain('aria-pressed="true"');
    expect(m).toMatch(/data-ctl="mod.lfo1.sync.value"[^>]*>Free \(Hz\)</);
    for (const p of ["rate_hz", "phase", "smooth_ms"]) expect(tag(m, `mod.lfo1.${p}`)).toContain('role="slider"');
    expect(tag(m, "mod.lfo1.retrig")).toContain("aria-pressed");
    expect(m).toMatch(/data-ctl="mod.cables"[^>]*><span class="cs-key__label">Cables… · 0/);
    expect(m).not.toContain("Rate is used while Sync is Free");
    expect(m).not.toContain("mod.source");
  });
  it("with a note value chosen, Rate says it is not used", () => {
    const s = withMod("lfo");
    const synced = apply(s, modParamsCommand(s, "bass", "lfo1", { sync: 4, shape: 2 })!).song;
    const m = html(<ModulatorContent channel="bass" node="lfo1" given={synced} />);
    expect(m).toMatch(/data-ctl="mod.lfo1.sync.value"[^>]*>1\/8 dotted</);
    expect(m).toContain("Rate is used while Sync is Free");
    expect(tag(m, "mod.lfo1.shape.2")).toContain('aria-pressed="true"');
  });
  it("a follower's panel has its source track, Attack, Release and Floor; a random source's has Sync, Rate, Retrigger and Glide", () => {
    const f = html(<ModulatorContent channel="bass" node="envfollow1" given={withMod("envfollow")} />);
    expect(tag(f, "mod.source")).toContain("<select");
    expect(f).toContain("Follows the strip");
    for (const p of ["attack_ms", "release_ms", "floor_db"]) expect(tag(f, `mod.envfollow1.${p}`)).toContain('role="slider"');
    expect(f).not.toContain("mod.envfollow1.shape");
    const r = html(<ModulatorContent channel="bass" node="random1" given={withMod("random")} />);
    expect(r).toContain('data-ctl="mod.random1.sync.value"');
    expect(r).toContain("Glide");
    expect(r).not.toContain("mod.source");
  });
  it("says so when the modulator is gone", () => {
    expect(html(<ModulatorContent channel="bass" node="lfo9" given={t} />)).toContain("not in the song any more");
  });
  it("a store edit through the panel's command is one undo step", () => {
    const s = createSynthStore(withMod("lfo"));
    s.getState().edit("Set", [modParamsCommand(s.getState().song, "bass", "lfo1", { rate_hz: 4 })!]);
    expect(s.getState().undoStack).toHaveLength(1);
    s.getState().undo();
    expect(s.getState().song.channels.find((c) => c.id === "bass")!.instrument!.nodes[1]!.state.params.rate_hz).toBeUndefined();
  });
});
