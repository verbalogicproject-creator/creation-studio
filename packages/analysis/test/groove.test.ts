import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { GM_DRUM_MAP, type MidiFile } from "@creation-studio/synth";
import { bassGroove, captureGroove, drumGroove } from "../src/groove.ts";

// Deterministic band-limited bursts with known attacks, including offset and off-grid hits.
const SR = 44100;
export function bursts(): Float32Array {
  const signal = new Float32Array(SR * 2);
  for (const [time, frequencies] of [[0.25, [65, 90]], [0.63, [700, 1100, 1700, 2300, 3100]], [1.01, [6500, 7300, 8200, 9400]]] as const) {
    const start = Math.round(time * SR);
    for (let i = 0; i < SR * 0.07; i++) signal[start + i]! += Math.exp(-i / (SR * 0.025)) * frequencies.reduce((sum, hz, index) => sum + Math.sin(2 * Math.PI * hz * i / SR + index), 0) / frequencies.length;
  }
  return signal;
}
const midi = (notes: MidiFile["tracks"][number]["notes"]): MidiFile => ({ format: 1, ppq: 480, tempos: [{ beat: 0, bpm: 120 }], timeSignatures: [], tracks: [{ notes, endBeat: 8 }] });
const note = (pitch: number, start: number, duration: number, velocity = 0.8) => ({ pitch, start, duration, velocity, channel: 0 });

describe("groove capture", () => {
  it("classifies synthetic kick, snare and hat attacks using GM pitches and snaps them to sixteenths", () => {
    const result = drumGroove(bursts(), 120);
    expect(result.notes.map(({ pitch, beat }) => ({ pitch, beat }))).toEqual([{ pitch: 36, beat: 0.5 }, { pitch: 38, beat: 1.25 }, { pitch: 42, beat: 2 }]);
    for (const hit of result.notes) {
      expect(GM_DRUM_MAP[hit.pitch]).toBeDefined();
      expect(hit.velocity).toBeGreaterThan(0); expect(hit.velocity).toBeLessThanOrEqual(1);
    }
    expect(drumGroove(bursts(), 120, 0.25).notes.map((hit) => hit.beat)).toEqual([0, 0.75, 1.5]);
  });
  it("returns no notes for silence and rejects an invalid grid", () => {
    expect(drumGroove(new Float32Array(SR), 145)).toEqual({ notes: [] });
    expect(() => drumGroove(bursts(), 0)).toThrow("BPM");
  });
  it("keeps the strongest note per slot, folds pitches by octave, drops sub-1/32 notes and cuts overlaps", () => {
    const result = bassGroove(midi([note(70, 0.04, 1, 0.9), note(36, 0.06, 0.5, 0.3), note(12, 0.51, 0.5), note(40, 1, 0.1), note(52, 1.25, 0.125)]), 120);
    expect(result.notes).toEqual([{ pitch: 46, beat: 0, duration: 0.5, velocity: 0.9 }, { pitch: 36, beat: 0.5, duration: 0.5, velocity: 0.8 }, { pitch: 52, beat: 1.25, duration: 0.125, velocity: 0.8 }]);
  });
  it("converts Basic Pitch's tempo map into seconds before using the requested grid and origin", () => {
    const source = midi([note(40, 2, 1)]);
    source.tempos.push({ beat: 1, bpm: 60 });
    expect(bassGroove(source, 120, 0.5).notes).toEqual([{ pitch: 40, beat: 2, duration: 2, velocity: 0.8 }]);
  });
  it("uses the existing missing-Basic-Pitch message and removes the job directory", async () => {
    let output = "";
    const toMidi = vi.fn(async (_file: string, dir: string) => { output = dir; return null; });
    await expect(captureGroove("fixture.wav", { part: "bass", bpm: 145 }, { decode: async () => bursts(), toMidi })).rejects.toThrow("Basic Pitch isn't installed (see README: Python helpers).");
    expect(fs.existsSync(output)).toBe(false);
  });
  it("reads the MIDI returned by a fake transcriber and never calls a Python model", async () => {
    const source = midi([note(40, 0, 0.5)]);
    // A minimal format-0 fixture, 480 PPQ, 120 BPM: pitch 40 for half a beat.
    const bytes = Buffer.from("4d546864000000060000000101e04d54726b0000001400ff510307a12000902866817080280000ff2f00", "hex");
    const toMidi = vi.fn(async (_file: string, dir: string) => {
      const file = path.join(dir, "fixture.mid"); fs.writeFileSync(file, bytes);
      return { midi: file, notes: source.tracks[0]!.notes.length, pitchClasses: {} };
    });
    expect((await captureGroove("fixture.wav", { part: "bass", bpm: 120 }, { decode: async () => bursts(), toMidi })).notes[0]).toMatchObject({ pitch: 40, beat: 0 });
    expect(toMidi).toHaveBeenCalledOnce();
  });
});
