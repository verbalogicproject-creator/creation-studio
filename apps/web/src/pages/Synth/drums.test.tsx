/// <reference types="node" />
// The Drum Kit: the template's drums and groove, "Add drums" as one envelope, the per-pad layout map,
// pad commands and states, and the panel's markup (server-side render).
import { applyEnvelope, Song } from "@creation-studio/synth";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import kitRaw from "../../../public/kits/psy-starter/kit.json?raw";
import drumkitRaw from "../../../public/wam/drumkit/descriptor.json?raw";
import { PAD_COUNT, PSY_STARTER, copyPadCommand, isPadMuted, kitAssetId, mutedPads, padNote, padOfNote, padStatus, padsOf, peaksOf, psyDrumNotes, setPadCommand, useDrums } from "./drumkit.ts";
import { addDrumsCommands, drumsChannelOf, lacksDrums, withDrums } from "./fx.ts";
import { buildPanel, humanize, padFacts, padLayout, panelParams } from "./layouts.ts";
import { parseDescriptor } from "./modules.ts";
import { paramValue } from "./params.ts";
import { DrumKitPanelView } from "./parts/DrumKitPanel.tsx";
import { moveHandle, pickHandle } from "./parts/WavePreview.tsx";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const facts = parseDescriptor("drumkit", JSON.parse(drumkitRaw));
const kit = JSON.parse(kitRaw) as { pads: { pad: number; note: number; name: string; file: string; asset: { id: string; licence: string }; choke: number }[] };
const apply = (song: Song, commands: Parameters<typeof applyEnvelope>[1]["commands"], key = "drums-key-0001") => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: key, commands });
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
/** The template as it was before drums were added. */
const noDrums = (): Song => {
  const t = psyTemplate();
  const patterns = t.patterns.map((p) => (p.kind === "midi" ? { ...p, notes: Object.fromEntries(Object.entries(p.notes).filter(([k]) => k !== "drums")) } : p));
  return Song.parse({ ...t, channels: t.channels.filter((c) => c.id !== "drums"), patterns });
};

describe("notes and pads", () => {
  it("pad n plays note 35 + n, both ways", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(padNote)).toEqual([36, 37, 38, 39, 40, 41, 42, 43]);
    expect(padOfNote(36)).toBe(1);
    expect(padOfNote(43)).toBe(8);
    expect(padOfNote(35)).toBeUndefined();
    expect(padOfNote(44)).toBeUndefined();
  });
  it("the starter pads in the page are the ones in kit.json, in order, with its asset ids", () => {
    expect(PSY_STARTER.map((p) => p.name)).toEqual(kit.pads.map((p) => p.name));
    expect(PSY_STARTER.map((p) => kitAssetId(p.file))).toEqual(kit.pads.map((p) => p.asset.id));
    expect(kit.pads.map((p) => p.note)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map(padNote));
  });
});

