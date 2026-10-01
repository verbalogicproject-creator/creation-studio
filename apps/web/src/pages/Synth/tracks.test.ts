// The Rack row's track commands and the pad and row menus: rename, colour, duplicate, delete, copy pad, clear pad.
import { applyEnvelope, Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { PAD_PARAM_NAMES, copyPadCommand, padsOf } from "./drumkit.ts";
import { padMenu, rowMenu } from "./contextmenus.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { PALETTE, channelCap, colourProblem, copyId, deleteTrackCommands, deleteTrackProblem, duplicateTrackCommand, renameTrackCommand, setColourCommand } from "./tracks.ts";

const t = psyTemplate();
const apply = (song: Song, ...commands: Parameters<typeof applyEnvelope>[1]["commands"]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `track-key-${Math.random().toString(36).slice(2, 10)}`, commands });
const strip = (s: Song) => ({ ...s, revision: 0, updated: "" });
const idsOf = (s: Song) => s.channels.map((c) => c.id);

describe("colour", () => {
  it("a track has the colour its position gives until one is chosen; the choice is one command and undoes", () => {
    expect(t.channels.map((c, i) => channelCap(c, i))).toEqual(["red", "yellow", "blue"]);
    const r = apply(t, setColourCommand(t, "bass", "green")!);
    expect(channelCap(r.song.channels[1]!, 1)).toBe("green");
    expect(r.changes).toHaveLength(1);
    expect(channelCap(apply(r.song, ...r.inverse).song.channels[1]!, 1)).toBe("yellow");
    expect(PALETTE.map((p) => p.id)).toEqual(["red", "yellow", "blue", "white", "green"]);
  });
  it("the colour is the track's own field, so an audio track keeps one too; a colour left in the node's data by an older song is still read; an unknown one is ignored", () => {
    const bare = Song.parse({ ...t, channels: [...t.channels, { id: "a1", name: "Audio", kind: "audio" }] });
    expect(colourProblem(bare, "a1")).toBeUndefined();
    const r = apply(bare, setColourCommand(bare, "a1", "red")!);
    expect(r.song.channels.find((c) => c.id === "a1")!.colour).toBe("red");
    expect(setColourCommand(bare, "nope", "red")).toBeUndefined();
    expect(colourProblem(bare, "nope")).toMatch(/not in the song/);
    const old = structuredClone(t.channels[0]!);
    old.instrument!.nodes[0]!.state.data.colour = "green";
    expect(channelCap(old, 0)).toBe("green");
    old.instrument!.nodes[0]!.state.data.colour = "chartreuse";
    expect(channelCap(old, 0)).toBe("red");
  });
});

describe("rename", () => {
  it("is one command, trimmed and capped, and does nothing for an empty or unchanged name", () => {
    const r = apply(t, renameTrackCommand(t, "bass", "  Rolling bass ")!);
    expect(r.song.channels[1]!.name).toBe("Rolling bass");
    expect(apply(r.song, ...r.inverse).song.channels[1]!.name).toBe("Bass");
    expect(renameTrackCommand(t, "bass", "   ")).toBeUndefined();
    expect(renameTrackCommand(t, "bass", "Bass")).toBeUndefined();
    expect(renameTrackCommand(t, "nope", "x")).toBeUndefined();
    expect(apply(t, renameTrackCommand(t, "bass", "x".repeat(99))!).song.channels[1]!.name).toHaveLength(40);
  });
});

