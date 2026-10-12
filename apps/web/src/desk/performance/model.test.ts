import { describe, expect, it, vi } from "vitest";
import { parseMidiMessage } from "@creation-studio/synth";
import { createSynthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { countInBeats, countInEnd, KEY_NOTES, keyPitch, MidiRouter, prepareTake } from "./model.ts";

describe("performance input fixtures", () => {
  it("maps the piano layout (home row white, the row above black), leaves R free, and rejects unknown or out-of-range keys", () => {
    expect(Object.values(KEY_NOTES).sort((a, b) => a - b)).toEqual(Array.from({ length: 18 }, (_, i) => i));
    expect(keyPitch("A", 4)).toBe(48); expect(keyPitch("w", 4)).toBe(49); expect(keyPitch("k", 4)).toBe(60); expect(keyPitch("p", 4)).toBe(63);
    expect(keyPitch("r", 4)).toBeUndefined(); expect(keyPitch("q", 4)).toBeUndefined();
    expect(keyPitch("a", 5)).toBe(60); expect(keyPitch("z", 4)).toBeUndefined(); expect(keyPitch("'", 10)).toBeUndefined();
  });
  it("routes velocity, note-on zero, sustain per channel, pitch bend and mod wheel", () => {
    const sink = { on: vi.fn(), off: vi.fn(), param: vi.fn(), cc: vi.fn(() => false) }, router = new MidiRouter(sink);
    const send = (bytes: number[]) => router.message("usb", parseMidiMessage(bytes));
    send([0x90, 60, 93]); expect(sink.on).toHaveBeenLastCalledWith("usb:0:60", 60, 93);
    send([0xb0, 64, 127]); send([0x90, 60, 0]); expect(sink.off).not.toHaveBeenCalled();
    send([0x91, 62, 100]); send([0x81, 62, 0]); expect(sink.off).toHaveBeenLastCalledWith("usb:1:62");
    send([0xb0, 64, 0]); expect(sink.off).toHaveBeenLastCalledWith("usb:0:60");
    send([0xe0, 0, 64]); expect(sink.param).toHaveBeenLastCalledWith("bend", 0.5);
    send([0xb0, 1, 127]); expect(sink.param).toHaveBeenLastCalledWith("mod_wheel", 1);
    expect(sink.cc).toHaveBeenLastCalledWith(0, 1, 127);
    send([0x90]); expect(sink.on).toHaveBeenCalledTimes(2);
  });
  it("clears disconnected devices, including pedal-held notes, while preserving another device", () => {
    const sink = { on: vi.fn(), off: vi.fn(), param: vi.fn(), cc: () => false }, router = new MidiRouter(sink);
    router.message("one", parseMidiMessage([0x90, 60, 100])); router.message("two", parseMidiMessage([0x90, 64, 100]));
    router.clear("one"); expect(sink.off).toHaveBeenCalledExactlyOnceWith("one:0:60");
    router.clear(); expect(sink.off).toHaveBeenLastCalledWith("two:0:64");
  });
});

describe("one envelope per take", () => {
  it("creates pattern, lane and block plus notes together at stop, then undo removes the entire take", () => {
    const song = psyTemplate(); song.patterns = []; song.lanes = []; song.loop = { enabled: true, start: 8, end: 16 };
    const store = createSynthStore(song), take = prepareTake(song, "bass", 8, { grid: 0.25 });
    take.recorder.noteOn(48, 0.8, 8.12); take.recorder.noteOff(48, 8.7);
    expect(store.getState().undoStack).toHaveLength(0); expect(store.getState().song.patterns).toHaveLength(0);
    const commands = take.stop(9);
    expect(commands.map((c) => "coll" in c ? c.coll : "")).toEqual(["patterns", "lanes", "lanes/L1/blocks", `patterns/${take.pattern}/notes/bass`]);
    expect(store.getState().edit("Record notes", commands)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().song.lanes[0]!.blocks[0]).toMatchObject({ start: 8, length: 8 });
    expect(store.getState().song.patterns[0]).toMatchObject({ notes: { bass: [{ pitch: 48, start: 0, velocity: 0.8 }] } });
    expect(take.stop(10)).toEqual([]);
    store.getState().undo(); expect(store.getState().song.patterns).toEqual([]); expect(store.getState().song.lanes).toEqual([]);
  });
  it("overdubs the played block with its offset and replaces same-pitch notes in one envelope", () => {
    const song = psyTemplate();
    const pattern = song.patterns[0]!;
    if (pattern.kind !== "midi") throw new Error("fixture");
    pattern.notes.bass = [{ id: "old", pitch: 48, start: 1, duration: 0.25, velocity: 0.5, accent: false, slide: false }];
    song.lanes[0]!.blocks[0]!.offset = 1;
    const store = createSynthStore(song), take = prepareTake(song, "bass", 0, { grid: 0.25 });
    expect(take.pattern).toBe(pattern.id);
    take.recorder.noteOn(48, 0.9, 0.01); take.recorder.noteOff(48, 0.3);
    const commands = take.stop(1);
    expect(commands).toHaveLength(2); expect(commands[0]).toMatchObject({ op: "remove", id: "old" });
    expect(store.getState().edit("Record notes", commands)).toBe(true); expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo(); expect(store.getState().song.patterns[0]).toEqual(pattern);
  });
  it("writes no envelope for an empty take or a muted destination and chooses the newest overlapping block", () => {
    const song = psyTemplate(); expect(prepareTake(song, "bass", 0).stop(1)).toEqual([]);
    song.lanes[0]!.blocks[0]!.muted = true; expect(prepareTake(song, "bass", 0).pattern).not.toBe("roll");
    song.lanes[0]!.blocks[0]!.muted = false;
    song.lanes[0]!.blocks.push({ ...song.lanes[0]!.blocks[0]!, id: "b2", start: 2 });
    expect(prepareTake(song, "bass", 3).block).toBe("b2");
  });
  it("counts whole bars in quarter beats and converts to the audio clock", () => {
    const song = psyTemplate(); expect(countInBeats(song, 0)).toBe(0); expect(countInBeats(song, 1)).toBe(4);
    expect(countInEnd(10, 120, countInBeats(song, 2))).toBe(14);
    song.meter[0] = { beat: 0, numerator: 3, denominator: 8 }; expect(countInBeats(song, 2)).toBe(3);
  });
});
