// Sounds (presets) on the page: which Sound a track is (the chip), Load as ONE undoable envelope, Save, the cables a Sound carries, the settings,
// the Sample Synth's layout and root, the client of the routes, and the chip and the sheet as markup. The routes themselves are in apps/server/test.
import { Song, Sound, applyEnvelope, type Command } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import eqRaw from "../../../public/wam/eq3/descriptor.json?raw";
import kickRaw from "../../../public/wam/kick/descriptor.json?raw";
import sampleRaw from "../../../public/wam/samplesynth/descriptor.json?raw";
import drumRaw from "../../../public/wam/drumkit/descriptor.json?raw";
import punchyRaw from "../../../public/sounds/psybass/bass-round-filter.json?raw"; // any other bass Sound (the Punchy pair was removed, 2026-10-18)
import rollingRaw from "../../../public/sounds/psybass/bass-rolling-link.json?raw";
import freeRaw from "../../../public/sounds/psybass/bass-v2-free.json?raw";
import starterRaw from "../../../public/sounds/drumkit/drums-psy-starter.json?raw";
import zapRaw from "../../../public/sounds/samplesynth/keys-zap.json?raw";
import { addCable } from "./bay.ts";
import { SAMPLESYNTH_LAYOUT, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { macroSource } from "./macros.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { SoundContent, SoundChip } from "./parts/SoundSheet.tsx";
import { createSynthStore } from "./store.ts";
import {
  cablesOfSound, chipLabel, deleteUserSound, editUserSound, filterSounds, isSound, loadSoundCommands, loadSounds, matchSound, midiName, previewNote, rootCommand, saveUserSound, setOpenOnPresets, shouldOpenOnPresets, soundFromChannel, tagsOf, trackCables, useSounds, usePresetPrefs,
} from "./sounds.ts";
import { duplicateTrackCommand } from "./tracks.ts";
import { PSY_BASS_PARAMS, psyTemplate } from "./template.ts";

const facts = (id: string, raw: string) => parseDescriptor(id, JSON.parse(raw));
const bass = facts("psybass", bassRaw), sampler = facts("samplesynth", sampleRaw);
for (const f of [bass, facts("eq3", eqRaw), facts("kick", kickRaw), sampler, facts("drumkit", drumRaw)]) setModuleFacts(f);
const parse = (raw: string) => Sound.parse(JSON.parse(raw));
const rolling = parse(rollingRaw), punchy = parse(punchyRaw), free = parse(freeRaw), starter = parse(starterRaw), zap = parse(zapRaw);
let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `snd-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const t = psyTemplate();
const store = () => createSynthStore(t);
const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const tagOf = (m: string, ctl: string) => {
  const at = m.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
};
const cutoffOf = (s: Song, ch = "bass") => s.channels.find((c) => c.id === ch)!.instrument!.nodes[0]!.state.params.cutoff;
const cutoffParam = bass.parameters.find((p) => p.name === "cutoff")!;

describe("the chip: which Sound is this track", () => {
  it("says Custom for a track that is none of the Sounds, and the Sound's name once it is one", () => {
    const list = [rolling, punchy, free];
    // The starter song's bass IS the factory Rolling Sound now; without it in the list the track is Custom.
    expect(chipLabel(matchSound(t, "bass", [punchy, free], bass))).toBe("Custom");
    expect(chipLabel(matchSound(t, "bass", list, bass))).toBe("Rolling (link)");
    const s = store();
    s.getState().edit("Load", loadSoundCommands(s.getState().song, "bass", rolling)!);
    expect(chipLabel(matchSound(s.getState().song, "bass", list, bass))).toBe("Rolling (link)");
    expect(isSound(s.getState().song, "bass", rolling, bass)).toBe(true);
    expect(isSound(s.getState().song, "bass", punchy, bass)).toBe(false);
  });
  it("goes back to Custom when a parameter differs, and follows an undo", () => {
    const s = store();
    s.getState().edit("Load", loadSoundCommands(s.getState().song, "bass", rolling)!);
    s.getState().setInstrumentParam("bass", "cutoff", 900);
    expect(chipLabel(matchSound(s.getState().song, "bass", [rolling], bass))).toBe("Custom");
    s.getState().undo();
    expect(chipLabel(matchSound(s.getState().song, "bass", [rolling], bass))).toBe("Rolling (link)");
    s.getState().undo();
    // Back at the starter song's own bass, which is the Rolling Sound now.
    expect(chipLabel(matchSound(s.getState().song, "bass", [rolling], bass))).toBe("Rolling (link)");
  });
  it("fills in the module's defaults: a Sound that names fewer parameters is the track whose other parameters are at their defaults", () => {
    const s = store();
    s.getState().edit("Load", loadSoundCommands(s.getState().song, "bass", free)!);
    expect(matchSound(s.getState().song, "bass", [free], bass)?.id).toBe("bass-v2-free");
    // A parameter stored at its default is still the Sound.
    s.getState().setInstrumentParam("bass", "reso", bass.parameters.find((p) => p.name === "reso")!.default);
    expect(matchSound(s.getState().song, "bass", [free], bass)?.id).toBe("bass-v2-free");
  });
  it("a Drum Kit is its Sound when its pads are the Sound's pads; a Sound of another module is never the track", () => {
    expect(matchSound(t, "drums", [starter])?.id).toBe("drums-psy-starter");
    expect(matchSound(t, "bass", [starter])).toBeUndefined();
    expect(matchSound(t, "kick", [rolling])).toBeUndefined();
  });
});

describe("Load is ONE undoable envelope", () => {
  it("sets the instrument (and only what the Sound carries of the track) in one envelope, and undo restores the channel", () => {
    const s = store();
    const before = s.getState().song;
    const ok = s.getState().edit("Load Sound Rolling", loadSoundCommands(before, "bass", rolling)!);
    expect(ok).toBe(true);
    const after = s.getState();
    expect(after.undoStack).toHaveLength(1);
    expect(after.song.revision).toBe(before.revision + 1);
    const inst = after.song.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!;
    expect(inst.state.params).toEqual(rolling.params);
    expect(inst.module.id).toBe("psybass");
    // The sends, inserts and duck of the track are not touched by a Sound that carries none.
    expect(after.song.channels.find((c) => c.id === "bass")!.sends).toEqual(before.channels.find((c) => c.id === "bass")!.sends);
    after.undo();
    expect(JSON.stringify(s.getState().song.channels)).toBe(JSON.stringify(before.channels));
  });
  it("carries inserts, sends, duck and data when the Sound has them, and undo brings the old ones back", () => {
    const s = store();
    const drums = s.getState().song.channels.find((c) => c.id === "drums")!;
    const sound = Sound.parse({ ...starter, id: "full", inserts: drums.inserts, sends: [{ bus: "verb", levelDb: -6, on: true }], duckFrom: { channel: "kick", depthDb: 5, attackMs: 1, releaseMs: 80 } });
    s.getState().edit("Load", loadSoundCommands(s.getState().song, "drums", sound)!);
    const now = s.getState().song.channels.find((c) => c.id === "drums")!;
    expect(now.sends).toMatchObject([{ bus: "verb", levelDb: -6 }]);
    expect(now.duckFrom).toMatchObject({ channel: "kick", depthDb: 5 });
    s.getState().undo();
    expect(s.getState().song.channels.find((c) => c.id === "drums")!.sends).toEqual(drums.sends);
    expect(s.getState().song.channels.find((c) => c.id === "drums")!.duckFrom).toBeUndefined();
  });
  it("loads the Sample Synth's sample and root with the Sound", () => {
    const s = createSynthStore(apply(t, { op: "add", coll: "channels", item: { id: "keys", name: "Keys", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "samplesynth", version: "0.1.0" }, state: { params: {}, data: {} } }] } } }).song);
    s.getState().edit("Load", loadSoundCommands(s.getState().song, "keys", zap)!);
    const node = s.getState().song.channels.find((c) => c.id === "keys")!.instrument!.nodes[0]!;
    expect(node.state.data).toMatchObject({ sample: { id: "kit:psy-starter/zap" }, root: 60 });
    expect(node.state.params).toEqual({ sync: 1, sustain: 0.3 });
    expect(matchSound(s.getState().song, "keys", [zap], sampler)?.name).toBe("Zap keys");
  });
  it("refuses a track with no instrument", () => {
    const s = apply(t, { op: "add", coll: "channels", item: { id: "a1", name: "Audio", kind: "audio" } }).song;
    expect(loadSoundCommands(s, "a1", rolling)).toBeUndefined();
    expect(loadSoundCommands(s, "nope", rolling)).toBeUndefined();
  });
});

describe("Save builds the Sound", () => {
  it("instrument only: module, parameters and data, no effects, sends or duck", () => {
    const d = soundFromChannel(t, "bass", { name: "  My bass  ", tags: ["psy", " bass ", ""], withEffects: false })!;
    expect(d.name).toBe("My bass");
    expect(d.tags).toEqual(["psy", "bass"]);
    expect(d.module).toEqual({ id: "psybass", version: "0.1.0" });
    expect(d.params).toMatchObject({ cutoff: PSY_BASS_PARAMS.cutoff, sync: 1, env_link: 1 });
    expect(d.inserts).toBeUndefined();
    expect(d.sends).toBeUndefined();
    expect(d.duckFrom).toBeUndefined();
    expect(d.macros).toBeUndefined();
    expect(Sound.safeParse({ ...d, id: "x", created: "now" }).success).toBe(true);
  });
  it("with effects: the inserts, the sends and the duck of the track come along", () => {
    const d = soundFromChannel(t, "bass", { name: "With fx", withEffects: true })!;
    expect(d.inserts?.nodes.map((n) => n.id)).toEqual(["eq", "comp"]);
    expect(d.sends?.map((s) => s.bus)).toEqual(["verb", "delay"]);
    expect(d.duckFrom).toMatchObject({ channel: "kick" });
    expect(Sound.safeParse({ ...d, id: "x", created: "now" }).success).toBe(true);
  });
  it("a Drum Kit's pads and their licence, and a Sample Synth's sample, go with it", () => {
    const d = soundFromChannel(t, "drums", { name: "Kit", withEffects: false })!;
    expect((d.data as { pads: unknown[] }).pads).toHaveLength(8);
    expect(d.licence).toBe("LicenseRef-Creation-Studio-Original");
    expect(d.params).toEqual({ "pad3/choke": 1, "pad4/choke": 1 });
  });
  it("what it saves loads back as the same sound", () => {
    const s = store();
    const d = soundFromChannel(s.getState().song, "bass", { name: "Mine", withEffects: true })!;
    const mine = Sound.parse({ ...d, id: "user-mine-abc123", origin: "user", created: "now" });
    s.getState().setInstrumentParam("bass", "cutoff", 1234);
    s.getState().edit("Load", loadSoundCommands(s.getState().song, "bass", mine)!);
    expect(cutoffOf(s.getState().song)).toBe(PSY_BASS_PARAMS.cutoff);
    expect(matchSound(s.getState().song, "bass", [mine], bass)?.name).toBe("Mine");
  });
  it("refuses a channel with no instrument", () => {
    expect(soundFromChannel(t, "nope", { name: "x", withEffects: false })).toBeUndefined();
  });
});

describe("Sounds carry cables", () => {
  const eqGain = facts("eq3", eqRaw).parameters.find((p) => p.name === "high_gain")!;
  /** The template with bass macro 1 on the cutoff, macro 2 on the EQ, macro 2 on macro 3, and a slider on the cutoff (a cable that is the song's, not the track's). */
  const cabled = (): Song => {
    let s = apply(t, { op: "add", coll: "surface/controls", item: { id: "s1", type: "slider", name: "", x: 0, y: 0, w: 1, h: 2, value: 0, latch: false } }).song;
    const add = (source: Parameters<typeof addCable>[1], target: Parameters<typeof addCable>[2], draft: Parameters<typeof addCable>[3] = {}) => {
      const r = addCable(s, source, target, draft);
      s = apply(s, ...r.commands!).song;
    };
    add(macroSource("bass", "m1"), { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: cutoffParam }, { min: 200, max: 3000, mode: "set", invert: true });
    add(macroSource("bass", "m2"), { target: { kind: "insert", owner: "bass", node: "eq", param: "high_gain" }, param: eqGain }, { min: -6, max: 6 });
    add(macroSource("bass", "m2"), { target: { kind: "macro", channel: "bass", ref: "m3" }, param: cutoffParam }, { min: 0, max: 1 });
    add({ kind: "control", ref: "s1" }, { target: { kind: "instrument", channel: "bass", param: "cutoff" }, param: cutoffParam });
    add(macroSource("bass", "m1"), { target: { kind: "strip", owner: "bass", param: "volDb" }, param: { ...cutoffParam, name: "volDb", min: -96, max: 6, unit: "dB" } });
    return s;
  };
  it("only the macro cables that stay on the track are the Sound's: instrument, macro and (with effects) insert targets; not a slider's, not a strip's", () => {
    const s = cabled();
    expect(trackCables(s, "bass", true).map((c) => c.target.kind)).toEqual(["instrument", "insert", "macro"]);
    expect(trackCables(s, "bass", false).map((c) => c.target.kind)).toEqual(["instrument", "macro"]);
  });
  it("Save puts them in Sound.connections as whole rows (the macros keep their names and values, with no targets); without effects the insert cable stays out", () => {
    const d = soundFromChannel(cabled(), "bass", { name: "Cabled", withEffects: true })!;
    expect(d.macros).toHaveLength(4);
    expect(d.macros!.every((m) => m.targets.length === 0)).toBe(true);
    expect(d.connections!.map((c) => [c.source.kind === "macro" ? c.source.ref : "", c.target.kind])).toEqual([["m1", "instrument"], ["m2", "insert"], ["m2", "macro"]]);
    expect(d.connections![0]).toMatchObject({ target: { kind: "instrument", param: "cutoff" }, min: 200, max: 3000, mode: "set", invert: true, on: true });
    const plain = soundFromChannel(cabled(), "bass", { name: "Cabled", withEffects: false })!;
    expect(plain.connections!.map((c) => c.target.kind)).toEqual(["instrument", "macro"]);
    expect(soundFromChannel(t, "bass", { name: "None", withEffects: true })!.connections).toBeUndefined();
    expect(Sound.safeParse({ ...d, id: "x", created: "now" }).success).toBe(true);
  });
  it("Load adds them as fresh rows on the new track in the SAME envelope as apply_sound, and undo takes both back", () => {
    const base = cabled();
    const d = soundFromChannel(base, "bass", { name: "Cabled", withEffects: true })!;
    const sound = Sound.parse({ ...d, id: "user-cabled-000001", origin: "user", created: "now" });
    // A second bass track to load it on.
    const two = apply(base, duplicateTrackCommand(base, "bass")!).song;
    expect(two.connections).toHaveLength(base.connections.length);
    const s = createSynthStore(two);
    const commands = loadSoundCommands(two, "bass-copy", sound)!;
    expect(commands.filter((c) => c.op === "apply_sound")).toHaveLength(1);
    expect(commands.filter((c) => c.op === "add" && c.coll === "connections")).toHaveLength(3);
    s.getState().edit("Load", commands);
    const now = s.getState();
    expect(now.undoStack).toHaveLength(1);
    const added = now.song.connections.filter((c) => c.source.kind === "macro" && c.source.channel === "bass-copy");
    expect(added.map((c) => c.target)).toEqual([{ kind: "instrument", channel: "bass-copy", param: "cutoff" }, { kind: "insert", owner: "bass-copy", node: "eq", param: "high_gain" }, { kind: "macro", channel: "bass-copy", ref: "m3" }]);
    expect(added[0]).toMatchObject({ min: 200, max: 3000, mode: "set", invert: true, on: true });
    expect(new Set(now.song.connections.map((c) => c.id)).size).toBe(now.song.connections.length);
    // The first track's own cables are untouched.
    expect(now.song.connections.filter((c) => c.source.kind === "macro" && c.source.channel === "bass")).toHaveLength(base.connections.filter((c) => c.source.kind === "macro" && c.source.channel === "bass").length);
    now.undo();
    expect(s.getState().song.connections).toEqual(two.connections);
  });
  it("a Sound saved in the old form (the cables as macro targets) still loads: the same rows, on whichever track it is loaded", () => {
    const old = Sound.parse({
      id: "user-old-000001", name: "Old", module: { id: "psybass", version: "0.3.0" }, params: { cutoff: 300 }, origin: "user", created: "x",
      macros: [1, 2, 3, 4].map((i) => ({ id: `m${i}`, name: `Macro ${i}`, value: 0, targets: i === 1 ? [{ target: { node: "inst", param: "cutoff" }, min: 200, max: 3000, curve: "linear", mode: "set", depth: 1, invert: true }] : i === 2 ? [{ target: { node: "macro", param: "m3" }, min: 0, max: 1, curve: "linear", mode: "add", depth: 1, invert: false }] : [] })),
    });
    expect(cablesOfSound(old, "bass-copy").map((c) => [c.source, c.target])).toEqual([[{ kind: "macro", channel: "bass-copy", ref: "m1" }, { kind: "instrument", channel: "bass-copy", param: "cutoff" }], [{ kind: "macro", channel: "bass-copy", ref: "m2" }, { kind: "macro", channel: "bass-copy", ref: "m3" }]]);
    const two = apply(t, duplicateTrackCommand(t, "bass")!).song;
    const s = createSynthStore(two);
    expect(s.getState().edit("Load", loadSoundCommands(two, "bass-copy", old)!)).toBe(true);
    expect(s.getState().song.connections.map((c) => c.target.kind)).toEqual(["instrument", "macro"]);
    expect(s.getState().song.connections[0]).toMatchObject({ min: 200, max: 3000, mode: "set", invert: true });
    expect(s.getState().undoStack).toHaveLength(1);
  });
  it("a Sound with both forms uses connections only (the targets are not added twice), and its cables are pointed at the track it is loaded on, not the one it was saved from", () => {
    const base = cabled();
    const d = soundFromChannel(base, "bass", { name: "Both", withEffects: false })!;
    const both = Sound.parse({ ...d, macros: d.macros!.map((m, i) => ({ ...m, targets: i === 0 ? [{ target: { node: "inst", param: "reso" }, min: 0, max: 1, curve: "linear", mode: "add", depth: 1, invert: false }] : [] })), id: "user-both-000001", origin: "user", created: "x" });
    expect(cablesOfSound(both, "kick").map((c) => (c.target.kind === "instrument" ? c.target.param : c.target.kind))).toEqual(["cutoff", "macro"]);
    expect(cablesOfSound(both, "kick").every((c) => c.source.kind === "macro" && c.source.channel === "kick")).toBe(true);
    const s = createSynthStore(t);
    s.getState().edit("Load", loadSoundCommands(t, "kick", both)!);
    expect(s.getState().song.connections.every((c) => c.source.kind === "macro" && c.source.channel === "kick")).toBe(true);
    expect(s.getState().song.connections).toHaveLength(2);
  });
  it("loading a Sound with macros replaces the cables the old sound had on that track; one without leaves them", () => {
    const base = cabled();
    const d = soundFromChannel(t, "bass", { name: "Bare", withEffects: false })!;
    const withMacros = Sound.parse({ ...d, macros: [1, 2, 3, 4].map((i) => ({ id: `m${i}`, name: `Macro ${i}`, value: 0, targets: [] })), id: "user-bare-000001", origin: "user", created: "now" });
    const s = createSynthStore(base);
    s.getState().edit("Load", loadSoundCommands(base, "bass", withMacros)!);
    expect(s.getState().song.connections.map((c) => c.source.kind + ":" + c.target.kind)).toEqual(["control:instrument", "macro:strip"]);
    const s2 = createSynthStore(base);
    s2.getState().edit("Load", loadSoundCommands(base, "bass", rolling)!);
    expect(s2.getState().song.connections).toHaveLength(base.connections.length);
  });
  it("a Sound that replaces the inserts drops the cables to inserts that are gone, so the envelope is not refused", () => {
    const base = cabled();
    const noFx = Sound.parse({ ...rolling, id: "nofx", inserts: { nodes: [], edges: [], macros: [] } });
    const s = createSynthStore(base);
    expect(s.getState().edit("Load", loadSoundCommands(base, "bass", noFx)!)).toBe(true);
    expect(s.getState().song.connections.some((c) => c.target.kind === "insert")).toBe(false);
  });
});

describe("the list, the search and the settings", () => {
  const user = Sound.parse({ id: "user-x", name: "Mine", module: { id: "psybass", version: "0.3.0" }, tags: ["psy", "wobble"], origin: "user", created: "now" });
  const all = [user, rolling, punchy, starter];
  it("lists the module's Sounds with factory first, and filters by search and by tags", () => {
    expect(filterSounds(all, "psybass", "", []).map((s) => s.id)).toEqual(["bass-rolling-link", "bass-round-filter", "user-x"]);
    expect(filterSounds(all, "psybass", "roll", []).map((s) => s.id)).toEqual(["bass-rolling-link"]);
    expect(filterSounds(all, "psybass", "WOBBLE", []).map((s) => s.id)).toEqual(["user-x"]);
    expect(filterSounds(all, "psybass", "", ["psy", "filter env"]).map((s) => s.id)).toEqual(["bass-round-filter"]);
    expect(filterSounds(all, "drumkit", "", []).map((s) => s.id)).toEqual(["drums-psy-starter"]);
    expect(filterSounds(all, "psybass", "zzz", [])).toEqual([]);
  });
  it("tags, most used first", () => {
    expect(tagsOf(all, "psybass")[0]).toBe("psy");
    expect(tagsOf(all, "psybass")).toContain("wobble");
    expect(tagsOf(all, "kick")).toEqual([]);
  });
  it("presets first: the first time a panel opens in a session on a track that is not a Sound yet, if the setting is on", () => {
    const on = { openOnPresets: true, opened: [] as string[] };
    expect(shouldOpenOnPresets(on, "bass", false)).toBe(true);
    expect(shouldOpenOnPresets(on, "bass", true)).toBe(false);
    expect(shouldOpenOnPresets({ ...on, opened: ["bass"] }, "bass", false)).toBe(false);
    expect(shouldOpenOnPresets({ ...on, opened: ["bass"] }, "kick", false)).toBe(true);
    expect(shouldOpenOnPresets({ openOnPresets: false, opened: [] }, "bass", false)).toBe(false);
    expect(usePresetPrefs.getState().openOnPresets).toBe(true);
    setOpenOnPresets(false);
    expect(usePresetPrefs.getState().openOnPresets).toBe(false);
    setOpenOnPresets(true);
  });
  it("the note 'play a note' plays is the module's own", () => {
    expect(previewNote("samplesynth")).toBe(60);
    expect(previewNote("psybass")).toBe(36);
  });
});

describe("the client of the routes", () => {
  const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  it("loads the list once, says so when the server is away, and asks again when told to", async () => {
    let calls = 0;
    await loadSounds(true, () => (calls++, reply({ sounds: [rolling] })));
    expect(useSounds.getState()).toMatchObject({ status: "ready", list: [{ id: "bass-rolling-link" }] });
    await loadSounds(false, () => (calls++, reply({ sounds: [] })));
    expect(calls).toBe(1);
    await loadSounds(true, () => Promise.reject(new Error("offline")));
    expect(useSounds.getState()).toMatchObject({ status: "error", error: "offline" });
    await loadSounds(true, () => reply({ error: "no" }, 500));
    expect(useSounds.getState().error).toBe("no");
    await loadSounds(true, () => reply({ sounds: [rolling] }));
  });
  it("saves, renames and deletes, keeping the list in step, and gives the server's sentence on a refusal", async () => {
    const mine = Sound.parse({ ...rolling, id: "user-mine-1", name: "Mine", origin: "user" });
    const saved = await saveUserSound({ name: "Mine", module: rolling.module, params: {}, tags: [] }, () => reply({ sound: mine }, 201));
    expect(saved).toEqual({ sound: mine });
    expect(useSounds.getState().list.map((s) => s.id)).toContain("user-mine-1");
    expect(await editUserSound("user-mine-1", { name: "Renamed" }, () => reply({ sound: { ...mine, name: "Renamed" } }))).toBeUndefined();
    expect(useSounds.getState().list.find((s) => s.id === "user-mine-1")!.name).toBe("Renamed");
    expect(await deleteUserSound("user-mine-1", () => reply({ deleted: "user-mine-1" }))).toBeUndefined();
    expect(useSounds.getState().list.map((s) => s.id)).not.toContain("user-mine-1");
    expect(await deleteUserSound("bass-rolling-link", () => reply({ error: "Factory Sounds cannot be deleted." }, 403))).toBe("Factory Sounds cannot be deleted.");
    expect(await saveUserSound({ name: "x", module: rolling.module, params: {}, tags: [] }, () => reply({ error: "name: Required" }, 400))).toEqual({ problem: "name: Required" });
    expect(await saveUserSound({ name: "x", module: rolling.module, params: {}, tags: [] }, () => Promise.reject(new Error("offline")))).toMatchObject({ problem: expect.stringContaining("could not be reached") });
  });
});

describe("the Sample Synth", () => {
  it("has a layout that places every visible parameter, in the plates the brief names, so More is empty", () => {
    const panel = buildPanel(sampler, SAMPLESYNTH_LAYOUT);
    expect(panel.hasMore).toBe(false);
    expect(panelParams(panel).sort()).toEqual(visibleParams(sampler).map((p) => p.name).sort());
    expect(panel.plates.map((p) => p.title)).toEqual(["Sample", "Amp envelope", "Filter", "Output"]);
    expect(panel.quick.map((c) => c.param)).toEqual(["level", "tune", "cutoff", "attack", "release", "sync"]);
    expect(panel.plates[1]!.envelope?.sync).toBeDefined();
    expect(panel.plates[0]!.controls.map((c) => c.param)).toEqual(["start", "end", "reverse", "tune"]);
    expect(panelParams(panel)).not.toContain("bpm");
    expect(buildPanel(sampler).plates.map((p) => p.id)).toEqual(panel.plates.map((p) => p.id));
  });
  it("writes a detected root in ONE command, with how sure it is, and needs a sample", () => {
    const s = createSynthStore(apply(t, { op: "add", coll: "channels", item: { id: "keys", name: "Keys", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "samplesynth", version: "0.1.0" }, state: { params: {}, data: { sample: { id: "kit:psy-starter/zap" }, root: 60 } } }] } } }).song);
    const cmd = rootCommand(s.getState().song, "keys", { midi: 45, confidence: 0.3, pitched: false })!;
    s.getState().edit("Detect root", [cmd]);
    expect(s.getState().song.channels.find((c) => c.id === "keys")!.instrument!.nodes[0]!.state.data).toMatchObject({ sample: { id: "kit:psy-starter/zap" }, root: 45, rootConfidence: 0.3, pitched: false });
    expect(s.getState().undoStack).toHaveLength(1);
    expect(rootCommand(t, "bass", { midi: 45, confidence: 1, pitched: true })).toBeUndefined();
    expect(midiName(60)).toBe("C4");
    expect(midiName(45)).toBe("A2");
  });
});

describe("the chip and the sheet as markup", () => {
  it("the chip says Custom for the template's bass, and is a key that opens the sheet", () => {
    const m = html(<SoundChip channelId="bass" moduleId="psybass" />);
    expect(tagOf(m, "panel.sound")).toContain("Sound: Custom");
    expect(tagOf(m, "panel.sound")).toContain("<button");
  });
  it("the sheet lists the module's Sounds, factory first, each with Play a note and Load; only the user's have Delete; the loaded one says so", () => {
    const user = Sound.parse({ id: "user-x", name: "Mine", module: { id: "psybass", version: "0.3.0" }, tags: ["wobble"], origin: "user", created: "now" });
    const s = createSynthStore(t);
    s.getState().edit("Load", loadSoundCommands(t, "bass", rolling)!);
    const m = html(<SoundContent channelId="bass" moduleId="psybass" given={{ song: s.getState().song, list: [user, rolling, punchy, starter] }} />);
    expect(tagOf(m, "sound.search")).toContain('type="search"');
    expect(m).toContain('data-ctl="sound.row.bass-rolling-link"');
    expect(m).not.toContain("drums-psy-starter");
    expect(m.indexOf("sound.row.bass-rolling-link")).toBeLessThan(m.indexOf("sound.row.user-x"));
    for (const id of ["bass-rolling-link", "bass-round-filter", "user-x"]) {
      expect(tagOf(m, `sound.row.${id}.play`)).toContain("<button");
      expect(tagOf(m, `sound.row.${id}.load`)).toContain("Load");
    }
    expect(m).toContain('data-ctl="sound.row.user-x.delete"');
    expect(m).not.toContain("sound.row.bass-rolling-link.delete");
    expect(m).toContain('data-ctl="sound.row.bass-rolling-link.loaded"');
    expect(m).not.toContain("sound.row.bass-punchy-filter.loaded");
    expect(tagOf(m, "sound.tag.psy")).toContain('aria-pressed="false"');
    expect(tagOf(m, "sound.save")).toContain("<button");
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("says so when nothing matches, and the save form has the name, the tags and the two inclusions", () => {
    const none = html(<SoundContent channelId="kick" moduleId="kick" given={{ song: t, list: [rolling] }} />);
    expect(none).toContain("No Sounds for this instrument yet");
    const form = html(<SoundContent channelId="drums" moduleId="drumkit" given={{ song: t, list: [] }} view="save" />);
    expect(tagOf(form, "sound.save.name")).toContain('value="My Drum Kit"');
    expect(form).toContain('data-ctl="sound.save.tags"');
    expect(tagOf(form, "sound.save.include.effects")).toContain('aria-pressed="true"');
    expect(tagOf(form, "sound.save.include.instrument")).toContain('aria-pressed="false"');
    expect(form).toContain("The sample data goes with it.");
    expect(tagOf(form, "sound.save.go")).not.toContain("disabled");
  });
});