describe("duplicate", () => {
  const r = apply(t, duplicateTrackCommand(t, "bass")!);
  it("adds a copy right after the track, with its sound, macros, effects, sends and duck, and no notes", () => {
    expect(idsOf(r.song)).toEqual(["kick", "bass", "bass-copy", "drums"]);
    const copy = r.song.channels[2]!, orig = r.song.channels[1]!;
    expect(copy.name).toBe("Bass copy");
    expect(copy.instrument).toEqual(orig.instrument);
    expect(copy.inserts).toEqual(orig.inserts);
    expect(copy.sends).toEqual(orig.sends);
    expect(copy.duckFrom).toEqual(orig.duckFrom);
    expect(copy.volDb).toBe(orig.volDb);
    const pattern = r.song.patterns[0]!;
    expect(pattern.kind === "midi" && pattern.notes["bass-copy"]).toBeUndefined();
    expect(pattern.kind === "midi" && pattern.notes.bass!.length).toBeGreaterThan(0);
  });
  it("is one command, and the copy is independent of the original", () => {
    expect(r.changes).toHaveLength(1);
    expect(strip(apply(r.song, ...r.inverse).song)).toEqual(strip(t));
    const tweaked = apply(r.song, renameTrackCommand(r.song, "bass-copy", "Second")!).song;
    expect(tweaked.channels[1]!.name).toBe("Bass");
  });
  it("keeps the copies' ids free, and a muted or soloed track is copied un-muted", () => {
    expect(copyId(r.song, "bass")).toBe("bass-copy2");
    const again = apply(r.song, duplicateTrackCommand(r.song, "bass")!).song;
    expect(idsOf(again)).toEqual(["kick", "bass", "bass-copy2", "bass-copy", "drums"]);
    const muted = apply(t, { op: "update", coll: "channels", id: "bass", patch: { mute: true, solo: true } }).song;
    const dup = apply(muted, duplicateTrackCommand(muted, "bass")!).song.channels[2]!;
    expect(dup.mute).toBe(false);
    expect(dup.solo).toBe(false);
    expect(duplicateTrackCommand(t, "nope")).toBeUndefined();
  });
  it("copies a Drum Kit with its pads", () => {
    const d = apply(t, duplicateTrackCommand(t, "drums")!).song;
    expect(padsOf(d, "drums-copy")).toEqual(padsOf(d, "drums"));
  });
});

describe("delete", () => {
  it("removes the track and its notes as ONE envelope; undo brings both back exactly", () => {
    const cmds = deleteTrackCommands(t, "drums")!;
    expect(cmds.map((c) => c.op)).toEqual(["update", "remove"]);
    const r = apply(t, ...cmds);
    expect(idsOf(r.song)).toEqual(["kick", "bass"]);
    const pattern = r.song.patterns[0]!;
    expect(pattern.kind === "midi" && Object.keys(pattern.notes)).toEqual(["kick", "bass"]);
    expect(strip(apply(r.song, ...r.inverse).song)).toEqual(strip(t));
  });
  it("refuses, in words, a track that something else uses", () => {
    expect(deleteTrackProblem(t, "kick")).toBe("Bass ducks from Kick. Switch that off first.");
    expect(deleteTrackCommands(t, "kick")).toBeUndefined();
    expect(deleteTrackProblem(t, "bass")).toBeUndefined();
    expect(deleteTrackProblem(t, "nope")).toBe("That track is not in the song.");
  });
});

