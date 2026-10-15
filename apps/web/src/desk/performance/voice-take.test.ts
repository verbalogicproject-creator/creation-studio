import { describe, expect, it } from "vitest";
import { createSynthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { acceptVoiceKey, prepareVoiceTake, voiceOriginBeat } from "./voice-take.ts";
import { readRecordSource, saveRecordSource } from "./settings.ts";

const sampleRate = 16000;
/** Three separated sines, a minor triad. No device, clock or measured levels in the fixture. */
const phrase = (pitches = [66, 69, 73]) => Float32Array.from({ length: 1.8 * sampleRate }, (_, i) => {
  const t = i / sampleRate, n = Math.floor((t - 0.25) / 0.5), local = t - (0.25 + n * 0.5);
  if (n < 0 || n > 2 || local > 0.3) return 0;
  const pitch = pitches[n]!;
  return 0.3 * Math.min(1, local / 0.01, (0.3 - local) / 0.01) * Math.sin(2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12) * local);
});
const fixture = () => {
  const song = psyTemplate();
  song.tempo = [{ beat: 0, bpm: 120 }]; song.loop = { enabled: true, start: 8, end: 12 };
  song.key = { tonic: "F#", mode: "minor", origin: "user", uncertainty: 0 };
  song.patterns = [{ id: "selected", kind: "midi", name: "Melody", lengthBeats: 8, notes: { bass: [] } }, { id: "other", kind: "midi", name: "Other", lengthBeats: 8, notes: { bass: [] } }];
  song.lanes = [{ id: "melody", name: "Melody", channel: "bass", muted: false, blocks: [{ id: "selected-clip", pattern: "selected", start: 8, length: 8, offset: 1, muted: false }, { id: "latest-clip", pattern: "other", start: 8.25, length: 8, offset: 0, muted: false }] }];
  return song;
};