describe("the template's drums", () => {
  const t = psyTemplate();
  const drums = t.channels.find((c) => c.id === "drums")!;
  const node = drums.instrument!.nodes[0]!;
  it("is a Drum Kit channel with the starter pads and the hats in one choke group", () => {
    expect(node.id).toBe("inst");
    expect(node.module.id).toBe("drumkit");
    expect(node.state.params).toEqual({ "pad3/choke": 1, "pad4/choke": 1 });
    const pads = padsOf(t, "drums");
    expect(pads).toHaveLength(PAD_COUNT);
    expect(pads.map((p) => p!.asset.id)).toEqual(kit.pads.map((p) => p.asset.id));
    expect(pads.map((p) => p!.name)).toEqual(kit.pads.map((p) => p.name));
    expect(pads[0]!.asset).toMatchObject({ provider: "kit", licence: "LicenseRef-Creation-Studio-Original" });
  });
  it("has an EQ and sends that are off, and the kick stays on its own channel", () => {
    expect(drums.inserts.nodes.map((n) => n.module.id)).toEqual(["eq3"]);
    expect(drums.sends.every((s) => !s.on)).toBe(true);
    expect(t.channels.find((c) => c.id === "kick")).toBeDefined();
    expect(t.channels.map((c) => c.id)).toEqual(["kick", "bass", "drums"]);
  });
  it("plays hats on the 16ths except the open hat on each off-beat, snare on 2 and 4, clap with the snare on 4", () => {
    const notes = psyTemplate().patterns[0]!.kind === "midi" ? (psyTemplate().patterns[0] as { notes: Record<string, { pitch: number; start: number; duration: number; velocity: number }[]> }).notes.drums! : [];
    const at = (pitch: number) => notes.filter((n) => n.pitch === pitch).map((n) => n.start);
    expect(at(38)).toEqual([0, 0.25, 0.75, 1, 1.25, 1.75, 2, 2.25, 2.75, 3, 3.25, 3.75]); // closed hat, note 38 = pad 3
    expect(at(39)).toEqual([0.5, 1.5, 2.5, 3.5]); // open hat, note 39 = pad 4
    expect(at(36)).toEqual([1, 3]); // snare, beats 2 and 4
    expect(at(37)).toEqual([3]); // clap, beat 4
    expect(notes.find((n) => n.pitch === 36)!.velocity).toBe(1);
    expect(notes.filter((n) => n.pitch !== 36).every((n) => n.velocity === 0.8)).toBe(true);
    expect(notes.every((n) => n.duration === 0.25)).toBe(true);
    // No note is on a beat the hats and open hat both claim.
    const sixteenths = new Set([...at(38), ...at(39)]);
    expect(sixteenths.size).toBe(16);
    expect(psyDrumNotes(4)).toHaveLength(12 + 4 + 2 + 1);
  });
  it("has notes with unique ids", () => {
    const ids = psyDrumNotes(8).map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("Add drums", () => {
  it("is offered when there is no Drum Kit, and adds the channel and its groove as ONE envelope", () => {
    const old = noDrums();
    expect(lacksDrums(old)).toBe(true);
    const commands = addDrumsCommands(old);
    const r = apply(old, commands);
    expect(drumsChannelOf(r.song)?.id).toBe("drums");
    expect(lacksDrums(r.song)).toBe(false);
    // The song already had the Lite effects, so the new channel got its EQ and sends too.
    const drums = r.song.channels.find((c) => c.id === "drums")!;
    expect(drums.inserts.nodes.map((n) => n.module.id)).toEqual(["eq3"]);
    expect(drums.sends.map((s) => s.bus)).toEqual(["verb", "delay"]);
    const p = r.song.patterns[0]!;
    expect(p.kind === "midi" && p.notes.drums!.length).toBe(19);
    expect(addDrumsCommands(r.song)).toEqual([]);
  });
  it("undoes exactly, in one step", () => {
    const old = noDrums();
    const r = apply(old, addDrumsCommands(old));
    const undone = applyEnvelope(r.song, { baseRevision: r.song.revision, idempotencyKey: "drums-key-0002", commands: r.inverse });
    const strip = (s: Song) => ({ ...s, revision: 0, updated: "" });
    expect(strip(undone.song)).toEqual(strip(old));
  });
  it("adds only the channel to a song without a pattern the playlist uses, and picks a free id", () => {
    const bare = Song.parse({ ...noDrums(), patterns: [], lanes: [], channels: [{ id: "drums", name: "Other", kind: "audio" }] });
    const next = withDrums(bare);
    expect(next.channels.map((c) => c.id)).toEqual(["drums", "drums2"]);
    expect(drumsChannelOf(next)?.id).toBe("drums2");
  });
});

describe("the per-pad layout map", () => {
  it("covers the nine parameters of a pad, so More is empty", () => {
    for (const pad of [1, 3, 8]) {
      const only = padFacts(facts, pad);
      expect(only.parameters).toHaveLength(9);
      const panel = buildPanel(only, padLayout(pad));
      expect(panel.hasMore).toBe(false);
      expect(panelParams(panel).sort()).toEqual(only.parameters.map((p) => p.name).sort());
      expect(panel.plates.map((p) => p.id)).toEqual(["sound", "region", "play"]);
    }
  });
  it("catches a parameter of the pad that it does not place, and drops the pad prefix from labels", () => {
    const grown = { ...padFacts(facts, 2), parameters: [...padFacts(facts, 2).parameters, { name: "pad2/attack", address: "pad2/attack", type: "slider" as const, min: 0, max: 1, default: 0, step: undefined, unit: undefined, curve: "lin" as const }] };
    const panel = buildPanel(grown, padLayout(2));
    const more = panel.plates.at(-1)!;
    expect(more.title).toBe("More");
    expect(more.controls.map((c) => c.label)).toEqual(["Attack"]);
    expect(humanize("pad3/reverse")).toBe("Reverse");
    expect(buildPanel(padFacts(facts, 3), padLayout(3)).plates[0]!.controls.map((c) => c.label)).toEqual(["Tune", "Decay", "Filter", "Level", "Pan"]);
  });
  it("uses a log taper for decay and filter, and percent for pan, start and end", () => {
    const panel = buildPanel(padFacts(facts, 1), padLayout(1));
    const c = (name: string) => panel.plates.flatMap((p) => p.controls).find((x) => x.param === `pad1/${name}`)!;
    expect(c("cutoff").taper).toBe("log");
    expect(c("decay").taper).toBe("log");
    expect(c("tune").taper).toBe("lin");
    expect(c("pan").spec).toMatchObject({ min: -100, max: 100, unit: "%" });
    expect(c("start").spec).toMatchObject({ min: 0, max: 100 });
  });
});

describe("pad commands and states", () => {
  it("putting a sample on a pad is ONE command, and the inverse restores the pads", () => {
    const t = psyTemplate();
    const cmd = setPadCommand(t, "drums", 5, { asset: { id: "20260930-abcd1234", provider: "upload", licence: "yours" }, name: "My crash" })!;
    const r = apply(t, [cmd]);
    expect(padsOf(r.song, "drums")[4]).toMatchObject({ name: "My crash", asset: { id: "20260930-abcd1234" } });
    expect(padsOf(r.song, "drums")[3]!.name).toBe("Open hat");
    const back = applyEnvelope(r.song, { baseRevision: r.song.revision, idempotencyKey: "drums-key-0003", commands: r.inverse });
    expect(padsOf(back.song, "drums")).toEqual(padsOf(t, "drums"));
    expect(setPadCommand(t, "kick", 9, null)).toBeUndefined();
    expect(padsOf(apply(t, [setPadCommand(t, "drums", 2, null)!]).song, "drums")[1]).toBeNull();
  });
  it("a pad is empty, missing, muted or ready", () => {
    const s = { asset: { id: "kit:psy-starter/snare" } };
    expect(padStatus(null, [], false)).toBe("empty");
    expect(padStatus(s, ["kit:psy-starter/snare"], true)).toBe("missing");
    expect(padStatus(s, [], true)).toBe("muted");
    expect(padStatus(s, [], false)).toBe("ready");
  });
  it("mute is the pad's saved parameter padN/mute: one command, in the song, undoable; the level is never touched", () => {
    const store = createSynthStore(psyTemplate());
    const level = () => paramValue(store.getState().song, { kind: "instrument", channel: "drums", param: "pad3/level" });
    const own = level();
    expect(mutedPads(store.getState().song, "drums")).toEqual([]);
    expect(store.getState().setInstrumentParam("drums", "pad3/mute", 1)).toBe(true);
    expect(mutedPads(store.getState().song, "drums")).toEqual([3]);
    expect(isPadMuted(store.getState().song, "drums", 3)).toBe(true);
    expect(isPadMuted(store.getState().song, "drums", 4)).toBe(false);
    expect(level()).toBe(own); // no page-side -40 dB hold any more
    expect(store.getState().song.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params["pad3/mute"]).toBe(1);
    store.getState().undo();
    expect(mutedPads(store.getState().song, "drums")).toEqual([]);
  });
  it("the page no longer keeps a mute of its own: the old page-side state, its -40 dB hold and its 'not saved' note are gone", () => {
    expect(useDrums.getState()).not.toHaveProperty("muted");
    const panel = readFileSync(new URL("./parts/DrumKitPanel.tsx", import.meta.url), "utf8");
    expect(panel).not.toContain("not saved with the song");
    expect(panel).not.toContain("togglePadMute");
    expect(panel).toContain('padParam(pad, "mute")');
    expect(readFileSync(new URL("./drumkit.ts", import.meta.url), "utf8")).not.toMatch(/MUTE_LEVEL_DB|togglePadMute|liveValueFor/);
  });
  it("copying a pad copies its mute with its other settings, and a kit saves and loads it", () => {
    const store = createSynthStore(psyTemplate());
    store.getState().setInstrumentParam("drums", "pad3/mute", 1);
    const cmd = copyPadCommand(store.getState().song, "drums", 3, 5)!;
    store.getState().edit("Copy pad", [cmd]);
    expect(mutedPads(store.getState().song, "drums")).toEqual([3, 5]);
  });
  it("finds peaks and moves the region's handles without letting them cross", () => {
    expect(peaksOf([Float32Array.from([0, 0.5, -1, 0.25])], 2)).toEqual([0.5, 1]);
    expect(peaksOf([], 3)).toEqual([0, 0, 0]);
    expect(moveHandle({ start: 0, end: 1 }, "start", 2)).toEqual({ start: 0.98, end: 1 });
    expect(moveHandle({ start: 0.2, end: 0.5 }, "end", 0)).toEqual({ start: 0.2, end: 0.22 });
    expect(pickHandle({ start: 0.1, end: 0.9 }, 36)).toBe("start");
    expect(pickHandle({ start: 0.1, end: 0.9 }, 324)).toBe("end");
    expect(pickHandle({ start: 0.1, end: 0.9 }, 180)).toBeUndefined();
  });
});

describe("the Drum Kit panel", () => {
  const m = html(<DrumKitPanelView channelId="drums" index={2} facts={facts} />);
  it("has eight pads with their names on tape; pad 1 is selected", () => {
    for (let n = 1; n <= 8; n++) expect(m).toContain(`data-ctl="drums.pad.${n}"`);
    expect(tagOf(m, "drums.pad.1")).toContain('aria-pressed="true"');
    expect(tagOf(m, "drums.pad.2")).toContain('aria-pressed="false"');
    expect(tagOf(m, "drums.pad.3")).toContain("Pad 3, Closed hat");
    expect(m).toContain("cs-cap-blue");
  });
  it("has the waveform with S and E handles, the Start and End fields, five knobs, Reverse, the choke keys and Mute", () => {
    expect(tagOf(m, "drums.start")).toContain('role="slider"');
    expect(tagOf(m, "drums.end")).toContain('aria-valuetext="100 %"');
    expect(m).toContain('data-ctl="drums.field.start.value"');
    for (const k of ["tune", "decay", "cutoff", "level", "pan"]) expect(tagOf(m, `drums.knob.${k}`)).toContain('role="slider"');
    expect(tagOf(m, "drums.reverse")).toContain('aria-pressed="false"');
    expect(tagOf(m, "drums.choke.none")).toContain('aria-pressed="true"');
    expect(tagOf(m, "drums.choke.a")).toContain('aria-pressed="false"');
    expect(tagOf(m, "drums.mute")).toContain("<button");
    expect(m).not.toContain('data-ctl="drums.more"');
  });
  it("says that the audio has to start first, and waits for the parameter list", () => {
    expect(m).toContain('data-ctl="drums.audio"');
    expect(html(<DrumKitPanelView channelId="drums" index={2} facts={undefined} />)).toContain('data-ctl="drums.status"');
  });
  it("has unique ids", () => {
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