describe("the pad menu", () => {
  const fresh = () => createSynthStore(psyTemplate());
  const build = (store = fresh(), over: Partial<Parameters<typeof padMenu>[0]> = {}) => {
    const log: string[] = [];
    const items = padMenu({ channelId: "drums", pad: 3, muted: false, chokeValue: 1, onChangeSample: () => log.push("change"), onMagic: () => log.push("magic"), onMute: () => log.push("mute"), store, ...over });
    return { items, log, store };
  };
  it("has Change sample, Add the magic, Choke none/A/B, Mute, Copy to pad and Clear pad, in that order", () => {
    const { items } = build();
    expect(items.map((i) => i.id)).toEqual(["change", "magic", "choke0", "choke1", "choke2", "mute", "copy", "clear"]);
    expect(items[3]!.pressed).toBe(true);
    expect(items[2]!.pressed).toBe(false);
    expect(items[6]!.children!.map((c) => c.label)).toEqual(["Pad 1", "Pad 2", "Pad 4", "Pad 5", "Pad 6", "Pad 7", "Pad 8"]);
    expect(items[7]!.danger).toBe(true);
  });
  it("Change sample, Add the magic and Mute call what the panel gives", () => {
    const { items, log } = build();
    items[0]!.onSelect!();
    items[1]!.onSelect!();
    items[5]!.onSelect!();
    expect(log).toEqual(["change", "magic", "mute"]);
    expect(build(undefined, { muted: true }).items[5]!.label).toBe("Unmute");
  });
  it("Choke sets the pad's group as ONE command", () => {
    const { items, store } = build();
    items[4]!.onSelect!();
    expect(store.getState().song.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params["pad3/choke"]).toBe(2);
    expect(store.getState().undoStack).toHaveLength(1);
    items[2]!.onSelect!();
    expect(store.getState().song.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params["pad3/choke"]).toBe(0);
  });
  it("Copy to pad copies the sample and its settings as ONE command; a setting the source never changed clears the target's", () => {
    const store = fresh();
    store.getState().setInstrumentParam("drums", "pad1/tune", 5);
    store.getState().setInstrumentParam("drums", "pad2/decay", 0.3);
    const before = store.getState().undoStack.length;
    const { items } = build(store, { pad: 1 });
    items[6]!.children![1]!.onSelect!(); // Pad 3
    const s = store.getState();
    expect(s.undoStack).toHaveLength(before + 1);
    const node = s.song.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!;
    expect(node.state.params["pad3/tune"]).toBe(5);
    expect(padsOf(s.song, "drums")[2]).toEqual(padsOf(s.song, "drums")[0]);
    expect(node.state.params["pad3/choke"]).toBeUndefined(); // pad 1 had no choke stored, so the copy has none
    expect(node.state.params["pad4/choke"]).toBe(1); // other pads untouched
    s.undo();
    expect(padsOf(store.getState().song, "drums")[2]!.name).toBe("Closed hat");
    expect(copyPadCommand(t, "drums", 3, 3)).toBeUndefined();
    expect(copyPadCommand(t, "drums", 3, 9)).toBeUndefined();
    expect(PAD_PARAM_NAMES).toHaveLength(10);
  });
  it("Clear pad empties it (one command, undoable); an empty pad has nothing to copy, clear or process, with the reason in words", () => {
    const store = fresh();
    build(store).items[7]!.onSelect!();
    expect(padsOf(store.getState().song, "drums")[2]).toBeNull();
    const empty = build(store);
    expect(empty.items[1]).toMatchObject({ disabled: true, reason: "Choose a sample first" });
    expect(empty.items[6]).toMatchObject({ disabled: true, reason: "This pad is empty" });
    expect(empty.items[7]).toMatchObject({ disabled: true, reason: "This pad is empty" });
    store.getState().undo();
    expect(padsOf(store.getState().song, "drums")[2]!.name).toBe("Closed hat");
  });
});

describe("the row menu", () => {
  const fresh = () => createSynthStore(psyTemplate());
  const build = (store = fresh(), id = "bass") => {
    const log: string[] = [];
    return { items: rowMenu({ channelId: id, onRename: () => log.push("rename"), onDelete: () => log.push("delete"), store }), log, store };
  };
  it("has Rename, Colour, Duplicate track, Delete track and a disabled Freeze with the On PC chip", () => {
    const { items } = build();
    expect(items.map((i) => i.id)).toEqual(["rename", "colour", "duplicate", "delete", "freeze"]);
    expect(items[4]).toMatchObject({ disabled: true, chip: "On PC" });
    expect(items[4]!.reason).toMatch(/Full version/);
    expect(items[1]!.children!.map((c) => c.label)).toEqual(["Red", "Yellow", "Blue", "White", "Green"]);
    expect(items[1]!.children![1]!.pressed).toBe(true); // the bass is the second track: yellow
  });
  it("Rename and Delete hand over to the sheets that ask (nothing is changed yet)", () => {
    const { items, log, store } = build();
    items[0]!.onSelect!();
    items[3]!.onSelect!();
    expect(log).toEqual(["rename", "delete"]);
    expect(store.getState().undoStack).toHaveLength(0);
  });
  it("Colour and Duplicate are one command each", () => {
    const { items, store } = build();
    items[1]!.children![4]!.onSelect!();
    expect(channelCap(store.getState().song.channels[1]!, 1)).toBe("green");
    items[2]!.onSelect!();
    expect(idsOf(store.getState().song)).toEqual(["kick", "bass", "bass-copy", "drums"]);
    expect(store.getState().undoStack).toHaveLength(2);
  });
  it("Delete track is off, with the reason, for a track another one ducks from", () => {
    const kick = build(undefined, "kick").items[3]!;
    expect(kick).toMatchObject({ disabled: true, reason: "Bass ducks from Kick. Switch that off first." });
  });
});