describe("voice take contracts", () => {
  it("puts a sine phrase on the grid in the selected overlapping clip with its offset, as one undo entry", () => {
    const song = fixture(), store = createSynthStore(song);
    store.setState({ sync: "server" });
    const take = prepareVoiceTake(song, "bass", 8.5, 120, { lane: "melody", pattern: "selected" });
    expect(take.destination.block).toBe("selected-clip");
    const result = take.stop(phrase(), sampleRate, 8);
    expect(result.notes).toBe(3); expect(store.getState().undoStack).toHaveLength(0);
    expect(store.getState().edit("Record notes", result.commands)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1); expect(store.getState().pending).toHaveLength(1);
    const pattern = store.getState().song.patterns.find((p) => p.id === "selected");
    if (pattern?.kind !== "midi") throw new Error("Missing selected MIDI pattern");
    expect(pattern.notes.bass!.map((n) => [n.pitch, n.start])).toEqual([[66, 1.5], [69, 2.5], [73, 3.5]]);
    expect(pattern.notes.bass!.every((n) => Number.isInteger(n.start / 0.25))).toBe(true);
    expect(store.getState().song.patterns[1]).toEqual(song.patterns[1]);
    store.getState().undo(); expect(store.getState().song.patterns).toEqual(song.patterns);
  });
  it("pairs a stamped capture frame with the audible clock and subtracts input latency, including delayed delivery", () => {
    expect(voiceOriginBeat({ beat: 20, time: 10 }, 10 * sampleRate, sampleRate, 120, 0.025)).toBeCloseTo(19.95);
    expect(voiceOriginBeat({ beat: 21, time: 10.5 }, 10 * sampleRate, sampleRate, 120, 0.025)).toBeCloseTo(19.95);
    expect(voiceOriginBeat({ beat: 20, time: 10 }, 10 * sampleRate, sampleRate, 120)).toBeCloseTo(19.98);
  });
  it("records into a selected clip with no notes for this track yet, and snaps to the song key", () => {
    const song = fixture();
    if (song.patterns[0]!.kind !== "midi") throw new Error("fixture");
    song.patterns[0]!.notes = {};
    const store = createSynthStore(song), take = prepareVoiceTake(song, "bass", 8.5, 120, { pattern: "selected", lane: "melody" });
    const result = take.stop(phrase([67, 70, 74]), sampleRate, 8);
    expect(take.destination.pattern).toBe("selected"); expect(store.getState().edit("Record notes", result.commands)).toBe(true);
    const pattern = store.getState().song.patterns[0]!;
    if (pattern.kind !== "midi") throw new Error("fixture");
    expect(pattern.notes.bass!.map((n) => n.pitch)).toEqual([66, 69, 74]);
  });
  it("folds successive loop passes through the MIDI recorder", () => {
    const song = fixture(), store = createSynthStore(song);
    store.setState({ sync: "server" });
    const take = prepareVoiceTake(song, "bass", 11, 120, { pattern: "selected" });
    const result = take.stop(phrase(), sampleRate, 11);
    expect(store.getState().edit("Record notes", result.commands)).toBe(true);
    const pattern = store.getState().song.patterns[0]!;
    if (pattern.kind !== "midi") throw new Error("fixture");
    expect(pattern.notes.bass!.map((n) => [n.pitch, n.start])).toEqual([[69, 1.5], [73, 2.5], [66, 4.5]]);
    expect(pattern.notes.bass!.find((n) => n.pitch === 66)!.duration).toBeLessThanOrEqual(0.5);
  });
  it("creates a destination at the playhead, and writes nothing for silence", () => {
    const song = fixture(); song.patterns = []; song.lanes = [];
    const take = prepareVoiceTake(song, "bass", 9, 120), store = createSynthStore(song);
    expect(store.getState().edit("Record notes", take.stop(phrase(), sampleRate, 9).commands)).toBe(true);
    expect(store.getState().song.lanes[0]!.blocks[0]!.start).toBe(8); // the bar holding the playhead (beat 9), so the clip stays on the grid
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo(); expect(store.getState().song.patterns).toEqual([]); expect(store.getState().song.lanes).toEqual([]);
    expect(prepareVoiceTake(song, "bass", 9, 120).stop(new Float32Array(sampleRate), sampleRate, 9).commands).toEqual([]);
  });
  it("offers a detected key only for a keyless song; acceptance is one edit and declining edits nothing", () => {
    const song = fixture();
    expect(prepareVoiceTake(song, "bass", 8, 120).stop(phrase(), sampleRate, 8).offer).toBeUndefined();
    delete song.key;
    const take = prepareVoiceTake(song, "bass", 8, 120), store = createSynthStore(song);
    const result = take.stop(phrase(), sampleRate, 8), offer = result.offer!;
    expect(offer).toMatchObject({ song: song.id, name: "F# minor", key: { tonic: "F#", mode: "minor", origin: "take" } });
    expect(store.getState().song.key).toBeUndefined(); expect(store.getState().undoStack).toHaveLength(0);
    expect(store.getState().edit("Set song key from hum", acceptVoiceKey(store.getState().song, offer))).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1); expect(store.getState().song.key?.tonic).toBe("F#");
    expect(acceptVoiceKey(store.getState().song, offer)).toEqual([]);
    expect(acceptVoiceKey({ ...song, id: "another-song" }, offer)).toEqual([]);
    store.getState().undo(); expect(store.getState().song.key).toBeUndefined();
    expect(prepareVoiceTake(song, "bass", 8, 120).stop(new Float32Array(sampleRate), sampleRate, 8).offer).toBeUndefined();
  });
  it("round trips the record source viewer preference through storage and reload", () => {
    const values = new Map<string, string>(), storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(readRecordSource(storage)).toBe("keys");
    saveRecordSource(storage, "voice"); expect(readRecordSource(storage)).toBe("voice");
    saveRecordSource(storage, "keys"); expect(readRecordSource(storage)).toBe("keys");
  });
});
